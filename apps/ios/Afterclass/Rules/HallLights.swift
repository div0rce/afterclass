// Which of a Blackout hall's windows are lit, and where each goes (docs/BLACKOUT.md §5): the site's own list
// (Blackout.json) and the site's own order, so a window lit on one screen is lit on all of them.
import CoreGraphics
import Foundation

struct HallDrawn: Decodable {
    let name: String
    let w, h: Double
    /// Where the building stands in the picture.
    let hall: [Double]
    /// Each as x, y, wide, tall, and where it is on the sheet of lit ones.
    let windows, rest: [[Int]]

    /// The windows lit tonight, in the order they came on. With the last one the door comes on too.
    func lit(_ of: ReelHall) -> [[Int]] {
        let on = Self.order(windows.count, "\(of.art):\(of.day)").prefix(max(0, of.lit)).map { windows[$0] }
        return of.lit >= windows.count ? on + rest : on
    }

    /// Where the picture lies on a scene: the whole building beside the corner's keys, the ground to both edges (`.bo-hall`).
    func frame(on size: CGSize) -> CGRect {
        let (wide, tall) = (Double(size.width), Double(size.height))
        let u = max(wide / w, min(0.96 * wide / hall[2], (tall - 96) / (hall[3] - 8)))
        return CGRect(x: wide / 2 - (hall[0] + hall[2] / 2) * u, y: tall - (hall[1] + hall[3] + 14) * u, width: w * u, height: h * u)
    }

    /// `lightOrder` in @quad/core.
    static func order(_ count: Int, _ seed: String) -> [Int] {
        var h: UInt32 = 2_166_136_261
        for c in seed.utf16 { h = (h ^ UInt32(c)) &* 16_777_619 }
        func next() -> Double {
            h = h &+ 0x6D2B_79F5
            var t = (h ^ (h >> 15)) &* (1 | h)
            t = (t &+ ((t ^ (t >> 7)) &* (61 | t))) ^ t
            return Double(t ^ (t >> 14)) / 4_294_967_296
        }
        var order = Array(0 ..< count)
        for i in stride(from: count - 1, to: 0, by: -1) { order.swapAt(i, Int(next() * Double(i + 1))) }
        return order
    }
}
