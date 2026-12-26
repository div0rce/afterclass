// The room's rules (docs/ROOM.md §2 to §3), the same ones the server checks and the site draws by
// (packages/core/src/room): the grid, where a piece may stand, how it turns, and what a drawing holds. Only
// Foundation in here: apps/ios/Checks holds every rule to the site's own answers, without a phone.
import Foundation

enum Room {
    /// Art cells to a tile.
    static let tile = 16.0
    static let cols = 8.0
    static let wallRows = 3.0
    static let boardSlots = 6.0
    /// Steps to a tile: a piece stands, or hangs, on quarters of one.
    static let steps = 4.0
    static let step = 1 / steps
    /// The floors of a player's building that hold a friend's room.
    static let floors = 24

    enum Surface: String, Codable { case floor, wall, loft, board }

    /// Which expansions a room has.
    struct Layout: Decodable, Hashable {
        var loft = false
        var nook = false

        var floorRows: Double { nook ? 7 : 5 }
    }

    struct Size: Hashable {
        var w: Double
        var h: Double
    }

    /// A rectangle on a surface, in tiles.
    struct Area: Hashable {
        var x: Double
        var y: Double
        var w: Double
        var h: Double

        func meets(_ other: Area) -> Bool { x < other.x + other.w && other.x < x + w && y < other.y + other.h && other.y < y + h }
    }

    /// What is built into the long wall, in wall tiles, and the floor the loft's deck stands over.
    static let window = Area(x: 5, y: 0, w: 2, h: 2)
    static let board = Area(x: 1, y: 0, w: 2, h: 2)
    static let loft = Area(x: 0, y: 0, w: 2, h: 5)

    /// Where a piece is: its surface and the back corner of what it takes there (on the wall, the top left
    /// one), and how many quarter turns it has made. A slot of the corkboard is a whole number.
    struct Spot: Hashable {
        var surface: Surface
        var x: Double
        var y: Double
        var turn = 0
    }

    /// A piece where it stands, and its size in tiles facing that way.
    struct Standing: Decodable, Hashable {
        let itemId: String
        var surface: Surface
        var x: Double
        var y: Double
        var turn: Int
        var w: Double
        var h: Double

        var spot: Spot { Spot(surface: surface, x: x, y: y, turn: turn) }
        var area: Area { Area(x: x, y: y, w: w, h: h) }
        /// The tiles it holds: all it covers, or one slot of the corkboard.
        fileprivate var held: Area { surface == .board ? Area(x: x, y: y, w: 1, h: 1) : area }
    }

    /// A piece as it would stand facing one way: its kind and the tiles it then takes.
    struct Piece: Hashable {
        let kind: String
        let w: Double
        let h: Double
    }

    /// The grid of a surface: how many tiles across and deep, or high.
    static func grid(_ surface: Surface, _ layout: Layout) -> Size {
        switch surface {
        case .wall: Size(w: cols, h: wallRows)
        case .floor: Size(w: cols, h: layout.floorRows)
        case .loft: Size(w: loft.w, h: loft.h)
        case .board: Size(w: boardSlots, h: 1)
        }
    }

    static func surfaces(for kind: String) -> [Surface] {
        switch kind {
        case "furniture": [.floor, .loft]
        case "wall": [.wall]
        case "collectible": [.board]
        default: []
        }
    }

    /// Whether what stands there is under the loft's deck.
    static func underLoft(_ layout: Layout, _ surface: Surface, _ area: Area) -> Bool {
        layout.loft && surface == .floor && area.meets(loft)
    }

    /// The nearest step to a point of the floor or the wall. Halves go up, as they do on the site.
    static func snap(_ value: Double) -> Double { (value * steps + 0.5).rounded(.down) / steps }

    private static func onGrid(_ surface: Surface, _ value: Double) -> Bool {
        let n = surface == .board ? value : value * steps
        return n.isFinite && n == n.rounded()
    }

    enum Problem: String { case kind, locked, bounds, taken }

