// An evening of decorating, played without a screen against a made-up server: what shows at once, what is
// asked for and in what order, and what is undone when the server says no (docs/ROOM.md, RoomPlay.swift).
import Foundation

/// The room's server, as small as it can be: it keeps one room, does what it is asked and answers with the
/// room as it is. A request can be held, refused or lost.
@MainActor
private final class Server: RoomLine {
    var room: [String: Any]
    var shop: [[String: Any]]
    var friends: [String: [String: Any]] = [:]
    /// Everything asked for but the readings, in order: "PUT /api/v1/room/entry {…}".
    private(set) var asked: [String] = []
    private(set) var keys: [String] = []
    private(set) var readings = 0
    /// What the next request with this start is refused with. It is not done.
    var refuse: [String: Refusal] = [:]
    /// The next request with this start is done, and its answer never arrives.
    var lose: Set<String> = []
    private var held: [String: [CheckedContinuation<Void, Never>]] = [:]
    private var holding: Set<String> = []
    private let pieces: [[String: Any]]

    init(_ room: [String: Any], pieces: [[String: Any]], shop: [[String: Any]]) {
        (self.room, self.pieces, self.shop) = (room, pieces, shop)
        self.room["items"] = pieces
    }

    func hold(_ start: String) { holding.insert(start) }
    func release(_ start: String) {
        holding.remove(start)
        held.removeValue(forKey: start)?.forEach { $0.resume() }
    }

    private func pass(_ request: String) async throws {
        if let start = holding.first(where: request.hasPrefix) { await withCheckedContinuation { held[start, default: []].append($0) } }
        if let start = refuse.keys.first(where: request.hasPrefix), let no = refuse.removeValue(forKey: start) { throw no }
        // As the app's own line does.
        try Task.checkCancellation()
    }

    private func answer<Answer: Decodable>(_ body: Any) throws -> Answer {
        try JSONDecoder().decode(Answer.self, from: JSONSerialization.data(withJSONObject: body))
    }

    func get<Answer: Decodable>(_ path: String) async throws -> Answer {
        if path == "/api/v1/room" { readings += 1 }
        // The room as it was when it was asked for, however long the answer takes.
        let now: Any = switch path {
        case "/api/v1/room": room
        case "/api/v1/room/shop": ["items": shop]
        default: friends[String(path.split(separator: "/").last ?? "")] ?? [:]
        }
        try await pass("GET \(path)")
        return try answer(now)
    }

    func send<Answer: Decodable>(_ method: String, _ path: String, body: (any Encodable)?, headers: [String: String]) async throws -> Answer {
        let coder = JSONEncoder()
        coder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        let said = try body.map { String(decoding: try coder.encode($0), as: UTF8.self) } ?? ""
        let request = "\(method) \(path)" + (said.isEmpty ? "" : " \(said)")
        asked.append(request)
        if let key = headers["Idempotency-Key"] { keys.append(key) }
        try await pass(request)
        take(method, path, try said.isEmpty ? [:] : JSONSerialization.jsonObject(with: Data(said.utf8)) as? [String: Any] ?? [:])
        if let start = lose.first(where: request.hasPrefix) {
            lose.remove(start)
            throw Refusal(status: 0, message: "No connection.")
        }
        return try answer([String: String]())
    }

    private var standing: [[String: Any]] {
        get { room["standing"] as? [[String: Any]] ?? [] }
        set { room["standing"] = newValue }
    }

    private func own(_ key: String, _ value: Any?) {
        var own = room["own"] as? [String: Any] ?? [:]
        own[key] = value ?? NSNull()
        room["own"] = own
    }

