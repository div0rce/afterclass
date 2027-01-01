// Draws a hall and the ground round it (docs/ROOM.md §2b): a port of apps/web/src/platform/world/draw.ts,
// step for step, because CI holds the two to the same picture, cell for cell (docs/IOS.md §1f). It is seen
// from the room's own angle: a point (x, y, z) lands at (x - y, (x + y) / 2 - z). The building is a height
// for every cell of its plan; trees, lamps and blocks are laid over it by how near they are. One art cell is
// one pixel. No views here: it runs off the main thread, and in the checks without a phone.
import Foundation

/// A finished drawing: red, green, blue and alpha for each cell, row by row. A clear cell is all zeros.
struct Painting: Sendable {
    let w: Int
    let h: Int
    let bytes: [UInt8]
}

extension World {
    /// Everything a drawing depends on. The same scene is always the same picture.
    struct Scene: Equatable, Sendable {
        var look: HallLook
        /// How deep the room is, in cells: the cut in the near corner.
        let depth: Int
        /// Storeys of the building under the room in view.
        let under: Int
        /// The storeys a friend lives on, counted down from the room. The one window they look out of has its light on, whatever the hour (`World.home`).
        var homes: Set<Int> = []
        /// No room is cut into the corner: a picture of the building alone.
        var whole = false
        let season: Sky.Season
        let light: Sky.Light
        let weather: Sky.Weather
        /// Snow is lying.
        var white = false

        /// Storeys of the building from the ground to the top of the room's own.
        var storeys: Int { under + 1 }

        /// The hall with the buildings round it that have ground to stand on.
        fileprivate var standing: Scene {
            var scene = self
            let far = -2 * (Double(World.horizon) + Double(World.long + depth) / 2 + Double(under * HallLook.storey)) + 8
            scene.look = whole ? look.alone : look.standing(past: far)
            return scene
        }

        /// The building alone, as the picture it is picked by.
        static func thumb(_ look: HallLook, _ season: Sky.Season) -> Scene {
            Scene(look: look, depth: 80, under: look.floors - 1, whole: true, season: season, light: .day, weather: .clear)
        }
    }
}

extension World.Frame {
    /// That picture's own frame: the near corner of the roof in the middle, a little over the top third.
    static let thumb = World.Frame(w: 336, h: 224, ox: 336 / 2 - 48, oy: 40, horizon: -400)
}

/// A scene with everything worked out that its squares share. Making one costs about as much as a square.
struct World: Sendable {
    /// The part of the picture that is drawn: its size, and where the room's back corner sits in it.
    struct Frame: Sendable {
        let w: Int
        let h: Int
        let ox: Int
        let oy: Int
        /// The row the ground ends at; over it the picture is left clear for the sky.
        let horizon: Int
    }

    /// The ground meets the sky this many art cells over the room's back corner.
    static let horizon = 96
    /// A square of the picture, in art cells.
    static let square = 256
    /// How far a square runs on under the next, so a zoom that is no whole number shows no hairline between them.
    static let lap = 4
    /// The light bloom of a lamp reaches this far, so a piece of the picture is drawn this much larger than it is kept.
    static let margin = 20
    /// How long the room is, in cells.
    static let long = 128

    let scene: Scene
    fileprivate let plan: Plan
    fileprivate let sides: [[Side]]
    /// What stands out of each wall, by wing and face.
    fileprivate let features: [[[HallLook.Feature]]]

    init(_ asked: Scene) {
        let scene = asked.standing
        let plan = Plan(scene)
        let features = scene.look.wings.indices.map { wing in
            [0, 1].map { face in (scene.look.features ?? []).filter { $0.wing == wing && $0.face == face } }
        }
        self.scene = scene
        self.plan = plan
        self.features = features
        sides = scene.look.wings.indices.map { wing in [0, 1].map { Side(scene, plan, wing: wing, face: $0) } }
    }

    /// One square of the world: its top left cell is `x * 256, y * 256` from the room's back corner, and it is `square + lap` cells each way.
    func square(_ x: Int, _ y: Int) -> Painting {
        let side = Self.square + Self.margin * 2
        let left = x * Self.square - Self.margin
        let top = y * Self.square - Self.margin
        let whole = draw(Frame(w: side, h: side, ox: -left, oy: -top, horizon: -Self.horizon - top))
        let kept = Self.square + Self.lap
        var bytes: [UInt8] = []
        bytes.reserveCapacity(kept * kept * 4)
        for row in 0 ..< kept {
            let from = ((row + Self.margin) * side + Self.margin) * 4
            bytes += whole.bytes[from ..< from + kept * 4]
        }
        return Painting(w: kept, h: kept, bytes: bytes)
    }

    func draw(_ frame: Frame) -> Painting {
        let painter = Painter(self, frame)
        painter.paint()
        return painter.finished()
    }

    /// The plain ground a square is drawn over: what shows for the moment before it is there. As 0xRRGGBB.
    static func ground(_ season: Sky.Season, _ light: Sky.Light, _ weather: Sky.Weather, white: Bool) -> UInt32 {
        let base = white ? Ink.snow : Greens.of(season).grass.0
        let dim = tint(light, weather)
        return [base.r * dim.r, base.g * dim.g, base.b * dim.b].reduce(0) { $0 << 8 | UInt32($1.rounded()) }
    }

    /// What the hour and the weather do to every color.
    fileprivate static func tint(_ light: Sky.Light, _ weather: Sky.Weather) -> Rgb {
        let tint = Lamp.of(light).tint
        return weather != .clear && light != .night ? Rgb(tint.r * 0.84, tint.g * 0.88, tint.b * 0.94) : tint
    }

    /// The same three numbers give the same large one every time: every scatter in the picture comes from it.
    @inline(__always)
    static func scatter(_ a: Int, _ b: Int = 0, _ c: Int = 0) -> Int {
        var h = Int32(truncatingIfNeeded: a) &* 374_761_393
        h = h &+ Int32(truncatingIfNeeded: b) &* 668_265_263
        h = h &+ Int32(truncatingIfNeeded: c) &* 2_147_483_647
        let mixed = UInt32(bitPattern: h)
        h = Int32(bitPattern: mixed ^ (mixed >> 13)) &* 1_274_126_177
        let last = UInt32(bitPattern: h)
        return Int(last ^ (last >> 16))
    }

    // MARK: What the room asks

    /// The box round the whole building, every storey of it, on screen: in art cells from the room's back corner.
    static func bounds(_ look: HallLook, depth: Int, under: Int) -> (x0: Double, y0: Double, x1: Double, y1: Double) {
        let ox = Double(long - depth)
        let oy = Double(long + depth) / 2 + Double(under * HallLook.storey)
        var box = (x0: Double.infinity, y0: Double.infinity, x1: -Double.infinity, y1: -Double.infinity)
        for wing in look.wings {
            let top = Double((wing.floors ?? under + 1 + (wing.rise ?? 0)) * HallLook.storey)
            box.x0 = min(box.x0, ox + Double(wing.x0 - wing.y1))
            box.x1 = max(box.x1, ox + Double(wing.x1 - wing.y0))
            box.y0 = min(box.y0, oy + Double(wing.x0 + wing.y0) / 2 - top)
            box.y1 = max(box.y1, oy + Double(wing.x1 + wing.y1) / 2)
        }
        return box
    }

    /// The window a friend looks out of. `at` counts from the near corner, `top` from the storey's ceiling.
    struct Home: Equatable {
        let at: Int
        let w: Int
        let h: Int
        let top: Int
    }

    /// The friend `down` storeys under a room with `under` storeys below it is at one of the hall's own windows on
    /// the long wall, the one nearest its middle that no door cuts. Where the street floor is all shop glass, it is
    /// where the floor over it has one.
    static func home(_ look: HallLook, under: Int, down: Int) -> Home {
        let near = look.near
        let wing = look.wings[near]
        let floors = wing.floors ?? under + 1 + (wing.rise ?? 0)
        let storey = under - down
        let w = look.skin(wing, storey: storey, floors: floors)?.windows ?? look.skin(wing, storey: storey + 1, floors: floors)?.windows
            ?? HallLook.Windows(gap: 40, w: 22, h: 28, sill: 10, panes: .two, frame: Rgb(hex: 0xF1EFE6))
        let all = w.along(storey: storey, width: long)
        let whole = all.filter { !isCut(look, near, 0, storey, w: w.w, h: w.h, sill: w.sill, at: $0) }
        let some = whole.isEmpty ? all : whole
        return Home(at: some.isEmpty ? 0 : some[(some.count - 1) / 2], w: w.w, h: w.h, top: HallLook.storey - w.sill - w.h)
    }

