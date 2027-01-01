// What the sides of Quad's war are trying to draw, in code: plans, never pictures that land. A port of
// apps/web/src/components/campus-art.ts; apps/ios/Checks holds the two together, pixel for pixel. Only
// Foundation in here, so the checks can run it without a phone.
import Foundation

enum MuralArt {
    /// The next lot, from 0 up to 1.
    typealias Lots = () -> Double

    struct Work {
        let name: String
        let group: String
        let make: (Lots) -> Pad
    }

    /// A color is its index in Quad's palette. This one is no color.
    static let clear: UInt8 = 255

    /// A color as the picture's memory holds it: red in the lowest byte, always opaque.
    static func rgb(_ hex: UInt32) -> UInt32 { 0xFF00_0000 | (hex & 0xFF) << 16 | (hex & 0xFF00) | hex >> 16 & 0xFF }

    static func pick<T>(_ items: [T], _ lots: Lots) -> T { items[Int(lots() * Double(items.count))] }

    /// Quad's palette (packages/config/src/palette.ts), in its order.
    static let palette: [UInt32] = [
        0xFFFFFF, 0x000000, 0xCC0033, 0x1D70B8, 0x2E8B57, 0xF4C20D, 0xC9CDD4, 0x8B939E,
        0x4C515A, 0x23262B, 0xFF6B6B, 0xA11212, 0x5A1A1A, 0xFF9F45, 0xE0670A, 0xFFD43B,
        0xFFF1A8, 0xBFE05A, 0x0E6B45, 0x5BE0C8, 0x19B3C9, 0x2E9BE6, 0x1A3FA0, 0x122A66,
        0xB79BFF, 0x8A5CF5, 0x6B3FD4, 0x46217A, 0xFF8FC8, 0xE0459E, 0x9C5A2A, 0xF4C7A1,
    ].map(rgb)
    /// The next color down for each, for the shaded side of a drawing.
    private static let dark: [UInt8] = [
        6, 1, 11, 23, 18, 13, 7, 8, 9, 1, 2, 12, 1, 14, 30, 13, 31, 4, 9, 20, 3, 3, 23, 1, 25, 26, 27, 1, 29, 27, 12, 13,
    ]

    // MARK: Letters: 5 by 7, one byte per row.

    private static let glyphs: [Character: [UInt8]] = {
        let latin = [
            "0e11111f111111", "1e11111e11111e", "0f10101010100f", "1e11111111111e", "1f10101e10101f", "1f10101e101010",
            "0e11101711110e", "1111111f111111", "0e04040404040e", "0702020212120c", "11121418141211", "1010101010101f",
            "111b1515111111", "11191915131311", "0e11111111110e", "1e11111e101010", "0e11111115120d", "1e11111e141211",
            "0f10100e01011e", "1f040404040404", "1111111111110e", "11111111110a04", "11111115151b11", "11110a040a1111",
            "11110a04040404", "1f01020408101f",
        ]
        let digits = [
            "0e11131519110e", "040c040404040e", "0e11010204081f", "1f02040201110e", "02060a121f0202", "1f101e0101110e",
            "0608101e11110e", "1f010204080808", "0e11110e11110e", "0e11110f01020c",
        ]
        let other: [Character: String] = [
            "Γ": "1f101010101010", "Δ": "04040a0a11111f", "Θ": "0e11111f11110e", "Λ": "040a0a11111111", "Π": "1f111111111111",
            "Σ": "1f10080408101f", "Φ": "040e1515150e04", "Ψ": "1515150e040404", "Ω": "0e1111110a0a1b",
            " ": "00000000000000", ">": "08040201020408", "_": "0000000000001f", "-": "0000001f000000", "!": "04040404040004",
        ]
        var all = other
        for (letter, code) in zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", latin) { all[letter] = code }
        for (digit, code) in zip("0123456789", digits) { all[digit] = code }
        return all.mapValues { code in
            let marks = Array(code)
            return stride(from: 0, to: marks.count, by: 2).map { UInt8(String(marks[$0 ... $0 + 1]), radix: 16)! }
        }
    }()

    private static func width(_ text: String) -> Int { text.count * 6 - 1 }

    // MARK: A drawing.

    struct Pad {
        let w: Int
        let h: Int
        private(set) var px: [UInt8]

        init(_ w: Int, _ h: Int) {
            self.w = w
            self.h = h
            px = Array(repeating: clear, count: w * h)
        }

