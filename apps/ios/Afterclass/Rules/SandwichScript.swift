// Fat Sandwich's rules, scene and words, run as the site wrote them (docs/IOS.md §1n). `Sandwich.json` is packed by
// scripts/ios/sandwich.mjs from apps/web/src/platform/sandwich-native.ts. Nothing of the game is written again here:
// a run is stepped by the same code the server checks it with, and what the scene draws is a list of plain strokes
// that `Easel` carries out.
import CoreGraphics
import Foundation
import JavaScriptCore

/// Everything on the screen that is not the counter (`Hud` in sandwich-native.ts).
struct SandwichHud: Decodable, Equatable {
    enum Stage: String, Decodable { case lobby, dealing, teach, run, over }
    struct Say: Decodable, Equatable { let n: Int; let text: String; let bad: Bool }
    struct Big: Decodable, Equatable { let n: Int; let text: String }
    struct Coach: Decodable, Equatable { let say: String; let at: String; let waits: Bool }
    struct Special: Decodable, Equatable { let name: String; let line: String }
    struct Month: Decodable, Equatable { let title: String; let line: String; let built: [CGFloat] }
    struct End: Decodable, Equatable {
        enum How: String, Decodable { case won, even, lost }
        let how: How
        let title, near, next, key, run: String
        let place: [Int]?
        let practice, sending, unsent: Bool
        let built: [CGFloat]
    }

    let stage: Stage
    let counts: [Int]
    let cook: String
    let says: [Say]
    let big: Big
    let left: Int
    let late: Bool
    let grease, has, need: Int
    let prize: Bool
    let keys: [Bool]
    let ringing: Bool
    let coach: Coach?
    let month: Month
    /// The rule of the day.
    let special: Special?
    let problem: String
    let end: End?
}

@MainActor
final class SandwichScript {
    /// What one frame came to, besides the picture.
    struct Frame: Decodable {
        let hud: SandwichHud?
        let notes: [Sound.Note]?
        let feel: [String]?
        let stale: Bool?
    }
    /// The app's line to the server: a path, a body as JSON, and where the answer goes.
    typealias Ask = (_ path: String, _ body: String, _ answer: @escaping (_ status: Int, _ body: String, _ message: String) -> Void) -> Void

    let easel = Easel()
    private let context: JSContext
    private let counter: JSValue

    /// `packed` is `Sandwich.json`. Nil when it cannot be run, which the screen says.
    init?(packed: Data, food: CGImage?, still: Bool, ask: @escaping Ask) {
        struct Packed: Decodable { let script: String }
        guard let script = try? JSONDecoder().decode(Packed.self, from: packed).script, let context = JSContext() else { return nil }
        context.evaluateScript(script)
        let line: @convention(block) (String, String, JSValue) -> Void = { path, body, answer in
            ask(path, body) { status, body, message in _ = answer.call(withArguments: [status, body, message]) }
        }
        guard let made = context.objectForKeyedSubscript("Sandwich")?.invokeMethod("makeCounter", withArguments: [unsafeBitCast(line, to: AnyObject.self)]), made.isObject else { return nil }
        (self.context, counter) = (context, made)
        if let food { easel.hang(food, as: Easel.food) }
        call("open", food?.width ?? 0, food?.height ?? 0, still)
        // Opening draws too: the toasted food a press leaves behind. The first frame's tape would wipe it out unread.
        draw()
    }

    @discardableResult
    func call(_ name: String, _ with: Any...) -> JSValue? { counter.invokeMethod(name, withArguments: with) }

    /// Brings the run up to `now`, in thousandths of a second, and draws it.
    func frame(_ now: Double) -> Frame? {
        let said = call("frame", now)?.toString() ?? ""
        draw()
        return said.isEmpty ? nil : try? JSONDecoder().decode(Frame.self, from: Data(said.utf8))
    }

    /// The month's sandwich, as the lobby shows it or as a won run leaves it.
    func built(won: Bool) -> CGImage? {
        call("built", won)
        draw()
        return easel.picture(of: Easel.built)
    }

    /// The counter's size in points: whole cells, so a little past its frame.
    var size: CGSize { CGSize(width: call("wide")?.toDouble() ?? 0, height: call("high")?.toDouble() ?? 0) }

    private func draw() {
        guard let list = call("tape"), let length = call("length")?.toInt32(), length > 0, let words = bytes(of: list) else { return }
        let tape = UnsafeBufferPointer(start: words.assumingMemoryBound(to: Double.self), count: Int(length))
        easel.play(tape) { [self] at, count in
            guard let list = call("pixels", at), let words = bytes(of: list) else { return nil }
            return Data(bytes: words, count: count)
        }
    }

    private func bytes(of list: JSValue) -> UnsafeMutableRawPointer? {
        JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, list.jsValueRef, nil)
    }
}