    /// Why a piece cannot stand at a spot, or nil when it can. `others` is everything else in the room.
    static func problem(_ layout: Layout, _ others: [Standing], _ piece: Piece, _ spot: Spot) -> Problem? {
        if !surfaces(for: piece.kind).contains(spot.surface) { return .kind }
        if spot.surface == .loft && !layout.loft { return .locked }
        if !onGrid(spot.surface, spot.x) || !onGrid(spot.surface, spot.y) { return .bounds }
        if !(0 ... 3).contains(spot.turn) || (spot.turn != 0 && piece.kind != "furniture") { return .kind }
        let mine = spot.surface == .board ? Area(x: spot.x, y: spot.y, w: 1, h: 1) : Area(x: spot.x, y: spot.y, w: piece.w, h: piece.h)
        let room = grid(spot.surface, layout)
        if mine.x < 0 || mine.y < 0 || mine.x + mine.w > room.w || mine.y + mine.h > room.h { return .bounds }
        if spot.surface == .wall && (mine.meets(window) || mine.meets(board)) { return .taken }
        return others.contains { $0.surface == spot.surface && mine.meets($0.held) } ? .taken : nil
    }

    /// The first free spot for a piece, reading each surface left to right, back to front.
    static func firstFree(_ layout: Layout, _ others: [Standing], _ piece: Piece) -> Spot? {
        for surface in surfaces(for: piece.kind) {
            let size = grid(surface, layout)
            for y in stride(from: 0, to: size.h, by: 1) {
                for x in stride(from: 0, to: size.w, by: 1) {
                    let spot = Spot(surface: surface, x: x, y: y)
                    if problem(layout, others, piece, spot) == nil { return spot }
                }
            }
        }
        return nil
    }

    /// Where a piece ends up when it is turned where it stands: about the middle of what it takes.
    static func turned(_ standing: Standing, to turn: Int, _ size: Piece) -> Spot {
        Spot(surface: standing.surface, x: snap(standing.x + (standing.w - size.w) / 2), y: snap(standing.y + (standing.h - size.h) / 2), turn: turn)
    }

    /// The spot nearest to `want` where the piece can stand, on the same surface and facing the same way, no
    /// further than `reach` tiles off along either side.
    static func nearestFit(_ layout: Layout, _ others: [Standing], _ piece: Piece, _ want: Spot, reach: Double = 1) -> Spot? {
        if want.surface == .board { return problem(layout, others, piece, want) == nil ? want : nil }
        let size = grid(want.surface, layout)
        // Inside the room first: a piece dragged past a wall stops at it.
        let home = (x: min(max(0, size.w - piece.w), max(0, snap(want.x))), y: min(max(0, size.h - piece.h), max(0, snap(want.y))))
        var best: Spot?
        var least = Double.infinity
        let span = Int((reach * steps).rounded())
        for dy in -span ... span {
            for dx in -span ... span {
                let spot = Spot(surface: want.surface, x: home.x + Double(dx) * step, y: home.y + Double(dy) * step, turn: want.turn)
                let far = (spot.x - want.x) * (spot.x - want.x) + (spot.y - want.y) * (spot.y - want.y)
                if far >= least || problem(layout, others, piece, spot) != nil { continue }
                best = spot
                least = far
            }
        }
        return best
    }
}

// MARK: What a piece looks like

extension Room {
    /// A piece's own drawing, or the paint of a floor or a wall.
    enum Artwork: Decodable, Hashable {
        case drawing(Drawing)
        case paint(Pattern)
        /// A kind newer than this copy of the app: nothing is drawn, and nothing breaks.
        case unknown

        private enum Part: CodingKey { case type }

        init(from decoder: Decoder) throws {
            switch try decoder.container(keyedBy: Part.self).decode(String.self, forKey: .type) {
            case "pixels": self = .drawing(try Drawing(from: decoder))
            case "pattern": self = .paint(try Pattern(from: decoder))
            default: self = .unknown
            }
        }
    }

    /// A floor or a wallpaper: one of the site's patterns in up to four colors.
    struct Pattern: Decodable, Hashable {
        let name: String
        let colors: [UInt32]

        private enum Part: CodingKey { case pattern, colors }

