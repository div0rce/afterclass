// A hall as the API sends it (packages/core/src/hall): how the building round a room looks and the ground it
// stands on, as data. The site draws the same data, so a hall is never described twice. No views here, so the
// checks can run it without a phone.
import Foundation

/// A word this copy of the app has not heard of reads as the plainest one, so a newer hall still draws.
protocol Lenient: RawRepresentable, Decodable where RawValue == String {
    static var plain: Self { get }
}

extension Lenient {
    init(from decoder: Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? Self.plain
    }
}

/// A color as three numbers from 0 to 255, so mixing keeps its fractions until a cell is laid down.
struct Rgb: Equatable, Sendable {
    var r: Double
    var g: Double
    var b: Double

    init(_ r: Double, _ g: Double, _ b: Double) {
        self.r = r
        self.g = g
        self.b = b
    }

    init(hex: UInt32) {
        self.init(Double(hex >> 16 & 0xFF), Double(hex >> 8 & 0xFF), Double(hex & 0xFF))
    }

    /// This moved toward `other` by `t`, from 0 to 1.
    @inline(__always)
    func mixed(_ other: Rgb, _ t: Double) -> Rgb {
        Rgb(r + (other.r - r) * t, g + (other.g - g) * t, b + (other.b - b) * t)
    }
}

/// Written `#rrggbb`.
extension Rgb: Decodable {
    init(from decoder: Decoder) throws {
        let box = try decoder.singleValueContainer()
        let text = try box.decode(String.self)
        guard text.utf8.count == 7, text.hasPrefix("#"), let hex = UInt32(text.dropFirst(), radix: 16) else {
            throw DecodingError.dataCorruptedError(in: box, debugDescription: "not a color: \(text)")
        }
        self.init(hex: hex)
    }
}

/// A hall a player can say they live in.
struct Hall: Decodable, Equatable, Identifiable, Sendable {
    /// What is stored for a player who would rather not say.
    static let none = "none"
    /// For a player whose building is not on the list, offered under every part of campus.
    static let other = "somewhere-else"

    let id: String
    let name: String
    /// The part of campus it is on.
    let zone: String
    let look: HallLook
}

struct HallLook: Decodable, Equatable, Sendable {
    /// A room's walls are this high, in art cells, and so is every storey.
    static let storey = 48

    struct Wall: Decodable, Equatable, Sendable {
        enum Kind: String, Lenient, Sendable {
            case brick, block, panel, smooth, siding, glass
            static let plain = Kind.smooth
        }
        let kind: Kind
        var color: Rgb
        var light: Rgb
        var dark: Rgb
        let line: Rgb
    }

    struct Windows: Decodable, Equatable, Sendable {
        enum Panes: String, Lenient, Sendable {
            case one, two, three, four, sash
            static let plain = Panes.one
        }
        let gap: Int
        let w: Int
        let h: Int
        let sill: Int
        let panes: Panes
        let frame: Rgb
        var steps: [Int]?
        var under: Rgb?
        var underTo: Int?
        var head: Rgb?
        var foot: Rgb?
        var shutters: Rgb?

        /// Where the windows of a storey start along a wall `width` wide that begins at the near corner: only
        /// whole ones, clear of both ends.
        func along(storey: Int, width: Int) -> [Int] {
            guard gap > 0 else { return [] }
            let step = steps.flatMap { $0.isEmpty ? nil : $0[storey % $0.count] } ?? 0
            let first = Int((Double(gap - w) / 2 + 0.5).rounded(.down)) + step
            return stride(from: first - gap * 2, through: width - 2 - w, by: gap).filter { $0 >= 2 }
        }
    }

    struct Band: Decodable, Equatable, Sendable {
        let at: Int
        let h: Int
        let color: Rgb
    }

    struct Piers: Decodable, Equatable, Sendable {
        let gap: Int
        let w: Int
        let from: Int
        let color: Rgb
    }

