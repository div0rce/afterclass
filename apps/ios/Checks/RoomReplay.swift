// Every rule, place, window, view and line of the room comes out of the app as the site works it out
// (docs/IOS.md §1g). What to match is room.json, written by apps/web/src/platform/native-room.test.ts.
import Foundation

extension Room.Spot: Decodable {
    private enum Part: CodingKey { case surface, x, y, turn }
    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Part.self)
        self.init(
            surface: try box.decode(Room.Surface.self, forKey: .surface), x: try box.decode(Double.self, forKey: .x), y: try box.decode(Double.self, forKey: .y),
            turn: try box.decodeIfPresent(Int.self, forKey: .turn) ?? 0
        )
    }
}
extension Room.Dot: Decodable {
    private enum Part: CodingKey { case x, y }
    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Part.self)
        self.init(x: try box.decode(Double.self, forKey: .x), y: try box.decode(Double.self, forKey: .y))
    }
}

struct RoomTold: Decodable {
    struct Sides: Decodable { let w, h: Double }
    struct Corner: Decodable { let x, y, w, h: Double }
    struct Sizes: Decodable {
        let cols, rows, wall, tile, steps, slots: Double
        let floors: Int
        let window, board, loft: Corner
    }
    struct Furnished: Decodable {
        struct Box: Decodable {
            let id: String
            let left, top, w, h: Double
            let flat: Bool
        }
        struct Held: Decodable {
            let id: String
            let by: Room.Dot
            let x, y: Double
            let fits: Bool
        }
        let layout: Room.Layout
        let standing: [Room.Standing]
        let boxes: [Box]
        let me: Room.Dot?
        let ground, up: [String]
        /// Where one, two and four stand, and the order with the laptop on the floor.
        let places: [[Room.Dot]]
        let beside: [String]
        let item: String
        let tile: Room.Dot?
        let lands: Room.Spot?
        let want: Room.Spot
        let problem: String
        let nearest, far: Room.Spot?
        let held: Held?
        let under: [Bool]
    }
    struct Window: Decodable {
        let season: Room.Season
        let light: Room.Light
        let weather: Room.Weather?
        let white, moon: Bool
        let sum: UInt32
        let beam: String?
    }
    struct Hour: Decodable {
        let light: Room.Light
        let tint: String?
        let lamps: Double
        let beam: String
    }
    struct Panes: Decodable {
        let rows: Double
        let panes: [[[Double]]]
    }
    struct Stamps: Decodable {
        struct Wall: Decodable {
            let n: Int
            let loft: Bool
            let shown, more: Int
        }
        let ids: [String]
        let inks: [String: String]
        let walls: [Wall]
    }
    struct Camera: Decodable {
        let k, x, y: Double
        var camera: Room.Camera { Room.Camera(k: k, x: x, y: y) }
    }
    struct View: Decodable {
        struct Reach: Decodable { let up, down: Double }
        struct Whole: Decodable { let x0, y0, x1, y1: Double }
        struct Clamped: Decodable { let camera, to: Camera }
        let screen: Sides
        let layout: Room.Layout
        let reach: Reach
        let whole: Whole
        let home, away: Camera
        let clamped: [Clamped]
    }
    struct Glide: Decodable { let last: Int?, floor, by: Int }
    struct Shift: Decodable { let dx, dy: Double, floor, wall: Room.Dot }
    struct Building: Decodable {
        let floor, storeys, count: Int
        let neighbors: [Room.Neighbor]
        let below, above: [Int]
    }
    struct Across: Decodable { let width: Double, at: [Double] }
    struct History: Decodable { let id, line: String }
    struct Answered: Decodable {
        let name: String
        let answer: Room.Answer
        let line: String
        let first: Bool
        let tray: [String]
        let grow: String?
        let stamp: String
    }
    struct Changes: Decodable {
        struct Put: Decodable, Equatable { let id: String, spot: Room.Spot }
        struct Moves: Decodable { let by: [Put], standing: [Room.Standing] }
        struct Trial: Decodable {
            struct Line: Decodable { let tickets: Int, sure, not: String }
            let id: String
            let spot: Room.Spot?
            let standing: [Room.Standing]
            let floor: Room.Pattern?
            let states: [String?]
            let lines: [Line]
        }
        struct Arrival: Decodable {
            let id: String
            let pick, open, note, trying: String?
            let spot: Room.Spot?
            let buying: Bool
        }
        struct Queue: Decodable { let made, sent: [Put] }
        let view: Room.Home
        let sale: [Room.Item]
        let moves: Moves
        let trials: [Trial]
        let arrivals: [Arrival]
        let crowded: String
        let queue: Queue
    }