        init(name: String, colors: [UInt32]) {
            self.name = name
            self.colors = colors
        }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            name = try box.decode(String.self, forKey: .pattern)
            colors = try box.decode([String].self, forKey: .colors).map(Paint.hex)
        }
    }

    /// A drawing, seen from the side it is sold with, and for furniture that turns from its other three.
    struct Drawing: Decodable, Hashable {
        /// How many of its cells go to one of the room, along each side.
        let fine: Int
        let foot: Size?
        let sides: [Side]

        private enum Part: CodingKey { case fine, turns }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            fine = max(1, try box.decodeIfPresent(Int.self, forKey: .fine) ?? 1)
            let front = try Side(from: decoder)
            foot = front.foot
            let turns = try box.decodeIfPresent([Side].self, forKey: .turns) ?? []
            sides = turns.count == 3 ? [front] + turns : [front]
        }

        var turns: Bool { foot != nil && sides.count == 4 }
        func side(_ turn: Int) -> Side { sides.indices.contains(turn) ? sides[turn] : sides[0] }
        /// How big it is in the room, in cells of the room.
        func size(_ turn: Int = 0) -> Size {
            let cells = side(turn).cells
            return Size(w: Double(cells.w) / Double(fine), h: Double(cells.h) / Double(fine))
        }

        /// The tiles it takes: furniture by the footprint its drawing names, a wall piece by its drawing's size.
        func footprint(_ turn: Int = 0) -> Size {
            if let foot { return turn % 2 == 1 && turns ? Size(w: foot.h, h: foot.w) : foot }
            let size = size()
            return Size(w: max(1, (size.w / Room.tile).rounded(.up)), h: max(1, (size.h / Room.tile).rounded(.up)))
        }
    }

    /// A grid of cells, each a place in a palette. Read once, when it arrives.
    struct Cells: Hashable {
        static let clear: UInt8 = 255

        let w: Int
        let h: Int
        let palette: [UInt32]
        let at: [UInt8]
        /// One number for all of it, so two drawings are told apart without reading them again.
        let print: UInt64

        init(palette: [UInt32], rows: [String]) {
            let w = rows.first?.utf8.count ?? 0
            var at: [UInt8] = []
            at.reserveCapacity(w * rows.count)
            for row in rows {
                let start = at.count
                for mark in row.utf8.prefix(w) {
                    let n: UInt8 = switch mark {
                    case UInt8(ascii: "0") ... UInt8(ascii: "9"): mark - UInt8(ascii: "0")
                    case UInt8(ascii: "a") ... UInt8(ascii: "z"): mark - UInt8(ascii: "a") + 10
                    default: Self.clear
                    }
                    at.append(Int(n) < palette.count ? n : Self.clear)
                }
                // A row cut short is clear to its end, never the next row's cells.
                at.append(contentsOf: repeatElement(Self.clear, count: w - (at.count - start)))
            }
            self.init(w: w, h: rows.count, palette: palette, at: at)
        }

        init(w: Int, h: Int, palette: [UInt32], at: [UInt8]) {
            self.w = w
            self.h = h
            self.palette = palette
            self.at = at
            var sum: UInt64 = 0xCBF2_9CE4_8422_2325
            for color in palette { sum = (sum ^ UInt64(color)) &* 0x100_0000_01B3 }
            for cell in at { sum = (sum ^ UInt64(cell)) &* 0x100_0000_01B3 }
            print = sum ^ UInt64(w) << 32
        }

        func painted(_ x: Int, _ y: Int) -> Bool { x >= 0 && y >= 0 && x < w && y < h && at[y * w + x] != Self.clear }

        static func == (a: Cells, b: Cells) -> Bool { a.print == b.print && a.w == b.w && a.h == b.h }
        func hash(into hasher: inout Hasher) { hasher.combine(print) }
    }

    /// One side of a piece: its cells, the shadow it throws and the lamp it holds.
    struct Side: Decodable, Hashable {
        /// The shape of a shadow and where its first cell is, in cells of the drawing.
        struct Shadow: Hashable {
            let x: Int
            let y: Int
            let cells: Cells
        }

        struct Lamp: Hashable {
            let x: Int
            let y: Int
            let reach: Int
            let color: UInt32
        }

        let cells: Cells
        let foot: Size?
        let shadow: Shadow?
        let lamp: Lamp?

        private enum Part: CodingKey { case palette, rows, foot, shadow, light }
        private struct Shape: Decodable { let at: [Int]; let rows: [String] }
        private struct Light: Decodable { let at: [Int]; let reach: Int; let color: String }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            cells = Cells(palette: try box.decode([String].self, forKey: .palette).map(Paint.hex), rows: try box.decode([String].self, forKey: .rows))
            let foot = try box.decodeIfPresent([Double].self, forKey: .foot) ?? []
            self.foot = foot.count == 2 ? Size(w: foot[0], h: foot[1]) : nil
            let shape = try box.decodeIfPresent(Shape.self, forKey: .shadow)
            shadow = shape.flatMap { $0.at.count == 2 ? Shadow(x: $0.at[0], y: $0.at[1], cells: Cells(palette: [0], rows: $0.rows)) : nil }
            let light = try box.decodeIfPresent(Light.self, forKey: .light)
            lamp = light.flatMap { $0.at.count == 2 ? Lamp(x: $0.at[0], y: $0.at[1], reach: $0.reach, color: Paint.hex($0.color)) : nil }
        }
    }
}
