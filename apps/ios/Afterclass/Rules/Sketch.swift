// The site's own drawings (its covers and the feed's scenes) as plain shapes, and how to paint them. They
// come from Drawings.json, written from the site's (docs/IOS.md §1h): lines and curves only, on a board of
// the drawing's own size with y pointing down. No views here, so the checks can paint them without a phone.
import CoreGraphics
import CoreText
import Foundation

struct Sketch: Decodable, Equatable {
    /// What a moving part looks like at one moment, laid over how it is drawn.
    struct Moment: Decodable, Equatable {
        let t: Double
        var go: [Double]?
        /// `tall` is how much it grows in height, when that is not as much as in width.
        var turn, grow, tall, alpha, drawn, run: Double?
        /// How the time from here to the next one is spent, when that is not how the move spends the rest.
        var ease: Act.Ease?
    }

    struct Act: Decodable, Equatable {
        enum Ease: String, Decodable { case io, o, i, step }
        let ms: Double
        var wait: Double?
        var ease: Ease?
        /// A curve of its own in place of `ease`: the two points of a browser's `cubic-bezier`.
        var bend: [Double]?
        /// `enters` comes on: off stage until it is asked.
        var ever, back, held, enters: Int?
        var times: Double?
        var around: [Double]?
        let keys: [Moment]
    }

    /// One thing painted: a shape (`d`), words, a tag, a player or a place for another drawing.
    struct Mark: Decodable, Equatable {
        var d, fill, line, clip: String?
        var width: Double?
        var dash: [Double]?
        var cap, join, odd, crisp, cell: Int?
        var alpha: Double?
        var text, tag, who, place: String?
        var at: [Double]?
        var size, min, base, per, r: Double?
        var middle: Int?
        var over: [String: Int]?
    }

    struct Part: Decodable, Equatable {
        var acts: [Act]?
        var cells: Int?
        let marks: [Mark]
    }

    enum Fit: String, Decodable { case fill, whole }

    let w, h: Double
    let fit: Fit
    /// Which side is held when it is cut: 0 the start, 1 the end.
    let hold: [Double]
    let parts: [Part]
    /// A cover's own color, and the color of words on it.
    var color, ink: String?

    /// The board laid on a frame of any shape. `top`: held by its top, where a cover has its name, so a short frame cuts the foot.
    func laid(on size: CGSize, top: Bool = false) -> CGAffineTransform {
        let (wide, tall) = (Double(size.width), Double(size.height))
        let k = fit == .fill ? max(wide / w, tall / h) : min(wide / w, tall / h)
        return CGAffineTransform(a: k, b: 0, c: 0, d: k, tx: (wide - w * k) * hold[0], ty: top ? 0 : (tall - h * k) * hold[1])
    }
}

// MARK: Moving

/// Where a part is at one moment.
struct Pose: Equatable {
    var move = CGAffineTransform.identity
    var alpha = 1.0
    /// How much of each line is there, and how far its dashes have run.
    var drawn = 1.0
    var run = 0.0

    /// This pose inside another: a part in a moving part.
    func inside(_ outer: Pose) -> Pose {
        Pose(move: move.concatenating(outer.move), alpha: alpha * outer.alpha, drawn: min(drawn, outer.drawn), run: run + outer.run)
    }
}

extension Sketch.Act {
    /// How long it moves for, once asked.
    var length: Double { (wait ?? 0) + ms * (times ?? 1) }

    /// Before it is asked: as drawn, except what is hidden until then.
    var rest: Pose { held == 1 || ever == 1 ? pose(0) : pose(1) }

    /// `elapsed` in thousandths of a second since it was asked, or since it was told to go back.
    func at(_ elapsed: Double, asked: Bool = true) -> Pose {
        guard asked else {
            guard held == 1, ms > 0 else { return rest }
            return pose(1 - Self.curve(ease, Swift.min(1, elapsed / ms)), eased: true)
        }
        let time = elapsed - (wait ?? 0)
        if ms <= 0 { return pose(1) }
        if time <= 0 { return pose(0) }
        let round = time / ms
        if ever != 1 && round >= (times ?? 1) { return pose(1) }
        // What goes on for ever has no end to rest at.
        guard round.isFinite else { return rest }
        let part = round - round.rounded(.down)
        let backward = back == 1 && Int(round) % 2 == 1
        return pose(backward ? 1 - part : part)
    }

