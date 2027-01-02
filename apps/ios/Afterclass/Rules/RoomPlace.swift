// Where everything in a room is on the screen (docs/ROOM.md §2), as the site works it out
// (apps/web/src/platform/room-scene.tsx, room-outside.tsx): the room is seen from its front corner, the
// floor a diamond of tiles. Everything here is in art cells from the room's back corner, x to the right
// and y down. Only Foundation, so the checks can hold it to the site's own answers.
import Foundation

extension Room {
    /// A tile on screen: a diamond 32 cells wide and 16 high.
    static let halfW = 16.0
    static let halfH = 8.0
    /// How high the walls stand and the loft's deck sits, and how thick the floor is.
    static let wallH = wallRows * tile
    static let deckZ = 32.0
    static let slab = 6.0
    static let pad = 12.0
    /// A floor of the building is one room high.
    static let storey = wallH

    struct Dot: Hashable {
        var x: Double
        var y: Double

        static func + (a: Dot, b: Dot) -> Dot { Dot(x: a.x + b.x, y: a.y + b.y) }
    }

    /// Where a point of the room lands: tiles along each wall, and cells up.
    static func project(_ x: Double, _ y: Double, _ z: Double = 0) -> Dot { Dot(x: (x - y) * halfW, y: (x + y) * halfH - z) }

    /// The drawing's size, and where the back corner sits in it.
    struct World: Hashable {
        let w: Double
        let h: Double
        let ox: Double
        let oy: Double
        let depth: Double

        init(_ layout: Layout) {
            depth = layout.floorRows
            let above = Room.wallH + (layout.loft ? 24 : 0)
            w = (Room.cols + depth) * Room.halfW + Room.pad * 2
            h = above + (Room.cols + depth) * Room.halfH + Room.slab + Room.pad * 2
            ox = depth * Room.halfW + Room.pad
            oy = above + Room.pad
        }
    }

    /// The box of a piece's drawing where it stands. `flat` lies under everything else on its surface (a rug).
    struct Box: Hashable {
        let left: Double
        let top: Double
        let w: Double
        let h: Double
        let flat: Bool
    }

    static func box(_ standing: Standing, _ drawing: Drawing) -> Box {
        let rows = drawing.size(standing.turn).h
        let across = standing.w + standing.h
        let tall = rows - across * halfH
        let up = standing.surface == .loft
        let at = project(standing.x + (up ? loft.x : 0), standing.y + (up ? loft.y : 0), up ? deckZ : 0)
        return Box(left: at.x - standing.h * halfW, top: at.y - tall, w: across * halfW, h: rows, flat: tall <= 3)
    }

    // MARK: What is in front of what

    /// The floor something stands on, from its back corner to its front one, in tiles.
    struct Plot {
        let id: String
        let x0, y0, x1, y1: Double

        init(_ id: String, _ x: Double, _ y: Double, _ w: Double, _ h: Double) {
            (self.id, x0, y0, x1, y1) = (id, x, y, x + w, y + h)
        }

        /// Whether this is drawn before `b`: it ends where `b` begins along one side of the room and is not past it along the other.
        func isBehind(_ b: Plot) -> Bool { (x1 <= b.x0 && b.y1 > y0) || (y1 <= b.y0 && b.x1 > x0) }
    }

