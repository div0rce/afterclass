// The site's drawings come out in Swift as they do on the site (docs/IOS.md §1h): each is painted onto a
// square and the average color of 12 by 12 fields of it compared with what native-drawings.test.tsx found.
import CoreGraphics
import Foundation

private let sample: [String: UInt32] = ["room": 0xFF7A1A, "far": 0xB75A1B, "$tile": 0x19C2A0, "$shop": 0x3F7FD6, "$ink": 0x0B0D1C, "$tile0": 0x7CF29A, "$tile1": 0x3DDC84, "$tile2": 0x1F9D57, "$tile3": 0x2A3070, "$tile4": 0x7CF29A]

private func fields(_ sketch: Sketch) -> [Double] {
    let side = 240
    var bytes = [UInt8](repeating: 0, count: side * side * 4)
    bytes.withUnsafeMutableBytes { memory in
        guard let context = CGContext(data: memory.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
        context.setFillColor(CGColor(srgbRed: 1, green: 122.0 / 255, blue: 26.0 / 255, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: side, height: side))
        context.translateBy(x: 0, y: CGFloat(side))
        context.scaleBy(x: CGFloat(side) / CGFloat(sketch.w), y: -CGFloat(side) / CGFloat(sketch.h))
        let painter = SketchPainter(fill: Fill(colors: sample, lettered: false, crisp: false), context: context)
        for part in sketch.parts { painter.paint(part, pose: part.rest) }
    }
    var sums = [Double](repeating: 0, count: 12 * 12 * 3)
    for y in 0 ..< side {
        for x in 0 ..< side {
            for c in 0 ..< 3 { sums[(y / 20 * 12 + x / 20) * 3 + c] += Double(bytes[(y * side + x) * 4 + c]) / 400 }
        }
    }
    return sums
}

func drawingChecks() {
    let sketches: [String: Sketch] = read("apps/ios/Afterclass/Drawings.json")
    let grids: [String: String] = read("apps/ios/Checks/drawings.json")
    check("the app has every drawing the site made", sketches.count > 70 && Set(sketches.keys) == Set(grids.keys))
    for (name, grid) in grids.sorted(by: { $0.key < $1.key }) {
        guard let sketch = sketches[name] else { continue }
        let marks = Array(grid.utf8)
        let theirs = stride(from: 0, to: marks.count, by: 2).map { Double(UInt8(String(decoding: marks[$0 ..< $0 + 2], as: UTF8.self), radix: 16)!) }
        let apart = zip(fields(sketch), theirs).map { abs($0 - $1) }
        let (most, mean) = (apart.max() ?? 255, apart.reduce(0, +) / Double(apart.count))
        check("\(name) looks as it does on the site (\(String(format: "%.1f, %.2f", most, mean)))", apart.count == 432 && most < 16 && mean < 1.5)
    }
    var (one, two) = (Fill(colors: sample), Fill(colors: sample))
    check("a scene filled the same way is not painted again", one.same(as: two))
    (one.cast, two.cast) = (["a", "b"], ["b", "a"])
    check("one with other players in it is", !one.same(as: two))
    two = Fill(colors: sample)
    two.places["stamp0"] = sketches["cover.quad"]
    check("and one with another stamp on it", !Fill(colors: sample).same(as: two))
    let bob = sketches["won.1"]!.parts.first { $0.loops }!
    check("a bob is half way up after half its time", abs(bob.at(900).move.ty + 3) < 0.01)
    check("at the top after all of it, and back down after twice that", abs(bob.at(1800).move.ty + 6) < 0.01 && abs(bob.at(3599).move.ty) < 0.01)
    let cap = sketches["cover.button"]!.parts.first { $0.length == 140 }!
    check("a held move stays, and goes back when told to", cap.at(.infinity).move.ty == 12 && cap.at(0, asked: false).move.ty == 12 && cap.at(140, asked: false).move.ty == 0 && cap.rest.move.ty == 0)
    check("a line is whole at rest and drawn on when played", sketches["cover.hitman"]!.parts.contains { $0.rest.drawn == 1 && $0.at(0).drawn == 0 && $0.at(.infinity).drawn == 1 })
    // A how-to's parts come on: off stage until their beat, a little past their place, then in it. At rest they simply stand there.
    let first = sketches["how.daily.prompts"]!.parts.first { $0.enters }!
    let past = first.at(120 + 520 * 0.4).move.ty
    check("a part that comes on waits below, goes past its place and settles", first.at(0).alpha == 0 && first.at(0).move.ty == 120 && past < -1 && past > -30 && abs(first.at(120 + 520 + 1800 * 2).move.ty) < 6.01 && first.at(.infinity).alpha == 1)
    check("and is there from the start where nothing moves", sketches.values.allSatisfy { $0.parts.allSatisfy { !$0.enters || ($0.rest.alpha == 1 && $0.rest.move.isIdentity) } })
    let falls = sketches["how.daily.once"]!.parts.first { $0.enters }!
    check("one that drops lands, hops once and lies still", falls.at(230 + 560 * 0.6).move.ty == 0 && abs(falls.at(230 + 560 * 0.78).move.ty + 14) < 0.01 && falls.at(230 + 560).move.ty == 0)
    let head = sketches["cover.squirrels"]!.parts.first { $0.length == 900 }!
    let bite = head.at(153).move
    check("the squirrel's head squashes down on its foot as it chews", abs(bite.a - 1.03) < 0.001 && abs(bite.d - 0.95) < 0.001 && head.at(297).move.d == 1 && head.at(.infinity).move.isIdentity)
    check("the pixel about to be placed is not there yet", sketches["cover.quad"]!.parts.contains { $0.rest.alpha == 0 && $0.at(.infinity).alpha == 1 })
    let wide = sketches["cover.quad"]!.laid(on: CGSize(width: 300, height: 200))
    check("a cover fills its frame and is cut evenly", wide.a == 1 && wide.tx == 0 && wide.ty == -100)
    let named = sketches["cover.exam"]!.laid(on: CGSize(width: 300, height: 331), top: true)
    check("a cover held by its top keeps the game's name whole", named.a == 1 && named.ty == 0)
    check("every cover says its colors in full", sketches.values.allSatisfy { [$0.color, $0.ink].allSatisfy { $0 == nil || $0!.count == 7 } })
    let band = sketches["daily.band"]!.laid(on: CGSize(width: 260, height: 214))
    check("the daily band is held by its right end", band.a == 1 && band.tx == -260)
}