    private func pose(_ t: Double, eased: Bool = false) -> Pose {
        let next = keys.firstIndex { $0.t >= t } ?? keys.count - 1
        guard next > 0 else { return pose(keys[0], keys[0], 0) }
        let (a, b) = (keys[next - 1], keys[next])
        let part = (t - a.t) / (b.t - a.t)
        return pose(a, b, eased ? part : bend.map { Self.bezier(($0[0], $0[1]), ($0[2], $0[3]), part) } ?? Self.curve(a.ease ?? ease, part))
    }

    private func pose(_ a: Sketch.Moment, _ b: Sketch.Moment, _ p: Double) -> Pose {
        func between(_ from: Double?, _ to: Double?, _ plain: Double) -> Double { (from ?? plain) + ((to ?? plain) - (from ?? plain)) * p }
        let (x, y) = (between(a.go?[0], b.go?[0], 0), between(a.go?[1], b.go?[1], 0))
        let turn = between(a.turn, b.turn, 0) * .pi / 180
        let (wide, tall) = (between(a.grow, b.grow, 1), between(a.tall ?? a.grow, b.tall ?? b.grow, 1))
        let (ax, ay) = (around?[0] ?? 0, around?[1] ?? 0)
        let move = CGAffineTransform(translationX: -ax, y: -ay)
            .concatenating(CGAffineTransform(scaleX: wide, y: tall))
            .concatenating(CGAffineTransform(a: cos(turn), b: sin(turn), c: -sin(turn), d: cos(turn), tx: 0, ty: 0))
            .concatenating(CGAffineTransform(translationX: ax + x, y: ay + y))
        return Pose(move: move, alpha: between(a.alpha, b.alpha, 1), drawn: between(a.drawn, b.drawn, 1), run: between(a.run, b.run, 0))
    }

    /// The site's own timing: `ease-in-out`, `ease-out`, `ease-in` and a hard step, as a browser works them out.
    static func curve(_ ease: Ease?, _ p: Double) -> Double {
        switch ease {
        case nil: return p
        case .step: return p < 0.5 ? 0 : 1
        case .io: return bezier((0.42, 0), (0.58, 1), p)
        case .o: return bezier((0, 0), (0.58, 1), p)
        case .i: return bezier((0.42, 0), (1, 1), p)
        }
    }

    /// A curve from (0, 0) by two points to (1, 1). They may lie past the end: it goes over and comes back.
    private static func bezier(_ one: (x: Double, y: Double), _ two: (x: Double, y: Double), _ x: Double) -> Double {
        if x <= 0 { return 0 }
        if x >= 1 { return 1 }
        func at(_ t: Double, _ a: Double, _ b: Double) -> Double { 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t }
        var (low, high, t) = (0.0, 1.0, x)
        for _ in 0 ..< 24 {
            if at(t, one.x, two.x) < x { low = t } else { high = t }
            t = (low + high) / 2
        }
        return at(t, one.y, two.y)
    }
}

extension Sketch.Part {
    /// How long the longest of its moves takes, once asked. Moves that never end do not count.
    var length: Double { (acts ?? []).filter { $0.ever != 1 }.map(\.length).max() ?? 0 }
    var loops: Bool { (acts ?? []).contains { $0.ever == 1 } }
    var enters: Bool { (acts ?? []).contains { $0.enters == 1 } }
    var rest: Pose { posed { $0.rest } }

    func at(_ elapsed: Double, asked: Bool = true) -> Pose { posed { $0.at(elapsed, asked: asked) } }

    /// The moves are listed from the outermost in.
    private func posed(_ each: (Sketch.Act) -> Pose) -> Pose { (acts ?? []).reversed().reduce(Pose()) { $0.inside(each($1)) } }
}

