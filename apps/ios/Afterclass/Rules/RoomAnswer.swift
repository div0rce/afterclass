// What the server says about a room (docs/API.md, docs/ROOM.md), and the lines and lists the page draws
// from it, worked out as the site does (apps/web/src/platform/room.tsx). Nothing here decides anything:
// who may come in, what a piece costs and where one stands are in the answer. Only Foundation, so the
// checks can hold every line to the site's own.
import Foundation

extension Room {
    enum Entry: String, Codable, CaseIterable { case friends, campus, nobody }
    enum Expansion: String, Codable { case loft, nook }

    /// A piece: one of the owner's, one standing in a room, or one the shop has for it (`price`).
    struct Item: Decodable, Hashable, Identifiable {
        struct Place: Decodable, Hashable {
            let name: String
            let place: String
        }

        let id: String
        let kind: String
        let name: String
        let art: Artwork
        /// The day it was got and how: sent to the owner only.
        var got: String?
        var how: String?
        /// For a drop: its name and where it was.
        var from: Place?
        /// Tickets, for something in the shop. 0 is free.
        var price: Int?
        /// How many are left to buy, and the day it leaves the shop.
        var left: Int?
        var until: String?

        var drawing: Drawing? { if case .drawing(let drawing) = art { drawing } else { nil } }
        var paint: Pattern? { if case .paint(let paint) = art { paint } else { nil } }

        /// The tiles it takes facing `turn`, or nil when it cannot face that way.
        func piece(_ turn: Int = 0) -> Piece? {
            if turn != 0, kind != "furniture" || drawing?.turns != true { return nil }
            let size = drawing?.footprint(turn) ?? Size(w: 1, h: 1)
            return Piece(kind: kind, w: size.w, h: size.h)
        }

        /// Where one stands at a spot.
        func standing(_ spot: Spot) -> Standing? {
            piece(spot.turn).map { Standing(itemId: id, surface: spot.surface, x: spot.x, y: spot.y, turn: spot.turn, w: $0.w, h: $0.h) }
        }
    }

    struct Stamp: Decodable, Hashable {
        let stamp: String
        let day: String
        let by: Card
    }

    /// A friend whose room is open to the viewer: the floor it is on, counted down from the viewer's own.
    struct Neighbor: Decodable, Hashable {
        let card: Card
        let floor: Int
        let lit: Bool
    }

    /// A room as a picture: nothing in it can be moved.
    struct Still: Decodable, Hashable {
        let layout: Layout
        let floor: Pattern?
        let wallpaper: Pattern?
        let standing: [Standing]
        let items: [Item]
    }

    /// The viewer's own building, round a friend's room that has a floor in it.
    struct Building: Decodable, Hashable {
        let floor: Int
        let me: Card
        let home: Still?
        let neighbors: [Neighbor]
    }

    struct Loan: Decodable, Hashable {
        let expansion: Expansion
        let amount: Int
        let paid: Int
    }

    struct Growth: Decodable, Hashable {
        let expansion: Expansion
        let amount: Int
    }

    struct Visitor: Decodable, Hashable {
        let card: Card
        let day: String
    }

    struct Week: Decodable, Hashable {
        let card: Card
        let mine: Bool
    }

    struct Kept: Decodable, Hashable {
        let term: String
        let name: String
        let day: String
    }

    struct Party: Decodable, Hashable {
        struct Favor: Decodable, Hashable {
            let id: String
            let name: String
            let given: Bool
        }
        let name: String
        let until: String
        let favor: Favor
    }

    /// The owner's side of a room.
    /// Which doors stand on this campus, and the friend requests waiting at the window.
    struct Doors: Decodable, Hashable {
        let whatsOn: Bool
        let home: Bool
        let requests: Int

        var on: Set<Door.Switch> { Set([whatsOn ? .whatsOn : nil, home ? .home : nil].compactMap { $0 }) }
    }

