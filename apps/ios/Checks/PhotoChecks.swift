// The part of a photo that is read is the part the player put in the oval, the right way up (docs/IOS.md §1c).
// Needs Core Graphics, so it runs on GitHub's Mac and does nothing in a Linux container.
#if canImport(CoreGraphics)
import CoreGraphics
import Foundation

func photoChecks() {
    // Twice the frame each way, a color to each quarter.
    let (width, height) = (PhotoFrame.width * 2, PhotoFrame.height * 2)
    let red: [UInt8] = [255, 0, 0, 255], green: [UInt8] = [0, 255, 0, 255], blue: [UInt8] = [0, 0, 255, 255], white: [UInt8] = [255, 255, 255, 255]
    var bytes: [UInt8] = []
    for y in 0 ..< height {
        for x in 0 ..< width {
            let row = y < height / 2 ? [red, green] : [blue, white]
            bytes += row[x < width / 2 ? 0 : 1]
        }
    }
    guard let from = CGDataProvider(data: Data(bytes) as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB),
          let photo = CGImage(
              width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
              bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: from, decode: nil, shouldInterpolate: false, intent: .defaultIntent
          )
    else { return check("a photo to read can be painted", false) }

    let open = PhotoFit(width: Double(width), height: Double(height))
    func reads(_ fit: PhotoFit, _ spots: [(x: Int, y: Int, color: [UInt8])]) -> Bool {
        guard let seen = fit.pixels(of: photo) else { return false }
        return spots.allSatisfy { spot in
            let at = (spot.y * PhotoFrame.width + spot.x) * 4
            return zip(seen[at ..< at + 4], spot.color).allSatisfy { abs(Int($0) - Int($1)) < 4 }
        }
    }
    let (left, right, top, bottom) = (10, PhotoFrame.width - 10, 10, PhotoFrame.height - 10)
    check("a whole photo is read the right way up", reads(open, [(left, top, red), (right, top, green), (left, bottom, blue), (right, bottom, white)]))

    let near = open.zoomed(to: 1)
    let first = near.moved(1000, 1000), last = near.moved(-1000, -1000)
    check("its first corner is read when that is what the oval frames", reads(first, [(left, top, red), (right, bottom, red)]))
    check("and its last corner", reads(last, [(left, top, white), (right, bottom, white)]))
    // Down by a quarter of the frame: the colors change three quarters of the way down, not one.
    let change = PhotoFrame.height * 3 / 4
    check("and a place between them", reads(first.moved(0, -Double(PhotoFrame.height / 4)), [(left, change - 5, red), (left, change + 5, blue), (left, PhotoFrame.height / 4 + 5, red)]))
}
#else
func photoChecks() {}
#endif
