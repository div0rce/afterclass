// What is built into every room, drawn by rule as the site draws it (apps/web/src/platform/room-fixed.ts):
// the window with the campus's own sky, season and weather in it, and the corkboard. CI compares every
// window there can be with the site's, cell for cell.
import Foundation

extension Room {
    enum Season: String, Decodable, CaseIterable { case winter, spring, summer, fall }
    enum Light: String, Decodable, CaseIterable { case dawn, day, dusk, night }
    enum Weather: String, Decodable, CaseIterable { case clear, cloud, rain, snow }

    /// What the window shows. With no report of the weather it is clear, the moon is up at night and a winter is white.
    struct Outlook: Hashable {
        var season: Season
        var light: Light
        var weather: Weather?
        /// Snow is lying.
        var white: Bool?
        var moon = false

        var gray: Bool { weather != nil && weather != .clear }

        enum Fall { case snow, rain, leaves }
        /// What falls past the window.
        var falls: Fall? {
            if weather == .snow || (weather == nil && season == .winter) { return .snow }
            if weather == .rain { return .rain }
            return season == .fall && !gray ? .leaves : nil
        }
    }

    /// A drawing in the making: a color to a cell.
    private struct Easel {
        static let ink: UInt32 = 0x0B0D1C
        let w: Int
        let h: Int
        var cells: [UInt32?]

        init(_ w: Int, _ h: Int) {
            (self.w, self.h) = (w, h)
            cells = Array(repeating: nil, count: w * h)
        }

        subscript(x: Int, y: Int) -> UInt32? { x >= 0 && y >= 0 && x < w && y < h ? cells[y * w + x] : nil }

        /// The nearest cell, halves going up, as the site rounds.
        mutating func put(_ x: Double, _ y: Double, _ color: UInt32) {
            let row = Int((y + 0.5).rounded(.down)), col = Int((x + 0.5).rounded(.down))
            if x >= 0, x < Double(w), col < w, row >= 0, row < h { cells[row * w + col] = color }
        }

        mutating func fill(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ color: UInt32) {
            for j in y ..< y + h { for i in x ..< x + w { put(Double(i), Double(j), color) } }
        }

        /// A ball lit from the upper left, in the shades `from` on: the later the hour, the deeper.
        mutating func ball(_ cx: Double, _ cy: Double, _ r: Double, _ ramp: [UInt32], _ from: Int = 0) {
            for y in stride(from: (cy - r).rounded(.down), through: cy + r, by: 1) {
                for x in stride(from: (cx - r).rounded(.down), through: cx + r, by: 1) {
                    let u = (x - cx) / r, v = (y - cy) / r
                    if u * u + v * v > 1 { continue }
                    let lit = -(u * 0.6 + v * 0.8)
                    put(x, y, ramp[min(4, from + (lit > 0.45 ? 0 : lit > -0.15 ? 1 : 2))])
                }
            }
        }

        var done: Cells {
            var palette: [UInt32] = []
            var known: [UInt32: UInt8] = [:]
            let at = cells.map { color -> UInt8 in
                guard let color else { return Cells.clear }
                if let n = known[color] { return n }
                let n = UInt8(palette.count)
                palette.append(color)
                known[color] = n
                return n
            }
            return Cells(w: w, h: h, palette: palette, at: at)
        }
    }