    struct Own: Decodable, Hashable {
        let entry: Entry
        /// A hall's id, `Hall.none`, or nil when they have not been asked.
        let hall: String?
        let hallSeenBy: String?
        let floorId: String?
        let wallpaperId: String?
        let loan: Loan?
        let next: Growth?
        let visitors: [Visitor]
        let neighbors: [Neighbor]
        let weekly: Bool
        let week: Week?
        let kept: [Kept]
        let party: Party?
        /// Nil from a server that has not heard of them yet.
        let doors: Doors?
    }

    /// The mark a visitor has left here.
    enum Mark: Hashable {
        /// Nobody asked: the owner's own room, or one looked into by staff, who leave no mark.
        case unasked
        case none
        case left(String)
    }

    /// A room that is open to whoever asked.
    struct Home: Decodable, Equatable {
        let owner: Card
        let instagram: String?
        let mine: Bool
        let term: String
        let layout: Layout
        var sky: Sky
        var floor: Pattern?
        var wallpaper: Pattern?
        var standing: [Standing]
        var items: [Item]
        let stamps: [Stamp]
        let mark: Mark
        let keptOn: String?
        let building: Building?
        let hall: Hall?
        let own: Own?

        private enum Part: CodingKey { case owner, instagram, mine, term, layout, sky, floor, wallpaper, standing, items, stamps, myStamp, keptOn, building, hall, own }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            owner = try box.decode(Card.self, forKey: .owner)
            instagram = try box.decodeIfPresent(String.self, forKey: .instagram)
            mine = try box.decode(Bool.self, forKey: .mine)
            term = try box.decode(String.self, forKey: .term)
            layout = try box.decode(Layout.self, forKey: .layout)
            sky = try box.decode(Sky.self, forKey: .sky)
            floor = try box.decodeIfPresent(Pattern.self, forKey: .floor)
            wallpaper = try box.decodeIfPresent(Pattern.self, forKey: .wallpaper)
            standing = try box.decode([Standing].self, forKey: .standing)
            items = try box.decode([Item].self, forKey: .items)
            stamps = try box.decode([Stamp].self, forKey: .stamps)
            keptOn = try box.decodeIfPresent(String.self, forKey: .keptOn)
            building = try box.decodeIfPresent(Building.self, forKey: .building)
            hall = try box.decodeIfPresent(Hall.self, forKey: .hall)
            own = try box.decodeIfPresent(Own.self, forKey: .own)
            // Left out and null are two answers here: "may not stamp" and "has not stamped yet".
            mark = box.contains(.myStamp) ? try box.decodeIfPresent(String.self, forKey: .myStamp).map(Mark.left) ?? .none : .unasked
        }

        func item(_ id: String) -> Item? { items.first { $0.id == id } }
        func standing(_ id: String) -> Standing? { standing.first { $0.itemId == id } }
        func others(_ id: String) -> [Standing] { standing.filter { $0.itemId != id } }
        /// The floor of the viewer's building the room is on: 0 is their own, at the top.
        var storey: Int { building?.floor ?? 0 }
        var neighbors: [Neighbor] { building?.neighbors ?? own?.neighbors ?? [] }
    }

    /// A room the viewer may not enter: whose it is, and why. `closed` is an `Entry`, or "empty".
    struct Shut: Decodable, Hashable {
        let closed: String
        let owner: Card
    }

    enum Answer: Decodable, Equatable {
        case open(Home)
        case shut(Shut)

        private enum Part: CodingKey { case closed }

        init(from decoder: Decoder) throws {
            let closed = try decoder.container(keyedBy: Part.self).decodeIfPresent(String.self, forKey: .closed) != nil
            self = closed ? .shut(try Shut(from: decoder)) : .open(try Home(from: decoder))
        }
    }

    /// GET /api/v1/room/shop
    struct Shelf: Decodable { let items: [Item] }
}

// MARK: Lines

extension Room {
    /// "1,250", as the site writes it.
    static func n(_ amount: Int) -> String {
        let digits = String(abs(amount))
        let grouped = digits.enumerated().map { i, digit in (i > 0 && (digits.count - i) % 3 == 0 ? "," : "") + String(digit) }.joined()
        return (amount < 0 ? "-" : "") + grouped
    }

