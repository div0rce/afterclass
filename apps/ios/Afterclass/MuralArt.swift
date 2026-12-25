// The artwork on Quad's living mural: every piece in its own outline, drawn in code. A port of
// apps/web/src/components/campus-art.ts; apps/ios/Checks holds the two together, pixel for pixel. Only
// Foundation in here, so the checks can run it without a phone.
import Foundation

enum MuralArt {
    /// The next lot, from 0 up to 1.
    typealias Lots = () -> Double

    /// `top` pieces are undisputed (never raided or painted over); `fixed` ones are never raided but can be overlapped.
    struct Work {
        let name: String
        let group: String
        var top = false
        var fixed = false
        let make: (Lots) -> Pad
    }

    /// A color as the picture's memory holds it: red in the lowest byte, always opaque. Zero is nothing.
    static func rgb(_ hex: UInt32) -> UInt32 { 0xFF00_0000 | (hex & 0xFF) << 16 | (hex & 0xFF00) | hex >> 16 & 0xFF }

    static func pick<T>(_ items: [T], _ lots: Lots) -> T { items[Int(lots() * Double(items.count))] }

    private static func dark(_ c: UInt32) -> UInt32 {
        func dim(_ part: UInt32) -> UInt32 { UInt32(Double(part & 0xFF) * 0.55) }
        return 0xFF00_0000 | dim(c >> 16) << 16 | dim(c >> 8) << 8 | dim(c)
    }

    /// Half goes up, as `Math.round` has it, below zero too.
    private static func round(_ n: Double) -> Int { Int((n + 0.5).rounded(.down)) }

    static let place: [UInt32] = [
        0x6D001A, 0xBE0039, 0xFF4500, 0xFFA800, 0xFFD635, 0xFFF8B8, 0x00A368, 0x00CC78, 0x7EED56, 0x00756F,
        0x009EAA, 0x00CCC0, 0x2450A4, 0x3690EA, 0x51E9F4, 0x493AC1, 0x6A5CFF, 0x94B3FF, 0x811E9F, 0xB44AC0, 0xE4ABFF,
        0xDE107F, 0xFF3881, 0xFF99AA, 0x6D482F, 0x9C6926, 0xFFB470, 0x000000, 0x515252, 0x898D90, 0xD4D7D9, 0xFFFFFF,
    ].map(rgb)
    private static let black = rgb(0x000000), white = rgb(0xFFFFFF), scarlet = rgb(0xBE0039), gray = rgb(0x898D90)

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
            "Γ": "1f101010101010", "Δ": "040a0a1111111f", "Θ": "0e11111f11110e", "Λ": "040a0a11111111", "Π": "1f111111111111",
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

    private static func width(_ text: String, _ k: Int) -> Int { (text.count * 6 - 1) * k }

    // MARK: A drawing.

    struct Pad {
        let w: Int
        let h: Int
        private(set) var px: [UInt32]

        init(_ w: Int, _ h: Int) {
            self.w = w
            self.h = h
            px = Array(repeating: 0, count: w * h)
        }

        func get(_ x: Int, _ y: Int) -> UInt32 { x >= 0 && y >= 0 && x < w && y < h ? px[y * w + x] : 0 }

        mutating func set(_ x: Int, _ y: Int, _ c: UInt32) {
            if x >= 0, y >= 0, x < w, y < h { px[y * w + x] = c }
        }

        mutating func rect(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ c: UInt32) {
            for j in 0 ..< max(h, 0) { for i in 0 ..< max(w, 0) { set(x + i, y + j, c) } }
        }

        mutating func ring(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ c: UInt32) {
            rect(x, y, w, 1, c)
            rect(x, y + h - 1, w, 1, c)
            rect(x, y, 1, h, c)
            rect(x + w - 1, y, 1, h, c)
        }