    /// Whether a door, a stair or a pier would cut a window at `a` in half.
    fileprivate static func isCut(_ look: HallLook, _ wing: Int, _ face: Int, _ storey: Int, w: Int, h: Int, sill: Int, at a: Int) -> Bool {
        let z = storey * HallLook.storey + sill
        return (look.features ?? []).contains { f in
            f.wing == wing && f.face == face && a < f.at + f.w + 1 && a + w > f.at - 1 && f.z < z + h && (f.h == 0 || f.z + f.h > z)
        }
    }
}

// MARK: Colors

/// The light of an hour: its tint, where it comes from (the upper left, like the light in the room) and how dark a shadow is.
private struct Lamp {
    let tint: Rgb
    let from: (x: Double, y: Double, z: Double)?
    let shade: Double
    /// The lowest band of the sky, in a clear hour and in a gray one: the far line fades into it.
    let low: Rgb
    let dull: Rgb

    static func of(_ light: Sky.Light) -> Lamp {
        switch light {
        case .dawn: dawn
        case .day: day
        case .dusk: dusk
        case .night: night
        }
    }

    private static let dawn = Lamp(tint: Rgb(1, 0.9, 0.88), from: (-0.4, 0.85, 0.5), shade: 0.78, low: Rgb(hex: 0xFBD7A2), dull: Rgb(hex: 0xB5B5C0))
    private static let day = Lamp(tint: Rgb(1, 1, 1), from: (-0.45, 0.42, 0.78), shade: 0.72, low: Rgb(hex: 0xC9EBF8), dull: Rgb(hex: 0xC0CAD3))
    private static let dusk = Lamp(tint: Rgb(1, 0.8, 0.74), from: (-0.4, 0.85, 0.42), shade: 0.76, low: Rgb(hex: 0xFBB768), dull: Rgb(hex: 0xA4908E))
    private static let night = Lamp(tint: Rgb(0.46, 0.52, 0.82), from: nil, shade: 1, low: Rgb(hex: 0x2A3A7C), dull: Rgb(hex: 0x232B4E))
}

private struct Greens {
    let grass: (Rgb, Rgb, Rgb)
    let leaf: (Rgb, Rgb, Rgb)
    let bloom: (Rgb, Rgb, Rgb)
    let bed: Rgb
    let shrub: Rgb

    static let green = (Rgb(hex: 0x3F9D55), Rgb(hex: 0x55B565), Rgb(hex: 0x2F8447))

    static func of(_ season: Sky.Season) -> Greens {
        switch season {
        case .spring: spring
        case .summer: summer
        case .fall: fall
        case .winter: winter
        }
    }

    private static let spring = Greens(
        grass: (Rgb(hex: 0x69C05A), Rgb(hex: 0x5BB24F), Rgb(hex: 0x7CCD66)), leaf: green,
        bloom: (Rgb(hex: 0xF6A6C1), Rgb(hex: 0xFBC7D8), Rgb(hex: 0xE581A6)), bed: Rgb(hex: 0x3C8A4A), shrub: Rgb(hex: 0x3D9950)
    )
    private static let summer = Greens(
        grass: (Rgb(hex: 0x5FB552), Rgb(hex: 0x52A748), Rgb(hex: 0x72C45E)), leaf: green,
        bloom: green, bed: Rgb(hex: 0x3C8A4A), shrub: Rgb(hex: 0x3D9950)
    )
    private static let fall = Greens(
        grass: (Rgb(hex: 0x9BB650), Rgb(hex: 0x8AA646), Rgb(hex: 0xB3C45C)), leaf: (Rgb(hex: 0xE08A2E), Rgb(hex: 0xF0B03C), Rgb(hex: 0xC9602A)),
        bloom: (Rgb(hex: 0xD9482F), Rgb(hex: 0xEC6A3C), Rgb(hex: 0xB93A28)), bed: Rgb(hex: 0x7C8A3A), shrub: Rgb(hex: 0x5F8F45)
    )
    private static let winter = Greens(
        grass: (Rgb(hex: 0x9DB38A), Rgb(hex: 0x8FA67D), Rgb(hex: 0xAEBF98)), leaf: green,
        bloom: green, bed: Rgb(hex: 0x6F8A5C), shrub: Rgb(hex: 0x4F8756)
    )
}

private enum Ink {
    static let ink = Rgb(hex: 0x0B0D1C)
    static let white = Rgb(hex: 0xFFFFFF)
    static let snow = Rgb(hex: 0xF4F8FF)
    static let snow2 = Rgb(hex: 0xDBE6F7)
    static let flowers = [Rgb(hex: 0xF25C7A), Rgb(hex: 0xFFD447), Rgb(hex: 0xF4F1FF)]
    static let path = Rgb(hex: 0xD9D2C1)
    static let path2 = Rgb(hex: 0xC5BDAB)
    static let road = Rgb(hex: 0x4A4D5C)
    static let road2 = Rgb(hex: 0x434655)
    static let yellow = Rgb(hex: 0xF2C230)
    static let chalk = Rgb(hex: 0xF1EFE6)
    static let curb = Rgb(hex: 0xB8B3A6)
    static let brick = Rgb(hex: 0xB35643)
    static let brick2 = Rgb(hex: 0xC2634C)
    static let brick3 = Rgb(hex: 0x9C4A3A)
    static let water = Rgb(hex: 0x4F8FC0)
    static let water2 = Rgb(hex: 0x6AA8D4)
    static let bus = Rgb(hex: 0xC4503F)
    static let bus2 = Rgb(hex: 0xB8463C)
    static let track = Rgb(hex: 0x8D8478)
    static let track2 = Rgb(hex: 0x5E5850)
    static let wet = Rgb(hex: 0x2A2D44)
    static let trunk = Rgb(hex: 0x7A4D33)
    static let pole = Rgb(hex: 0x2D2A45)
    static let lamp = Rgb(hex: 0xFFF1B8)
    static let bench = Rgb(hex: 0xA8703F)
    static let glass = Rgb(hex: 0x7FB6D9)
    static let glass2 = Rgb(hex: 0xA9D4EC)
    static let blind = Rgb(hex: 0xEFE7D2)
    static let pane = Rgb(hex: 0x1C2447)
    static let lit = Rgb(hex: 0xFFD77A)
    static let lit2 = Rgb(hex: 0xFFB85C)
    static let gray = Rgb(hex: 0x9AA6B4)
}

/// The remainder that is never negative, and the quotient that goes with it.
@inline(__always)
private func mod(_ a: Int, _ n: Int) -> Int {
    let r = a % n
    return r < 0 ? r + n : r
}

@inline(__always)
private func down(_ a: Int, _ n: Int) -> Int { (a - mod(a, n)) / n }

@inline(__always)
private func lower(_ v: Double) -> Int { Int(v.rounded(.down)) }

// MARK: The ground

private extension HallLook.Lot {
    func ground(_ x: Int, _ y: Int) -> (kind: HallLook.Ground, strip: HallLook.Strip?, off: Int) {
        if let rounds {
            for r in rounds.reversed() {
                let dx = Double(x) - r.x
                let dy = Double(y) - r.y
                let d = dx * dx + dy * dy
                let hole = r.hole ?? 0
                if d < r.r * r.r, hole == 0 || d >= hole * hole { return (r.kind, nil, 0) }
            }
        }
        for s in strips.reversed() {
            let off = (s.run == .x ? y : x) - s.at
            let along = s.run == .x ? x : y
            if off >= 0, off < s.w, along >= s.from ?? Int.min, along < s.to ?? Int.max { return (s.kind, s, off) }
        }
        return (.lawn, nil, 0)
    }
}

// MARK: The plan