        func get(_ x: Int, _ y: Int) -> UInt8 { x >= 0 && y >= 0 && x < w && y < h ? px[y * w + x] : clear }

        mutating func set(_ x: Int, _ y: Int, _ c: UInt8) {
            if x >= 0, y >= 0, x < w, y < h { px[y * w + x] = c }
        }

        mutating func rect(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ c: UInt8) {
            for j in 0 ..< max(h, 0) { for i in 0 ..< max(w, 0) { set(x + i, y + j, c) } }
        }

        mutating func ring(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ c: UInt8) {
            rect(x, y, w, 1, c)
            rect(x, y + h - 1, w, 1, c)
            rect(x, y, 1, h, c)
            rect(x + w - 1, y, 1, h, c)
        }

        /// A filled circle about the middle of a pixel; `d` is twice its radius, so everything stays whole numbers.
        mutating func disc(_ cx: Int, _ cy: Int, _ d: Int, _ c: UInt8) {
            for y in 0 ..< h { for x in 0 ..< w where 4 * ((x - cx) * (x - cx) + (y - cy) * (y - cy)) <= d * d { set(x, y, c) } }
        }

        mutating func text(_ words: String, _ x: Int, _ y: Int, _ c: UInt8) {
            for (n, letter) in words.enumerated() {
                for (row, bits) in (glyphs[letter] ?? glyphs[" "]!).enumerated() {
                    for col in 0 ..< 5 where bits & (16 >> UInt8(col)) != 0 { set(x + n * 6 + col, y + row, c) }
                }
            }
        }

        /// Ink the silhouette's rim, the way crews outline their art against the neighbors.
        mutating func outline(_ c: UInt8) {
            let was = self
            for y in 0 ..< h {
                for x in 0 ..< w where was.get(x, y) != clear {
                    if was.get(x - 1, y) == clear || was.get(x + 1, y) == clear || was.get(x, y - 1) == clear || was.get(x, y + 1) == clear { set(x, y, c) }
                }
            }
        }

        /// One color gives way to its darker one towards the bottom, in a checker and then whole.
        mutating func shade(_ c: UInt8) {
            for y in 0 ..< h {
                for x in 0 ..< w where get(x, y) == c && (y * 6 > h * 5 || (y * 3 > h * 2 && (x + y) % 2 == 0)) { set(x, y, dark[Int(c)]) }
            }
        }

        mutating func blit(_ s: Pad, _ x: Int, _ y: Int) {
            for j in 0 ..< s.h {
                for i in 0 ..< s.w {
                    let c = s.px[j * s.w + i]
                    if c != clear { set(x + i, y + j, c) }
                }
            }
        }
    }

    /// Twice the size with its slants and curves drawn in at the new grain (the Scale2x rule), not in blocks of four.
    private static func finer(_ s: Pad) -> Pad {
        var p = Pad(s.w * 2, s.h * 2)
        for y in 0 ..< s.h {
            for x in 0 ..< s.w {
                let c = s.get(x, y), up = s.get(x, y - 1), down = s.get(x, y + 1), left = s.get(x - 1, y), right = s.get(x + 1, y)
                let turn = up != down && left != right
                p.set(x * 2, y * 2, turn && left == up ? left : c)
                p.set(x * 2 + 1, y * 2, turn && up == right ? right : c)
                p.set(x * 2, y * 2 + 1, turn && left == down ? left : c)
                p.set(x * 2 + 1, y * 2 + 1, turn && down == right ? right : c)
            }
        }
        return p
    }

    private static func words(_ text: String, _ c: UInt8, _ times: Int) -> Pad {
        var p = Pad(width(text), 7)
        p.text(text, 0, 0, c)
        for _ in 0 ..< times { p = finer(p) }
        return p
    }

    private static func stack(_ pads: [Pad], across: Bool, gap: Int = 1) -> Pad {
        let long = pads.reduce(gap * (pads.count - 1)) { $0 + (across ? $1.w : $1.h) }
        let wide = pads.map { across ? $0.h : $0.w }.max()!
        var p = across ? Pad(long, wide) : Pad(wide, long)
        var at = 0
        for s in pads {
            if across { p.blit(s, at, (wide - s.h) >> 1) } else { p.blit(s, (wide - s.w) >> 1, at) }
            at += (across ? s.w : s.h) + gap
        }
        return p
    }