// MARK: Painting

/// What a card fills into a drawing.
struct Fill {
    /// Colors by name: `room` is the room's, `$shop` a shop's own. `far` is worked out from the room's.
    var colors: [String: UInt32] = [:]
    /// The words for `$name`, and for each tag by its name. A tag without words is not hung.
    var words: [String: String] = [:]
    /// The cells of the canvas that are lit, and in what color.
    var lit: Set<Int> = []
    var light: UInt32 = 0
    /// The drawing for each named place.
    var places: [String: Sketch] = [:]
    /// The picture of a player by their place on the card, 40 cells wide and 54 tall.
    var player: (String, [String: Int]) -> CGImage? = { _, _ in nil }
    /// Who those players are: two fills with the same cast draw the same people.
    var cast: [String] = []
    /// Static words are part of a drawing; the checks leave them out.
    var lettered = true
    /// A pixel's edge lies on a whole point of the screen. The checks turn it off: which of two points an
    /// edge between them goes to is each painter's own choice, and they compare colors.
    var crisp = true

    /// This fill paints what the other one does, so a picture already painted still stands.
    func same(as other: Fill) -> Bool {
        colors == other.colors && words == other.words && lit == other.lit && light == other.light && cast == other.cast
            && places == other.places && lettered == other.lettered && crisp == other.crisp
    }

    func color(_ name: String) -> UInt32? {
        if name.hasPrefix("#") { return UInt32(name.dropFirst(), radix: 16) }
        if let own = colors[name] { return own }
        // feed.css: the crowd stands in the room's color with a third of ink in it.
        if name == "far" { return colors["room"].map { Self.mix($0, Self.ink, 0.3) } }
        return nil
    }

    static let ink: UInt32 = 0x0B0D1C

    private static func mix(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
        [16, 8, 0].reduce(0) { sum, shift in
            let (x, y) = (Double(a >> UInt32(shift) & 0xFF), Double(b >> UInt32(shift) & 0xFF))
            return sum << 8 | UInt32((x + (y - x) * t).rounded())
        }
    }
}

/// Paints marks onto a board that is already laid out, with y pointing down.
struct SketchPainter {
    /// The display face, for words and tags.
    static let face = "DelaGothicOne-Regular"
    let fill: Fill
    let context: CGContext

    /// `lit` paints only the lit cells (they blink on their own); without it a lit cell is painted with the rest.
    func paint(_ part: Sketch.Part, pose: Pose = Pose(), lit: Bool? = nil) {
        context.saveGState()
        defer { context.restoreGState() }
        context.concatenate(pose.move)
        for mark in part.marks {
            let shines = mark.cell.map(fill.lit.contains) ?? false
            if let lit, lit != shines { continue }
            if mark.d != nil { shape(mark, pose, shines) }
            else if mark.text != nil { words(mark, pose.alpha) }
            else if mark.tag != nil { tag(mark, pose.alpha) }
            else if mark.who != nil { player(mark, pose.alpha) }
            else if mark.place != nil { place(mark, pose.alpha) }
        }
    }

    private func shape(_ mark: Sketch.Mark, _ pose: Pose, _ shines: Bool) {
        guard let d = mark.d else { return }
        context.saveGState()
        defer { context.restoreGState() }
        context.setAlpha((mark.alpha ?? 1) * pose.alpha)
        context.setShouldAntialias(mark.crisp != 1 || !fill.crisp)
        if let clip = mark.clip {
            context.addPath(Outline.path(clip))
            context.clip()
        }
        let path = Outline.path(d)
        if let name = mark.fill, let color = shines ? fill.light : fill.color(name) {
            context.addPath(path)
            context.setFillColor(Self.color(color))
            context.fillPath(using: mark.odd == 1 ? .evenOdd : .winding)
        }
        if let name = mark.line, let color = fill.color(name), let width = mark.width {
            context.setStrokeColor(Self.color(color))
            context.setLineWidth(width)
            context.setLineCap(mark.cap == 1 ? .round : .butt)
            context.setLineJoin(mark.join == 1 ? .round : .miter)
            context.setMiterLimit(4)
            if pose.drawn < 1 {
                // A line being drawn on is one dash, as long as what is there so far.
                guard pose.drawn > 0 else { return }
                let long = CGFloat(pose.drawn) * Outline.length(path)
                context.setLineDash(phase: 0, lengths: [long, long / CGFloat(pose.drawn) * 2])
            } else if let dash = mark.dash {
                let round = dash.reduce(0, +) * (dash.count % 2 == 0 ? 1 : 2)
                let phase = pose.run.truncatingRemainder(dividingBy: round)
                context.setLineDash(phase: phase < 0 ? phase + round : phase, lengths: dash.map { CGFloat($0) })
            }
            context.addPath(path)
            context.strokePath()
        }
    }