    let sizes: Sizes
    let pieces: [Room.Item]
    let rooms: [Furnished]
    let cork: UInt32
    let windows: [Window]
    let hours: [Hour]
    let panes: [Panes]
    let stamps: Stamps
    let views: [View]
    let glides: [Glide]
    let shifts: [Shift]
    let building: [Building]
    let across: [Across]
    let histories: [History]
    let week: [String]
    let answers: [Answered]
    let changes: Changes
    struct Thing: Decodable {
        struct Waits: Decodable { let mail, requests: Int }
        let on: [String]
        let waiting: Waits
        let says: [String: String]
    }
    let things: [Thing]

    /// The pieces are written once: every room that holds them all says so, and gets them back here.
    static func read(_ path: String) -> (told: RoomTold, raw: [String: Any]) {
        do {
            var text = try String(contentsOf: URL(fileURLWithPath: path), encoding: .utf8)
            let raw = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] ?? [:]
            let pieces = String(decoding: try JSONSerialization.data(withJSONObject: raw["pieces"] ?? []), as: UTF8.self)
            text = text.replacingOccurrences(of: "\"items\":\"pieces\"", with: "\"items\":\(pieces)")
            return (try JSONDecoder().decode(RoomTold.self, from: Data(text.utf8)), raw)
        } catch {
            print("FAIL  \(path) can't be read: \(error)")
            exit(1)
        }
    }
}

/// FNV-1a over a drawing's size and colors, as native-room.test.ts works it out.
private func sum(_ cells: Room.Cells) -> UInt32 {
    var h: UInt32 = 0x811C9DC5
    func take(_ byte: UInt32) { h = (h ^ byte) &* 0x01000193 }
    take(UInt32(cells.w))
    take(UInt32(cells.h))
    for mark in cells.at {
        let n = mark == Room.Cells.clear ? 0 : cells.palette[Int(mark)]
        for byte in [mark == Room.Cells.clear ? 0 : 1, n >> 16 & 0xFF, n >> 8 & 0xFF, n & 0xFF] { take(byte) }
    }
    return h
}

private func hex(_ text: String) -> UInt32? { UInt32(text.dropFirst(), radix: 16) }
/// "rgb(255 246 200 / 0.3)"
private func ink(_ text: String) -> Room.Ink? {
    let parts = text.split { !"0123456789.".contains($0) }.compactMap { Double($0) }
    guard parts.count == 4 else { return nil }
    return Room.Ink(UInt32(parts[0]) << 16 | UInt32(parts[1]) << 8 | UInt32(parts[2]), parts[3])
}
private func names(_ floor: [Room.Part], _ flat: Set<String>) -> [String] {
    floor.compactMap { part in
        switch part {
        case .piece(let id): flat.contains(id) ? nil : id
        case .post(let n): "post\(n)"
        case .loft: "loft"
        case .person: "me"
        case .laptop: "laptop"
        }
    }
}
private func near(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 1e-6 }
private func near(_ a: Room.Camera, _ b: Room.Camera) -> Bool { near(a.k, b.k) && near(a.x, b.x) && near(a.y, b.y) }

@MainActor
func roomChecks() async {
    let (told, raw) = RoomTold.read("apps/ios/Checks/room.json")
    replay(told)
    handling(told)
    await evening(raw)
}