    private static let ink: [Character: UInt8] = [
        "k": 1, "w": 0, "r": 2, "R": 11, "m": 12, "o": 14, "a": 13, "y": 15, "Y": 16, "g": 4, "G": 18, "l": 17, "b": 21, "B": 22, "N": 23, "c": 19, "C": 20,
        "p": 27, "v": 25, "V": 24, "P": 28, "M": 29, "n": 30, "t": 31, "s": 7, "S": 6, "d": 8, "D": 9, "q": 10,
    ]

    private static func grid(_ rows: [String]) -> Pad {
        var p = Pad(rows.map(\.count).max()!, rows.count)
        for (y, row) in rows.enumerated() { for (x, mark) in row.enumerated() { p.set(x, y, ink[mark] ?? clear) } }
        return p
    }

    // MARK: Crests, signs and buses.

    /// Greek letters on their org's field: a flag, shield, pennant or badge, small or large.
    private static func crest(_ letters: String, _ field: UInt8, _ inkOf: UInt8, _ trim: UInt8, _ lots: Lots) -> Pad {
        let big = letters.count < 4 && lots() < 0.4 ? 1 : 0, style = Int(lots() * 4)
        let face = words(letters, inkOf, big), pad = 3 + big, bw = face.w + pad * 2, bh = face.h + pad * 2
        let point = style == 1 ? bw / 3 : 0, tail = style == 2 ? bh >> 1 : 0
        var p = Pad(bw + tail, bh + point)
        p.rect(0, 0, bw, bh, field)
        for r in 0 ..< point {
            let inset = (r + 1) * bw / (2 * (point + 1))
            p.rect(inset, bh + r, bw - 2 * inset, 1, field)
        }
        for c in 0 ..< tail { p.rect(bw + c, c + 1, 1, max(1, bh - 2 * (c + 1)), field) }
        if style == 3 { for (x, y) in [(0, 0), (bw - 1, 0), (0, bh - 1), (bw - 1, bh - 1)] { p.set(x, y, clear) } }
        p.shade(field)
        p.outline(trim)
        if big > 0 { p.blit(words(letters, dark[Int(field)], 1), pad + 1, pad + 1) }
        p.blit(face, pad, pad)
        return p
    }

    private static func plate(_ text: String, _ field: UInt8, _ inkOf: UInt8, _ frame: UInt8, pole: Bool = false) -> Pad {
        let lines = text.split(separator: "\n").map(String.init), inner = lines.map(width).max()!, bw = inner + 6, bh = lines.count * 8 + 5
        var p = Pad(bw, bh + (pole ? 7 : 0))
        if pole { p.rect((bw >> 1) - 1, bh, 2, 7, 7) }
        p.rect(0, 0, bw, bh, field)
        p.shade(field)
        p.ring(0, 0, bw, bh, 1)
        if frame != clear { p.ring(1, 1, bw - 2, bh - 2, frame) }
        for (n, line) in lines.enumerated() { p.text(line, 3 + ((inner - width(line)) >> 1), 3 + n * 8, inkOf) }
        return p
    }

    /// A campus bus in profile, its route lit up on the destination sign.
    private static func bus(_ route: String) -> Pad {
        let sw = width(route) + 4, w = max(38, sw + 26)
        var p = Pad(w, 18)
        p.rect(2, 0, w - 4, 1, 6)
        p.rect(1, 1, w - 2, 1, 0)
        p.rect(0, 2, w, 12, 0)
        p.rect(0, 10, w, 3, 2)
        p.rect(0, 13, w, 1, 11)
        p.rect(2, 2, sw, 9, 1)
        p.text(route, 4, 3, 13)
        for x in stride(from: sw + 4, through: w - 13, by: 6) {
            p.rect(x, 3, 5, 5, 23)
            p.rect(x, 3, 2, 2, 21)
        }
        p.rect(w - 7, 3, 5, 9, 23)
        p.rect(w - 7, 3, 2, 4, 21)
        p.rect(w - 5, 3, 1, 9, 6)
        p.outline(1)
        for cx in [8, w - 11] {
            p.disc(cx, 14, 7, 1)
            p.disc(cx, 14, 3, 7)
        }
        p.set(w - 1, 11, 15)
        return p
    }

    // MARK: Skies and scenes.