    /// "Dec 5, 2026" for "2026-12-05".
    static func day(_ iso: String) -> String {
        let parts = iso.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, (1 ... 12).contains(parts[1]) else { return iso }
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(months[parts[1] - 1]) \(parts[2]), \(parts[0])"
    }

    private static let how = ["purchase": "From the shop", "reward": "Earned", "grant": "A gift", "creator": "Made by you", "drop": "A drop", "starter": "Came with the room", "party": "A party favor"]

    /// Where a piece came from: the day, and the drop, shop or game behind it. Empty for somebody else's: its history is theirs.
    static func history(_ item: Item) -> String {
        guard let got = item.got, let how = item.how else { return "" }
        let story = if how == "drop", let from = item.from { "\(from.name), \(from.place)" } else if how == "party", let from = item.from { "\(from.name) favor" } else { Room.how[how] ?? "" }
        return story.isEmpty ? day(got) : "\(day(got)) · \(story)"
    }

    /// What the owner has that is not in the room yet, in the order the row shows it.
    static func tray(_ home: Home) -> [Item] {
        let standing = Set(home.standing.map(\.itemId))
        return ["furniture", "wall", "collectible"].flatMap { kind in home.items.filter { $0.kind == kind && !standing.contains($0.id) } }
    }

    /// The line over the keys when nothing is picked. The room explains itself; a line is for what the drawing cannot say.
    static func line(_ home: Home, firstVisit: Bool) -> String {
        if let kept = home.keptOn { return "As it stood on \(day(kept))." }
        if !home.mine { return home.mark == .unasked ? "Looking in as staff." : "" }
        if firstVisit { return "Place your first piece." }
        if let party = home.own?.party, party.favor.given { return "\(party.name) favor: \(party.favor.name). It is in your pieces." }
        return ""
    }

    /// What a player has to know before buying what they are trying: what it leaves them with, or how far off
    /// it is; and, until it is asked for, whether it is about to leave the shop.
    static func line(_ item: Item, tickets: Int, sure: Bool) -> String {
        let price = item.price ?? 0
        if price > tickets { return "You need \(n(price - tickets)) more \(price - tickets == 1 ? "ticket" : "tickets")." }
        if sure { return "You have \(n(tickets)). After, \(n(tickets - price))." }
        if let left = item.left { return "\(n(left)) left" }
        return item.until.map { "In the shop until \(day($0))" } ?? ""
    }

    /// What the loan asks of a player, or what taking one means.
    static func line(growing own: Own) -> String {
        if own.loan != nil { return "Half of what you earn playing goes here. No interest, no deadline." }
        return own.next != nil ? "Yours right away. Half of what you earn playing pays it off." : ""
    }

    /// What room of the week means for a room that can be picked.
    static func line(weekly mine: Bool) -> String {
        mine ? "Yours is the room of the week. Campus can visit until Monday." : "If yours is room of the week, campus can visit until Monday."
    }
}

// MARK: Where a piece lands

extension Room {
    /// Where a piece chosen from the row lands: as near as it can be to the tile that was tapped, its middle
    /// on that tile, or to the middle of the floor when none was. A wall piece hangs over that tile, at the
    /// height of the window; a pin takes the first slot of the corkboard. Nil when there is no room.
    static func landing(_ layout: Layout, _ standing: [Standing], _ item: Item, by tile: Dot?) -> Spot? {
        guard let piece = item.piece() else { return nil }
        let others = standing.filter { $0.itemId != item.id }
        if item.kind != "furniture" && item.kind != "wall" { return firstFree(layout, others, piece) }
        // The floor first; up on the loft, in a room that has one, only when the floor is full.
        let surfaces: [Surface] = item.kind == "wall" ? [.wall] : layout.loft ? [.floor, .loft] : [.floor]
        for surface in surfaces {
            let size = grid(surface, layout)
            let x = tile.map { $0.x + 0.5 } ?? size.w / 2, y = surface == .wall ? 1 : tile.map { $0.y + 0.5 } ?? size.h / 2
            let want = Spot(surface: surface, x: snap(x - piece.w / 2), y: snap(y - piece.h / 2))
            if let spot = nearestFit(layout, others, piece, want, reach: max(size.w, size.h)) { return spot }
        }
        return nil
    }