private struct Plan: Sendable {
    /// The part numbers of the cut the room sits in and of a dormer; any other is a wing, from 1. 0 is open ground.
    static let cut: UInt8 = 200
    static let dormer: UInt8 = 100

    struct Part: Sendable {
        let wing: HallLook.Wing
        let floors: Int
        /// How high its walls stand, in cells.
        let wall: Int
        let flat: Bool
        /// Its roof: its own, or the hall's.
        let cap: HallLook.Roof
    }

    let x0: Int
    let y0: Int
    let nx: Int
    let ny: Int
    /// How high the building stands on each cell.
    let high: [Int16]
    let part: [UInt8]
    /// Below this height a cell is in the building's shadow.
    let dark: [Int16]?
    let wings: [Part]

    init(_ scene: World.Scene) {
        let look = scene.look
        let n = scene.storeys
        let storey = HallLook.storey
        let wings = look.wings.map { wing in
            let cap = wing.cap ?? look.roof
            let floors = max(1, wing.floors ?? n + (wing.rise ?? 0))
            let flat = (wing.roof ?? .flat) == .flat
            return Part(wing: wing, floors: floors, wall: floors * storey + (flat ? cap.lip ?? 10 : 2), flat: flat, cap: cap)
        }
        let sun = scene.weather == .clear ? Lamp.of(scene.light).from : nil
        let reach = sun.map { min(420, Int((Double(max(n, wings.filter { $0.wing.cap != nil }.map(\.floors).max() ?? 0) * storey + 60) * (max(abs($0.x), abs($0.y)) / $0.z)).rounded(.up))) } ?? 0
        let there = look.wings.filter { $0.x1 > $0.x0 }
        let x0 = (there.map(\.x0).min() ?? 0) - 4
        let y0 = (there.map(\.y0).min() ?? 0) - 4 - reach
        let nx = (there.map(\.x1).max() ?? 0) + 4 + reach - x0
        let ny = (there.map(\.y1).max() ?? 0) + 4 - y0
        var high = [Int16](repeating: 0, count: nx * ny)
        var part = [UInt8](repeating: 0, count: nx * ny)

        for (i, one) in wings.enumerated() {
            let wing = one.wing
            let wall = one.wall
            let pitch = one.cap.pitch ?? 0.8
            let lip = one.cap.lip ?? 10
            let roof = wing.roof ?? .flat
            for y in wing.y0 ..< wing.y1 {
                for x in wing.x0 ..< wing.x1 {
                    let ex = min(x - wing.x0, wing.x1 - 1 - x)
                    let ey = min(y - wing.y0, wing.y1 - 1 - y)
                    let h = switch roof {
                    case .flat: min(ex, ey) < 4 ? wall : wall - min(8, lip)
                    case .gableX: wall + lower(Double(ey) * pitch)
                    case .gableY: wall + lower(Double(ex) * pitch)
                    case .hip: wall + lower(Double(min(ex, ey)) * pitch)
                    }
                    let c = (y - y0) * nx + (x - x0)
                    if h > Int(high[c]) {
                        high[c] = Int16(h)
                        part[c] = UInt8(i + 1)
                    }
                }
            }
            // Dormers: small boxes with a flat top, standing out of a pitched roof over every other window or so.
            guard let every = one.cap.dormers, every > 0, roof != .flat else { continue }
            func put(_ x: Int, _ y: Int, _ w: Int, _ d: Int) {
                for Y in max(y, wing.y0) ..< max(wing.y0, min(y + d, wing.y1)) {
                    for X in max(x, wing.x0) ..< max(wing.x0, min(x + w, wing.x1)) {
                        let c = (Y - y0) * nx + (X - x0)
                        if part[c] != UInt8(i + 1) || Int(high[c]) >= wall + 24 { continue }
                        high[c] = Int16(wall + 24)
                        part[c] = Self.dormer + UInt8(i + 1)
                    }
                }
            }
            if roof != .gableY {
                for a in stride(from: (every - 26) >> 1, to: wing.x1 - wing.x0 - 26, by: every) { put(wing.x1 - a - 26, wing.y1 - 34, 26, 30) }
            }
            if roof != .gableX {
                for a in stride(from: (every - 26) >> 1, to: wing.y1 - wing.y0 - 26, by: every) { put(wing.x1 - 34, wing.y1 - a - 26, 30, 26) }
            }
        }

        if !scene.whole {
            for y in -scene.depth ..< 0 {
                for x in -World.long ..< 0 {
                    let c = (y - y0) * nx + (x - x0)
                    guard high.indices.contains(c) else { continue }
                    high[c] = Int16(scene.under * storey)
                    part[c] = Self.cut
                }
            }
        }

        self.x0 = x0
        self.y0 = y0
        self.nx = nx
        self.ny = ny
        self.high = high
        self.part = part
        self.wings = wings
        dark = sun.map { Self.shadow(from: $0, over: high, nx: nx, ny: ny) }
    }

    /// A cell is dark up to the line that grazes whatever stands toward the light, one cell nearer it.
    private static func shadow(from sun: (x: Double, y: Double, z: Double), over high: [Int16], nx: Int, ny: Int) -> [Int16] {
        var dark = [Int16](repeating: 0, count: nx * ny)
        var line = [Float](repeating: -1e4, count: nx * ny)
        let alongY = abs(sun.y) >= abs(sun.x)
        let lead = alongY ? sun.y : sun.x
        let drop = sun.z / abs(lead)
        let slip = (alongY ? sun.x : sun.y) / abs(lead)
        let major = alongY ? ny : nx
        let minor = alongY ? nx : ny
        high.withUnsafeBufferPointer { high in
            dark.withUnsafeMutableBufferPointer { dark in
                line.withUnsafeMutableBufferPointer { line in
                    func at(_ a: Int, _ b: Int) -> Int { alongY ? a * nx + b : b * nx + a }
                    func top(_ a: Int, _ b: Int) -> Double {
                        guard b >= 0, b < minor else { return 0 }
                        return max(Double(line[at(a, b)]), Double(high[at(a, b)]))
                    }
                    for k in 0 ..< major {
                        let a = lead > 0 ? major - 1 - k : k
                        let p = lead > 0 ? a + 1 : a - 1
                        for b in 0 ..< minor {
                            let c = at(a, b)
                            if p >= 0, p < major {
                                let q = Double(b) + slip
                                let lo = lower(q)
                                let f = q - Double(lo)
                                let one = top(p, lo)
                                line[c] = Float(one + (top(p, lo + 1) - one) * f - drop)
                            }
                            dark[c] = Int16(max(-1, lower(Double(line[c]))))
                        }
                    }
                }
            }
        }
        return dark
    }
}

// MARK: Walls

/// The windows of one wall of a wing.
private struct Side: Sendable {
    /// Where whole windows start, by storey, in cells from the wing's near end.
    var starts: [[Int]] = []
    /// Per storey and cell: 1 + the index of the window it is in, or 0.
    var map: [[UInt8]] = []
    /// Where a friend's window starts, by storey.
    var homes: [Int: Int] = [:]

    /// A window another part of the building stands in front of is left out whole.
    init(_ scene: World.Scene, _ plan: Plan, wing i: Int, face: Int) {
        let wing = plan.wings[i].wing
        let floors = plan.wings[i].floors
        let width = face == 0 ? wing.x1 - wing.x0 : wing.y1 - wing.y0
        let n = scene.storeys
        let corner = wing.x1 == 0 && wing.y1 == 0
        let across = face == 0 ? World.long : scene.depth
        func open(_ a: Int, _ z: Int) -> Bool {
            let cx = (face == 0 ? wing.x1 - 1 - a : wing.x1) - plan.x0
            let cy = (face == 0 ? wing.y1 : wing.y1 - 1 - a) - plan.y0
            return cx < 0 || cy < 0 || cx >= plan.nx || cy >= plan.ny || Int(plan.high[cy * plan.nx + cx]) <= z
        }
        for s in 0 ..< floors {
            var cells = [UInt8](repeating: 0, count: width)
            var list: [Int] = []
            if let w = scene.look.skin(wing, storey: s, floors: floors)?.windows {
                // Round the near corner every wall is as wide as the room, so the corner under it has whole windows.
                list = corner && s < n
                    ? w.along(storey: s, width: across) + w.along(storey: s, width: width - across).map { $0 + across }
                    : w.along(storey: s, width: width)
                let z = s * HallLook.storey + w.sill
                list = list.filter { a in
                    !World.isCut(scene.look, i, face, s, w: w.w, h: w.h, sill: w.sill, at: a)
                        && open(max(0, a - 1), z) && open(min(width - 1, a + w.w), z)
                }
                for (k, a) in list.enumerated() {
                    for c in a ..< max(a, min(width, a + w.w)) { cells[c] = UInt8(truncatingIfNeeded: k + 1) }
                }
            }
            starts.append(list)
            map.append(cells)
            if corner, face == 0, scene.homes.contains(n - 1 - s) { homes[s] = World.home(scene.look, under: scene.under, down: n - 1 - s).at }
        }
    }