    private static let bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
    /// `n` of `of` along a run of colors, the step between two of them dithered. Whole numbers all the way.
    private static func ramp(_ colors: [UInt8], _ n: Int, _ of: Int, _ x: Int, _ y: Int) -> UInt8 {
        let v = max(0, min(16 * of * (colors.count - 1) - 1, 16 * n * (colors.count - 1))), i = v / (16 * of)
        return colors[v - i * 16 * of > (bayer[(y & 3) * 4 + (x & 3)] + 1) * of ? i + 1 : i]
    }

    private static let dusk: [UInt8] = [27, 29, 10, 13, 15], night: [UInt8] = [1, 23, 22], water: [UInt8] = [21, 3, 22]

    private static func raritan(_ lots: Lots) -> Pad {
        let w = 46, h = 30, shore = 18, sun = 12 + Int(lots() * 22)
        var p = Pad(w, h)
        for y in 0 ..< shore { for x in 0 ..< w { p.set(x, y, ramp(dusk, y, shore, x, y)) } }
        p.disc(sun, shore - 3, 11, 16)
        for x in 0 ..< w {
            let up = [2, 3, 3, 2, 1, 1, 2, 4, 3, 1, 1][x % 11]
            p.rect(x, shore - up, 1, up, 18)
        }
        for y in shore ..< h {
            for x in 0 ..< w {
                let glint = abs(x - sun) * 3 < 15 - (y - shore) && (x + y) % 2 != 0
                p.set(x, y, glint ? 15 : ramp(water, y - shore, h - shore, x, y))
            }
        }
        p.outline(1)
        return p
    }

    private static func pines(_ lots: Lots) -> Pad {
        let w = 42, h = 30
        var p = Pad(w, h)
        for y in 0 ..< h { for x in 0 ..< w { p.set(x, y, ramp(night, y, h, x, y)) } }
        for _ in 0 ..< 14 {
            let x = Int(lots() * Double(w)), y = Int(lots() * 14)
            p.set(x, y, 0)
        }
        p.disc(32, 7, 8, 16)
        p.disc(34, 6, 6, 1)
        for (cx, top, c) in [(4, 12, 4), (13, 8, 18), (22, 13, 4), (30, 10, 18), (39, 12, 4)] as [(Int, Int, UInt8)] {
            for y in top ..< h {
                let half = (y - top) % 6 + ((y - top) >> 2)
                p.rect(cx - half, y, half * 2 + 1, 1, c)
            }
        }
        p.outline(1)
        return p
    }

    /// The home side on a Saturday: the stands in scarlet, black and white, the field mown in stripes.
    private static func stadium(_ lots: Lots) -> Pad {
        let w = 72, h = 40, crowd: [UInt8] = [2, 2, 2, 11, 0, 1, 31]
        var p = Pad(w, h)
        for y in 0 ..< h { for x in 0 ..< w { p.set(x, y, pick(crowd, lots)) } }
        for x in 7 ..< w - 7 { p.rect(x, 7, 1, h - 14, ((x - 7) >> 2) & 1 == 1 ? 4 : 17) }
        p.rect(7, 7, 7, h - 14, 2)
        p.rect(w - 14, 7, 7, h - 14, 2)
        for x in stride(from: 14, through: w - 14, by: 6) { p.rect(x, 7, 1, h - 14, 0) }
        p.ring(7, 7, w - 14, h - 14, 0)
        p.blit(words("R", 1, 1), 32, 14)
        p.blit(words("R", 2, 1), 31, 13)
        p.outline(1)
        return p
    }

    private static func lettering(_ text: String, _ times: Int, _ field: UInt8, _ inkOf: UInt8, _ shade: UInt8, _ rim: UInt8) -> Pad {
        let face = words(text, inkOf, times), deep = 1 << (times - 1), pad = 3 + deep
        var p = Pad(face.w + pad * 2, face.h + pad * 2)
        p.rect(0, 0, p.w, p.h, field)
        p.shade(field)
        p.outline(rim)
        for n in stride(from: deep, to: 0, by: -1) { p.blit(words(text, shade, times), pad + n, pad + n) }
        p.blit(face, pad, pad)
        return p
    }

