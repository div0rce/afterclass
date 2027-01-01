// The parts of the building that are the viewer's own to see (docs/ROOM.md §2a), painted as the site draws
// them (apps/web/src/platform/room-outside.tsx): a friend's floor under the room, every window of it warm
// when they played today and the friend at one of them; and, over a friend's room, the floors between seen
// through. The hall, its block and the sky behind are `World.swift`'s. Only Foundation in here.
import Foundation

extension Room {
    /// A friend's head at a window, on the room's own pixels: 18 cells wide and 17 high.
    static func head(_ person: Picture) -> Cells {
        let (w, h) = (18, 17)
        let cells = (0 ..< h).flatMap { y in (0 ..< w).map { x -> UInt32? in x + 1 < person.w && y + 1 < person.h ? person.cells[(y + 1) * person.w + x + 1] : nil } }
        return Cells(Picture(w: w, h: h, cells: cells))
    }

    private static let dusk: UInt32 = 0x2A3070
    private static let warm: UInt32 = 0xFFC857

    /// One friend's floor, `down` storeys under a room with `under` storeys below it: its windows on both walls,
    /// where the hall has them.
    static func floor(_ look: HallLook, depth: Double, under: Int, down: Int, lit: Bool, head: Cells?, scale: Int = 2) -> Sheet {
        let long = cols * tile, short = depth * tile, top = Double(down - 1) * storey
        let left = project(0, depth), right = project(cols, 0)
        var sheet = Sheet(from: Dot(x: left.x, y: min(left.y, right.y) + top), w: long + short, h: project(cols, depth).y - min(left.y, right.y) + storey, scale: scale)
        for (face, plane, width) in [(0, Plane.long(Dot(x: left.x, y: left.y + top)), long), (1, Plane.short(Dot(x: right.x, y: right.y + top)), short)] {
            let windows = Hallway.home(look, storey: under - down, floors: under + 1, face: face, width: Int(width))
            let (w, h, y) = (Double(windows.w), Double(windows.h), Double(windows.top)), frame = windows.frame.hex
            for (i, at) in windows.at.enumerated() {
                let x = width - Double(at) - w
                if lit { for (out, much) in [(5.0, 0.14), (3.0, 0.2)] { sheet.lay(plane, x: x - out, y: y - out, w: w + out * 2, h: h + out * 2) { _, _ in Ink(warm, much) } } }
                sheet.lay(plane, x: x - 1, y: y - 1, w: w + 2, h: h + 2) { u, v in
                    let (i, j) = (u - x, v - y)
                    if i < 0 || j < 0 || i >= w || j >= h { return Ink(night) }
                    if i < 2 || j < 2 || i >= w - 2 || j >= h - 2 { return Ink(frame) }
                    if !lit { return Ink(dusk) }
                    return Ink(j >= h - 5 ? 0xC9892A : j < h * 0.36 ? 0xFFE9A8 : j < h * 0.66 ? 0xFFDA80 : warm)
                }
                if face == 0, i == (windows.at.count - 1) / 2, let head {
                    let seat = lit ? head : head.dimmed(0.5)
                    sheet.lay(seat, on: plane, x: x + ((w - 18) / 2).rounded(.down), y: y + h - 5 - 17)
                }
            }
        }
        return sheet
    }

    /// Where the windows of a wall that is seen through sit along it.
    static func windowsAcross(_ width: Double) -> [Double] {
        let across = max(1, ((width - 8) / 40).rounded(.down)), pad = ((width - (across - 1) * 40 - 20) / 2 + 0.5).rounded(.down)
        return (0 ..< Int(across)).map { pad + Double($0) * 40 }
    }