    @inline(__always)
    func window(_ s: Int, _ a: Int) -> Int {
        let row = map[s]
        return a >= 0 && a < row.count ? Int(row[a]) : 0
    }
}

/// What a wall shows at one cell: its color, and whether it gives light or lies flat behind glass.
private struct Spot {
    var c: Rgb
    var glow = false
    var flat = false
}

private extension HallLook.Wall {
    func ink(_ a: Int, _ z: Int, _ face: Int) -> Rgb {
        switch kind {
        case .brick:
            if mod(z, 4) == 0 { return color.mixed(line, 0.45) }
            let row = down(z, 4)
            let k = World.scatter(down(a + (row % 2) * 4, 8), row, face) % 9
            return k == 0 ? light : k == 1 ? dark : color
        case .block:
            let row = down(z, 10)
            if mod(z, 10) == 0 || mod(a + row * 9, 18) == 0 { return line }
            return World.scatter(down(a + row * 9, 18), row, face) % 8 == 0 ? light : color
        case .panel:
            if mod(a, 32) == 0 || mod(z, 24) == 0 { return line }
            let k = World.scatter(down(a, 32), down(z, 24), face) % 7
            return k == 0 ? light : k == 1 ? dark : color
        case .siding:
            if mod(z, 6) == 0 { return line }
            return World.scatter(a >> 4, down(z, 6), face) % 9 == 0 ? light : color
        case .smooth, .glass:
            return World.scatter(a >> 3, z >> 3, face) % 13 == 0 ? light : color
        }
    }
}

private extension HallLook.Windows.Panes {
    func bar(_ u: Int, _ v: Int, _ w: Int, _ h: Int) -> Bool {
        if u == 0 || u == w - 1 || v == 0 || v == h - 1 { return true }
        switch self {
        case .one: return false
        case .two: return u == (w >> 1) - 1 || u == w >> 1
        case .three: return u == w / 3 || u == 2 * w / 3
        case .four: return u == w >> 1 || v == h >> 1
        case .sash: return v == h >> 1 || v == (h >> 1) - 1 || (u == w >> 1 && v > h >> 1)
        }
    }
}

// MARK: The picture

/// Draws one frame of a world. Its cells are plain memory, freed with it.
private final class Painter {
    private let world: World
    private let scene: World.Scene
    private let look: HallLook
    private let plan: Plan
    private let frame: World.Frame
    private let W: Int
    private let H: Int
    private let greens: Greens
    private let lamp: Lamp
    private let dim: Rgb
    private let night: Bool
    private let dull: Bool
    private let white: Bool
    /// The building's own near corner on the ground, on screen.
    private let ox: Double
    private let oy: Double

    private let out: UnsafeMutablePointer<UInt8>
    /// How near what a cell shows is (x + y + z), and which thing it belongs to: 1 the ground, 2 the room's
    /// cut, 3 the building, 4 its sloping roofs, then every other thing.
    private let near: UnsafeMutablePointer<Int32>
    private let owner: UnsafeMutablePointer<UInt16>
    private let shaded: UnsafeMutablePointer<Bool>
    private var lamps: [Int] = []

    init(_ world: World, _ frame: World.Frame) {
        self.world = world
        self.frame = frame
        scene = world.scene
        look = scene.look
        plan = world.plan
        W = frame.w
        H = frame.h
        greens = .of(scene.season)
        lamp = .of(scene.light)
        dim = World.tint(scene.light, scene.weather)
        night = scene.light == .night
        dull = scene.weather != .clear
        white = scene.white
        ox = Double(frame.ox + World.long - scene.depth)
        oy = Double(frame.oy) + Double(World.long + scene.depth) / 2 + Double(scene.under * HallLook.storey)
        out = .allocate(capacity: W * H * 4)
        out.initialize(repeating: 0, count: W * H * 4)
        near = .allocate(capacity: W * H)
        near.initialize(repeating: -1_000_000_000, count: W * H)
        owner = .allocate(capacity: W * H)
        owner.initialize(repeating: 0, count: W * H)
        shaded = .allocate(capacity: W * H)
        shaded.initialize(repeating: false, count: W * H)
    }

    deinit {
        out.deallocate()
        near.deallocate()
        owner.deallocate()
        shaded.deallocate()
    }

    func finished() -> Painting {
        Painting(w: W, h: H, bytes: Array(UnsafeBufferPointer(start: out, count: W * H * 4)))
    }

    func paint() {
        ground()
        things()
        edges()
        blooms()
        farLine()
    }

    // MARK: Cells

    /// A number as a cell keeps it: the nearest whole one, a half to the even side, as a browser's canvas does.
    @inline(__always)
    private func byte(_ v: Double) -> UInt8 { UInt8(min(255, max(0, v.rounded(.toNearestOrEven)))) }

    /// Lay one lit color down. `face` 0 looks left, 1 looks right, 2 looks up.
    @inline(__always)
    private func put(_ p: Int, _ c: Rgb, _ face: Int, shadow: Bool, glow: Bool = false, flat: Bool = false) {
        let side = face == 0 ? 0.95 : 0.82
        let plain = flat || face == 2
        var k = plain ? 1 : side
        var g = k
        var b = k
        if !glow {
            if shadow {
                k *= lamp.shade * 0.96
                g *= lamp.shade * 0.98
                b *= lamp.shade * 1.06
            }
            k *= dim.r
            g *= dim.g
            b *= dim.b
        }
        let lift = plain || glow ? 0 : (1 - side) * 0.5
        let o = out + p * 4
        o[0] = byte(c.r * k + Ink.ink.r * lift)
        o[1] = byte(c.g * g + Ink.ink.g * lift)
        o[2] = byte(c.b * b + Ink.ink.b * lift)
        o[3] = 255
    }

    @inline(__always)
    private func times(_ p: Int, _ r: Double, _ g: Double, _ b: Double) {
        let o = out + p * 4
        o[0] = byte(Double(o[0]) * r)
        o[1] = byte(Double(o[1]) * g)
        o[2] = byte(Double(o[2]) * b)
    }

    /// Whether a cell of the plan is in the building's shadow at height `z`.
    @inline(__always)
    private func dark(_ cx: Int, _ cy: Int, _ z: Int) -> Bool {
        guard let dark = plan.dark, cx >= 0, cy >= 0, cx < plan.nx, cy < plan.ny else { return false }
        return Int(dark[cy * plan.nx + cx]) > z
    }

    private func snow(_ x: Int, _ y: Int) -> Rgb { World.scatter(x >> 2, y >> 2) % 4 == 0 ? Ink.snow2 : Ink.snow }

    private func lay(_ p: Int, _ x: Int, _ y: Int) {
        put(p, groundInk(x, y), 2, shadow: dark(x - plan.x0, y - plan.y0, 0))
        near[p] = Int32(x + y)
        owner[p] = 1
    }

