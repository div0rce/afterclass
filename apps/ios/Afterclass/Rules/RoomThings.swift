// The things in the player's own room that open the rest of Afterclass (docs/ROOM.md §13), worked out as the site
// does (apps/web/src/platform/room-places.tsx): where the laptop is when its desk is put away, where a count
// hangs, what a tap reaches, and what each of them says when it is read out. The doors themselves are
// `Doors.swift`, written from the site's. Nobody else's room has any. Only Foundation in here.
import Foundation

extension Room {
    /// The things as they are to be painted.
    struct Things: Hashable {
        /// Something on campus, on the corkboard.
        struct Flyer: Hashable {
            /// The icon, a row of marks at a time.
            let icon: [String]
            let color: UInt32
            let ink: UInt32
        }

        var flyers: [Flyer] = []
        /// The one whose row is open, or that catches the light: it has a line round it.
        var lit: Door.Place?
        /// A piece is in the owner's hand: a tap is about the piece, and the things are only things.
        var busy = false
    }

    /// What waits behind the things, all of it read from what is stored.
    struct Waiting: Hashable {
        var mail = 0
        var requests = 0

        func at(_ place: Door.Place) -> Int { place == .laptop ? mail : place == .window ? requests : 0 }
        func behind(_ door: Door) -> Int { door.id == "notifications" ? mail : door.id == "friends" ? requests : 0 }
        static func many(_ n: Int) -> String { n > 99 ? "99+" : String(n) }
    }

    /// The ones inside the room, in the order they catch the light, a second apart.
    static let things: [Door.Place] = [.you, .board, .window, .laptop]

    /// What a thing says when it is read out: its name, what is behind it, and what waits there.
    static func says(_ place: Door.Place, _ on: Set<Door.Switch>, _ waiting: Waiting) -> String {
        let n = waiting.at(place)
        let waits = n == 0 ? "" : place == .laptop ? ", \(n) unread" : ", \(n) friend \(n == 1 ? "request" : "requests")"
        return "\(Door.names[place] ?? ""): \(Door.at(place, on).map(\.label).joined(separator: ", "))\(waits)"
    }

    // MARK: Where they are

    /// Where so many stand on the floor: one alone where the owner would, more round the middle of it and apart on
    /// the screen, so nobody hides behind anybody. Fewer than `n` in a packed room.
    static func places(_ layout: Layout, _ standing: [Standing], _ n: Int) -> [Dot] {
        var free: [Dot] = []
        for y in stride(from: layout.floorRows - 1, through: 0, by: -1) {
            for x in [3.0, 4, 2, 5, 1, 6, 0, 7] where isFree(layout, standing, x, y) { free.append(Dot(x: x, y: y)) }
        }
        if n <= 1 { return Array(free.prefix(n)) }
        func far(_ at: Dot) -> Double { hypot(at.x - cols / 2, at.y - layout.floorRows / 2) }
        free = free.enumerated().sorted { a, b in (far(a.element), a.offset) < (far(b.element), b.offset) }.map(\.element)
        var out: [Dot] = []
        for apart in [3.0, 2, 1] {
            for at in free where out.count < n {
                if out.allSatisfy({ b in abs(at.x - b.x) + abs(at.y - b.y) >= apart && !(at.x - b.x == at.y - b.y && abs(at.x - b.x) < 2) }) { out.append(at) }
            }
        }
        return out
    }

    /// The tiles the owner and the laptop have. It is on the desk it came on, or on the floor while that is put away.
    static func stands(_ scene: Scene) -> (person: Dot?, laptop: Dot?) {
        guard scene.person != nil || scene.things != nil else { return (nil, nil) }
        if scene.things == nil || scene.standing.contains(where: { $0.itemId == Door.laptop }) { return (place(scene.layout, scene.standing), nil) }
        let spots = places(scene.layout, scene.standing, 2)
        return (spots.first, spots.count > 1 ? spots[1] : nil)
    }

    /// The laptop by itself, twice as fine as the room.
    static let laptop = Cells(palette: Door.screen.palette, rows: Door.screen.rows)

    /// Where that one is drawn: as wide as its tile, on the tile's front corner.
    static func laptopBox(_ tile: Dot) -> Box {
        let at = project(tile.x, tile.y), tall = Double(laptop.h) / 2
        return Box(left: at.x - halfW, top: at.y + halfH * 2 - tall, w: halfW * 2, h: tall, flat: false)
    }

    /// Where whoever lives there is drawn: row 26, their soles, on the middle of the tile.
    static func personBox(_ tile: Dot) -> Box {
        let at = project(tile.x, tile.y)
        return Box(left: at.x - 10, top: at.y + halfH + 2 - 28, w: 20, h: 28, flat: false)
    }

    /// The middle of the count a thing wears, at its corner. Nil for one that has none.
    static func count(_ place: Door.Place, _ scene: Scene) -> Dot? {
        switch place {
        case .window: return project(window.x + window.w, 0, wallH)
        case .laptop:
            if let desk = scene.standing.first(where: { $0.itemId == Door.laptop }), let art = scene.art[desk.itemId] {
                let box = box(desk, art)
                return Dot(x: box.left + box.w / 2 + 3, y: box.top + box.h * 0.12)
            }
            return stands(scene).laptop.map { project($0.x, $0.y) }
        default: return nil
        }
    }

    /// The flyers' places on the corkboard: the ones no pin has, from its top left corner, in cells.
    static func flyers(_ many: Int, pinned: [Double]) -> [(slot: Int, x: Double, y: Double)] {
        let free = (0 ..< Int(boardSlots)).filter { !pinned.contains(Double($0)) }
        return free.prefix(many).map { n in
            let along = Double(n % 3), down = Double(n / 3)
            // The middle ones hang a little lower.
            return (slot: n, x: 3 + along * 9, y: 4 + down * 13 + (along == 1 ? 1 : 0))
        }
    }

    // MARK: Under a thumb

    /// The doors on the street, and how far round each a tap reaches: from across it a door is still a full thumb.
    static func street(at point: Dot, _ lot: HallLook.Lot, depth: Double, under: Int, _ on: Set<Door.Switch>, scale: Double) -> Door? {
        street(lot, depth: depth, under: under, on, scale: scale).last { _, box in point.x >= box.left && point.x < box.left + box.w && point.y >= box.top && point.y < box.top + box.h }?.door
    }

    static func street(_ lot: HallLook.Lot, depth: Double, under: Int, _ on: Set<Door.Switch>, scale: Double) -> [(door: Door, box: Box)] {
        guard let spots = Life.street(lot, depth: Int(depth * tile), under: under) else { return [] }
        let side = max(40, 48 / max(0.1, scale))
        return [(Door.Place.stop, spots.stop), (.post, spots.post)].compactMap { place, at in
            Door.at(place, on).first.map { ($0, Box(left: at.x - side / 2, top: at.y - side * 0.8, w: side, h: side, flat: false)) }
        }
    }
}