    private static func fatSandwich() -> Pad {
        var p = Pad(28, 14)
        p.rect(2, 0, 24, 1, 13)
        p.rect(1, 1, 26, 3, 13)
        p.rect(2, 3, 24, 1, 14)
        for x in [4, 9, 14, 19, 23] { p.set(x, 1 + (x & 1), 16) }
        p.rect(0, 4, 28, 2, 30)
        p.rect(0, 6, 28, 1, 16)
        for x in 0 ..< 28 where x % 3 != 0 { p.rect(x, 7, 1, 2, 15) }
        for x in 0 ..< 28 {
            p.set(x, 9 + (x & 1), 17)
            p.set(x, 10 - (x & 1), 4)
        }
        p.rect(0, 11, 28, 1, 2)
        p.rect(1, 12, 26, 2, 13)
        p.outline(1)
        return p
    }

    private static func cups() -> Pad {
        let cup = grid(cupRows)
        return stack((1 ... 4).map { stack(Array(repeating: cup, count: $0), across: true) }, across: false, gap: 0)
    }

    private static func house() -> Pad {
        var p = Pad(23, 19)
        for y in 0 ..< 9 { p.rect(11 - y - 2, y, (y + 2) * 2 + 1, 1, y % 3 == 2 ? 11 : 2) }
        p.rect(2, 9, 19, 10, 31)
        for y in stride(from: 11, to: 19, by: 2) { p.rect(2, y, 19, 1, 13) }
        for x in [4, 14] {
            p.rect(x, 11, 5, 4, 12)
            p.rect(x + 1, 12, 3, 2, 15)
        }
        p.rect(10, 13, 3, 6, 30)
        p.set(12, 16, 15)
        p.outline(1)
        return p
    }

    private static func terminal(_ text: String) -> Pad {
        var p = Pad(width(text) + 14, 18)
        p.rect(0, 0, p.w, p.h, 9)
        p.rect(0, 0, p.w, 4, 6)
        for (i, c) in ([10, 15, 4] as [UInt8]).enumerated() { p.set(2 + i * 2, 2, c) }
        p.text(text, 4, 7, 17)
        p.rect(width(text) + 6, 7, 4, 7, 17)
        p.outline(1)
        return p
    }

    private static func mountain() -> Pad {
        var p = Pad(27, 14)
        p.disc(21, 3, 6, 15)
        for y in 0 ..< 14 {
            for x in 12 - y ... 12 + y {
                let snow = y < 4 || (y < 6 && (x + y) % 3 == 0)
                p.set(x, y, snow ? (x > 12 ? 6 : 0) : x > 12 + y % 3 ? 18 : 4)
            }
        }
        for y in 7 ..< 14 { p.rect(21 - (y - 7), y, (y - 7) * 2 + 1, 1, 17) }
        p.outline(1)
        return p
    }

    private static func d20() -> Pad {
        var p = Pad(19, 19)
        for y in 0 ..< 19 {
            let inset = max(0, 5 - y, y - 13)
            p.rect(inset, y, 19 - inset * 2, 1, y > 13 ? 27 : 26)
        }
        for i in 0 ..< 9 { p.rect(9 - i, 1 + i, 1 + i * 2, 1, 25) }
        for i in 0 ..< 9 {
            p.set(9 - i, 1 + i, 24)
            p.set(9 + i, 1 + i, 24)
        }
        p.outline(1)
        p.text("20", 4, 7, 0)
        return p
    }

    private static func sunflower() -> Pad {
        var p = Pad(17, 25)
        p.disc(8, 8, 15, 15)
        for (x, y) in [(8, 1), (3, 3), (13, 3), (1, 8), (15, 8), (3, 13), (13, 13), (8, 15)] { p.set(x, y, 13) }
        p.disc(8, 8, 8, 12)
        for y in 5 ..< 12 { for x in 5 ..< 12 where p.get(x, y) == 12 && (x + y) % 2 != 0 { p.set(x, y, 30) } }
        p.outline(1)
        p.rect(8, 17, 1, 8, 18)
        p.rect(4, 19, 4, 2, 4)
        p.rect(9, 21, 4, 2, 4)
        p.rect(3, 18, 2, 1, 17)
        p.rect(12, 20, 2, 1, 17)
        return p
    }

    // MARK: Everything a side may draw, in the site's order.