    private func groundInk(_ x: Int, _ y: Int) -> Rgb {
        let at = look.lot.ground(x, y)
        let wet = scene.weather == .rain
        let patch = World.scatter(x >> 2, y >> 2)
        var c: Rgb
        switch at.kind {
        case .lawn:
            if white { return patch % 4 == 0 ? Ink.snow2 : Ink.snow }
            let k = World.scatter(x >> 1, y >> 1) % 11
            return k == 0 ? greens.grass.2 : k < 3 ? greens.grass.1 : greens.grass.0
        case .bed:
            if white { return patch % 4 == 0 ? Ink.snow2 : Ink.snow }
            let k = World.scatter(x >> 1, y >> 1) % 16
            return k < 3 && (scene.season == .spring || scene.season == .summer) ? Ink.flowers[k] : greens.bed
        case .path:
            c = mod(x, 16) == 0 || mod(y, 16) == 0 ? Ink.path2 : Ink.path
            if white, patch % 3 != 0 { c = c.mixed(Ink.snow, 0.7) }
            return wet ? c.mixed(Ink.wet, 0.12) : c
        case .brick:
            c = mod(x, 6) == 0 || mod(y + (down(x, 6) % 2) * 3, 6) == 0 ? Ink.brick3 : patch % 5 == 0 ? Ink.brick2 : Ink.brick
            return white && patch % 3 != 0 ? c.mixed(Ink.snow, 0.7) : c
        case .river:
            let k = World.scatter((x + y) >> 3, (x - y) >> 1) % 9
            return k == 0 ? Ink.water2 : k == 1 ? Ink.water.mixed(Ink.white, 0.45) : Ink.water
        case .bus:
            c = patch % 6 == 0 ? Ink.bus2 : Ink.bus
        case .track:
            let along = at.strip?.run == .x ? x : y
            let rail = at.off % 18
            c = rail == 5 || rail == 12 ? Ink.glass2 : mod(along, 7) < 3 && rail > 2 && rail < 15 ? Ink.track2 : Ink.track
        case .road:
            let w = at.strip?.w ?? 0
            if at.off < 3 || at.off >= w - 3 {
                c = Ink.curb
            } else {
                c = patch % 6 == 0 ? Ink.road2 : Ink.road
                if at.off == (w >> 1) - 2 || at.off == (w >> 1) + 1 { c = Ink.yellow }
            }
        }
        if wet { c = c.mixed(Ink.wet, 0.3) }
        if white, patch % 5 == 0 { c = c.mixed(Ink.snow, 0.75) }
        return c
    }

    /// Glass: by day the sky in it, after dark a lit room or an empty one.
    private func glass(_ seed: Int, _ u: Int, _ v: Int, _ h: Int, home: Bool = false) -> Spot {
        if home { return Spot(c: Ink.lit, glow: night || scene.light == .dusk, flat: true) }
        let half = Double(v) > Double(h) * 0.5
        if night || scene.light == .dusk {
            guard seed % (night ? 5 : 4) < 2 else {
                return Spot(c: night ? Ink.pane : Ink.pane.mixed(Ink.glass, 0.35), flat: true)
            }
            var c = seed % 3 == 0 ? Ink.lit2 : Ink.lit
            if seed % 4 == 1, Double(v) > Double(h) * 0.55 { c = c.mixed(Ink.blind, 0.35) }
            return Spot(c: c, glow: true, flat: true)
        }
        var c = v >= h - 2 ? Ink.glass.mixed(Ink.ink, 0.35) : mod(u + v, 9) < 2 ? Ink.glass2 : Ink.glass
        if v < h - 2, seed % 3 == 0, half { c = Ink.blind }
        if dull { c = c.mixed(Ink.gray, 0.4) }
        return Spot(c: c, flat: true)
    }

    private func wall(_ i: Int, _ face: Int, _ x: Int, _ y: Int, _ z: Int) -> Spot {
        let part = plan.wings[i]
        let wing = part.wing
        let floors = part.floors
        let a = face == 0 ? wing.x1 - 1 - x : wing.y1 - 1 - y
        let storey = HallLook.storey
        let s = down(z, storey)
        if z >= part.wall - 3, part.flat { return Spot(c: part.cap.edge) }
        guard let skin = look.skin(wing, storey: min(s, floors - 1), floors: floors) else { return Spot(c: Ink.ink) }
        if s >= floors {
            // Over the last ceiling: the parapet, or the end of a pitched roof with a small window in it.
            let width = face == 0 ? wing.x1 - wing.x0 : wing.y1 - wing.y0
            let u = a - (width >> 1) + 9
            let v = z - floors * storey - 14
            if !part.flat, Double((width >> 1) - 9) * (part.cap.pitch ?? 0.8) > 42, u >= 0, u < 18, v >= 0, v < 24 {
                return HallLook.Windows.Panes.sash.bar(u, v, 18, 24) ? Spot(c: part.cap.edge) : glass(World.scatter(i, face, 71), u, v, 24)
            }
            return Spot(c: !part.flat && z < floors * storey + 5 ? part.cap.edge : skin.wall.ink(a, z, face))
        }
        let v = z - s * storey
        for f in world.features[i][face] where a >= f.at && a < f.at + f.w {
            let top = f.h == 0 ? part.wall - 6 : f.z + f.h
            if z < f.z || z >= top { continue }
            let u = a - f.at
            switch f.kind {
            case .plain:
                return Spot(c: f.color)
            case .glass:
                if u % 14 < 2 || u >= f.w - 2 || mod(z, 24) < 2 { return Spot(c: f.color) }
                if mod(z, storey) > 42 { return Spot(c: f.color.mixed(Ink.glass, 0.35)) }
                return glass(World.scatter(down(u, 28), s, 40 + i), u % 14, v, 48)
            case .clock:
                let half = Double(f.w) / 2
                let tall = Double(f.h) / 2
                let dx = Double(u) - half + 0.5
                let dy = Double(z - f.z) - tall + 0.5
                let r = (dx * dx + dy * dy).squareRoot()
                guard r < half else { continue }
                if r > half - 2 { return Spot(c: f.color) }
                let up = Double(z - f.z)
                let hand = (abs(Double(u) - half) < 1 && up > tall) || (abs(up - tall) < 1 && Double(u) > half)
                return Spot(c: hand ? Ink.ink : Ink.chalk)
            case .arch, .door:
                if f.kind == .arch {
                    let r = Double(f.w) / 2
                    let rise = Double(top) - r
                    let dx = Double(u) - r + 0.5
                    let dz = Double(z) - rise
                    if dz >= 0, (dx * dx + dz * dz).squareRoot() >= r { continue }
                }
                let jamb = f.kind == .arch ? 5 : 2
                if u < jamb || u >= f.w - jamb || z >= top - jamb { return Spot(c: f.color) }
                if u == f.w >> 1 || z < f.z + 4 { return Spot(c: f.color.mixed(Ink.ink, 0.45)) }
                return glass(night || scene.light == .dusk ? 0 : 1, u, z - f.z, f.h)
            }
        }
        if let w = skin.windows {
            let side = world.sides[i][face]
            let hit = side.window(s, a)
            if hit > 0 {
                let start = side.starts[s][hit - 1]
                let u = a - start
                let up = v - w.sill
                if up >= 0, up < w.h {
                    return w.panes.bar(u, up, w.w, w.h) ? Spot(c: w.frame) : glass(World.scatter(hit + i * 31, s, face), u, up, w.h, home: side.homes[s] == start)
                }
                if let under = w.under, v < w.sill, v >= w.underTo ?? 6 {
                    return Spot(c: v == w.underTo ?? 6 ? under.mixed(Ink.ink, 0.18) : v == w.sill - 1 ? under.mixed(Ink.white, 0.3) : under)
                }
                if let foot = w.foot, up < 0, up >= -3 { return Spot(c: foot) }
                if let head = w.head, up >= w.h, up < w.h + 4 { return Spot(c: head) }
            } else if let shutters = w.shutters, v >= w.sill, v < w.sill + w.h, side.window(s, a + 7) > 0 || side.window(s, a - 7) > 0 {
                return Spot(c: mod(v, 3) == 0 ? shutters.mixed(Ink.ink, 0.2) : shutters)
            }
        }
        if let band = skin.bands?.first(where: { v >= $0.at && v < $0.at + $0.h }) { return Spot(c: band.color) }
        if let p = skin.piers, mod(a - p.from, p.gap) < p.w {
            var stone = skin.wall
            stone.color = p.color
            stone.light = p.color
            stone.dark = p.color
            return Spot(c: stone.ink(a, z, face))
        }
        if skin.wall.kind == .glass {
            if a % 16 < 2 || v < 2 || v == 24 { return Spot(c: skin.wall.line) }
            if v > 41 { return Spot(c: skin.wall.color) }
            return glass(World.scatter(a >> 5, s, 40 + i), a % 16, v, 48)
        }
        return Spot(c: skin.wall.ink(a, z, face))
    }