        mutating func disc(_ cx: Double, _ cy: Double, _ r: Double, _ c: UInt32) {
            for y in Int((cy - r).rounded(.down)) ... Int((cy + r).rounded(.down)) {
                for x in Int((cx - r).rounded(.down)) ... Int((cx + r).rounded(.down)) {
                    let dx = Double(x) - cx, dy = Double(y) - cy
                    if dx * dx + dy * dy <= r * r { set(x, y, c) }
                }
            }
        }

        mutating func text(_ words: String, _ x: Int, _ y: Int, _ k: Int, _ c: UInt32) {
            for (n, letter) in words.enumerated() {
                for (row, bits) in (glyphs[letter] ?? glyphs[" "]!).enumerated() {
                    for col in 0 ..< 5 where bits & (16 >> UInt8(col)) != 0 { rect(x + (n * 6 + col) * k, y + row * k, k, k, c) }
                }
            }
        }

        /// Ink the silhouette's rim, the way crews outline their art against the neighbours.
        func outlined(_ c: UInt32) -> Pad {
            var made = self
            for y in 0 ..< h {
                for x in 0 ..< w where get(x, y) != 0 {
                    if get(x - 1, y) == 0 || get(x + 1, y) == 0 || get(x, y - 1) == 0 || get(x, y + 1) == 0 { made.set(x, y, c) }
                }
            }
            return made
        }

        mutating func blit(_ s: Pad, _ x: Int, _ y: Int) {
            for j in 0 ..< s.h {
                for i in 0 ..< s.w {
                    let c = s.px[j * s.w + i]
                    if c != 0 { set(x + i, y + j, c) }
                }
            }
        }
    }