    private static let heartRows = [
        ".kk...kk.", "krrk.krrk", "krwrkrrrk", "krrrrrrRk", ".krrrrRk.", "..krrRk..", "...kRk...", "....k....",
    ]
    private static let cupRows = [
        "wwwww", "rrrrR", "rqrrR", ".rrR.", ".rrR.", ".RRR.",
    ]
    private static let dumbbellRows = [
        "dk.....kd", "ddk...kdd", "ddkssskdd", "ddk...kdd", "dk.....kd",
    ]
    private static let squirrelRows = [
        "...........nnnn...", "..k..k....nannnn..", "..nk.nk..naannnnn.", ".knnnnnk.nannnnnnk", ".nnnnnnn.nanannnnk", "nnkwnnnnknannnnnnk",
        "nnkknnnnknanannnnk", "mnnnnnnnkknnannnnk", ".kttnnnk.knnnannnk", "..ktnnnnk.knnnnnk.", "..knnnnnnk.knnnk..", ".knnttnnnnkknnk...",
        "ynnktttnnnnknnk...", "aank.ttnnnnnnk....", ".kk..ttnnnnnk.....", "....kktnnnnk......", "...knnnknnnk......", "...kkkkkkkk.......",
    ]
    private static let sliceRows = [
        "nnnnnnnnnnnnn", "aaaaaaaaaaaan", ".yyyrryyyyyn.", ".yyrrrryyyan.", "..yyrryyyan..", "..yyyyyrran..", "...yyyrrrn...",
        "...yyyyrn....", "....yryan....", "....yyan.....", ".....yn......", ".....an......",
    ]
    private static let flameRows = [
        ".....r......", ".....rr.....", "..r..rrr....", "..rr.rorr...", "..rrrroor.r.", ".rroroaorrr.", ".roooaaoorr.", "rrooayaaoorr",
        "rooayyyaaoor", "rooayYYyaoor", ".rooyYYyaor.", "..rooyyaor..", "...rrrrrr...",
    ]
    private static let snailRows = [
        "k.k.........", "w.w..kkkk...", "kkk.kPMMPk..", "kYk.kMPPMPk.", "kYYkPMPkMMk.", ".kYYkMPMPMk.", ".kYYYkMMMkk.", "..kYYYYYYYYk",
        "...kkkkkkkk.",
    ]
    private static let catRows = [
        ".kk......kk.", ".kakk..kkak.", ".kaaakkaaak.", ".kaoaaaaoak.", "kaaaaaaaaaak", "kakwaaaakwak", "kakkaaaakkak", "kaaaaPPaaaak",
        "kYYakaakaYYk", ".kYYakkaYYk.", "..kkaaaakk..", "....kkkk....",
    ]
    private static let bobaRows = [
        "......kk..", ".....kM...", "....kMk...", ".kkkkkkkk.", "kwwwwwwwwk", ".kttttttk.", ".ktwttttk.", ".ktwttttk.", ".ktttnttk.",
        ".ktnttntk.", ".ktntnttk.", "..kntntk..", "..kkkkkk..",
    ]
    private static let frogRows = [
        ".kkk...kkk..", "kgwgk.kgwgk.", "kgkggkggkgk.", "kggggggggggk", "kglggggggglk", "kgkllllllkgk", ".kgkkkkkkgk.", ".kllgggglGk.",
        "kgGkllllkGgk", "kkk.kkkk.kkk",
    ]
    private static let ghostRows = [
        "...kkkkk...", "..kwwwwwk..", ".kwwwwwwSk.", ".kwkwwwkSk.", ".kwkwwwkSk.", ".kwwwwwwSk.", ".kwPwwwPSk.", ".kwwwkwwSk.",
        ".kwwwwwwSk.", ".kwwkwwkSk.", "..kk.kk.k..",
    ]
    private static let mushroomRows = [
        "....kkkkk...", "..kkrrrwwk..", ".kwwrrrwwRk.", "krwwrrrrrrRk", "krrrrwwrrrRk", "krrrrwwrrwRk", "kwrrrrrrrwRk", ".kkkkkkkkkk.",
        "..kYkYYkYk..", "..kYkYYkYk..", "..ktYYYYtk..", "...kkkkkk...",
    ]
    private static let swordRows = [
        "..........kkk", ".........kcwk", "........kcwck", ".......kcwck.", "......kcwck..", ".kk..kcwck...", ".kakkcwck....",
        "..kakwck.....", "...kakk......", "..knkak......", ".knk.kkk.....", "kak..........", "kk...........",
    ]
    private static let ticketRows = [
        "kkkkkkkkkkkkkkkkkkkk", "kyyyyyayyyyyyyyyyyyk", "kyyyyyyyyyykkyyyyyyk", "kkyyyyayyyykkyyyyykk", ".kyyyyyyykkkkkkyyyk.",
        ".kyyyyayyykkkkyyyyk.", "kkyyyyyyyykkkkyyyykk", "kyyyyyayykkyykkyyyyk", "kaaaaaaaaaaaaaaaaaak", "kkkkkkkkkkkkkkkkkkkk",
    ]
    private static let penguinRows = [
        "...kkkkk...", "..kkkkkkk..", "..kwkkkwk..", "..kkaaakk..", ".kkwwwwwkk.", ".kwwwwwwwk.", "kkwwwwwwwkk", "kkwwwwwwwkk",
        ".kwwwwwwwk.", ".kkwwwwwkk.", "..aaa.aaa..",
    ]