    // MARK: The ground and the building, a column of the picture at a time

    private func ground() {
        let x0 = plan.x0, y0 = plan.y0, nx = plan.nx, ny = plan.ny
        let room = look.near
        let stop = max(0, frame.horizon)
        plan.high.withUnsafeBufferPointer { high in
            plan.part.withUnsafeBufferPointer { part in
                for px in 0 ..< W {
                    let u = Double(px) + 0.5 - ox
                    // v = (x + y) / 2 along the ground under this column; x = v + u / 2, y = v - u / 2.
                    let front = min(Double(x0 + nx) - u / 2, Double(y0 + ny) + u / 2)
                    let back = max(Double(x0) - u / 2, Double(y0) + u / 2)
                    var py = H - 1
                    func flat(to v: Double) {
                        while py >= stop, Double(py) + 0.5 - oy >= v {
                            let at = Double(py) + 0.5 - oy
                            lay(py * W + px, lower(at + u / 2), lower(at - u / 2))
                            py -= 1
                        }
                    }
                    if front > back {
                        flat(to: front)
                        var v1 = front
                        var cx = Int((v1 + u / 2).rounded(.up)) - 1 - x0
                        var cy = Int((v1 - u / 2).rounded(.up)) - 1 - y0
                        var face = 0
                        while v1 > back, py >= 0, cx >= 0, cy >= 0 {
                            let bx = Double(cx + x0) - u / 2
                            let by = Double(cy + y0) + u / 2
                            let v0 = max(bx, by)
                            let c = cy * nx + cx
                            let h = Int(high[c])
                            let kind = part[c]
                            let x = cx + x0
                            let y = cy + y0
                            if h > 0 {
                                let gx = face == 1 ? cx + 1 : cx
                                let gy = face == 0 ? cy + 1 : cy
                                let ahead = gy * nx + gx
                                // The wall between this cell and the one in front of it.
                                while py >= 0, v1 - (Double(py) + 0.5 - oy) <= Double(h) {
                                    let z = lower(v1 - (Double(py) + 0.5 - oy))
                                    if z < 0 { break }
                                    let p = py * W + px
                                    let shadow = dark(gx, gy, z)
                                    var sloped = false
                                    if kind >= Plan.cut {
                                        let spot = wall(room, face, x, y, z)
                                        put(p, spot.c, face, shadow: shadow, glow: spot.glow, flat: spot.flat)
                                    } else if kind > Plan.dormer {
                                        let spot = dormer(plan.wings[Int(kind - Plan.dormer) - 1], face, x, y, z)
                                        put(p, spot.c, face, shadow: shadow, glow: spot.glow, flat: spot.flat)
                                    } else {
                                        let one = plan.wings[Int(kind) - 1]
                                        let edge = face == 0 ? y == one.wing.y1 - 1 : x == one.wing.x1 - 1
                                        let over = !one.flat && z >= one.wall
                                        let roof = one.cap.color
                                        if over, ahead < part.count, part[ahead] >= Plan.cut {
                                            // Where the roof is cut open over the room.
                                            put(p, roof.mixed(Ink.ink, 0.7), face, shadow: false, flat: true)
                                        } else if over, !edge {
                                            sloped = true
                                            let row = down(z, 4)
                                            let tile = white ? snow(x, y)
                                                : z % 4 == 0 ? one.cap.line
                                                : World.scatter(down(x + y + (row % 2) * 3, 6), row) % 6 == 0 ? roof.mixed(Ink.white, 0.14) : roof
                                            put(p, tile, face, shadow: shadow)
                                        } else {
                                            let spot = wall(Int(kind) - 1, face, x, y, z)
                                            put(p, spot.c, face, shadow: shadow, glow: spot.glow, flat: spot.flat)
                                        }
                                    }
                                    near[p] = Int32(x + y + z)
                                    // Under the room the building goes on as one wall: only the room's own storey is a cut.
                                    owner[p] = kind >= Plan.cut && z >= scene.under * HallLook.storey ? 2 : sloped ? 4 : 3
                                    py -= 1
                                }
                            }
                            // The top of this cell.
                            while py >= (h > 0 ? 0 : stop), Double(py) + 0.5 - oy + Double(h) >= v0 {
                                let p = py * W + px
                                if h == 0 {
                                    lay(p, x, y)
                                } else {
                                    let flat = kind < Plan.dormer && plan.wings[Int(kind) - 1].flat
                                    let cap = kind >= Plan.cut ? look.roof : plan.wings[Int(kind > Plan.dormer ? kind - Plan.dormer : kind) - 1].cap
                                    let base: Rgb = if kind >= Plan.cut {
                                        Ink.ink
                                    } else if flat, h == plan.wings[Int(kind) - 1].wall {
                                        cap.edge
                                    } else if flat {
                                        World.scatter(x >> 1, y >> 1) % 5 == 0 ? cap.line : cap.color
                                    } else {
                                        h % 4 == 0 ? cap.line : cap.color
                                    }
                                    put(p, white && kind < Plan.cut ? snow(x, y) : base, 2, shadow: dark(cx, cy, h))
                                    near[p] = Int32(x + y + h)
                                    owner[p] = kind >= Plan.cut ? 2 : flat || kind > Plan.dormer ? 3 : 4
                                }
                                py -= 1
                            }
                            v1 = v0
                            if bx >= by {
                                cx -= 1
                                face = 1
                            } else {
                                cy -= 1
                                face = 0
                            }
                        }
                    }
                    flat(to: -.infinity)
                }
            }
        }
    }

    /// The front or the cheek of a dormer.
    private func dormer(_ part: Plan.Part, _ face: Int, _ x: Int, _ y: Int, _ z: Int) -> Spot {
        let wing = part.wing
        let every = part.cap.dormers ?? 1
        let a = mod((face == 0 ? wing.x1 - 1 - x : wing.y1 - 1 - y) - ((every - 26) >> 1), every)
        let v = z - part.wall
        if a >= 5, a < 21, v >= 4, v < 20, (face == 0) == (y > wing.y1 - 40 && wing.roof != .gableY) {
            return HallLook.Windows.Panes.sash.bar(a - 5, v - 4, 16, 16) ? Spot(c: Ink.chalk) : glass(World.scatter(x >> 5, y >> 5, 9), a - 5, v - 4, 16)
        }
        return Spot(c: v >= 21 ? part.cap.edge : part.cap.color.mixed(Ink.white, 0.12))
    }

    // MARK: Things: every one is an ellipsoid or a box, laid over what is behind it

    private func project(_ x: Double, _ y: Double, _ z: Double) -> (x: Double, y: Double) { (ox + x - y, oy + (x + y) / 2 - z) }

    private func ball(_ id: UInt16, _ X: Double, _ Y: Double, _ Z: Double, _ r: Double, _ squash: Double, _ color: (Int, Int, Int, Double) -> Rgb) {
        let m = project(X, Y, Z)
        let rz = r * squash
        let wide = (r * 1.5).rounded(.up)
        let tall = (r * 0.75 + rz + 2).rounded(.up)
        let py0 = max(0, lower(m.y - tall)), py1 = min(H - 1, lower(m.y + tall))
        let px0 = max(0, lower(m.x - wide)), px1 = min(W - 1, lower(m.x + wide))
        guard py0 <= py1, px0 <= px1 else { return }
        let A = 2 / (r * r) + 1 / (rz * rz)
        for py in py0 ... py1 {
            for px in px0 ... px1 {
                // The sight line is (x, y, z) = (cx + z, cy + z, z).
                let u = Double(px) + 0.5 - ox
                let v = Double(py) + 0.5 - oy
                let dx = v + u / 2 - X
                let dy = v - u / 2 - Y
                let B = (dx + dy) / (r * r) - Z / (rz * rz)
                let C = (dx * dx + dy * dy) / (r * r) + (Z * Z) / (rz * rz) - 1
                let D = B * B - A * C
                if D < 0 { continue }
                let z = (-B + D.squareRoot()) / A
                let x = v + u / 2 + z
                let y = v - u / 2 + z
                let depth = x + y + z
                let p = py * W + px
                if depth <= Double(near[p]) || z < 0 { continue }
                let up = (z - Z) / rz
                let lit = (-(x - X) * 0.45 + (y - Y) * 0.42) / r + up * 0.8
                near[p] = Int32(depth)
                owner[p] = id
                put(p, color(lower(x), lower(y), lower(z), up), 2, shadow: lamp.from != nil && !dull && lit < 0.05)
                if night || dull {
                    let k = 0.86 + max(0, lit) * 0.16
                    times(p, k, k, k)
                }
            }
        }
    }