    /// The next way round a piece fits where it stands, and whether an earlier one did not: a quarter turn, or on
    /// round to the next. Nil when it does not turn, or there is no room for any.
    static func turning(_ layout: Layout, _ standing: [Standing], _ item: Item) -> (spot: Spot, skipped: Bool)? {
        guard let from = standing.first(where: { $0.itemId == item.id }), item.piece(1) != nil else { return nil }
        let others = standing.filter { $0.itemId != item.id }
        for by in 1 ... 3 {
            let to = (from.turn + by) % 4
            if let piece = item.piece(to), let spot = nearestFit(layout, others, piece, turned(from, to: to, piece)) { return (spot, by > 1) }
        }
        return nil
    }

    /// Up onto the loft, or back down to the floor: as near as the piece fits to where it stood.
    static func lifting(_ layout: Layout, _ standing: [Standing], _ item: Item) -> Spot? {
        guard let from = standing.first(where: { $0.itemId == item.id }), let piece = item.piece(from.turn) else { return nil }
        let to: Surface = from.surface == .loft ? .floor : .loft, size = grid(to, layout)
        return nearestFit(layout, standing.filter { $0.itemId != item.id }, piece, Spot(surface: to, x: from.x, y: from.y, turn: from.turn), reach: max(size.w, size.h))
    }

    // MARK: Trying something on

    /// Something from the shop, being tried in the room: a piece where it would stand, or a floor or a
    /// wallpaper (`spot` nil). Nothing is bought and nobody else sees it.
    struct Trial: Equatable {
        var item: Item
        var spot: Spot?
        /// Names the purchase, should there be one, so a lost answer or a second tap never charges twice.
        let key: String
        /// Asked to be bought and not yet known to stand where it was tried.
        var buying = false
    }

    enum Trying: String {
        /// Still the shop's.
        case sale
        /// Theirs, but the answer to buying it or setting it down never came: it stays in hand until it is locked.
        case held
    }

    static func state(_ home: Home, _ trial: Trial) -> Trying? {
        if home.item(trial.item.id) == nil { return .sale }
        return trial.buying && trial.spot != nil && home.standing(trial.item.id) == nil ? .held : nil
    }

    /// What the room opens with when the shop sent something to be seen in it.
    struct Arrival: Equatable {
        enum Row: String { case pieces, paint }
        var pick: String?
        var trial: Trial?
        var open: Row?
        var note: String?
    }

    static let full = "No room for it. Put a piece away first."

    /// A piece still for sale is tried where it would land; one that is theirs and not standing yet is in hand
    /// there until it is locked, so following a link never moves anything; one that stands is picked. A
    /// paint opens its row.
    static func arriving(_ home: Home, _ sale: [Item], _ id: String, key: String) -> Arrival {
        if home.standing(id) != nil { return Arrival(pick: id) }
        let own = home.item(id)
        guard let item = own ?? sale.first(where: { $0.id == id }) else { return Arrival(open: .pieces) }
        if item.paint != nil { return Arrival(trial: own == nil ? Trial(item: item, key: key) : nil, open: .paint) }
        guard let spot = landing(home.layout, home.standing, item, by: nil) else { return Arrival(note: full) }
        return Arrival(trial: Trial(item: item, spot: spot, key: key, buying: own != nil))
    }

    /// A piece on its way somewhere: a move the server has not been asked for yet.
    struct Move: Equatable {
        let id: String
        let spot: Spot
    }

    /// The moves still to send, with one more, in the order they were made. A run of moves of one piece is cut
    /// to its last: a slide that is still being adjusted is one request, not ten.
    static func lineUp(_ waiting: [Move], _ next: Move) -> [Move] {
        (waiting.last?.id == next.id ? Array(waiting.dropLast()) : waiting) + [next]
    }

