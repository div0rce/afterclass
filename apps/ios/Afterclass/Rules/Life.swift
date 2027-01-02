// What moves on the block round a hall, and what stands by its road (docs/ROOM.md §2c): where the bus stops, comes
// from and goes to, who is out on the walks, and the color of each in the light of the hour, worked out as the site
// does (apps/web/src/platform/world/life.ts). The drawings are the site's own (Life.json). `BlockLife.swift` puts them
// on the glass. Only Foundation in here. The people are nobody: they say nothing about who is here.
import Foundation

struct Life: Decodable {
    /// One color of a drawing: its cells as runs of [x, y, length].
    struct Layer: Decodable {
        let color: Rgb
        /// Keeps its color after dark.
        let glow: Bool?
        /// A bus window: lit from inside after dark.
        let pane: Bool?
        let runs: [[Int]]
    }

    struct Sprite: Decodable {
        let w: Int
        let h: Int
        /// Where the drawing's own spot on the ground is in it.
        let ox: Int
        let oy: Int
        let layers: [Layer]
    }

    /// By the way the road runs, "x" or "y".
    let bus: [String: Sprite]
    let stop: [String: Sprite]
    let post: [String: Sprite]
    /// Each of them coming and going, a step at a time.
    let people: [[[Sprite]]]

    // MARK: Where

    struct Spot: Equatable {
        var x: Double
        var y: Double
    }

    /// A way over the ground: where it starts, and how far it goes on screen.
    struct Trip: Equatable {
        let from: Spot
        let by: Spot
    }

    struct Walker: Equatable {
        let who: Int
        /// Going up the lane, back to us.
        let away: Bool
        /// Seconds the way takes, and how far along it they are to begin with, 0 to 1.
        let takes: Double
        let begun: Double
        let trip: Trip
    }

    /// Where a spot on the ground is, in cells from the room's back corner.
    static func ground(_ x: Double, _ y: Double, depth: Int, under: Int) -> Spot {
        Spot(x: 128 - Double(depth) + x - y, y: Double(128 + depth) / 2 + Double(under) * 48 + (x + y) / 2)
    }

    /// Where the bus stop and the campus board beside it stand, or nil where no bus runs.
    static func street(_ lot: HallLook.Lot, depth: Int, under: Int) -> (stop: Spot, post: Spot)? {
        guard let bus = lot.bus else { return nil }
        func spot(_ on: Double) -> Spot { bus.run == .x ? ground(on, bus.at + 31, depth: depth, under: under) : ground(bus.at - 29, on, depth: depth, under: under) }
        return (spot(bus.stop), spot(bus.stop - 72))
    }

    private static func along(_ run: HallLook.Run, _ at: Double, _ on: Double, _ depth: Int, _ under: Int) -> Spot {
        run == .x ? ground(on, at, depth: depth, under: under) : ground(at, on, depth: depth, under: under)
    }

    /// A lane as a trip on screen. It starts where the ground does: nothing walks on the sky.
    static func trip(_ lane: HallLook.Lane, depth: Int, under: Int) -> Trip {
        let top = -2 * (Double(World.horizon) + Double(128 + depth) / 2 + Double(under) * 48) + 60 - lane.at
        let from = max(lane.from, top)
        let a = along(lane.run, lane.at, from, depth, under), b = along(lane.run, lane.at, max(from, lane.to), depth, under)
        return Trip(from: a, by: Spot(x: b.x - a.x, y: b.y - a.y))
    }

    /// The bus: where it stops, and how far off it comes from and goes to.
    static func ride(_ bus: HallLook.Bus, depth: Int, under: Int) -> (stop: Spot, in: Spot, out: Spot) {
        func part(_ from: Double, _ to: Double) -> Spot { trip(HallLook.Lane(run: bus.run, at: bus.at, from: from, to: to), depth: depth, under: under).by }
        return (along(bus.run, bus.at, bus.stop, depth, under), part(bus.from, bus.stop), part(bus.stop, bus.to))
    }

    /// Who is out: most by day, one on each walk at night, nobody in the rain but at the stop.
    static func walkers(_ lot: HallLook.Lot, _ light: Sky.Light, _ weather: Sky.Weather, depth: Int, under: Int) -> [Walker] {
        let wet = weather == .rain || weather == .snow
        let many = wet || light == .night ? 1 : light == .day ? 3 : 2
        return (lot.folk ?? []).enumerated().flatMap { l, lane in
            (0 ..< many).map { i in
                let away = (i + l) % 2 == 1, n = l * 3 + i
                // The two ways keep apart on the walk.
                let trip = trip(HallLook.Lane(run: lane.run, at: lane.at + (away ? -5 : 5), from: lane.from, to: lane.to), depth: depth, under: under)
                let takes = max(20, (hypot(trip.by.x, trip.by.y) / Double(11 + (n % 3) * 2)).rounded())
                return Walker(who: n, away: away, takes: takes, begun: Double((n * 37 + 18) % 100) / 100, trip: trip)
            }
        }
    }

    // MARK: What it looks like

    /// A drawing's color in the light of the hour.
    static func ink(_ layer: Layer, _ light: Sky.Light, _ weather: Sky.Weather) -> Rgb {
        if layer.glow == true { return layer.color }
        if layer.pane == true, light == .night || light == .dusk { return Rgb(hex: 0xFFD77A) }
        let tint = World.tint(light, weather)
        return Rgb((layer.color.r * tint.r).rounded(), (layer.color.g * tint.g).rounded(), (layer.color.b * tint.b).rounded())
    }

    static func paint(_ sprite: Sprite, _ light: Sky.Light, _ weather: Sky.Weather) -> Painting {
        var bytes = [UInt8](repeating: 0, count: sprite.w * sprite.h * 4)
        for layer in sprite.layers {
            let ink = ink(layer, light, weather), rgba = [UInt8(ink.r), UInt8(ink.g), UInt8(ink.b), 255]
            for run in layer.runs where run.count == 3 {
                for x in run[0] ..< run[0] + run[2] {
                    let at = (run[1] * sprite.w + x) * 4
                    for i in 0 ..< 4 { bytes[at + i] = rgba[i] }
                }
            }
        }
        return Painting(w: sprite.w, h: sprite.h, bytes: bytes)
    }
}