    private func box(_ id: UInt16, _ X: Double, _ Y: Double, _ Z: Double, _ w: Double, _ d: Double, _ h: Double, _ color: Rgb, glow: Bool = false, snow: Bool = false) {
        let px0 = max(0, lower(project(X, Y + d, 0).x)), px1 = min(W - 1, Int(project(X + w, Y, 0).x.rounded(.up)))
        let py0 = max(0, lower(project(X, Y, Z + h).y)), py1 = min(H - 1, Int(project(X + w, Y + d, Z).y.rounded(.up)))
        guard py0 <= py1, px0 <= px1 else { return }
        for px in px0 ... px1 {
            for py in py0 ... py1 {
                let u = Double(px) + 0.5 - ox
                let v = Double(py) + 0.5 - oy
                let cx = v + u / 2
                let cy = v - u / 2
                let zy = Y + d - cy
                let zz = Z + h
                let z = min(X + w - cx, zy, zz)
                if z <= Z || cx + z < X || cy + z < Y { continue }
                let depth = cx + cy + 3 * z
                let p = py * W + px
                if depth <= Double(near[p]) { continue }
                let face = z == zz ? 2 : z == zy ? 0 : 1
                near[p] = Int32(depth)
                owner[p] = id
                put(p, snow && white && face == 2 ? Ink.snow : color, face, shadow: dark(lower(cx + z) - plan.x0, lower(cy + z) - plan.y0, lower(z)), glow: glow, flat: glow)
                if glow { lamps.append(p) }
            }
        }
    }