private func replay(_ told: RoomTold) {
    let sizes = told.sizes
    func same(_ area: Room.Area, _ corner: RoomTold.Corner) -> Bool { area == Room.Area(x: corner.x, y: corner.y, w: corner.w, h: corner.h) }
    check("the room has the site's measures", sizes.cols == Room.cols && sizes.wall == Room.wallRows && sizes.tile == Room.tile && sizes.steps == Room.steps && sizes.slots == Room.boardSlots && sizes.floors == Room.floors
        && sizes.rows == Room.Layout().floorRows && same(Room.window, sizes.window) && same(Room.board, sizes.board) && same(Room.loft, sizes.loft))

    let pieces = Dictionary(uniqueKeysWithValues: told.pieces.map { ($0.id, $0) })
    func all(_ what: String, _ ok: (RoomTold.Furnished) -> Bool) {
        let off = told.rooms.filter { !ok($0) }
        check("in \(told.rooms.count) furnished rooms \(what)", told.rooms.count >= 100 && off.isEmpty)
        for room in off.prefix(3) { print("      \(room.item) at \(room.want) with \(room.standing.map { "\($0.itemId) \($0.surface) \($0.x),\($0.y) \($0.turn)" })") }
    }
    all("every piece is drawn where the site draws it") { room in
        room.boxes.allSatisfy { box in
            guard let standing = room.standing.first(where: { $0.itemId == box.id }), let drawing = pieces[box.id]?.drawing else { return false }
            return Room.box(standing, drawing) == Room.Box(left: box.left, top: box.top, w: box.w, h: box.h, flat: box.flat)
        }
    }
    all("the person stands on the same tile, and everything is in front of the same things") { room in
        let flat = Set(room.boxes.filter(\.flat).map(\.id))
        let order = Room.order(room.layout, room.standing, flat: flat, person: room.me)
        let ground = names(order.floor, flat)
        return Room.place(room.layout, room.standing) == room.me && ground == room.ground && order.loft.filter { !flat.contains($0) } == room.up
    }
    all("the laptop on the floor is beside its owner, and roommates stand apart") { room in
        let flat = Set(room.boxes.filter(\.flat).map(\.id)), two = room.places[1]
        let order = Room.order(room.layout, room.standing, flat: flat, person: two.first, laptop: two.count > 1 ? two[1] : nil)
        return [1, 2, 4].map { Room.places(room.layout, room.standing, $0) } == room.places && names(order.floor, flat) == room.beside
    }
    all("a piece may stand where it may on the site, and nowhere else") { room in
        guard let piece = pieces[room.item]?.piece(room.want.turn) else { return room.problem == "cannot turn" }
        let others = room.standing.filter { $0.itemId != room.item }
        return (Room.problem(room.layout, others, piece, room.want)?.rawValue ?? "none") == room.problem
            && Room.nearestFit(room.layout, others, piece, room.want) == room.nearest && Room.nearestFit(room.layout, others, piece, room.want, reach: 8) == room.far
    }
    all("a piece from the row lands on the same spot") { room in Room.landing(room.layout, room.standing, pieces[room.item]!, by: room.tile) == room.lands }
    all("a piece under a thumb is on the same step") { room in
        guard let held = room.held, let piece = room.standing.first(where: { $0.itemId == held.id }) else { return room.held == nil }
        let at = Room.slide(room.layout, room.standing, piece, by: held.by)
        return at.at == Room.Dot(x: held.x, y: held.y) && at.fits == held.fits
    }
    all("the loft is looked through for the same things") { room in
        Room.looksUnder(room.layout, room.standing, picked: room.held?.id, target: nil) == room.under[0] && Room.looksUnder(room.layout, room.standing, picked: nil, target: room.tile) == room.under[1]
    }

    let unlike = told.things.filter { thing in
        let on = Set([thing.on.contains("whatsOn") ? Door.Switch.whatsOn : nil, thing.on.contains("home") ? .home : nil].compactMap { $0 })
        let waiting = Room.Waiting(mail: thing.waiting.mail, requests: thing.waiting.requests)
        return Door.Place.allCases.contains { Room.says($0, on, waiting) != thing.says[$0.rawValue] }
    }
    check("the things in the room say what the site's say", told.things.count == 12 && unlike.isEmpty)
    for thing in unlike.prefix(3) { print("      \(thing)") }

    let windows = told.windows.filter { one in
        let look = Room.Outlook(season: one.season, light: one.light, weather: one.weather, white: one.white, moon: one.moon)
        return sum(Room.windowArt(look)) != one.sum || Room.beam(look) != one.beam.flatMap(ink)
    }
    check("all \(told.windows.count) windows are the site's, and so is the light through them", told.windows.count > 300 && windows.isEmpty)
    for one in windows.prefix(5) { print("      \(one)") }
    check("so is the corkboard", sum(Room.corkArt) == told.cork)
    check("every hour colors a room as on the site", told.hours.count == 4 && told.hours.allSatisfy { hour in
        let own = Room.hour(hour.light)
        return own.tint == hour.tint.flatMap(hex) && own.lamps == hour.lamps && own.beam == ink(hour.beam)
    })
    check("the window's four panes lie on the floor where the site lays them", told.panes.allSatisfy { shot in
        let own = Room.panes(shot.rows)
        return own.count == shot.panes.count && zip(own, shot.panes).allSatisfy { $0.count == $1.count && zip($0, $1).allSatisfy { near($0.x, $1[0]) && near($0.y, $1[1]) } }
    })
    check("the stamps are the site's, in its inks, and the wall holds as many", told.stamps.ids == Room.marks && told.stamps.inks.mapValues { hex($0) } == Room.inks.mapValues { $0 }
        && told.stamps.walls.allSatisfy { Room.stamps($0.n, loft: $0.loft) == ($0.shown, $0.more) })

    check("the view opens, steps back and stops where the site's does", told.views.count == 16 && told.views.allSatisfy { view in
        let screen = Room.Size(w: view.screen.w, h: view.screen.h)
        var board = Room.Board(screen: screen, layout: view.layout, floor: 0, under: 0, bounds: (0, 0, 0, 0), horizon: 96)
        (board.up, board.down) = (view.reach.up, view.reach.down)
        board.whole = Room.Board.Part(x0: view.whole.x0, y0: view.whole.y0, x1: view.whole.x1, y1: view.whole.y1)
        return near(board.home, view.home.camera) && near(board.away, view.away.camera) && view.clamped.allSatisfy { near(board.clamped($0.camera.camera), $0.to.camera) }
    })
    check("a visit comes in from the same side", told.glides.allSatisfy { Room.glide(to: $0.floor, from: $0.last) == $0.by })
    check("a slide across the screen is as far across the floor", told.shifts.allSatisfy { shift in
        let floor = Room.shift(.floor, shift.dx, shift.dy), wall = Room.shift(.wall, shift.dx, shift.dy)
        return near(floor.x, shift.floor.x) && near(floor.y, shift.floor.y) && near(wall.x, shift.wall.x) && near(wall.y, shift.wall.y)
    })
    check("friends live on the same storeys, under the room and over it", told.building.allSatisfy { one in
        let below = Room.below(one.floor, one.neighbors, storeys: one.storeys)
        return below.count == one.count && below.homes.keys.sorted() == one.below.sorted() && Room.above(one.floor, one.neighbors).keys.sorted() == one.above.sorted()
    })
    check("the windows of a wall that is seen through are the site's", told.across.allSatisfy { Room.windowsAcross($0.width) == $0.at })

    check("where a piece came from reads as on the site", told.histories.allSatisfy { Room.history(pieces[$0.id]!) == $0.line })
    check("so does the room of the week", [Room.line(weekly: true), Room.line(weekly: false)] == told.week)
    for one in told.answers {
        guard case .open(let home) = one.answer else { check("\(one.name) opens", false); continue }
        let stamp = switch home.mark { case .unasked: "unasked"; case .none: "none"; case .left(let mark): mark }
        check("\(one.name) says and holds what the site's does", Room.line(home, firstVisit: one.first) == one.line && (home.mine ? Room.tray(home).map(\.id) : one.tray) == one.tray && home.own.map(Room.line(growing:)) == one.grow && stamp == one.stamp)
    }

    let changes = told.changes, view = changes.view
    let moved = view.with(Dictionary(uniqueKeysWithValues: changes.moves.by.map { ($0.id, $0.spot) }))
    // The site keeps what was set down in the order it was; the app by name. What stands where is what counts.
    check("moves show in the room before they are answered", Set(moved.standing) == Set(changes.moves.standing) && moved.standing.count == changes.moves.standing.count)
    let sale = Dictionary(uniqueKeysWithValues: changes.sale.map { ($0.id, $0) })
    check("something from the shop is tried in the room as on the site", changes.trials.count == changes.sale.count && changes.trials.allSatisfy { one in
        guard let item = sale[one.id] else { return false }
        let trial = Room.Trial(item: item, spot: one.spot, key: "k"), made = view.with(trial)
        var theirs = view, asked = trial
        theirs.items.append(item)
        asked.buying = true
        return made.standing == one.standing && made.floor == one.floor && (one.spot == nil || Room.landing(view.layout, view.standing, item, by: nil) == one.spot)
            && [Room.state(view, trial), Room.state(theirs, trial), Room.state(theirs, asked)].map { $0?.rawValue } == one.states
            && one.lines.allSatisfy { Room.line(item, tickets: $0.tickets, sure: true) == $0.sure && Room.line(item, tickets: $0.tickets, sure: false) == $0.not }
    })
    check("what the shop was asked to show is in hand", changes.arrivals.count == 17 && changes.arrivals.allSatisfy { one in
        let at = Room.arriving(view, changes.sale, one.id, key: "k")
        return at.pick == one.pick && at.open?.rawValue == one.open && at.note == one.note && at.trial?.item.id == one.trying && at.trial?.spot == one.spot && (at.trial?.buying ?? false) == one.buying
    })
    check("a full room says so in the site's words", Room.full == changes.crowded)
    let sent = changes.queue.made.reduce(into: [Room.Move]()) { $0 = Room.lineUp($0, Room.Move(id: $1.id, spot: $1.spot)) }
    check("a slide still being adjusted is one request, and the rest keep their order", sent.map { RoomTold.Changes.Put(id: $0.id, spot: $0.spot) } == changes.queue.sent)
}