    /// The furniture's own white and wood: an edge in the light, a top, a lit side, a shaded side, a crease.
    static let white: [UInt32] = [0xFFFFFF, 0xF7F4EA, 0xD8D4E6, 0xA6A5C8, 0x6D6F9A]
    static let wood: [UInt32] = [0xEFB877, 0xD1925A, 0xAB6737, 0x7C4425, 0x4E2817]
    private static let bark: [UInt32] = [0xAB6737, 0x7C4425, 0x4E2817, 0x34203A, 0x1F1530]
    private static let leaves: [Season: [UInt32]] = [
        .spring: [0xFFE6EF, 0xFFB7D3, 0xFB7FAE, 0xC94F86, 0x7F2B62],
        .summer: [0xD3F77A, 0x86DD58, 0x3FB35A, 0x237F52, 0x154F40],
        .fall: [0xFFD97A, 0xFFA23F, 0xEE6F1F, 0xB94814, 0x702A18],
    ]
    /// The sky from the top down, a band at a time.
    private static let clearSky: [Light: [UInt32]] = [
        .dawn: [0x7B7FE0, 0xA98BE0, 0xE095C4, 0xFFB0A0, 0xFFD08F, 0xFFE9B0],
        .day: [0x4BB7F0, 0x6FCDF7, 0x8EDBFA, 0xAEE8FB, 0xC9F2FC, 0xE3FBFF],
        .dusk: [0x3B2A86, 0x6A35A8, 0xA8429F, 0xE85A86, 0xFF8A55, 0xFFC163],
        .night: [0x0D1033, 0x121644, 0x181D55, 0x1F2566, 0x283077, 0x343C88],
    ]
    private static let graySky: [Light: [UInt32]] = [
        .dawn: [0x737A94, 0x8088A0, 0x8F95AA, 0x9FA3B3, 0xADAEBB, 0xB9B8C2],
        .day: [0x8D9AAB, 0x9BA7B6, 0xA9B4C1, 0xB6C0CB, 0xC2CBD4, 0xCFD6DD],
        .dusk: [0x4A4E6C, 0x565A78, 0x6B6780, 0x807586, 0x958389, 0xA8948F],
        .night: [0x0B0E22, 0x111530, 0x171C3B, 0x1D2345, 0x232B4E, 0x2A3258],
    ]
    private static let lawn: [Light: [UInt32]] = [.dawn: [0x7FC96A, 0x4F9F5C, 0x35784F], .day: [0x9BE86A, 0x5FCB5C, 0x37A052], .dusk: [0x6C8F58, 0x466A52, 0x2F4A4C], .night: [0x2F5A5C, 0x22434E, 0x182F40]]
    private static let snow: [Light: [UInt32]] = [.dawn: [0xFFF0F0, 0xF0CFE0, 0xC9A8D0], .day: [0xFFFFFF, 0xDCECFA, 0xB4CBE8], .dusk: [0xDCB8DC, 0xA884C4, 0x7A5AA6], .night: [0x8F9BD6, 0x6672B4, 0x485292]]
    /// A winter lawn with no snow on it.
    private static let bare: [Light: [UInt32]] = [.dawn: [0xB8AB8C, 0x948F74, 0x6F715D], .day: [0xC3CF9F, 0xA0B48A, 0x7F9874], .dusk: [0x7D7763, 0x5C5C52, 0x414446], .night: [0x3C4C55, 0x2B3944, 0x1D2935]]
    private static let suns: [Light: [UInt32]] = [.day: [0xFFFBE0, 0xFFF3A6, 0xFFE163, 0xF7C948, 0xF7B928], .dawn: [0xFFFDF0, 0xFFF3C4, 0xFFE09A, 0xFFCF80, 0xFFBF70], .dusk: [0xFFF0B0, 0xFFD57A, 0xFFB050, 0xFF9040, 0xFF7A3A]]
    private static let clouds: [Light: [UInt32]] = [.day: [0xFFFFFF, 0xFFFFFF, 0xE3F4FD, 0xC6E4F7, 0xA8D2EE], .dawn: [0xFFF2EA, 0xFFDCD2, 0xF6BCC6, 0xD89AC0, 0xB080B8], .dusk: [0xFFB49A, 0xF08098, 0xB8589C, 0x84409A, 0x5C308A]]

    private typealias Round = (x: Double, y: Double, r: Double)