    /// The home side's own name: the two drawings with the most hands behind them.
    static let home = ["RU", "RUTGERS"]

    /// At the size it was drawn, or redrawn at twice that.
    private static func sprite(_ name: String, _ group: String, _ rows: [String]) -> Work {
        Work(name: name, group: group) { lots in lots() < 0.5 ? grid(rows) : finer(grid(rows)) }
    }

    private static func either(_ name: String, _ group: String, _ make: @escaping () -> Pad) -> Work {
        Work(name: name, group: group) { lots in lots() < 0.35 ? finer(make()) : make() }
    }

    private static func sign(_ name: String, _ group: String, _ text: String, _ field: UInt8, _ inkOf: UInt8, _ frame: UInt8, pole: Bool = false) -> Work {
        Work(name: name, group: group) { _ in plate(text, field, inkOf, frame, pole: pole) }
    }

    static let all: [Work] = {
        var all = [
            Work(name: "RU", group: "rutgers") { _ in lettering("RU", 2, 2, 0, 12, 1) },
            Work(name: "RUTGERS", group: "rutgers") { _ in lettering("RUTGERS", 1, 1, 0, 2, 2) },
            Work(name: "SHI Stadium", group: "rutgers", make: stadium),
        ]
        // Greek life, in the palette color nearest each org's own. They all fight each other. The Divine Nine come last.
        let greek: [(String, UInt8, UInt8, UInt8)] = [
            ("ZTA", 20, 0, 8), ("ZBT", 3, 0, 15), ("XΦ", 2, 0, 22), ("ΔΦ", 0, 22, 22), ("ΓΦB", 31, 12, 12), ("AKΔΦ", 27, 15, 15),
            ("ΔX", 2, 16, 16), ("ΔKE", 21, 15, 11), ("KΔ", 4, 0, 0), ("ΣX", 22, 5, 5), ("ΠKA", 12, 5, 5), ("AΦ", 12, 6, 6),
            ("TKE", 11, 6, 7), ("ΣAE", 27, 5, 5), ("ΣΦE", 27, 0, 2), ("ΘX", 2, 0, 0), ("KKΓ", 6, 23, 23), ("AΔΠ", 21, 0, 0),
            ("ΣK", 24, 12, 12), ("AXΩ", 2, 0, 4), ("AΦA", 1, 5, 5), ("AKA", 28, 4, 4), ("KAΨ", 11, 16, 16), ("ΩΨΦ", 27, 5, 5),
            ("ΔΣΘ", 2, 16, 16), ("ΦBΣ", 22, 0, 0), ("ZΦB", 0, 22, 22), ("ΣΓP", 22, 5, 5), ("IΦΘ", 30, 5, 5),
        ]
        all += greek.map { name, field, inkOf, trim in Work(name: name, group: "greek") { crest(name, field, inkOf, trim, $0) } }
        all += ["LX", "A", "H", "EE", "F", "REXB", "B", "C"].map { route in Work(name: "\(route) bus", group: "bus") { _ in bus(route) } }
        all += ["EASTON AVE", "COLLEGE AVE", "GEORGE ST", "HAMILTON ST"].map { sign($0, "street", $0, 18, 0, 0, pole: true) }
        all.append(sign("Exit 9", "street", "EXIT 9\nNJ TPKE", 18, 0, 0))
        all += ["LIVI\nDINING", "BUSCH\nDINING", "NEILSON\nDINING", "THE\nATRIUM"].map { sign($0, "dining", $0, 9, 16, 30) }
        all += [
            sign("Taylor ham", "nj", "TAYLOR\nHAM", 28, 12, 12),
            sign("Pork roll", "nj", "PORK\nROLL", 31, 12, 12),
            sign("RU screw", "culture", "RU\nSCREW", 1, 2, 2),
            Work(name: "Grease trucks", group: "culture") { _ in stack([plate("GREASE TRUCK", 15, 2, 2), fatSandwich()], across: false) },
            Work(name: "Touse", group: "party") { _ in stack([cups(), plate("TOUSE", 1, 0, clear)], across: false) },
            Work(name: "Bouse", group: "party") { _ in stack([house(), plate("BOUSE", 2, 0, clear)], across: false) },
            Work(name: "Werblin", group: "culture") { _ in stack([grid(dumbbellRows), plate("WERBLIN", 2, 0, 0), grid(dumbbellRows)], across: true) },
            sign("Alexander Library", "culture", "ALEX\nLIBRARY", 30, 16, 12),
            Work(name: "USACS", group: "clubs") { _ in terminal(">USACS") },
            Work(name: "RUSLUG", group: "clubs") { _ in stack([grid(penguinRows), plate("RUSLUG", 15, 1, 1)], across: true) },
            Work(name: "RUOC", group: "clubs") { _ in stack([mountain(), plate("RUOC", 18, 0, 0)], across: false) },
            sign("Finals week", "culture", "FINALS\nWEEK", 0, 2, 2),
        ]
        // Afterclass's own: the ticket, the squirrel, the slice, the streak.
        all += [
            either("Ticket", "afterclass") { grid(ticketRows) },
            either("Squirrel", "afterclass") { grid(squirrelRows) },
            sprite("Slice", "afterclass", sliceRows),
            sprite("Streak", "afterclass", flameRows),
        ]
        all += [
            Work(name: "Last hearts", group: "gaming") { _ in
                let spent = heartRows.map { String($0.map { "rRw".contains($0) ? "S" : $0 }) }
                return stack([grid(heartRows), grid(heartRows), grid(spent)], across: true)
            },
            sprite("Sword", "gaming", swordRows),
            either("Nat 20", "gaming", d20),
            sprite("Ghost", "gaming", ghostRows),
            sprite("Mushroom", "gaming", mushroomRows),
            sprite("Heart", "cute", heartRows),
            sprite("Cat", "cute", catRows),
            sprite("Boba", "cute", bobaRows),
            sprite("Frog", "cute", frogRows),
            sprite("Snail", "cute", snailRows),
            Work(name: "Sunflower", group: "cute") { _ in sunflower() },
            Work(name: "Raritan sunset", group: "scene", make: raritan),
            Work(name: "Pine barrens night", group: "scene", make: pines),
        ]
        return all
    }()