    /// The order to draw what stands on one surface, back to front. No one number sorts it: a long bed along
    /// the back wall is behind the chair in front of it, whatever their far corners add up to. `before` names
    /// orders the floor does not show, and where it speaks of two things it is the order.
    static func backToFront(_ plots: [Plot], before: (Plot, Plot) -> Bool = { _, _ in false }) -> [String] {
        var left = plots.sorted { a, b in
            if a.x1 + a.y1 != b.x1 + b.y1 { return a.x1 + a.y1 < b.x1 + b.y1 }
            if a.x0 + a.y0 != b.x0 + b.y0 { return a.x0 + a.y0 < b.x0 + b.y0 }
            return Array(a.id.utf16).lexicographicallyPrecedes(Array(b.id.utf16))
        }
        func first(_ a: Plot, _ b: Plot) -> Bool { before(a, b) || (!before(b, a) && a.isBehind(b)) }
        var out: [String] = []
        while !left.isEmpty {
            // A ring of pieces each behind the next cannot stand on one floor; if one ever comes, it is cut at the back.
            let free = left.indices.first { i in !left.indices.contains { $0 != i && first(left[$0], left[i]) } }
            out.append(left.remove(at: free ?? 0).id)
        }
        return out
    }

    /// Everything that is drawn in a room, in the order it is drawn.
    enum Part: Hashable {
        case piece(String)
        case post(Int)
        /// The deck and all that stands on it, seen through as one.
        case loft
        case person
        /// The laptop, on the floor while its desk is put away.
        case laptop
    }

    /// Where the loft's three posts stand: by the long wall, by the short wall, and the front one.
    static let posts = [Dot(x: loft.x + loft.w, y: loft.y), Dot(x: loft.x, y: loft.y + loft.h), Dot(x: loft.x + loft.w, y: loft.y + loft.h)]

    /// What stands on the floor from the back to the front, and what stands on the deck. The flat pieces come
    /// first in both. `person` is the tile someone stands on.
    static func order(_ layout: Layout, _ standing: [Standing], flat: Set<String>, person: Dot?, laptop: Dot? = nil) -> (floor: [Part], loft: [String]) {
        let deck = Plot(" loft", loft.x, loft.y, loft.w, loft.h)
        func under(_ a: Plot) -> Bool { a.x0 < deck.x1 && deck.x0 < a.x1 && a.y0 < deck.y1 && deck.y0 < a.y1 }
        func plots(_ surface: Surface) -> [Plot] {
            standing.filter { $0.surface == surface && !flat.contains($0.itemId) }.map { Plot($0.itemId, $0.x, $0.y, $0.w, $0.h) }
        }
        var ground = plots(.floor)
        if let person { ground.append(Plot(" more0", person.x, person.y, 1, 1)) }
        if let laptop { ground.append(Plot(" more1", laptop.x, laptop.y, 1, 1)) }
        if layout.loft {
            ground.append(deck)
            for (i, post) in posts.enumerated() { ground.append(Plot(" post\(i)", post.x, post.y, 0, 0)) }
        }
        // The deck rests on its posts and is over all that stands under it, however far that reaches out.
        let sorted = backToFront(ground) { a, b in b.id == " loft" && (a.id.hasPrefix(" post") || under(a)) }
        let lying = { (surface: Surface) in standing.filter { $0.surface == surface && flat.contains($0.itemId) }.map(\.itemId) }
        let floor: [Part] = lying(.floor).map(Part.piece) + sorted.map { id in
            switch id {
            case " loft": .loft
            case " more0": .person
            case " more1": .laptop
            case " post0": .post(0)
            case " post1": .post(1)
            case " post2": .post(2)
            default: .piece(id)
            }
        }
        return (floor, lying(.loft) + backToFront(plots(.loft)))
    }

    /// The tile the owner's character stands on: a free one at the front, nearest the middle. Nil in a packed room.
    static func place(_ layout: Layout, _ standing: [Standing]) -> Dot? {
        for y in stride(from: layout.floorRows - 1, through: 0, by: -1) {
            for x in [3.0, 4, 2, 5, 1, 6, 0, 7] where isFree(layout, standing, x, y) { return Dot(x: x, y: y) }
        }
        return nil
    }

    /// Whether a tile of the floor has nothing on any part of it.
    static func isFree(_ layout: Layout, _ standing: [Standing], _ x: Double, _ y: Double) -> Bool {
        problem(layout, standing, Piece(kind: "furniture", w: 1, h: 1), Spot(surface: .floor, x: x, y: y)) == nil
    }