    /// Everything on the ground throws one hard-edged shade away from the light.
    private func shade(_ X: Double, _ Y: Double, _ Z: Double, _ r: Double) {
        guard let from = lamp.from, !dull else { return }
        let cx = X - (from.x * Z) / from.z
        let cy = Y - (from.y * Z) / from.z
        let m = project(cx, cy, 0)
        let py0 = max(0, lower(m.y - r)), py1 = min(H - 1, lower(m.y + r))
        let px0 = max(0, lower(m.x - r * 1.5)), px1 = min(W - 1, lower(m.x + r * 1.5))
        guard py0 <= py1, px0 <= px1 else { return }
        for py in py0 ... py1 {
            for px in px0 ... px1 {
                let p = py * W + px
                if owner[p] != 1 || shaded[p] { continue }
                let u = Double(px) + 0.5 - ox
                let v = Double(py) + 0.5 - oy
                let x = v + u / 2
                let y = v - u / 2
                if (x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r || dark(lower(x) - plan.x0, lower(y) - plan.y0, 0) { continue }
                shaded[p] = true
                times(p, lamp.shade * 0.96, lamp.shade * 0.98, lamp.shade * 1.06)
            }
        }
    }

    private func things() {
        let trees = woods()
        let winter = scene.season == .winter
        let posts = look.lot.lamps ?? []
        // Shadows first: they lie on the ground, under everything that stands on it.
        if !winter {
            for t in trees {
                let r = 20 * t.size
                shade(t.x, t.y, 18 * t.size, r * 1.05)
                shade(t.x + r * 0.5, t.y, 14 * t.size, r * 0.7)
            }
        }
        for at in posts { shade(at[0] + 1, at[1] + 1, 48, 4) }

        var next: UInt16 = 10
        func id() -> UInt16 {
            defer { next += 1 }
            return next
        }
        for t in trees { tree(id(), t, winter: winter) }
        let green = Greens.green
        for s in look.lot.shrubs ?? [] {
            ball(id(), s[0], s[1], 0, s[2], 1) { [white, greens] x, y, z, up in
                if white, up > 0.45, World.scatter(x >> 1, y >> 1) % 3 != 0 { return Ink.snow }
                let k = World.scatter(x >> 1, y >> 1, z >> 1) % 7
                return k == 0 ? green.1 : k == 1 ? green.2 : greens.shrub
            }
        }
        for b in look.blocks ?? [] {
            // A chimney over the room would stand in the middle of it.
            if b.z == .roof, !scene.whole, b.x < 0, b.y < 0, b.x + b.w > -Double(World.long), b.y + b.d > -Double(scene.depth) { continue }
            let own = id()
            let up = if case let .up(z) = b.z { z } else { 0.0 }
            if let each = b.each {
                for s in each ..< max(each, b.to ?? scene.storeys) { box(id(), b.x, b.y, Double(s * HallLook.storey) + up, b.w, b.d, b.h, b.color, snow: true) }
                continue
            }
            box(own, b.x, b.y, b.z == .roof ? roof(at: b.x + b.w / 2, b.y + b.d / 2) : up, b.w, b.d, b.h, b.color, snow: true)
        }
        for b in look.lot.benches ?? [] {
            let own = id()
            let along = b.run == .x
            let w = along ? 18.0 : 6
            let d = along ? 6.0 : 18
            box(own, b.x, b.y, 4, w, d, 2, Ink.bench, snow: true)
            box(own, b.x, b.y, 6, along ? w : 2, along ? 2 : d, 6, Ink.bench, snow: true)
            box(own, b.x + 1, b.y + 1, 0, 3, 3, 4, Ink.pole)
            box(own, b.x + w - 4, b.y + d - 4, 0, 3, 3, 4, Ink.pole)
        }
        for at in posts {
            let own = id()
            box(own, at[0], at[1], 0, 2, 2, 44, Ink.pole)
            box(own, at[0] - 2, at[1] - 2, 44, 6, 6, 6, Ink.lamp, glow: scene.light != .day)
            box(own, at[0] - 3, at[1] - 3, 50, 8, 8, 2, Ink.pole, snow: true)
        }
    }

    private func tree(_ id: UInt16, _ t: HallLook.Tree, winter: Bool) {
        let X = t.x, Y = t.y
        let h = 26 * t.size
        let r = 20 * t.size
        box(id, X - 2, Y - 2, 0, 5, 5, h + (winter ? r * 0.4 : 4), Ink.trunk)
        if winter {
            let limbs: [(Double, Double, Double)] = [(1, 0, 1), (-1, 0, 0.9), (0, 1, 0.8), (0, -1, 1), (0.7, 0.7, 0.7), (-0.7, -0.7, 0.8)]
            for (dx, dy, long) in limbs {
                var i = 0
                while Double(i) < r * long {
                    let n = Double(i)
                    box(id, X + dx * n, Y + dy * n, h - 6 + n, 2, 2, 3, Ink.trunk, snow: true)
                    if i > 6, i % 7 == 0 {
                        for j in 0 ..< 7 {
                            let m = Double(j)
                            box(id, X + dx * n - dy * m, Y + dy * n + dx * m, h - 4 + n + m, 1, 1, 2, Ink.trunk)
                        }
                    }
                    i += 1
                }
            }
            return
        }
        let set = t.bloom ? greens.bloom : greens.leaf
        let leaf = { (x: Int, y: Int, z: Int, _: Double) -> Rgb in
            let k = World.scatter(x >> 1, y >> 1, z >> 1) % 7
            return k == 0 ? set.1 : k == 1 ? set.2 : set.0
        }
        ball(id, X, Y, h + r, r, 0.8, leaf)
        ball(id, X + r * 0.6, Y - r * 0.2, h + r * 0.6, r * 0.7, 0.8, leaf)
        ball(id, X - r * 0.5, Y + r * 0.4, h + r * 0.7, r * 0.72, 0.8, leaf)
        ball(id, X + r * 0.1, Y + r * 0.5, h + r * 1.5, r * 0.6, 0.8, leaf)
    }

    private func roof(at x: Double, _ y: Double) -> Double {
        let cx = lower(x) - plan.x0
        let cy = lower(y) - plan.y0
        return cx < 0 || cy < 0 || cx >= plan.nx || cy >= plan.ny ? 0 : Double(plan.high[cy * plan.nx + cx])
    }

    /// The trees of the lot, and the woods further out: one to a plot of open grass, the same ones every time.
    private func woods() -> [HallLook.Tree] {
        let lot = look.lot
        guard let every = lot.woods, every > 0 else { return lot.trees }
        var out = lot.trees
        let plot = 120
        /// A tree this far under the picture still shows its top in it.
        let below = 130.0
        let bottom = Double(H) - oy + below
        // The corners of the picture, on the ground.
        let us = [-ox, Double(W) - ox]
        let vs = [Double(max(0, frame.horizon)) - oy, bottom]
        let xs = us.flatMap { u in vs.map { $0 + u / 2 } }
        let ys = us.flatMap { u in vs.map { $0 - u / 2 } }
        for gy in lower(ys.min()! / Double(plot)) ... lower(ys.max()! / Double(plot)) {
            for gx in lower(xs.min()! / Double(plot)) ... lower(xs.max()! / Double(plot)) {
                let h = World.scatter(gx, gy, 17)
                if h % every != 0 { continue }
                // The site shifts this as a signed number, so a large one steps back from its plot's corner.
                let signed = Int(Int32(truncatingIfNeeded: h))
                let x = gx * plot + 20 + (signed >> 5) % 80
                let y = gy * plot + 20 + (signed >> 12) % 80
                let v = Double(x + y) / 2
                // Not off the picture, not on a path, not in front of the open room, and not by a tree the lot has already.
                if v < Double(frame.horizon) - oy + 14 || v > bottom || abs(Double(x - y) - (Double(W) / 2 - ox)) > Double(W) / 2 + 90 { continue }
                if look.wings.contains(where: { x >= $0.x0 - 46 && x <= $0.x1 + 46 && y >= $0.y0 - 46 && y <= $0.y1 + 46 }) { continue }
                if x - y > -190, x - y < 230, v > -20, v < 200 { continue }
                if [(0, 0), (16, 0), (-16, 0), (0, 16), (0, -16)].contains(where: { lot.ground(x + $0.0, y + $0.1).kind != .lawn }) { continue }
                // Nor where its leaves would be behind a bus that goes by behind it, or over someone on a walk.
                func inFront(of at: Double, _ run: HallLook.Run, _ reach: Double) -> Bool {
                    let off = Double(run == .x ? y : x) - at
                    return off > 0 && off < reach
                }
                if let bus = lot.bus, inFront(of: bus.at, bus.run, 110) { continue }
                if (lot.folk ?? []).contains(where: { inFront(of: $0.at, $0.run, 60) }) { continue }
                if lot.trees.contains(where: { abs($0.x - Double(x)) + abs($0.y - Double(y)) < 60 }) { continue }
                out.append(HallLook.Tree(x: Double(x), y: Double(y), size: 0.9 + Double((signed >> 3) % 5) * 0.09, bloom: h % 5 == 0))
            }
        }
        // Back to front, and two as near as each other in the order they were found.
        return out.enumerated().sorted { a, b in
            let one = a.element.x + a.element.y, two = b.element.x + b.element.y
            return one == two ? a.offset < b.offset : one < two
        }.map(\.element)
    }

    // MARK: The ink line, the lamps and the far line

    private func edges() {
        let line: (UInt8, UInt8, UInt8) = night ? (14, 12, 34) : (0x0B, 0x0D, 0x1C)
        // Marked first and inked after, so a line never hides the next cell's own.
        var marked: [Int] = []
        for py in 0 ..< H {
            for px in 0 ..< W {
                let p = py * W + px
                let o = owner[p]
                if o < 2 { continue }
                let n = near[p]
                let built = o == 3 || o == 4
                for q in [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, p - W, p + W] {
                    if q < 0 || q >= W * H { continue }
                    let drop = n - near[q]
                    let same = owner[q] == o
                    // Within the building only a jump is an edge. The far side of a sloping roof falls away fast all the way, so there it takes a longer one.
                    let isEdge = built && (owner[q] == 3 || owner[q] == 4) ? drop > (same && o == 4 ? 60 : 14) : !same && drop > 0
                    if isEdge {
                        marked.append(p)
                        break
                    }
                }
            }
        }
        for p in marked {
            out[p * 4] = line.0
            out[p * 4 + 1] = line.1
            out[p * 4 + 2] = line.2
        }
    }

    private func blooms() {
        guard !lamps.isEmpty else { return }
        var bloom = [Float](repeating: 0, count: W * H)
        bloom.withUnsafeMutableBufferPointer { bloom in
            for p in lamps {
                let gx = p % W
                let gy = p / W
                if (gx + gy) % 3 != 0 { continue }
                for y in max(0, gy - 18) ... min(H - 1, gy + 18) {
                    for x in max(0, gx - 18) ... min(W - 1, gx + 18) {
                        let d = (x - gx) * (x - gx) + (y - gy) * (y - gy)
                        if d >= 324 { continue }
                        bloom[y * W + x] = max(bloom[y * W + x], d < 49 ? 0.34 : d < 144 ? 0.2 : 0.1)
                    }
                }
            }
            let k = night ? 1 : 0.5
            for p in 0 ..< W * H where bloom[p] > 0 && out[p * 4 + 3] > 0 {
                let glow = Double(bloom[p])
                out[p * 4] = byte(Double(out[p * 4]) + 255 * glow * k)
                out[p * 4 + 1] = byte(Double(out[p * 4 + 1]) + 220 * glow * k)
                out[p * 4 + 2] = byte(Double(out[p * 4 + 2]) + 78 * glow * k)
            }
        }
    }

    /// What stands along the horizon: far trees, or the town's roofs.
    private func farLine() {
        let horizon = frame.horizon
        guard horizon > 0 else { return }
        let town = look.lot.far == .town
        let far = (dull ? lamp.dull : lamp.low).mixed(Rgb(hex: town ? 0x4A5270 : 0x3C6A50), night ? 0.35 : 0.55)
        let tint = lamp.tint
        let fade = night ? 0.75 : 1
        let shown = Rgb(far.r * ((0.4 + tint.r * 0.6) * fade), far.g * ((0.4 + tint.g * 0.6) * fade), far.b * ((0.4 + tint.b * 0.6) * fade))
        for px in 0 ..< W {
            let wx = px - frame.ox
            var t = 0.0
            var window = false
            if town {
                let h = World.scatter(down(wx, 26), 5)
                t = Double(12 + h % 34 + (h % 7 == 0 ? 34 : 0))
                if mod(wx, 26) > 22 { t = 8 }
                window = mod(wx, 26) < 21 && mod(wx, 5) < 2
            } else {
                let cell = down(wx, 22)
                for i in cell - 2 ... cell + 2 {
                    let r = 15 + World.scatter(i, 5) % 15
                    let off = wx - i * 22 - World.scatter(i, 6) % 14
                    let d = r * r - off * off
                    if d > 0 { t = max(t, Double(d).squareRoot() + Double(World.scatter(i, 8) % 8)) }
                }
            }
            let top = lower(Double(horizon) - t)
            for py in max(0, top) ..< max(0, top, min(horizon, H)) {
                let o = (py * W + px) * 4
                if out[o + 3] > 0 { continue }
                let row = (py - top) % 7
                let on = window && row > 2 && row < 5 && py < horizon - 4 && (night || scene.light == .dusk)
                    && World.scatter(down(wx, 5), down(py - horizon, 7), 3) % 3 == 0
                let c = on ? Ink.lit : py == top && !town ? Ink.ink : shown
                out[o] = byte(c.r)
                out[o + 1] = byte(c.g)
                out[o + 2] = byte(c.b)
                out[o + 3] = 255
            }
        }
    }
}
