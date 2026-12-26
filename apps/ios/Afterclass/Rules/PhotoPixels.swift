// What the oval frames, as plain numbers for the reader (SelfieRead.swift). Core Graphics does the drawing, so
// this is empty where there is none, and apps/ios/Checks runs it on a Mac only.
#if canImport(CoreGraphics)
import CoreGraphics

extension PhotoFit {
    /// Four bytes to a pixel, red first, from the top left.
    func pixels(of image: CGImage) -> [UInt8]? {
        let (across, down) = (PhotoFrame.width, PhotoFrame.height)
        var bytes = [UInt8](repeating: 0, count: across * down * 4)
        let drawn = bytes.withUnsafeMutableBytes { memory in
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let pen = CGContext(
                      data: memory.baseAddress, width: across, height: down, bitsPerComponent: 8, bytesPerRow: across * 4,
                      space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                  )
            else { return false }
            pen.interpolationQuality = .medium
            // Core Graphics counts up from the bottom.
            let tall = height * scale
            pen.draw(image, in: CGRect(x: x, y: Double(down) - y - tall, width: width * scale, height: tall))
            return true
        }
        return drawn ? bytes : nil
    }
}
#endif