    private func said(_ text: String) -> String? {
        text.hasPrefix("$") ? fill.words[String(text.dropFirst())] : fill.lettered ? text : nil
    }

    private func words(_ mark: Sketch.Mark, _ alpha: Double) {
        guard let text = mark.text.flatMap(said), let at = mark.at, let color = mark.fill.flatMap(fill.color) else { return }
        set(text, at: at, size: mark.size ?? 34, middle: mark.middle == 1, color: color, alpha: alpha)
    }

    /// Paper, an ink outline and a hard shadow, as wide as its words need (`tag` in feed-art.tsx).
    private func tag(_ mark: Sketch.Mark, _ alpha: Double) {
        guard let text = mark.tag.flatMap({ fill.words[$0] }), let at = mark.at, let paper = mark.fill.flatMap(fill.color) else { return }
        let wide = max(mark.min ?? 92, (mark.base ?? 0) + (mark.per ?? 0) * Double(text.count))
        context.saveGState()
        context.concatenate(Self.matrix(at))
        context.setAlpha(alpha)
        let sheet = CGRect(x: -wide / 2, y: -26, width: wide, height: 52)
        context.addPath(CGPath(roundedRect: sheet.offsetBy(dx: 5, dy: 5), cornerWidth: 12, cornerHeight: 12, transform: nil))
        context.setFillColor(Self.color(Fill.ink))
        context.fillPath()
        context.addPath(CGPath(roundedRect: sheet, cornerWidth: 12, cornerHeight: 12, transform: nil))
        context.setFillColor(Self.color(paper))
        context.setStrokeColor(Self.color(Fill.ink))
        context.setLineWidth(4)
        context.drawPath(using: .fillStroke)
        context.restoreGState()
        set(text, at: Self.moved(at, 0, 13), size: 34, middle: true, color: Fill.ink, alpha: alpha)
    }

    /// The middle of their face at the mark, and `r` about half the width of their head (`Person` in character.tsx).
    private func player(_ mark: Sketch.Mark, _ alpha: Double) {
        guard let name = mark.who, let at = mark.at, let r = mark.r, let picture = fill.player(name, mark.over ?? [:]) else { return }
        let cell = r / 12
        context.saveGState()
        context.concatenate(Self.matrix(at))
        // A picture is painted from its foot up.
        context.translateBy(x: -20 * cell, y: (54 - 21) * cell)
        context.scaleBy(x: 1, y: -1)
        context.interpolationQuality = .none
        context.setAlpha(alpha)
        context.draw(picture, in: CGRect(x: 0, y: 0, width: 40 * cell, height: 54 * cell))
        context.restoreGState()
    }

    /// Another drawing, its middle on the mark.
    private func place(_ mark: Sketch.Mark, _ alpha: Double) {
        guard let sketch = mark.place.flatMap({ fill.places[$0] }), let at = mark.at else { return }
        context.saveGState()
        context.concatenate(Self.matrix(at))
        context.translateBy(x: -sketch.w / 2, y: -sketch.h / 2)
        for part in sketch.parts { paint(part, pose: Pose(alpha: alpha)) }
        context.restoreGState()
    }

