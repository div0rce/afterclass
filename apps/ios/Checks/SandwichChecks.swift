// Fat Sandwich in the app (docs/IOS.md §1n): the packed game runs in the phone's own JavaScript, comes to the same
// sandwich as the site and the server do, to the last bit, and every stroke it draws is one the app knows.
import CoreGraphics
import Foundation
import ImageIO

private struct Case: Decodable {
    let seed, ticks: Int
    let counts: [Int]
    let left: Int
    let strokes: Int
    /// Every number of the tape added up in order, which one stroke out of place by a cell would change.
    let sum: Double
    /// Cells of the counter, across and down, and what some of them look like.
    let size: [Int]
    let cells: [[Int]]
}

@MainActor
func sandwichChecks() {
    let cases: [Case] = read("apps/ios/Checks/sandwich.json")
    let food = CGImageSourceCreateWithURL(URL(fileURLWithPath: "apps/ios/Afterclass/SandwichFood.png") as CFURL, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
    guard let packed = try? Data(contentsOf: URL(fileURLWithPath: "apps/ios/Afterclass/Sandwich.json")), let food,
          let script = SandwichScript(packed: packed, food: food, still: true, ask: { _, _, _ in })
    else { return check("the packed game starts", false) }
    check("what it draws as it opens is kept: the toasted food of a pressed layer", (Easel.built + 1 ..< 60).contains { script.easel.picture(of: $0) != nil })
    script.call("size", 390, 600, 3)
    for one in cases {
        script.call("skipTo", one.seed, one.ticks)
        let hud = script.frame(0)?.hud
        check("a run comes to the same sandwich here (\(one.seed), \(one.ticks) ticks)", hud?.counts == one.counts && hud?.left == one.left)
        var (sum, strokes) = (0.0, 0)
        if let list = script.call("tape"), let length = script.call("length")?.toInt32() {
            for i in 0 ..< Int(length) { sum += (list.atIndex(i)?.toDouble() ?? 0) * Double(i % 97 + 1) }
            strokes = Int(length)
        }
        check("and is drawn with the same strokes", strokes == one.strokes && abs(sum - one.sum) < 1e-3)
        let picture = script.easel.picture(of: Easel.stage)
        check("on a counter of the same size", picture.map { [$0.width, $0.height] } == one.size)
        let wrong = picture.map { unlike($0, one.cells) } ?? ["no picture"]
        check((["with the same colors in the same places"] + wrong).joined(separator: ", "), wrong.isEmpty && !one.cells.isEmpty)
    }
    check("the month's sandwich is drawn", script.built(won: false).map { $0.width > 20 && $0.height > 20 } == true)
}

/// The cells that are another color here than on the site. Each is where it is, then its color, and may be off by a
/// shade: color spaces round.
private func unlike(_ picture: CGImage, _ cells: [[Int]]) -> [String] {
    var bytes = [UInt8](repeating: 0, count: picture.width * picture.height * 4)
    guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return ["no color space"] }
    bytes.withUnsafeMutableBytes { raw in
        CGContext(data: raw.baseAddress, width: picture.width, height: picture.height, bitsPerComponent: 8, bytesPerRow: picture.width * 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?
            .draw(picture, in: CGRect(x: 0, y: 0, width: picture.width, height: picture.height))
    }
    return cells.compactMap { cell in
        let at = (cell[1] * picture.width + cell[0]) * 4
        let here = (0 ..< 3).map { Int(bytes[at + $0]) }
        return (0 ..< 3).allSatisfy { abs(here[$0] - cell[2 + $0]) <= 3 } ? nil : "\(cell[0]),\(cell[1]) is \(here), not \(Array(cell[2...]))"
    }
}