    private func take(_ method: String, _ path: String, _ body: [String: Any]) {
        let parts = path.split(separator: "/").map(String.init)
        switch (method, parts.dropFirst(2).first ?? "", parts.last ?? "") {
        case ("PUT", "room", _) where parts.contains("placements"):
            let id = parts.last ?? "", turn = body["turn"] as? Int ?? 0
            guard let item = try? JSONDecoder().decode(Room.Item.self, from: JSONSerialization.data(withJSONObject: thing(id))), let piece = item.piece(turn) else { return }
            standing.removeAll { $0["itemId"] as? String == id }
            standing.append(["itemId": id, "surface": body["surface"] ?? "floor", "x": body["x"] ?? 0, "y": body["y"] ?? 0, "turn": turn, "w": piece.w, "h": piece.h])
        case ("DELETE", "room", let id) where parts.contains("placements"): standing.removeAll { $0["itemId"] as? String == id }
        case ("POST", "room", "clear"): standing = []
        case ("PUT", "room", "floor"): own("floorId", body["itemId"] as? String)
        case ("PUT", "room", "wallpaper"): own("wallpaperId", body["itemId"] as? String)
        case ("PUT", "room", "entry"): own("entry", body["entry"])
        case ("PUT", "room", "hall"): own("hall", body["hall"])
        case ("POST", "shop", "buy"): room["items"] = (room["items"] as? [[String: Any]] ?? []) + [thing(parts[parts.count - 2])]
        default: break
        }
    }

    private func thing(_ id: String) -> [String: Any] { (pieces + shop).first { $0["id"] as? String == id } ?? [:] }
}

/// Lets everything that can go on go on.
@MainActor private func settle() async { for _ in 0 ..< 60 { await Task.yield() } }