    /// The window, two cells to one of the room: the sky for the hour, the lawn, one tree that keeps the season, and a white frame.
    static func windowArt(_ look: Outlook) -> Cells {
        let side = 64
        let (x0, y0, x1, y1) = (5, 5, 59, 53)
        let light = look.light
        let white = look.weather == nil ? look.season == .winter : look.white == true
        let sky = (look.gray ? graySky : clearSky)[light]!
        let deep = light == .night ? 2 : light == .dusk ? 1 : 0
        let horizon = 41
        var on = Easel(side, side)
        for y in y0 ..< y1 {
            for x in x0 ..< x1 {
                let band = (Double(y - y0) / Double(horizon - y0)) * Double(sky.count) + ((x + y) % 2 == 0 ? 0.22 : -0.22) - 0.5
                on.put(Double(x), Double(y), sky[max(0, min(sky.count - 1, Int((band + 0.5).rounded(.down))))])
            }
        }
        if look.gray {
            // Low cloud from side to side, a shade off the sky behind it.
            let cloud = [sky[5], sky[4], sky[3], sky[2], sky[1]]
            let banks: [Round] = [(9, 12, 4), (15, 10, 5), (22, 12, 4.4), (27, 13, 3), (38, 17, 3.4), (44, 15, 5), (51, 17, 4.4), (56, 18, 3), (12, 26, 3), (18, 25, 3.6), (24, 26, 2.6)]
            for bank in banks { on.ball(bank.x, bank.y, bank.r, cloud) }
        } else if light == .night {
            for (x, y) in [(9, 9), (16, 14), (22, 8), (37, 9), (52, 24), (12, 24), (27, 18), (55, 10), (36, 22)] { on.put(Double(x), Double(y), (x + y) % 3 == 0 ? 0xFFF6BD : 0xC6D0FF) }
            if look.moon || look.weather == nil {
                on.ball(46, 15, 5.5, [0xFFFDF0, 0xFFF6BD, 0xF0DC9A, 0xD0B880, 0xA08C70])
                for (x, y) in [(45.0, 14.0), (48, 17), (44, 18)] { on.put(x, y, 0xD0B880) }
            }
        } else {
            on.ball(46, light == .day ? 14 : 32, 5.5, suns[light]!)
            let banks: [Round] = [(13, 15, 3.4), (18, 13, 4.4), (23, 15, 3.6), (37, 24, 2.6), (41, 23, 3.4), (45, 25, 2.6)]
            for bank in banks { on.ball(bank.x, bank.y, bank.r, clouds[light]!) }
        }
        // The lawn, under snow when it lies.
        let ground = (white ? snow : look.season == .winter ? bare : lawn)[light]!
        let (near, mid, far) = (ground[0], ground[1], ground[2])
        for x in x0 ..< x1 {
            let top = horizon - Int((1.6 * sin(Double(x - 8) / 9) + 0.5).rounded(.down))
            for y in top ..< y1 { on.put(Double(x), Double(y), y == top ? near : y < top + 4 ? mid : (x * 3 + y * 7) % 17 == 0 ? near : y > 49 ? far : mid) }
        }
        // The tree.
        on.fill(19, 33, 3, 14, bark[1 + deep])
        on.fill(21, 33, 1, 14, bark[2 + deep])
        on.fill(17, 46, 7, 1, far)
        if let leaves = leaves[look.season] {
            let crown: [Round] = [(14, 32, 5), (27, 32, 5), (20, 34, 5.4), (16, 26, 5.4), (25, 26, 5.4), (20.5, 22, 5.6)]
            for part in crown { on.ball(part.x, part.y, part.r, leaves, deep) }
            if look.season == .fall { for (x, y) in [(12.0, 45.0), (16, 48), (25, 46), (29, 49), (22, 50), (33, 46)] { on.put(x, y, leaves[1 + deep]) } }
            if look.season == .spring { for (x, y) in [(33.0, 46.0), (39, 49), (47, 45), (53, 48), (30, 50)] { on.put(x, y, leaves[deep]) } }
        } else {
            let limbs: [(Double, Double, Double, Double)] = [(20, 34, 12, 24), (20, 33, 28, 23), (20, 34, 20, 20), (15, 28, 11, 29), (25, 27, 30, 28), (20, 26, 16, 20), (20, 25, 24, 19)]
            for limb in limbs {
                var t = 0.0
                while t <= 1 {
                    let x = limb.0 + (limb.2 - limb.0) * t, y = limb.1 + (limb.3 - limb.1) * t
                    on.put(x, y, bark[1 + deep])
                    if white, t > 0.35 { on.put(x, y - 1, near) }
                    t += 0.05
                }
            }
        }
        // The frame and its bars, lit from the upper left, and the shadow they throw on the glass.
        let w = Room.white
        on.fill(x0, y0, x1 - x0, 1, sky[light == .night ? 0 : 1])
        on.fill(1, 1, side - 2, 4, w[1])
        on.fill(1, 1, side - 2, 1, w[0])
        on.fill(1, 4, side - 2, 1, w[3])
        on.fill(1, 1, 4, 55, w[1])
        on.fill(1, 1, 1, 55, w[0])
        on.fill(4, 5, 1, 48, w[3])
        on.fill(59, 4, 4, 52, w[2])
        on.fill(59, 5, 1, 48, w[0])
        on.fill(62, 2, 1, 54, w[3])
        on.fill(30, 5, 4, 48, w[1])
        on.fill(30, 5, 1, 48, w[0])
        on.fill(33, 5, 1, 48, w[3])
        on.fill(5, 28, 54, 3, w[1])
        on.fill(5, 28, 54, 1, w[0])
        on.fill(5, 30, 54, 1, w[3])
        on.fill(30, 28, 4, 3, w[1])
        // The sill, wider than the window.
        on.fill(1, 53, side - 2, 5, w[1])
        on.fill(1, 53, side - 2, 1, w[0])
        on.fill(1, 57, side - 2, 1, w[3])
        on.fill(3, 58, side - 6, 4, w[2])
        on.fill(3, 58, side - 6, 1, w[4])
        on.fill(3, 61, side - 6, 1, w[3])
        if white {
            for x in 5 ..< 59 where x < 30 || x > 33 {
                let top = 53 - Int((1.4 + sin(Double(x) / 3.4) + 0.5).rounded(.down))
                for y in stride(from: top, to: 53, by: 1) { on.put(Double(x), Double(y), snow[light]![0]) }
            }
        }
        // An ink line round it all.
        let drawn = on
        for y in 0 ..< side {
            for x in 0 ..< side where drawn[x, y] == nil {
                if [(1, 0), (-1, 0), (0, 1), (0, -1)].contains(where: { drawn[x + $0, y + $1].map { $0 != Easel.ink } ?? false }) { on.put(Double(x), Double(y), Easel.ink) }
            }
        }
        return on.done
    }