    /// Everything of the building over a room on `floor`, seen through: what stands behind the viewer's own room
    /// at the top, and the walls of the floors between, which stand in front of it. `homes` is who lives on
    /// them, by floor.
    static func glass(depth: Double, floor: Int, homes: [Int: (lit: Bool, head: Cells?)], scale: Int = 2) -> (behind: Sheet, front: Sheet?) {
        let long = cols * tile, short = depth * tile, top = Double(floor + 1) * storey, up = Double(floor) * storey, line = Ink(paper, 0.42)
        let roof = project(-cols, -depth, top)
        let left = min(project(-cols, depth, top).x, project(0, depth).x), right = project(cols, -depth, top).x
        var behind = Sheet(from: Dot(x: left, y: roof.y), w: right - left, h: project(cols, depth, 0).y - roof.y, scale: scale)

        func wall(_ plane: Plane, _ width: Double, _ storeys: Int, first: Int, lead: Bool, clear: Bool, on sheet: inout Sheet) {
            let tall = Double(storeys) * storey
            if !clear { sheet.lay(plane, w: width, h: tall) { _, _ in Ink(0x788CFF, 0.07) } }
            sheet.lay(plane, w: width, h: tall) { u, v in u < 1 || u >= width - 1 || v >= tall - 1 || v.truncatingRemainder(dividingBy: storey) < 1 ? line : .none }
            let across = windowsAcross(width)
            for s in 0 ..< storeys {
                let who = first > 0 ? homes[first + s] : nil, y = Double(s) * storey + 14
                for (i, x) in across.enumerated() {
                    let edge = who?.lit == true ? Ink(warm, 0.6) : line, fill = who == nil ? Ink.none : who?.lit == true ? Ink(warm, 0.14) : Ink(dusk, 0.22)
                    sheet.lay(plane, x: x - 1, y: y - 1, w: 22, h: 26) { u, v in u < x || v < y || u >= x + 20 || v >= y + 24 ? edge : fill }
                    if lead, i == (across.count - 1) / 2, let who, let head = who.head { sheet.lay(who.lit ? head : head.dimmed(0.5), on: plane, x: x + 1, y: y + 4, opacity: 0.6) }
                }
            }
        }
        // The roof, open over the corner that is cut away.
        behind.lay(.floor(roof), w: long * 2, h: short * 2) { u, v in
            if u >= long, v >= short { return .none }
            return u < 1 || v < 1 || (u >= long * 2 - 1 && v < short) || (v >= short * 2 - 1 && u < long) ? line : Ink(0x788CFF, 0.05)
        }
        wall(.long(project(-cols, depth, top)), long, floor, first: 0, lead: false, clear: false, on: &behind)
        wall(.short(project(cols, -depth, top)), short, floor, first: 0, lead: false, clear: false, on: &behind)
        guard floor > 1 else { return (behind, nil) }
        let near = project(0, depth, up), far = project(cols, 0, up)
        var front = Sheet(from: Dot(x: near.x, y: min(near.y, far.y)), w: long + short, h: project(cols, depth, 0).y - min(near.y, far.y), scale: scale)
        wall(.long(near), long, floor - 1, first: 1, lead: true, clear: true, on: &front)
        wall(.short(far), short, floor - 1, first: 1, lead: false, clear: true, on: &front)
        return (behind, front)
    }
}

extension Room {
    /// What stands round a room in the viewer's own building, as values: the same building is painted once.
    struct Around: Equatable {
        struct Friend: Equatable {
            let lit: Bool
            let look: String?
        }

        let hall: HallLook
        let depth: Double
        /// The floor the room is on, 0 at the top, and the storeys under it.
        let floor: Int
        let under: Int
        /// Friends by how many storeys down they live, and the ones over a friend's room by floor.
        let below: [Int: Friend]
        let above: [Int: Friend]
        /// The viewer's own room at the top, over a friend's.
        let ghost: Scene?