    private func set(_ text: String, at: [Double], size: Double, middle: Bool, color: UInt32, alpha: Double) {
        let font = CTFontCreateWithName(Self.face as CFString, size, nil)
        let marks: [CFString: Any] = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: Self.color(color)]
        let styled = CFAttributedStringCreate(nil, text as CFString, marks as CFDictionary)
        guard let styled else { return }
        let line = CTLineCreateWithAttributedString(styled)
        let wide = CTLineGetTypographicBounds(line, nil, nil, nil)
        context.saveGState()
        context.concatenate(Self.matrix(at))
        context.translateBy(x: middle ? -wide / 2 : 0, y: 0)
        // Type is set with y pointing up.
        context.scaleBy(x: 1, y: -1)
        context.textMatrix = .identity
        context.textPosition = .zero
        context.setAlpha(alpha)
        CTLineDraw(line, context)
        context.restoreGState()
    }

    private static func matrix(_ m: [Double]) -> CGAffineTransform {
        m.count == 6 ? CGAffineTransform(a: m[0], b: m[1], c: m[2], d: m[3], tx: m[4], ty: m[5]) : .identity
    }

    private static func moved(_ m: [Double], _ x: Double, _ y: Double) -> [Double] {
        guard m.count == 6 else { return m }
        return [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
    }

    private static func color(_ hex: UInt32) -> CGColor {
        CGColor(srgbRed: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, alpha: 1)
    }
}

/// `M10 20L30 40Z` as a path, kept once it is made.
enum Outline {
    private final class Kept { let path: CGPath; init(_ path: CGPath) { self.path = path } }
    private static let kept = NSCache<NSString, Kept>()

    static func path(_ d: String) -> CGPath {
        if let known = kept.object(forKey: d as NSString) { return known.path }
        let path = read(d)
        kept.setObject(Kept(path), forKey: d as NSString)
        return path
    }

    /// Only M, L, C and Z, each number absolute and apart from the next by one space.
    private static func read(_ d: String) -> CGPath {
        let path = CGMutablePath()
        let marks = Array(d.utf8)
        var at = 0
        while at < marks.count {
            let step = marks[at]
            at += 1
            var end = at
            while end < marks.count, marks[end] < UInt8(ascii: "A") { end += 1 }
            let n = String(decoding: marks[at ..< end], as: UTF8.self).split(separator: " ").compactMap { Double($0) }
            at = end
            switch step {
            case UInt8(ascii: "M") where n.count == 2: path.move(to: CGPoint(x: n[0], y: n[1]))
            case UInt8(ascii: "L") where n.count == 2: path.addLine(to: CGPoint(x: n[0], y: n[1]))
            case UInt8(ascii: "C") where n.count == 6:
                path.addCurve(to: CGPoint(x: n[4], y: n[5]), control1: CGPoint(x: n[0], y: n[1]), control2: CGPoint(x: n[2], y: n[3]))
            case UInt8(ascii: "Z"): path.closeSubpath()
            default: break
            }
        }
        return path.copy() ?? path
    }

    /// How long a path is, near enough to draw it on.
    static func length(_ path: CGPath) -> CGFloat {
        var (long, here, start) = (CGFloat(0), CGPoint.zero, CGPoint.zero)
        func to(_ next: CGPoint) {
            long += hypot(next.x - here.x, next.y - here.y)
            here = next
        }
        path.applyWithBlock { pointer in
            let step = pointer.pointee
            switch step.type {
            case .moveToPoint:
                here = step.points[0]
                start = here
            case .addLineToPoint: to(step.points[0])
            case .addCurveToPoint:
                let (a, b, c, d) = (here, step.points[0], step.points[1], step.points[2])
                for i in 1 ... 16 {
                    let t = CGFloat(i) / 16
                    let (p, q, r, s) = ((1 - t) * (1 - t) * (1 - t), 3 * (1 - t) * (1 - t) * t, 3 * (1 - t) * t * t, t * t * t)
                    to(CGPoint(x: p * a.x + q * b.x + r * c.x + s * d.x, y: p * a.y + q * b.y + r * c.y + s * d.y))
                }
            case .closeSubpath: to(start)
            default: break
            }
        }
        return long
    }
}