    // MARK: The building

    /// The storeys of the building under a room, and which friend lives on each, counted down from the room.
    /// The building has as many as the real hall, and more when the viewer has more friends than that.
    static func below(_ floor: Int, _ neighbors: [Neighbor], storeys: Int) -> (count: Int, homes: [Int: Neighbor]) {
        let homes = Dictionary(neighbors.filter { $0.floor > floor }.map { ($0.floor - floor, $0) }) { $1 }
        return (max(0, storeys - 1 - floor, homes.keys.max() ?? 0), homes)
    }

    /// The friends on floors between the viewer's own room and a room on `floor`, by floor.
    static func above(_ floor: Int, _ neighbors: [Neighbor]) -> [Int: Neighbor] {
        Dictionary(neighbors.filter { $0.floor >= 1 && $0.floor < floor }.map { ($0.floor, $0) }) { $1 }
    }
}

extension Room.Home {
    /// The room with its owner's moves made in it: each piece where it was put and facing as it was turned, a
    /// piece from the row standing where it was set down.
    func with(_ moves: [String: Room.Spot]) -> Room.Home {
        if moves.isEmpty { return self }
        var next = self
        func put(_ id: String, _ spot: Room.Spot) -> Room.Standing? { item(id)?.standing(spot) }
        next.standing = standing.map { one in moves[one.itemId].flatMap { put(one.itemId, $0) } ?? one }
        let known = Set(standing.map(\.itemId))
        for (id, spot) in moves.sorted(by: { $0.key < $1.key }) where !known.contains(id) { if let fresh = put(id, spot) { next.standing.append(fresh) } }
        return next
    }

    /// The room with what is being tried in it.
    func with(_ trial: Room.Trial) -> Room.Home {
        var next = self
        guard let spot = trial.spot else {
            guard let paint = trial.item.paint else { return self }
            if trial.item.kind == "floor" { next.floor = paint } else { next.wallpaper = paint }
            return next
        }
        guard let standing = trial.item.standing(spot) else { return self }
        if item(trial.item.id) == nil { next.items.append(trial.item) }
        next.standing.append(standing)
        return next
    }

    /// The window, as the painter reads it.
    var outlook: Room.Outlook { Room.Outlook(sky) }

    /// The room as a scene to paint. `person` is the owner's own drawing, and `icons` are the site's.
    func scene(person: Room.Cells?, icons: [String: [String]]) -> Room.Scene {
        var scene = Room.Scene(layout: layout, floor: floor, wallpaper: wallpaper, outlook: outlook, standing: standing)
        scene.art = Dictionary(items.compactMap { item in item.drawing.map { (item.id, $0) } }) { $1 }
        scene.person = person
        let wall = Room.stamps(stamps.count, loft: layout.loft)
        scene.stamps = stamps.prefix(wall.shown).map { Room.Scene.Stamp(icon: icons[$0.stamp] ?? [], color: Room.inks[$0.stamp] ?? Room.paper) }
        scene.more = wall.more
        scene.plus = icons["plus"] ?? []
        return scene
    }
}

extension Room.Still {
    /// The viewer's own room at the top of the building, over a friend's.
    func scene(person: Room.Cells?, sky: Sky) -> Room.Scene {
        var scene = Room.Scene(layout: layout, floor: floor, wallpaper: wallpaper, outlook: Room.Outlook(sky), standing: standing)
        scene.art = Dictionary(items.compactMap { item in item.drawing.map { (item.id, $0) } }) { $1 }
        scene.person = person
        scene.still = true
        return scene
    }
}

extension Room.Outlook {
    init(_ sky: Sky) {
        self.init(
            season: Room.Season(rawValue: sky.season.rawValue) ?? .summer,
            light: Room.Light(rawValue: sky.light.rawValue) ?? .day,
            weather: sky.weather.flatMap { Room.Weather(rawValue: $0.rawValue) },
            white: sky.snowy,
            moon: sky.moon != nil
        )
    }
}