        init(_ home: Home, plain: HallLook, person: (String?) -> Cells?) {
            func friends(_ of: [Int: Neighbor]) -> [Int: Friend] { of.mapValues { Friend(lit: $0.lit, look: $0.card.look) } }
            hall = home.hall?.look ?? plain
            depth = home.layout.floorRows
            floor = home.storey
            let below = Room.below(floor, home.neighbors, storeys: hall.floors)
            under = below.count
            self.below = friends(below.homes)
            above = friends(Room.above(floor, home.neighbors))
            ghost = home.building.map { building in
                building.home?.scene(person: person(building.me.look), sky: home.sky) ?? Self.bare(building.me.look, home.sky, person)
            }
        }

        /// A viewer who has never been in their own room still has one up there.
        private static func bare(_ look: String?, _ sky: Sky, _ person: (String?) -> Cells?) -> Scene {
            var scene = Scene(outlook: Outlook(sky))
            scene.person = person(look)
            scene.still = true
            return scene
        }
    }

    /// Everything a picture of the board is made of.
    struct Shot: Equatable {
        /// Whose room, and which term's.
        let room: String
        let scene: Scene
        let around: Around
        let sky: Sky

        init(_ home: Home, _ scene: Scene, _ around: Around) {
            room = home.mine && home.keptOn == nil ? "" : "\(home.owner.handle) \(home.keptOn ?? "")"
            (self.scene, self.around, sky) = (scene, around, home.sky)
        }

        /// The same room on the same floor of the same building. Only the sun or the moon has gone on a little, and
        /// neither is in what is painted.
        func painted(as other: Shot) -> Bool { room == other.room && scene == other.scene && around == other.around }
    }

    /// The building round a room, painted. Where each sheet goes is in cells from the room's back corner.
    struct Surround {
        /// Friends' floors under the room, the nearest last: a warm window's light reaches a little over the edge of its storey.
        let floors: [Sheet]
        /// Over a friend's room: what stands behind the viewer's own, that room, and the walls in front of it.
        let above: [Sheet]
    }

    static func paint(_ around: Around, head: (String?) -> Cells?) -> Surround {
        let floors = around.below.sorted { $0.key > $1.key }.map { down, friend in
            floor(around.hall, depth: around.depth, under: around.under, down: down, lit: friend.lit, head: head(friend.look))
        }
        guard around.floor > 0, let ghost = around.ghost else { return Surround(floors: floors, above: []) }
        let glass = glass(depth: around.depth, floor: around.floor, homes: around.above.mapValues { ($0.lit, head($0.look)) })
        // Their own room is as many storeys up as the friend's is down.
        var own = paint(ghost, scale: 3).sheet
        own.lift(Double(around.floor) * storey)
        return Surround(floors: floors, above: [glass.behind, own] + (glass.front.map { [$0] } ?? []))
    }
}

/// The hall and its block (`World.swift`): inside `Room` that name is the room's own.
typealias Hallway = World

private extension Rgb {
    var hex: UInt32 { UInt32(r) << 16 | UInt32(g) << 8 | UInt32(b) }
}

private extension Room.Cells {
    /// The same in poorer light.
    func dimmed(_ by: Double) -> Room.Cells {
        func dim(_ color: UInt32) -> UInt32 { [16, 8, 0].reduce(0) { $0 | UInt32((Double(color >> $1 & 0xFF) * by).rounded()) << $1 } }
        return Room.Cells(w: w, h: h, palette: palette.map(dim), at: at)
    }
}

private extension Room.Sheet {
    mutating func lift(_ cells: Double) { from.y -= cells }

    /// A drawing in the plane of a wall, a cell of it to a cell of the room.
    mutating func lay(_ cells: Room.Cells, on plane: Room.Plane, x: Double, y: Double, opacity: Double = 1) {
        let inks = cells.palette.map { Room.Ink($0, opacity) }
        lay(plane, x: x, y: y, w: Double(cells.w), h: Double(cells.h)) { u, v in
            let mark = cells.at[min(cells.h - 1, Int(v - y)) * cells.w + min(cells.w - 1, Int(u - x))]
            return mark == Room.Cells.clear ? .none : inks[Int(mark)]
        }
    }
}