/// Carries out the strokes of a tape on pictures of its own, one a surface.
final class Easel {
    /// As `TAPE` in sandwich-native.ts has them, in order, with how many numbers follow each (native-sandwich.test.ts).
    enum Stroke: Int, CaseIterable {
        case target, save, restore, clip, move, turn, scale, fill, draw, clear, pixels

        var count: Int {
            switch self {
            case .target: 3
            case .save, .restore: 0
            case .clip: 4
            case .move: 2
            case .turn: 1
            case .scale: 2
            case .fill: 7
            case .draw: 9
            case .clear: 4
            case .pixels: 5
            }
        }
    }

    static let stage = 0, food = 1, mine = 2, theirs = 3, built = 4

    private struct Cut: Hashable { let from, x, y, w, h: Int }
    private let space = CGColorSpace(name: CGColorSpace.sRGB)!
    private var sheets: [Int: CGContext] = [:]
    private var pictures: [Int: CGImage] = [:]
    private var cuts: [Cut: CGImage] = [:]

    /// A picture the scene draws from.
    func hang(_ picture: CGImage, as id: Int) {
        pictures[id] = picture
    }

    /// The surface as it stands. Kept until something is drawn on it again.
    func picture(of id: Int) -> CGImage? {
        if let known = pictures[id] { return known }
        let made = sheets[id]?.makeImage()
        pictures[id] = made
        return made
    }

    func play(_ tape: UnsafeBufferPointer<Double>, pixels: (_ at: Int, _ count: Int) -> Data?) {
        var at = 0
        var on: CGContext?
        while at < tape.count, let stroke = Stroke(rawValue: Int(tape[at])), at + stroke.count < tape.count {
            let n = { (i: Int) in CGFloat(tape[at + 1 + i]) }
            let box = { (i: Int) in CGRect(x: n(i), y: n(i + 1), width: n(i + 2), height: n(i + 3)) }
            switch stroke {
            case .target:
                let id = Int(n(0))
                on = sheet(id, Int(n(1)), Int(n(2)))
                changed(id)
            case .save: on?.saveGState()
            case .restore: on?.restoreGState()
            case .clip: on?.clip(to: box(0))
            case .move: on?.translateBy(x: n(0), y: n(1))
            case .turn: on?.rotate(by: n(0))
            case .scale: on?.scaleBy(x: n(0), y: n(1))
            case .fill:
                let color = Int(n(0))
                on?.setBlendMode(n(2) == 1 ? .sourceAtop : .normal)
                on?.setFillColor(CGColor(colorSpace: space, components: [CGFloat(color >> 16 & 255) / 255, CGFloat(color >> 8 & 255) / 255, CGFloat(color & 255) / 255, n(1)])!)
                on?.fill(box(3))
                on?.setBlendMode(.normal)
            case .draw:
                if let picture = cut(Int(n(0)), box(1)) { put(picture, in: box(5), on) }
            case .clear: on?.clear(box(0))
            case .pixels:
                let (w, h) = (Int(n(3)), Int(n(4)))
                if let data = pixels(Int(n(0)), w * h * 4), let from = CGDataProvider(data: data as CFData),
                   let picture = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: from, decode: nil, shouldInterpolate: false, intent: .defaultIntent) {
                    put(picture, in: CGRect(x: n(1), y: n(2), width: n(3), height: n(4)), on)
                }
            }
            at += 1 + stroke.count
        }
    }

    private func changed(_ id: Int) {
        pictures[id] = nil
        // Everything cut from a surface that is drawn again was cut from the old one. The food and its toasted copy never are.
        if cuts.keys.contains(where: { $0.from == id }) { cuts = cuts.filter { $0.key.from != id } }
    }

    /// Counted from the top left, as the scene counts.
    private func sheet(_ id: Int, _ w: Int, _ h: Int) -> CGContext? {
        if let known = sheets[id], known.width == w, known.height == h { return known }
        guard w > 0, h > 0, let made = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        made.interpolationQuality = .none
        made.translateBy(x: 0, y: CGFloat(h))
        made.scaleBy(x: 1, y: -1)
        sheets[id] = made
        return made
    }

    private func cut(_ from: Int, _ box: CGRect) -> CGImage? {
        let key = Cut(from: from, x: Int(box.minX), y: Int(box.minY), w: Int(box.width), h: Int(box.height))
        if let known = cuts[key] { return known }
        guard let whole = picture(of: from) else { return nil }
        let made = box.size == CGSize(width: whole.width, height: whole.height) ? whole : whole.cropping(to: box)
        cuts[key] = made
        return made
    }

    /// Core Graphics draws a picture from its foot up, and the sheet is turned over, so the picture is turned back.
    private func put(_ picture: CGImage, in box: CGRect, _ on: CGContext?) {
        guard let on else { return }
        on.saveGState()
        on.translateBy(x: box.minX, y: box.maxY)
        on.scaleBy(x: 1, y: -1)
        on.draw(picture, in: CGRect(origin: .zero, size: box.size))
        on.restoreGState()
    }
}