    private static func scale(_ s: Pad, _ k: Int) -> Pad {
        if k == 1 { return s }
        var p = Pad(s.w * k, s.h * k)
        for y in 0 ..< p.h { for x in 0 ..< p.w { p.set(x, y, s.px[(y / k) * s.w + x / k]) } }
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

    private static let ink: [Character: UInt32] = [
        "k": 0x000000, "w": 0xFFFFFF, "r": 0xBE0039, "R": 0x6D001A, "o": 0xFF4500, "a": 0xFFA800, "y": 0xFFD635, "Y": 0xFFF8B8,
        "g": 0x00A368, "G": 0x00756F, "l": 0x7EED56, "b": 0x3690EA, "B": 0x2450A4, "c": 0x51E9F4, "p": 0x811E9F, "v": 0xB44AC0,
        "P": 0xFF99AA, "n": 0x6D482F, "N": 0x9C6926, "t": 0xFFB470, "s": 0x898D90, "S": 0xD4D7D9, "d": 0x515252,
    ].mapValues(rgb)

    private static func grid(_ rows: [String]) -> Pad {
        var p = Pad(rows.map(\.count).max()!, rows.count)
        for (y, row) in rows.enumerated() { for (x, mark) in row.enumerated() { p.set(x, y, ink[mark] ?? 0) } }
        return p
    }

    // MARK: Crests, signs and buses.

    /// Greek letters on their org's field: a flag, shield, pennant or badge, at one of a few sizes.
    private static func crest(_ letters: String, _ field: UInt32, _ inkOf: UInt32, _ trim: UInt32, _ lots: Lots) -> Pad {
        let k = pick(letters.count > 3 ? [1, 2, 2] : [1, 2, 2, 3], lots), style = Int(lots() * 4)
        let f = rgb(field), pad = k + 2, bw = width(letters, k) + pad * 2, bh = 7 * k + pad * 2
        let point = style == 1 ? Int((Double(bw) / 3).rounded(.up)) : 0
        let tail = style == 2 ? Int((Double(bh) * 0.9).rounded(.up)) : 0
        var p = Pad(bw + tail, bh + point)
        p.rect(0, 0, bw, bh, f)
        for r in 0 ..< point {
            let inset = round(Double((r + 1) * bw) / 2 / Double(point + 1))
            p.rect(inset, bh + r, bw - 2 * inset, 1, f)
        }
        for c in 0 ..< tail {
            let half = Double(bh) / 2 * (1 - Double(c + 1) / Double(tail + 1))
            p.rect(bw + c, round(Double(bh) / 2 - half), 1, max(1, round(half * 2)), f)
        }
        if style == 3 {
            for (x, y) in [(0, 0), (1, 0), (0, 1), (bw - 1, 0), (bw - 2, 0), (bw - 1, 1), (0, bh - 1), (1, bh - 1), (0, bh - 2), (bw - 1, bh - 1), (bw - 2, bh - 1), (bw - 1, bh - 2)] { p.set(x, y, 0) }
        }
        p = p.outlined(rgb(trim))
        if k > 1 { p.text(letters, pad + 1, pad + 1, k, dark(f)) }
        p.text(letters, pad, pad, k, rgb(inkOf))
        return p
    }

    private static func plate(_ words: String, _ field: UInt32, _ inkOf: UInt32, frame: UInt32? = nil, pole: Bool = false, ks: [Int] = [1, 1, 2], _ lots: Lots) -> Pad {
        let lines = words.split(separator: "\n").map(String.init), k = pick(ks, lots), i = rgb(inkOf)
        let inner = lines.map { width($0, k) }.max()!, pad = 2 + k + (frame == nil ? 0 : 1)
        let bw = inner + pad * 2, bh = lines.count * 8 * k - k + pad * 2, post = pole ? 6 * k : 0
        var p = Pad(bw, bh + post)
        if post > 0 { p.rect((bw >> 1) - k, bh, 2 * k, post, gray) }
        p.rect(0, 0, bw, bh, rgb(field))
        if let frame {
            p.ring(0, 0, bw, bh, rgb(frame))
            p.ring(1, 1, bw - 2, bh - 2, rgb(frame))
        } else {
            p.ring(1, 1, bw - 2, bh - 2, i)
        }
        p = p.outlined(black)
        for (n, line) in lines.enumerated() { p.text(line, pad + ((inner - width(line, k)) >> 1), pad + n * 8 * k, k, i) }
        return p
    }

    /// A campus bus in profile, its route lit up on the destination sign.
    private static func bus(_ route: String, _ lots: Lots) -> Pad {
        let sw = width(route, 1) + 4, w = max(34, sw + 24), glass = rgb(0x1D3557)
        var p = Pad(w, 16)
        p.rect(1, 0, w - 2, 1, rgb(0xD4D7D9))
        p.rect(0, 1, w, 11, white)
        for x in [0, w - 1] {
            p.set(x, 1, 0)
            p.set(x, 11, 0)
        }
        p.rect(1, 9, w - 2, 2, scarlet)
        p.rect(2, 2, sw, 9, black)
        p.text(route, 4, 3, 1, rgb(0xFFA800))
        for x in stride(from: sw + 4, through: w - 12, by: 5) { p.rect(x, 2, 4, 5, glass) }
        p.rect(w - 6, 2, 4, 7, glass)
        p = p.outlined(black)
        for cx in [7, w - 8] {
            p.disc(Double(cx), 12.5, 2.6, black)
            p.set(cx, 12, gray)
        }
        return scale(p, lots() < 0.45 ? 2 : 1)
    }

    // MARK: Skies and scenes.

    private static let bayer: [Double] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
    private static func ramp(_ colors: [UInt32], _ t: Double, _ x: Int, _ y: Int) -> UInt32 {
        let v = max(0, min(0.999, t)) * Double(colors.count - 1), i = Int(v)
        return colors[v - Double(i) > (bayer[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? i + 1 : i]
    }

    private static let skies: [[UInt32]] = [
        [0xFFD635, 0xFFA800, 0xFF4500, 0xBE0039, 0x811E9F], [0x493AC1, 0x2450A4, 0x000000],
        [0x51E9F4, 0x3690EA, 0x2450A4], [0xFFB470, 0xFF99AA, 0xE4ABFF, 0x94B3FF],
    ].map { $0.map(rgb) }

    private static func raritan(_ lots: Lots) -> Pad {
        let w = 44 + Int(lots() * 20), h = 26 + Int(lots() * 8), sky = Array(skies[0].reversed())
        let shore = Int(Double(h) * 0.62), sun = Double(w) * (0.25 + lots() * 0.5)
        var p = Pad(w, h)
        for y in 0 ..< shore { for x in 0 ..< w { p.set(x, y, ramp(sky, 1 - Double(y) / Double(shore), x, y)) } }
        p.disc(sun, Double(shore - 2), 5, rgb(0xFFF8B8))
        for x in 0 ..< w { p.rect(x, shore - 1 - (sin(Double(x) / 4) > 0.6 ? 1 : 0), 1, 2, rgb(0x00756F)) }
        for y in shore + 1 ..< h {
            for x in 0 ..< w {
                let glint = abs(Double(x) - sun) < 4 - Double(y - shore) / 4 && (x + y) % 2 != 0
                p.set(x, y, glint ? rgb(0xFFD635) : ramp(skies[2], Double(y - shore) / Double(h - shore), x, y))
            }
        }
        return p.outlined(black)
    }

    private static func pines(_ lots: Lots) -> Pad {
        let w = 40 + Int(lots() * 18), h = 26 + Int(lots() * 6), sky = Array(skies[1].reversed())
        var p = Pad(w, h)
        for y in 0 ..< h { for x in 0 ..< w { p.set(x, y, ramp(sky, Double(y) / Double(h), x, y)) } }
        for _ in 0 ..< Int((Double(w) / 3).rounded(.up)) {
            let x = Int(lots() * Double(w)), y = Int(lots() * Double(h) * 0.5)
            p.set(x, y, white)
        }
        p.disc(Double(w) * 0.75, 6, 3.5, rgb(0xFFF8B8))
        for x in 0 ..< w {
            let tip = h - 6 - Int((Double(abs(((x + 3) % 7) - 3)) * 2.5).rounded(.down)) - (x % 14 < 7 ? 3 : 0)
            p.rect(x, tip, 1, h - tip, rgb(0x00756F))
        }
        return p.outlined(black)
    }

    private static func stadium(_ lots: Lots) -> Pad {
        let w = 104, h = 56, crowd = [scarlet, scarlet, scarlet, white, black, rgb(0x6D001A), rgb(0xD4D7D9)]
        var p = Pad(w, h)
        for y in 0 ..< h { for x in 0 ..< w { p.set(x, y, pick(crowd, lots)) } }
        for x in 6 ..< w - 6 { p.rect(x, 6, 1, h - 12, rgb(((x - 6) >> 3) & 1 == 1 ? 0x00A368 : 0x00CC78)) }
        p.rect(6, 6, 11, h - 12, scarlet)
        p.rect(w - 17, 6, 11, h - 12, scarlet)
        for x in stride(from: 17, through: w - 17, by: 7) { p.rect(x, 7, 1, h - 14, white) }
        p.ring(6, 6, w - 12, h - 12, white)
        for x in [9, w - 14] {
            p.text("R", x, h / 2 - 8, 1, white)
            p.text("U", x, h / 2 + 1, 1, white)
        }
        let rx = (w - 15) >> 1, ry = (h - 21) >> 1
        p.text("R", rx + 1, ry + 1, 3, black)
        p.text("R", rx, ry, 3, scarlet)
        return p.outlined(black)
    }

    private static func lettering(_ words: String, _ k: Int, _ field: UInt32, _ inkOf: UInt32, _ shade: UInt32) -> Pad {
        let pad = k + 2
        var p = Pad(width(words, k) + pad * 2, 7 * k + pad * 2)
        p.rect(0, 0, p.w, p.h, field)
        p = p.outlined(black)
        p.text(words, pad + max(1, k >> 1), pad + max(1, k >> 1), k, shade)
        p.text(words, pad, pad, k, inkOf)
        return p
    }

    // MARK: Small things.

    private static func fatSandwich() -> Pad {
        var p = Pad(26, 13)
        let bun = rgb(0xFFB470)
        p.rect(2, 0, 22, 1, bun)
        p.rect(1, 1, 24, 3, bun)
        for x in [4, 9, 14, 19] { p.set(x, 1, white) }
        p.rect(0, 4, 26, 2, rgb(0x9C6926))
        p.rect(0, 6, 26, 1, rgb(0xFFF8B8))
        for x in 0 ..< 26 where x % 3 != 0 { p.rect(x, 7, 1, 2, rgb(0xFFD635)) }
        for x in 0 ..< 26 { p.set(x, 9 + (x & 1), rgb(0x7EED56)) }
        p.rect(0, 10, 26, 1, scarlet)
        p.rect(1, 11, 24, 2, bun)
        return p.outlined(black)
    }

    private static func cups() -> Pad {
        let cup = grid(["SSSSS", "rrrrr", "rwrrr", ".rrr.", ".rrr.", ".RRR."])
        return stack([1, 2, 3, 4].map { stack(Array(repeating: cup, count: $0), across: true) }, across: false, gap: 0)
    }

    private static func house() -> Pad {
        var p = Pad(21, 18)
        for y in 0 ..< 8 { p.rect(10 - y - 2, y, (y + 2) * 2 + 1, 1, scarlet) }
        p.rect(2, 8, 17, 10, rgb(0xFFB470))
        for x in [4, 13] { p.rect(x, 10, 4, 3, rgb(0xFFD635)) }
        p.rect(9, 12, 3, 6, rgb(0x6D482F))
        return p.outlined(black)
    }

    private static func terminal(_ words: String) -> Pad {
        var p = Pad(width(words, 1) + 8, 17)
        p.rect(0, 0, p.w, p.h, black)
        p.rect(0, 0, p.w, 4, rgb(0xD4D7D9))
        for (i, c) in [0xFF4500, 0xFFD635, 0x00CC78].enumerated() { p.set(2 + i * 2, 1, rgb(UInt32(c))) }
        p.text(words, 4, 6, 1, rgb(0x7EED56))
        return p.outlined(gray)
    }

    private static func mountain() -> Pad {
        var p = Pad(25, 13)
        p.disc(19, 3, 2.5, rgb(0xFFD635))
        for y in 0 ..< 13 { p.rect(12 - y, y, y * 2 + 1, 1, y < 4 ? white : rgb(0x00756F)) }
        for y in 6 ..< 13 { p.rect(20 - (y - 6), y, (y - 6) * 2 + 1, 1, rgb(0x00A368)) }
        return p.outlined(black)
    }

    private static func d20() -> Pad {
        var p = Pad(17, 17)
        for y in 0 ..< 17 {
            let inset = max(0, 4 - y, y - 12)
            p.rect(inset, y, 17 - inset * 2, 1, rgb(0x811E9F))
        }
        for i in 0 ..< 8 {
            p.set(8 - i, 1 + i, rgb(0xB44AC0))
            p.set(8 + i, 1 + i, rgb(0xB44AC0))
        }
        p = p.outlined(black)
        p.text("20", 3, 6, 1, white)
        return p
    }

    private static func sunflower() -> Pad {
        var p = Pad(15, 22)
        p.rect(7, 12, 1, 10, rgb(0x00A368))
        p.rect(3, 16, 4, 2, rgb(0x00CC78))
        p.rect(8, 18, 4, 2, rgb(0x00CC78))
        p.disc(7, 7, 6.8, rgb(0xFFD635))
        for i in 0 ..< 12 { p.set(round(7 + cos(Double(i) / 1.9) * 6.5), round(7 + sin(Double(i) / 1.9) * 6.5), rgb(0xFFA800)) }
        p.disc(7, 7, 3.2, rgb(0x6D482F))
        return p.outlined(black)
    }

    // MARK: Everything on the board, in the web's order.

    static let all: [Work] = {
        var all: [Work] = []
        func add(_ name: String, _ group: String, top: Bool = false, fixed: Bool = false, _ make: @escaping (Lots) -> Pad) {
            all.append(Work(name: name, group: group, top: top, fixed: fixed, make: make))
        }
        /// Rows of a small drawing, at one of a few sizes.
        func small(_ name: String, _ group: String, _ rows: [String]) {
            add(name, group) { lots in scale(grid(rows), pick([2, 2, 3], lots)) }
        }
        /// A small drawing over its name, once or twice as large.
        func named(_ name: String, _ group: String, _ word: String, _ field: UInt32, _ inkOf: UInt32, _ picture: @escaping () -> Pad) {
            add(name, group) { lots in
                let both = stack([picture(), plate(word, field, inkOf, ks: [1], lots)], across: false)
                return scale(both, pick([1, 2], lots))
            }
        }

        add("RU", "rutgers", top: true) { _ in lettering("RU", 6, scarlet, white, rgb(0x6D001A)) }
        add("RUTGERS", "rutgers", top: true) { _ in lettering("RUTGERS", 3, black, white, scarlet) }
        add("SHI Stadium", "rutgers", fixed: true, stadium)

        let greek: [(String, UInt32, UInt32, UInt32)] = [
            ("ZTA", 0x3FC1C9, 0xFFFFFF, 0x6B7680), ("ZBT", 0x2F5FB3, 0xFFFFFF, 0xE0B030), ("XΦ", 0xBE0039, 0xFFFFFF, 0x2450A4),
            ("ΔΦ", 0xFFFFFF, 0x2450A4, 0x2450A4), ("ΓΦB", 0xC8A27A, 0x5A3A22, 0x5A3A22), ("AKΔΦ", 0x5B2A86, 0xFFD635, 0xFFD635),
            ("ΔX", 0xC8102E, 0xF0DCB0, 0xF0DCB0), ("ΔKE", 0x3A8FD8, 0xFFD635, 0x9B1B30), ("KΔ", 0x6B7A2A, 0xF4F1E8, 0xF4F1E8),
            ("ΣX", 0x1F4E9C, 0xD4A017, 0xD4A017), ("ΠKA", 0x7A1F2B, 0xD4A017, 0xD4A017), ("AΦ", 0x6D1A36, 0xD4D7D9, 0xD4D7D9),
            ("TKE", 0xA4122A, 0xD4D7D9, 0x898D90), ("ΣAE", 0x4B2A7B, 0xD4A017, 0xD4A017), ("ΣΦE", 0x5B2A86, 0xFFFFFF, 0xBE0039),
            ("ΘX", 0xB22234, 0xFFFFFF, 0xFFFFFF), ("KKΓ", 0x9FC3E8, 0x1D3B70, 0x1D3B70), ("AΔΠ", 0x3C8EE0, 0xFFFFFF, 0xFFFFFF),
            ("ΣK", 0xB9A3D6, 0x6D1A36, 0x6D1A36), ("AXΩ", 0xBE0039, 0xFFFFFF, 0x6B7A2A),
            // The Divine Nine.
            ("AΦA", 0x000000, 0xD4A017, 0xD4A017), ("AKA", 0xFF8FA8, 0x2E9A3E, 0x2E9A3E), ("KAΨ", 0xA6192E, 0xF3E9D2, 0xF3E9D2),
            ("ΩΨΦ", 0x5B2A86, 0xD4A017, 0xD4A017), ("ΔΣΘ", 0xC8102E, 0xF3E9D2, 0xF3E9D2), ("ΦBΣ", 0x1F4EA8, 0xFFFFFF, 0xFFFFFF),
            ("ZΦB", 0xFFFFFF, 0x1F4EA8, 0x1F4EA8), ("ΣΓP", 0x1F4EA8, 0xD4A017, 0xD4A017), ("IΦΘ", 0x4A3426, 0xD4A017, 0xD4A017),
        ]
        for (letters, field, inkOf, trim) in greek { add(letters, "greek") { crest(letters, field, inkOf, trim, $0) } }

        for route in ["LX", "A", "H", "EE", "F", "REXB", "B", "C"] { add("\(route) bus", "bus") { bus(route, $0) } }
        for street in ["EASTON AVE", "COLLEGE AVE", "GEORGE ST", "HAMILTON ST"] { add(street, "street") { plate(street, 0x00754A, 0xFFFFFF, pole: true, $0) } }
        add("Exit 9", "street") { plate("EXIT 9\nNJ TPKE", 0x00754A, 0xFFFFFF, ks: [1, 2], $0) }
        for hall in ["LIVI\nDINING", "BUSCH\nDINING", "NEILSON\nDINING", "THE\nATRIUM"] { add(hall, "dining") { plate(hall, 0x1D1D1D, 0xFFFFFF, frame: 0x9C6926, $0) } }
        add("Taylor ham", "nj") { plate("TAYLOR\nHAM", 0xFF99AA, 0x6D001A, ks: [1, 2], $0) }
        add("Pork roll", "nj") { plate("PORK\nROLL", 0xFFB470, 0x6D001A, ks: [1, 2], $0) }
        add("RU screw", "culture") { plate("RU\nSCREW", 0x000000, 0xBE0039, ks: [1, 2], $0) }
        add("Grease trucks", "culture") { stack([plate("GREASE TRUCK", 0xFFD635, 0xBE0039, ks: [1], $0), fatSandwich()], across: false) }
        named("Touse", "party", "TOUSE", 0x000000, 0xFFFFFF, cups)
        named("Bouse", "party", "BOUSE", 0xBE0039, 0xFFFFFF, house)
        let dumbbell = ["kk.....kk", "kkk...kkk", "kkkkkkkkk", "kkk...kkk", "kk.....kk"]
        add("Werblin", "culture") { stack([grid(dumbbell), plate("WERBLIN", 0xBE0039, 0xFFFFFF, ks: [1], $0), grid(dumbbell)], across: true, gap: 2) }
        add("Alexander Library", "culture") { plate("ALEX\nLIBRARY", 0x6D482F, 0xFFF8B8, frame: 0x000000, $0) }
        add("USACS", "clubs") { scale(terminal(">USACS"), pick([1, 2], $0)) }
        let penguin = ["...kkkkk...", "..kkkkkkk..", "..kwkkkwk..", "..kkaaakk..", ".kkwwwwwkk.", ".kwwwwwwwk.", "kkwwwwwwwkk", "kkwwwwwwwkk", ".kwwwwwwwk.", ".kkwwwwwkk.", "..aaa.aaa.."]
        named("RUSLUG", "clubs", "RUSLUG", 0xFFD635, 0x000000) { grid(penguin) }
        named("RUOC", "clubs", "RUOC", 0x00756F, 0xFFFFFF, mountain)
        add("Finals week", "culture") { plate("FINALS\nWEEK", 0xFFFFFF, 0xBE0039, ks: [1, 2], $0) }

        // Gaming and random pretty things.
        let heart = [".kk...kk.", "krrk.krrk", "krwrkrrrk", "krrrrrrrk", ".krrrrrk.", "..krrrk..", "...krk...", "....k...."]
        let spent = heart.map { String($0.map { "rw".contains($0) ? "S" : $0 }) }
        add("Last hearts", "gaming") { scale(stack([grid(heart), grid(heart), grid(spent)], across: true), pick([1, 2], $0)) }
        small("Sword", "gaming", ["..........kk", ".........kwk", "........kwsk", ".......kwsk.", "......kwsk..", "..k..kwsk...", "..kkkwsk....", "...kask.....", "..kankk.....", ".knk.kk.....", "knk.........", ".k.........."])
        add("Nat 20", "gaming") { scale(d20(), pick([1, 2], $0)) }
        small("Ghost", "gaming", ["...kkkkk...", "..kwwwwwk..", ".kwwwwwwwk.", ".kwkwwwkwk.", ".kwkwwwkwk.", ".kwwwwwwwk.", ".kwwwwwwwk.", ".kwwkwwkwk.", ".kk.kk.kk.."])
        small("Mushroom", "gaming", ["...rrrrr...", ".rrwwrrrrr.", "rrrwwrrwwrr", "rrrrrrrwwrr", "rwwrrrrrrrr", "rwwrrrrrwwr", ".rrrrrrrrr.", "...YYYYY...", "...YkYkY...", "...YYYYY...", "....YYY...."])
        small("Cat", "cute", [".k.......k.", "kak.....kak", "kaakkkkkaak", "kaaaaaaaaak", "kawkaaawkak", "kaaaaPaaaak", "kaaaakaaaak", ".kaaaaaaak.", "..kkkkkkk.."])
        small("Boba", "cute", [".....k...", "....k....", ".kkkkkkk.", ".kwwwwwk.", ".ktttttk.", ".ktttttk.", ".ktttttk.", ".ktntntk.", ".knttntk.", ".ktnnttk.", "..kkkkk.."])
        small("Frog", "cute", [".ggg...ggg.", "gwkg...gwkg", "ggggggggggg", "ggggggggggg", "gkgggggggkg", "ggkkkkkkkgg", ".ggggggggg.", "gg.g...g.gg"])
        add("Sunflower", "cute") { scale(sunflower(), pick([1, 2], $0)) }
        add("Raritan sunset", "scene", raritan)
        add("Pine barrens night", "scene", pines)
        return all
    }()

    /// Background flags: stripes, checks, dithered skies and patterns, so no gap between pieces is ever blank.
    static func flag(_ w: Int, _ h: Int, _ lots: Lots) -> [UInt32] {
        let kind = Int(lots() * 10)
        let cols = (0 ..< 2 + Int(lots() * 3)).map { _ in pick(place, lots) }
        let s = 2 + Int(lots() * 4), night = Int(lots() * Double(skies.count)), sky = skies[night]
        let pride = [0xE40303, 0xFF8C00, 0xFFED00, 0x008026, 0x004DFF, 0x750787].map { rgb(UInt32($0)) }
        let wide = Double(w), high = Double(h)
        var px = Array(repeating: UInt32(0), count: w * h)
        for y in 0 ..< h {
            for x in 0 ..< w {
                let across = Double(x), down = Double(y)
                let c: UInt32
                switch kind {
                case 0: c = cols[y * cols.count / h]
                case 1: c = cols[x * cols.count / w]
                case 2: c = cols[(x / s + y / s) & 1]
                case 3: c = cols[((x + y) / s) % 2]
                case 4: c = lots() < 0.004 && night == 1 ? white : ramp(sky, down / high, x, y)
                case 5: c = pride[y * 6 / h]
                case 6: c = y % s == 0 && (x + (y / s & 1) * 2) % 4 == 0 ? cols[1] : cols[0]
                case 7: c = (y + round(sin(across / 3) * 1.5)) % 5 == 0 ? rgb(0x51E9F4) : ramp(skies[2], down / high, x, y)
                case 8: c = abs(down - high / 2) < high / 8 || abs(across - wide / 3) < high / 8 ? cols[1] : cols[0]
                default: c = across < (high / 2 - abs(down - high / 2)) * 1.2 ? (cols.count > 2 ? cols[2] : cols[0]) : cols[y * 2 / h]
                }
                px[y * w + x] = c
            }
        }
        return px
    }
}