    /// One storey's wall.
    struct Skin: Decodable, Equatable, Sendable {
        let wall: Wall
        let windows: Windows?
        let bands: [Band]?
        let piers: Piers?
    }

    struct Wing: Decodable, Equatable, Sendable {
        enum Roof: String, Lenient, Sendable {
            case flat
            case gableX = "gable-x"
            case gableY = "gable-y"
            case hip
            static let plain = Roof.flat
        }
        let x0: Int
        let y0: Int
        let x1: Int
        let y1: Int
        let rise: Int?
        let floors: Int?
        let roof: Roof?
        let ground: String?
        let main: String?
        let top: String?
        /// A roof of its own, for a building that is not the hall.
        let cap: HallLook.Roof?

        /// The same wing with nothing left of it: it keeps its place in the list, which the features count by.
        var gone: Wing { Wing(x0: x0, y0: y0, x1: x0, y1: y0, rise: rise, floors: floors, roof: roof, ground: ground, main: main, top: top, cap: cap) }
    }

    struct Roof: Decodable, Equatable, Sendable {
        let color: Rgb
        let line: Rgb
        let edge: Rgb
        let lip: Int?
        let pitch: Double?
        let dormers: Int?
    }

    /// A solid block: over the ground, or on the roof of the wing under it.
    struct Block: Decodable, Equatable, Sendable {
        enum Stand: Decodable, Equatable, Sendable {
            case up(Double)
            case roof

            init(from decoder: Decoder) throws {
                let box = try decoder.singleValueContainer()
                self = if let z = try? box.decode(Double.self) { .up(z) } else { .roof }
            }
        }
        let x: Double
        let y: Double
        let w: Double
        let d: Double
        let h: Double
        let z: Stand?
        /// Once for each storey from this one up.
        let each: Int?
        /// With `each`: up to this storey, for a building that is not as tall as the hall.
        let to: Int?
        let color: Rgb
    }

    /// Something on a wall: face 0 is the left one, 1 the right one.
    struct Feature: Decodable, Equatable, Sendable {
        enum Kind: String, Lenient, Sendable {
            case door, glass, plain, arch, clock
        }
        let wing: Int
        let face: Int
        let at: Int
        let w: Int
        let h: Int
        let z: Int
        let kind: Kind
        let color: Rgb

        func moved(by wings: Int) -> Feature { Feature(wing: wing + wings, face: face, at: at, w: w, h: h, z: z, kind: kind, color: color) }
    }

    enum Ground: String, Lenient, Sendable {
        case path, road, river, brick, bed, lawn, bus, track
        static let plain = Ground.lawn
    }

    enum Run: String, Lenient, Sendable {
        case x, y
        static let plain = Run.x
    }

    struct Strip: Decodable, Equatable, Sendable {
        let run: Run
        let at: Int
        let w: Int
        let kind: Ground
        let from: Int?
        let to: Int?
    }

    struct Round: Decodable, Equatable, Sendable {
        let x: Double
        let y: Double
        let r: Double
        let hole: Double?
        let kind: Ground
    }

    /// `[x, y, size, 1 when it blossoms in spring]`.
    struct Tree: Decodable, Equatable, Sendable {
        let x: Double
        let y: Double
        let size: Double
        let bloom: Bool

        init(x: Double, y: Double, size: Double, bloom: Bool) {
            self.x = x
            self.y = y
            self.size = size
            self.bloom = bloom
        }

        init(from decoder: Decoder) throws {
            var list = try decoder.unkeyedContainer()
            x = try list.decode(Double.self)
            y = try list.decode(Double.self)
            size = try list.decode(Double.self)
            bloom = list.isAtEnd ? false : try list.decode(Int.self) == 1
        }
    }

    struct Bench: Decodable, Equatable, Sendable {
        let x: Double
        let y: Double
        let run: Run