    /// Whether the loft has to be looked through for what the owner is doing to show: a piece or a tile under
    /// its deck is the one in hand.
    static func looksUnder(_ layout: Layout, _ standing: [Standing], picked: String?, target: Dot?) -> Bool {
        if let picked, let piece = standing.first(where: { $0.itemId == picked }), underLoft(layout, piece.surface, piece.area) { return true }
        return target.map { underLoft(layout, .floor, Area(x: $0.x, y: $0.y, w: 1, h: 1)) } ?? false
    }

    // MARK: Under a thumb

    /// How far across the floor, or along and down the long wall, a slide across the screen is, in tiles.
    static func shift(_ surface: Surface, _ dx: Double, _ dy: Double) -> Dot {
        surface == .wall ? Dot(x: dx / tile, y: (dy - dx / 2) / tile) : Dot(x: (dx / halfW + dy / halfH) / 2, y: (dy / halfH - dx / halfW) / 2)
    }

    /// The tile of the floor under a point, or nil off the floor.
    static func tile(at point: Dot, _ layout: Layout) -> Dot? {
        let on = shift(.floor, point.x, point.y)
        guard on.x >= 0, on.y >= 0, on.x < cols, on.y < layout.floorRows else { return nil }
        return Dot(x: on.x.rounded(.down), y: on.y.rounded(.down))
    }

    /// Where a piece slid `by` so many tiles is shown: on the nearest step, kept on its surface, and whether it can stand there.
    static func slide(_ layout: Layout, _ standing: [Standing], _ piece: Standing, by: Dot) -> (at: Dot, fits: Bool) {
        let size = grid(piece.surface, layout)
        let x = min(max(0, size.w - piece.w), max(0, snap(piece.x + by.x)))
        let y = min(max(0, size.h - piece.h), max(0, snap(piece.y + by.y)))
        let others = standing.filter { $0.itemId != piece.itemId }
        return (Dot(x: x, y: y), problem(layout, others, slides(piece), Spot(surface: piece.surface, x: x, y: y)) == nil)
    }

    /// The kind of piece that is slid on a surface: a wall piece hangs, furniture stands.
    static func slides(_ piece: Standing) -> Piece { Piece(kind: piece.surface == .wall ? "wall" : "furniture", w: piece.w, h: piece.h) }

    // MARK: The short wall

    /// How many stamps the short wall shows, two rows of four or the one that shows over a loft, and how many
    /// more there are. When there are more than places, the last place counts the rest.
    static func stamps(_ count: Int, loft: Bool) -> (shown: Int, more: Int) {
        let places = loft ? 4 : 8
        return count <= places ? (count, 0) : (places - 1, count - (places - 1))
    }

    /// The box of the nth stamp on the short wall, in cells of the wall seen from its own back.
    static func stampBox(_ n: Int, _ layout: Layout) -> Area {
        Area(x: layout.floorRows * tile - 22 - Double(n % 4) * 17, y: 1 + Double(n / 4) * 17, w: 14, h: 14)
    }

    // MARK: The view

    /// The view a room opens with: all of it on a wide screen, a little larger than the screen is wide on a
    /// phone held upright. Points to a cell.
    static func fit(_ screen: Size, _ world: World) -> Double {
        let contain = min(screen.w / world.w, screen.h * 0.72 / world.h)
        // Upright, the empty edge round the room may hang off the sides; the room itself may not.
        return screen.h > screen.w ? min(contain * 1.12, screen.h * 0.6 / world.h, screen.w / (world.w - pad * 2 + 4)) : contain
    }

    /// How far from its resting place a room's view starts, in floors, when it is come to from another floor of
    /// the same building: from that side, so the building is felt to stand still. Up is positive.
    static func glide(to floor: Int, from last: Int?) -> Int { max(-2, min(2, floor - (last ?? (floor > 0 ? 0 : floor)))) }
}