    // MARK: Flags.

    /// Open ground is never empty: it is somebody's flag. Each pattern runs across the whole board and has no
    /// edge of its own, so a flag is as large, and as ragged, as the ground its painters hold.
    static let flags: [(name: String, at: (_ x: Int, _ y: Int) -> UInt8)] = [
        ("Scarlet", { x, y in (x + y) % 12 < 3 ? 11 : 2 }),
        ("Dusk", { x, y in ramp([27, 26, 29, 10, 13, 15], y % 60, 60, x, y) }),
        ("Night", { x, y in (x * 7 + y * 13) % 89 == 0 ? 16 : (x * 5 + y * 11) % 97 == 0 ? 24 : 23 }),
        ("Checker", { x, y in ((x >> 2) + (y >> 2)) % 2 == 1 ? 1 : 0 }),
        ("River", { x, y in
            let wave = (y + [0, 1, 2, 2, 1, 0][x % 6]) % 7
            return wave == 0 ? 19 : wave == 1 ? 21 : 3
        }),
        ("Hearts", { x, y in
            let i = (x + y / 8 % 2 * 4) % 8, line: [UInt8] = [0b0101_0000, 0b1111_1000, 0b1111_1000, 0b0111_0000, 0b0010_0000, 0, 0, 0]
            return line[y % 8] & (128 >> UInt8(i)) != 0 ? 0 : 28
        }),
        ("Rainbow", { _, y in [2, 14, 15, 4, 22, 27][y / 4 % 6] }),
        ("Lawn", { x, y in (x * 11 + y * 7) % 53 == 0 ? 16 : (x >> 3) % 2 == 1 ? 4 : 18 }),
        ("Gold", { x, y in (x + y * 2) % 8 < 2 ? 13 : 15 }),
        ("Brick", { x, y in y % 4 == 3 || (x + (y >> 2) % 2 * 4) % 8 == 7 ? 31 : 11 }),
    ]
}