        init(from decoder: Decoder) throws {
            var list = try decoder.unkeyedContainer()
            x = try list.decode(Double.self)
            y = try list.decode(Double.self)
            run = try list.decode(Run.self)
        }
    }

    struct Lot: Decodable, Equatable, Sendable {
        enum Far: String, Lenient, Sendable {
            case trees, town
            static let plain = Far.trees
        }
        let strips: [Strip]
        let rounds: [Round]?
        let trees: [Tree]
        /// One tree in so many plots of grass further out. 0 for none.
        let woods: Int?
        /// `[x, y]`.
        let lamps: [[Double]]?
        let benches: [Bench]?
        /// `[x, y, radius]`.
        let shrubs: [[Double]]?
        let far: Far
        /// A lane a bus comes along, and where on it the bus stops.
        let bus: Bus?
        /// Walks people go along.
        let folk: [Lane]?
    }

    /// A line over the ground: `x` runs along x at a fixed y, `y` the other way.
    struct Lane: Decodable, Equatable, Sendable {
        let run: Run
        let at: Double
        let from: Double
        let to: Double
    }

    struct Bus: Decodable, Equatable, Sendable {
        let run: Run
        let at: Double
        let from: Double
        let to: Double
        let stop: Double

        var lane: Lane { Lane(run: run, at: at, from: from, to: to) }
    }

    /// The block a hall stands on: buildings nobody here lives in, each wing with its own floors, skins and roof.
    struct Around: Decodable, Equatable, Sendable {
        let skins: [String: Skin]
        let wings: [Wing]
        /// `wing` counts within `wings` here.
        let features: [Feature]?
        let blocks: [Block]?
    }

    let floors: Int
    let skins: [String: Skin]
    let ground: String
    let main: String
    let top: String?
    let wings: [Wing]
    let roof: Roof
    let blocks: [Block]?
    let features: [Feature]?
    let lot: Lot
    /// The buildings next to it and over the road.
    let around: Around?

    /// The skin of one storey of a wing that is `floors` storeys high.
    func skin(_ wing: Wing, storey: Int, floors: Int) -> Skin? {
        let name = if storey == 0 {
            wing.ground ?? wing.main ?? ground
        } else if storey == floors - 1 {
            wing.top ?? wing.main ?? top ?? main
        } else {
            wing.main ?? main
        }
        return skins[name]
    }

    /// The wing the room is cut into: the one whose near corner is the building's.
    var near: Int { wings.firstIndex { $0.x1 == 0 && $0.y1 == 0 } ?? 0 }
}

extension HallLook {
    /// The hall without its block: all a small picture of it needs.
    var alone: HallLook {
        around == nil ? self : HallLook(floors: floors, skins: skins, ground: ground, main: main, top: top, wings: wings, roof: roof, blocks: blocks, features: features, lot: lot, around: nil)
    }

    /// The hall and its block as one building plan, for drawing: the hall's own wings come first and keep their
    /// numbers. A building whose foot would be past `far` has no ground to stand on, so it is left out, with what
    /// is on its roof.
    func standing(past far: Double) -> HallLook {
        guard let around else { return self }
        func near(_ w: Wing) -> Bool { Double(w.x0 + w.y1) > far && Double(w.x1 + w.y0) > far }
        let gone = around.wings.filter { !near($0) }
        let blocks = (around.blocks ?? []).filter { b in
            !gone.contains { w in b.x + b.w > Double(w.x0 - 40) && b.x < Double(w.x1 + 40) && b.y + b.d > Double(w.y0 - 40) && b.y < Double(w.y1 + 40) }
        }
        return HallLook(
            floors: floors, skins: around.skins.merging(skins) { $1 }, ground: ground, main: main, top: top,
            wings: wings + around.wings.map { near($0) ? $0 : $0.gone }, roof: roof,
            blocks: (self.blocks ?? []) + blocks,
            features: (features ?? []) + (around.features ?? []).map { $0.moved(by: wings.count) },
            lot: lot, around: nil
        )
    }
}