    /// The corkboard: a wood frame like the bed's and cork that is never quite even.
    static let corkArt: Cells = {
        let side = 64
        var on = Easel(side, side)
        on.fill(0, 0, side, side, Easel.ink)
        on.fill(1, 1, side - 2, side - 2, wood[1])
        on.fill(1, 1, side - 2, 1, wood[0])
        on.fill(1, 1, 1, side - 2, wood[0])
        on.fill(1, side - 2, side - 2, 1, wood[3])
        on.fill(side - 2, 1, 1, side - 2, wood[3])
        for (x, y) in [(2, 2), (58, 2), (2, 58), (58, 58)] {
            for i in 0 ..< 4 { on.put(Double(x + i), Double(y + ((x < 30) == (y < 30) ? i : 3 - i)), wood[2]) }
        }
        on.fill(5, 5, side - 10, side - 10, Easel.ink)
        for y in 6 ..< side - 6 {
            for x in 6 ..< side - 6 {
                let n = sin(Double(x) * 12.9898 + Double(y) * 78.233) * 43758.5453
                let speck = n - n.rounded(.down)
                on.put(Double(x), Double(y), y < 8 || x < 7 ? 0xA8713E : speck > 0.93 ? 0xA06A3A : speck < 0.06 ? 0xE8BF8C : 0xD2A06A)
            }
        }
        return on.done
    }()

    /// What falls past the window: runs of the window's own cells, moved a cell down four times over.
    static let falling: [Outlook.Fall: (color: UInt32, runs: [(x: Int, y: Int, w: Int, h: Int)])] = [
        .snow: (0xFFFFFF, [(9, 13, 2, 2), (17, 34, 1, 1), (24, 17, 1, 1), (12, 41, 1, 1), (26, 38, 2, 2), (38, 13, 1, 1), (44, 34, 2, 2), (52, 18, 2, 2), (55, 40, 1, 1), (37, 40, 1, 1), (48, 9, 1, 1), (20, 8, 1, 1)]),
        .rain: (0xCFE2FF, [(9, 8, 1, 5), (15, 20, 1, 5), (22, 9, 1, 5), (26, 32, 1, 5), (11, 36, 1, 5), (19, 41, 1, 4), (37, 12, 1, 5), (43, 34, 1, 5), (49, 8, 1, 5), (54, 18, 1, 5), (56, 38, 1, 5), (39, 40, 1, 5)]),
        .leaves: (0xFFA23F, [(26, 36, 2, 1), (12, 39, 1, 2), (36, 38, 2, 1), (28, 42, 1, 1)]),
    ]
}
