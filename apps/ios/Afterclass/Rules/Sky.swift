// The sky over a campus, as the room's answer carries it (packages/core/src/room/sky.ts), and where things
// stand in it (apps/web/src/platform/world/sky.ts). What the clouds, stars and falling weather are made of is
// `World.json`, written from the site's own. No views here, so the checks can run it without a phone.
import Foundation

/// The server works the sky out from the campus's clock, place and weather. The app only draws it.
struct Sky: Decodable, Equatable, Sendable {
    enum Season: String, Lenient, Sendable {
        case winter, spring, summer, fall
        static let plain = Season.summer
    }
    enum Light: String, Lenient, Sendable {
        case dawn, day, dusk, night
        static let plain = Light.day
    }
    enum Weather: String, Lenient, Sendable {
        case clear, cloud, rain, snow
        static let plain = Weather.clear
    }
    struct Moon: Decodable, Equatable, Sendable {
        /// How far along its way it is, 0 rising and 1 setting.
        let at: Double
        /// How much of its month has gone: 0 is new, 0.5 full.
        let phase: Double
    }

    let season: Season
    let light: Light
    /// Nil when there is no report: a window draws a plain season then (`Room.Outlook`).
    let weather: Weather?
    private let white: Bool?
    /// How far along its way the sun is. Nil when it is down.
    let sun: Double?
    let moon: Moon?

    var air: Weather { weather ?? .clear }
    /// Snow is lying.
    var snowy: Bool { white ?? false }

    /// Which of the clouds' colors the hour and the weather give them.
    var puff: String {
        if light == .night { return "night" }
        if air == .clear { return light == .day ? "day" : "low" }
        return light == .day ? "gray" : "dusky"
    }

    /// What is falling, if anything: the weather's rain or snow, and in a clear spring or fall a few petals or leaves.
    var falling: String? {
        switch air {
        case .rain, .snow: air.rawValue
        case .cloud: nil
        case .clear: light == .night ? nil : season == .spring ? "petals" : season == .fall ? "leaves" : nil
        }
    }
}

/// What the screen shows, in art cells from the room's back corner.
struct Seen: Equatable, Sendable {
    let x0: Double
    let y0: Double
    let x1: Double
    let y1: Double

    struct Square: Hashable, Sendable {
        let x: Int
        let y: Int
    }

    /// The squares that cover it and a little more, nearest the middle first. None lie wholly over the
    /// horizon's trees, where there is only sky.
    var squares: [Square] {
        let side = Double(World.square)
        let near = 40.0
        func from(_ v: Double) -> Int { Int(((v - near) / side).rounded(.down)) }
        func to(_ v: Double) -> Int { Int(((v + near) / side).rounded(.up)) }
        let xs = from(x0) ..< max(from(x0), to(x1))
        let ys = max(from(y0), -4) ..< max(from(y0), -4, to(y1))
        let mx = (x0 + x1) / 2, my = (y0 + y1) / 2
        func far(_ s: Square) -> Double {
            let dx = (Double(s.x) + 0.5) * side - mx, dy = (Double(s.y) + 0.5) * side - my
            return dx * dx + dy * dy
        }
        return ys.flatMap { y in xs.map { Square(x: $0, y: y) } }.sorted { far($0) < far($1) }
    }
}

/// Where the sky hangs: over the middle of what is seen, wherever the room is dragged, because it is far
/// away; and larger from across the street, so the sun is the sun there too and not a dot.
struct Far: Equatable {
    let x: Double
    let scale: Double
    /// How wide the sun's way across is, in cells.
    let span: Double

    init(_ seen: Seen) {
        x = (seen.x0 + seen.x1) / 2
        scale = min(3, max(1, (-Double(World.horizon) - seen.y0) / 130))
        // In steps: the sky is not laid out again for every pixel of a pinch.
        span = min(420, max(160, ((seen.x1 - seen.x0) * 0.75 / scale / 20 + 0.5).rounded(.down) * 20))
    }