@MainActor
func evening(_ told: [String: Any]) async {
    func object(_ value: Any?) -> [String: Any] { value as? [String: Any] ?? [:] }
    func list(_ value: Any?) -> [[String: Any]] { value as? [[String: Any]] ?? [] }
    let changes = object(told["changes"]), pieces = list(told["pieces"])
    var felt: [String] = [], spent = 0, made = 0
    func start(_ change: (Server) -> Void = { _ in }) async -> (Room.Play, Server) {
        let server = Server(object(changes["view"]), pieces: pieces, shop: list(changes["sale"]))
        change(server)
        (felt, spent, made) = ([], 0, 0)
        let play = Room.Play(line: server, feel: { felt.append($0) }, spent: { spent += 1 }, newKey: { made += 1; return "key-\(made)" })
        play.tickets = 2000
        await play.load()
        return (play, server)
    }
    func at(_ play: Room.Play, _ id: String) -> Room.Dot? { play.view?.standing(id).map { Room.Dot(x: $0.x, y: $0.y) } }
    func filled(_ value: Any) -> Any {
        if let object = value as? [String: Any] { return Dictionary(uniqueKeysWithValues: object.map { ($0, $0 == "items" && $1 as? String == "pieces" ? pieces : filled($1)) }) }
        return (value as? [Any])?.map(filled) ?? value
    }
    func labels(_ play: Room.Play) -> [String] { play.dock.map(\.label) }

    // Moving.
    do {
        let (play, server) = await start()
        check("the room opens on its five keys, Leave first at the bottom left", labels(play) == ["Leave", "Grow", "Door", "Paint", "Pieces"] && play.dock.map(\.at) == [1, 2, 3, 4, 5] && play.forSale.count == 4)
        server.hold("PUT /api/v1/room/placements")
        _ = play.tap(.piece("lamp"))
        play.nudge(0, -1)
        await settle()
        play.nudge(0, -1)
        play.nudge(-1, 0)
        check("three steps show before the server has answered one", at(play, "lamp") == Room.Dot(x: 0.75, y: 1.75) && play.inHand == "lamp" && felt == ["pick", "pick", "pick"])
        await settle()
        check("and are asked for one at a time", server.asked.count == 1)
        play.pick("flag")
        play.nudge(0, -1)
        server.release("PUT /api/v1/room/placements")
        await play.quiet()
        check("the first, then where the lamp ended up, then the flag", server.asked == [
            #"PUT /api/v1/room/placements/lamp {"surface":"loft","turn":0,"x":1,"y":2}"#,
            #"PUT /api/v1/room/placements/lamp {"surface":"loft","turn":0,"x":0.75,"y":1.75}"#,
            #"PUT /api/v1/room/placements/flag {"surface":"wall","turn":0,"x":3,"y":0.25}"#,
        ])
        check("and the room as the server has it is what shows", at(play, "lamp") == Room.Dot(x: 0.75, y: 1.75) && at(play, "flag") == Room.Dot(x: 3, y: 0.25) && spent == 1 && !play.busy)
    }
    do {
        let (play, server) = await start()
        server.refuse["PUT /api/v1/room/placements/flag"] = Refusal(status: 409, message: "Something is there.")
        play.pick("lamp")
        play.nudge(0, -1)
        play.pick("flag")
        play.nudge(0, -1)
        play.nudge(0, -1)
        await play.quiet()
        check("a move the server refuses goes back, with its reason", at(play, "flag") == Room.Dot(x: 3, y: 0.5) && at(play, "lamp") == Room.Dot(x: 1, y: 2) && play.say == Room.Say(text: "Something is there.", bad: true))
        play.nudge(0, 1)
        check("and the reason goes with the next step", play.say.text == "The flag" && !play.say.bad)
        await play.quiet()
        for _ in 0 ..< 20 { play.nudge(0, -1) }
        check("a piece stops at the edge and the hand is told", at(play, "flag")?.y == 0 && play.say == Room.Say(text: "No room that way.", bad: true) && felt.last == "warn")
        await play.quiet()
        check("lifted by a finger it lands on the step it was over", { play.drop(at: Room.Dot(x: 3.1, y: 0.8)); return at(play, "flag") == Room.Dot(x: 3, y: 0.75) }())
        await play.quiet()
        _ = play.tap(.piece("flag"))
        check("a tap on the piece in hand locks it", play.inHand == nil && felt.last == "thud")
    }
    do {
        // The room is read while a move is on its way: the answer has the piece where it was, and it does not jump back.
        let (play, server) = await start()
        play.pick("lamp")
        server.hold("PUT /api/v1/room/placements")
        play.nudge(0, -1)
        await play.load()
        check("a reading from before a move does not undo it on the screen", at(play, "lamp") == Room.Dot(x: 1, y: 2))
        server.hold("GET /api/v1/room")
        server.release("PUT /api/v1/room/placements")
        await settle()
        check("nor does the wait for the next one", server.readings == 3 && at(play, "lamp") == Room.Dot(x: 1, y: 2))
        server.release("GET /api/v1/room")
        await play.quiet()
        check("and then the room is the server's", at(play, "lamp") == Room.Dot(x: 1, y: 2))
    }
    do {
        let (play, server) = await start()
        server.hold("PUT /api/v1/room/placements")
        play.pick("lamp")
        play.nudge(0, -1)
        play.clear()
        play.nudge(0, -1)
        await settle()
        check("putting everything away waits for the move before it, and takes no more moves", server.asked.count == 1 && play.busy)
        server.release("PUT /api/v1/room/placements")
        await play.quiet()
        check("then empties the room", server.asked.last == "POST /api/v1/room/clear {}" && server.asked.count == 2 && play.view?.standing.isEmpty == true && !play.canClear)
    }

    // What is in the room opens the rest of the app.
    do {
        let (play, _) = await start()
        play.unread = 4
        check("the doors that stand are the server's answer, and the counts are stored ones", play.opens && play.on == [.whatsOn] && play.waits == Room.Waiting(mail: 4, requests: 3))
        _ = play.tap(.thing(.window))
        check("a tap on a thing opens its row, and it has a line round it", play.openPlace == .window && play.say.text.isEmpty && play.scene(person: nil, icons: [:])?.things?.lit == .window && felt == ["tap"])
        _ = play.tap(.thing(.board))
        check("another one's takes its place", play.row == .place(.board))
        _ = play.tap(.thing(.board))
        check("and a second tap closes it", play.row == nil)
        let flyers = play.scene(person: nil, icons: [:], flyer: { Room.Things.Flyer(icon: [], color: UInt32($0.id.count), ink: 0) })?.things?.flyers.count
        check("the board has a flyer for each of its doors", flyers == Door.at(.board, [.whatsOn]).count && flyers == 5)
        play.pick("lamp")
        check("with a piece in hand the things are only things", play.scene(person: nil, icons: [:])?.things?.busy == true)
        play.reset()
        play.pick("gone")
        check("a piece that is picked and gone keeps no door shut", play.scene(person: nil, icons: [:])?.things?.busy == false)
        play.reset()
        play.toggle(.here)
        check("everything there is, is in one list, each page once", play.row == .here && Door.list(play.on).count == Set(Door.all.map(\.path)).count - 1)
    }

    // Placing, turning and putting away.
    do {
        let (play, server) = await start()
        _ = play.tap(.tile(Room.Dot(x: 6, y: 3)))
        check("a tap on the floor opens the pieces", play.row == .pieces && play.scene(person: nil, icons: [:])?.target == Room.Dot(x: 6, y: 3))
        guard let desk = play.tray.first(where: { $0.id == "desk" }) else { return check("the desk is in the tray", false) }
        play.choose(desk)
        check("a piece chosen stands by the tile at once, in hand", play.inHand == "desk" && play.row == nil && at(play, "desk") == Room.Dot(x: 5.5, y: 3) && !play.tray.contains(desk))
        check("with the keys for it, and no way out under Lock", labels(play) == ["Turn", "Loft", "Put away", "Lock"] && play.dock.map(\.at) == [1, 2, 3, 4])
        play.turn()
        check("Turn turns it", play.view?.standing("desk")?.turn == 1 && play.view?.standing("desk")?.w == 1)
        _ = play.press(.lift)
        check("Loft puts it up there", play.view?.standing("desk")?.surface == .loft && labels(play)[1] == "Floor")
        _ = play.press(.away)
        await play.quiet()
        check("Put away takes it out of the room, once every move has landed", play.view?.standing("desk") == nil && play.tray.contains(desk) && server.asked.last == "DELETE /api/v1/room/placements/desk")
    }

    // The shop, in the room.
    do {
        let (play, server) = await start()
        guard let fridge = play.piecesForSale.first(where: { $0.id == "fridge" }), let free = play.piecesForSale.first(where: { $0.id == "shelf" }) else { return check("the shop has a fridge and a shelf", false) }
        play.toShelf()
        play.tryOut(fridge)
        check("a thing from the shop stands in the room and nothing is asked", play.offered?.item == fridge && play.inHand == "fridge" && server.asked.isEmpty && labels(play) == ["Turn", "Loft", "Put back", "Buy"] && play.dock.last?.price == 1250)
        play.nudge(0, 1)
        play.turn()
        check("it is stepped and turned without asking either", server.asked.isEmpty && play.view?.standing("fridge")?.turn == 1)
        _ = play.press(.buy)
        check("Buy asks once more, with the key somewhere else", labels(play) == ["Spend 1,250", "Back"] && server.asked.isEmpty && play.dock.first?.at == 2)
        _ = play.press(.back)
        check("Back goes back", labels(play).last == "Buy" && play.offered != nil)
        _ = play.press(.buy)
        let spot = play.trial?.spot
        _ = play.press(.spend)
        _ = play.press(.spend)
        await play.quiet()
        check("Spend buys it once, at the price shown, and sets it down where it is", server.asked.count == 2 && server.asked[0] == #"POST /api/v1/shop/fridge/buy {"expectedPrice":1250}"# && server.asked[1].hasPrefix("PUT /api/v1/room/placements/fridge") && server.keys == ["key-1"] && felt.last == "win")
        check("and it is theirs", play.trial == nil && play.view?.standing("fridge").map { Room.Spot(surface: $0.surface, x: $0.x, y: $0.y, turn: $0.turn) } == spot && !play.forSale.contains { $0.id == "fridge" } && spent == 1)
        play.reset()
        play.tryOut(free)
        check("something free takes one press", play.dock.last?.price == 0)
        _ = play.press(.buy)
        await play.quiet()
        check("and says so to the shop", server.asked.contains(#"POST /api/v1/shop/shelf/buy {"expectedPrice":0}"#) && play.view?.item("shelf") != nil)
    }
    do {
        let (play, server) = await start()
        guard let fridge = play.piecesForSale.first(where: { $0.id == "fridge" }) else { return }
        play.tickets = 100
        play.tryOut(fridge)
        check("without the tickets the key is off", play.dock.last?.off == true)
        play.tickets = 2000
        server.refuse["POST /api/v1/shop/fridge"] = Refusal(status: 409, message: "The price changed.")
        server.shop[0]["price"] = 1300
        _ = play.press(.buy)
        _ = play.press(.spend)
        await play.quiet()
        check("a price that changed is said, and the new one is on the key", play.say.text == "The price changed." && play.dock.last?.price == 1300 && felt.last == "fail" && play.offered != nil)
        // Bought, but the answer never came.
        server.lose.insert("POST /api/v1/shop/fridge")
        _ = play.press(.buy)
        _ = play.press(.spend)
        await play.quiet()
        check("bought with the answer lost, it stays in hand and is no longer for sale", play.offered == nil && play.inHand == "fridge" && labels(play).last == "Lock" && Set(server.keys) == ["key-1"])
        _ = play.press(.lock)
        await play.quiet()
        check("and Lock sets it down", play.view?.standing("fridge") != nil && play.trial == nil && server.asked.last?.hasPrefix("PUT /api/v1/room/placements/fridge") == true)
    }

    // Paint.
    do {
        let (play, server) = await start()
        play.toggle(.paint)
        guard let planks = play.paints.first(where: { $0.id == "planks" }), let checker = play.paintsForSale.first else { return check("there are floors to paint with", false) }
        check("the floor that is down is marked", play.isOn(planks) && play.paints.map(\.kind) == ["floor", "wallpaper"])
        play.tryOut(checker)
        check("a floor from the shop is tried on", play.painting?.item == checker && play.view?.floor == checker.paint && !play.isOn(planks) && play.row == .paint && server.asked.isEmpty)
        play.tryOut(checker)
        check("and off again", play.painting == nil)
        play.paint(planks)
        await play.quiet()
        check("their own floor comes up with a null, not by leaving it out", server.asked == [#"PUT /api/v1/room/floor {"itemId":null}"#] && !play.isOn(planks))
        play.tryOut(checker)
        if let trial = play.painting { play.ask(toBuy: trial) }
        check("buying a floor takes two presses too", play.sure && server.asked.count == 1)
        if let trial = play.painting { play.buy(trial) }
        await play.quiet()
        check("and lays it", server.asked.suffix(2) == [#"POST /api/v1/shop/checker/buy {"expectedPrice":401}"#, #"PUT /api/v1/room/floor {"itemId":"checker"}"#] && play.painting == nil)
        play.toggle(.paint)
        check("the row closes on its second press", play.row == nil)
    }

    // The door, the walls, the hall.
    do {
        let (play, server) = await start()
        check("a new player is shown the pieces first", play.firstVisit && !play.asksHall && play.dock.last?.first == true)
        play.pick("lamp")
        play.nudge(0, -1)
        play.reset()
        await play.quiet()
        check("and then asked once where they live", !play.firstVisit && play.asksHall)
        play.live(in: "none")
        await play.quiet()
        check("and not again", !play.asksHall && server.asked.suffix(1) == [#"PUT /api/v1/room/hall {"hall":"none"}"#])
        play.toggle(.door)
        play.open(to: .campus)
        await play.quiet()
        play.grow(.loft)
        await play.quiet()
        check("the door and the walls ask for what they say", server.asked.suffix(2) == [#"PUT /api/v1/room/entry {"entry":"campus"}"#, #"POST /api/v1/room/loans {"expansion":"loft"}"#] && play.view?.own?.entry == .campus && play.dock.first { $0.label == "Door" }?.icon == "eye")
        _ = play.tap(.deck)
        check("a tap on the loft looks under it", play.under && play.scene(person: nil, icons: [:])?.see == true)
        check("a tap on a friend's floor names the friend", play.tap(.floor(2)) == "sam" && play.tap(.floor(3)) == nil)
    }

    // Someone else's room.
    do {
        let server = Server(object(changes["view"]), pieces: pieces, shop: [])
        for answer in list(told["answers"]) {
            let name = answer["name"] as? String ?? "", key = ["a friend, not stamped": "sam", "a friend, stamped": "jo", "a kept room": "fall-2026"][name]
            if let key { server.friends[key] = object(filled(object(answer["answer"]))) }
        }
        server.friends["lou"] = ["closed": "friends", "owner": ["handle": "lou"]]
        let sam = Room.Play(handle: "sam", line: server)
        await sam.load()
        check("and nothing in it opens the viewer's app", !sam.opens && sam.on.isEmpty && sam.scene(person: nil, icons: [:])?.things == nil)
        check("a friend's room has their keys", labels(sam) == ["Leave", "My room", "Insta", "Stamp"] && sam.press(.home) == .home && sam.press(.leave) == .leave && sam.press(.insta("sam.rooms")) == .insta("sam.rooms"))
        _ = sam.tap(.tile(Room.Dot(x: 4, y: 3)))
        sam.nudge(1, 0)
        sam.pick("bed")
        sam.nudge(1, 0)
        sam.turn()
        sam.lift()
        if let bed = sam.shown { sam.choose(bed) }
        check("and nothing in it moves", server.asked.isEmpty && sam.row == nil && sam.stepping == nil && sam.slider == nil && sam.tray.isEmpty)
        sam.reset()
        _ = sam.press(.stamp)
        check("Stamp shows the marks", sam.choosingStamp)
        sam.leave(stamp: "crown")
        await sam.quiet()
        check("and one is left", server.asked == [#"POST /api/v1/rooms/sam/stamp {"stamp":"crown"}"#] && !sam.choosingStamp)
        _ = sam.tap(.stamp(0))
        check("a stamp on the wall says whose it is, and is a way to them", sam.stamp?.by.handle == "jo" && sam.say.text == "@jo · Jan 30, 2027" && sam.press(.visit("jo")) == .visit("jo"))
        let jo = Room.Play(handle: "jo", line: server)
        await jo.load()
        check("a room already stamped shows the mark, and takes no other", jo.dock.last?.label == "Stamped" && jo.dock.last?.off == true && jo.dock.last?.icon == "crown")
        let lou = Room.Play(handle: "lou", line: server)
        await lou.load()
        check("a shut door is an answer, with nothing to press but Leave", lou.answer == .shut(Room.Shut(closed: "friends", owner: Card(handle: "lou"))) && lou.view == nil && labels(lou) == ["Leave"])
        server.refuse["GET /api/v1/rooms/sam"] = Refusal(status: 0, message: "No connection.")
        await sam.load()
        check("a lost connection keeps the room on the screen", sam.view != nil && sam.refusal?.status == 0)
        server.refuse["GET /api/v1/rooms/sam"] = Refusal(status: 404, message: "No such room.")
        await sam.load()
        check("a room that is gone does not", sam.view == nil && sam.refusal?.status == 404)

        let mine = Room.Play(line: server)
        await mine.load()
        await mine.openKept("fall-2026")
        check("last term's room is looked at in place of this one", mine.view?.keptOn != nil && labels(mine) == ["Leave", "Now"] && mine.slider == nil)
        _ = mine.press(.now)
        check("and Now comes back", mine.view?.keptOn == nil && mine.term == nil)
        server.hold("GET /api/v1/room/kept")
        async let slow: Void = mine.openKept("fall-2026")
        await settle()
        check("until last term's room is read this one stays", mine.view != nil && mine.view?.keptOn == nil && mine.opening == "fall-2026")
        mine.closeKept()
        server.release("GET /api/v1/room/kept")
        await slow
        check("and one that was given up on does not open", mine.term == nil && mine.opening == nil)

        await visiting(server)
        await comingAndGoing(server)
    }

    // Two answers out of order, and something the shop was asked to show.
    do {
        let (play, server) = await start()
        server.hold("GET /api/v1/room")
        async let slow: Void = play.load()
        await settle()
        server.room["term"] = "Fall 2027"
        async let quick: Void = play.load()
        await settle()
        server.release("GET /api/v1/room")
        _ = await (slow, quick)
        check("the room asked for last is the one that shows", play.view?.term == "Fall 2027")

        let sent = Room.Play(line: server, newKey: { "key" })
        sent.want("fridge")
        check("what the shop was asked to show waits for the room", sent.trial == nil)
        await sent.load()
        check("and is then in hand", sent.offered?.item.id == "fridge" && sent.inHand == "fridge" && server.asked.isEmpty)
    }
}

/// The tab of the player's own room, come to and left again while the server takes its time.
@MainActor
private func comingAndGoing(_ server: Server) async {
    let from = server.readings
    server.hold("GET /api/v1/room")
    let play = Room.Play(line: server)
    let first = Task { await play.again() }
    await settle()
    first.cancel()
    let second = Task { await play.again() }
    await settle()
    let before = server.readings - from
    server.release("GET /api/v1/room")
    await first.value
    check("a room left before it came is there on the next visit", play.view != nil)
    await second.value
    check("which then asks for it as it is now", before == 1 && server.readings - from == 2)
    await play.again()
    check("and so does every visit after", server.readings - from == 3)
}

/// From one room to another without leaving the screen.
@MainActor
private func visiting(_ server: Server) async {
    check("a path says whose room it is", Room.visited("/room/sam") == "sam" && Room.visited("/room") == nil && Room.visited("/room/") == nil && Room.visited("/room/sam/x") == nil && Room.visited("/rooms/sam") == nil)
    check("and an address what to show in it", Room.tried(URL(string: "https://live.example/room?try=fridge")) == "fridge" && Room.tried(URL(string: "https://live.example/room?try=")) == nil && Room.tried(URL(string: "https://live.example/room")) == nil && Room.tried(nil) == nil)
    let stay = Room.Stay(nil) { Room.Play(handle: $0, line: server) }
    let own = stay.play
    await own.load()
    own.tickets = 40
    own.toggle(.pieces)
    server.hold("GET /api/v1/rooms/sam")
    async let slow: Void = stay.visit("sam")
    await settle()
    check("on the way to a friend the player's own room stays, with nothing open", stay.play === own && stay.going == "sam" && own.row == nil && own.view != nil)
    server.release("GET /api/v1/rooms/sam")
    await slow
    check("and then the friend's is up", stay.play.handle == "sam" && stay.going == nil && stay.play.view?.owner.handle == "sam" && stay.play.tickets == 40)
    check("My room is the one that was left", stay.home() && stay.play === own)

    server.hold("GET /api/v1/rooms/sam")
    async let first: Void = stay.visit("sam")
    await settle()
    await stay.visit("jo")
    server.release("GET /api/v1/rooms/sam")
    await first
    check("the friend tapped last is the one visited", stay.play.handle == "jo")
    server.hold("GET /api/v1/rooms/sam")
    async let late: Void = stay.visit("sam")
    await settle()
    check("a player who goes home on the way", stay.home() && stay.going == nil)
    server.release("GET /api/v1/rooms/sam")
    await late
    check("is not taken there after all", stay.play === own)

    server.refuse["GET /api/v1/rooms/sam"] = Refusal(status: 0, message: "No connection.")
    await stay.visit("sam")
    check("without a connection it stays here and says so", stay.play === own && own.say == Room.Say(text: "No connection.", bad: true))
    await stay.visit("lou")
    check("a shut door is gone to", stay.play.handle == "lou" && stay.play.view == nil && stay.play.answer != nil)

    let guest = Room.Stay("sam") { Room.Play(handle: $0, line: server) }
    check("opened on a friend's room, the player's own is the app's to open", !guest.home() && guest.play.handle == "sam")
}