    /// Where a body stands on its way, in cells from the middle of the horizon: up from the left, over, and down to the right.
    func spot(_ at: Double) -> (x: Int, y: Int) {
        (Self.round((at - 0.5) * span), Self.round(-14 - sin(at * .pi) * 46))
    }

    /// The lit part of the moon, a row at a time, on a disc `r` cells in radius.
    static func moon(_ phase: Double, r: Int) -> [Run] {
        let edge = cos(phase * 2 * .pi)
        return (0 ..< r * 2).compactMap { y in
            let half = halfWidth(y, r)
            // It waxes from the right and wanes to the left, as seen from north of the equator.
            let (a, b) = phase < 0.5 ? (half * edge, half) : (-half, -half * edge)
            let from = round(Double(r) + a), to = round(Double(r) + b)
            return to > from ? Run(y: y, from: from, to: to) : nil
        }
    }

    /// A whole disc, the same way.
    static func disc(_ r: Int) -> [Run] {
        (0 ..< r * 2).map { y in
            let half = round(halfWidth(y, r))
            return Run(y: y, from: r - half, to: r + half)
        }
    }

    struct Run: Equatable, Decodable {
        let y: Int
        let from: Int
        let to: Int
    }

    private static func halfWidth(_ y: Int, _ r: Int) -> Double {
        let up = Double(y - r) + 0.5
        return max(0, Double(r * r) - up * up).squareRoot()
    }

    /// The nearest whole number, a half upward, as the site rounds.
    private static func round(_ v: Double) -> Int { Int((v + 0.5).rounded(.down)) }
}

/// `World.json`: the made-up hall of a player who would rather not say, and what the sky is made of.
struct SkyArt: Decodable {
    struct Bands: Decodable {
        /// Four flat colors from the top of the sky down to the horizon, in a clear hour and in a gray one.
        let sky: [Rgb]
        let dull: [Rgb]
    }
    struct Cloud: Decodable {
        let x: Double
        let y: Double
        /// Where each row starts and how long it is, three cells to a row.
        let rows: [[Double]]
        /// Seconds there and back.
        let slow: Double
    }
    struct Fall: Decodable {
        let w: Double
        let h: Double
        let near: String
        let far: String
        let ink: [Rgb]
        let slow: [Double]
    }

    /// The sun's face and the light on it, both again when it is low, and the moon's and the stars' colors.
    struct Paints: Decodable {
        let sun, glint, lowSun, lowGlint, dark, moon, seas, star, bright: Rgb
    }

    let plain: HallLook
    let bands: [String: Bands]
    let clouds: [Cloud]
    /// A cloud's color and its shade.
    let puffs: [String: [Rgb]]
    let paint: Paints
    let stars: String
    let bright: String
    let glint: String
    let rays: String
    let seas: String
    let falls: [String: Fall]
}

/// The site's pixel drawings are paths of straight runs: `M` to a place, `h` and `v` along, `z` closed.
enum Runs {
    enum Step: Equatable {
        case move(Double, Double)
        case line(Double, Double)
        case close
    }

    static func steps(_ path: String) -> [Step] {
        var out: [Step] = []
        var x = 0.0, y = 0.0
        var rest = Substring(path)
        func number() -> Double {
            rest = rest.drop { $0 == " " || $0 == "," }
            let digits = rest.prefix { $0 == "-" || $0 == "." || $0.isNumber }
            rest = rest.dropFirst(digits.count)
            return Double(digits) ?? 0
        }
        while let mark = rest.popFirst() {
            switch mark {
            case "M":
                x = number()
                y = number()
                out.append(.move(x, y))
            case "h":
                x += number()
                out.append(.line(x, y))
            case "v":
                y += number()
                out.append(.line(x, y))
            case "z":
                out.append(.close)
            default:
                continue
            }
        }
        return out
    }
}

extension Sky {
    /// The same season at noon or at night with nothing falling, for a picture that is looked at for days.
    func settled(night: Bool) -> Sky {
        Sky(season: season, light: night ? .night : .day, weather: .clear, white: white, sun: night ? nil : 0.5, moon: night ? moon ?? Moon(at: 0.4, phase: 0.5) : nil)
    }
}
