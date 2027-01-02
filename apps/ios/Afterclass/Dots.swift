// Pixels worked out in Swift, as a picture iOS can show. The widgets use it too (apps/ios/Widgets).
import CoreGraphics
import Foundation

extension CGImage {
    /// Dots as `Room.Sheet` keeps them: 0xAARRGGBB, multiplied already.
    static func dots(_ dots: [UInt32], w: Int, h: Int) -> CGImage? {
        guard w > 0, h > 0, dots.count == w * h, let data = CGDataProvider(data: dots.withUnsafeBytes { Data($0) } as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return CGImage(
            width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
            provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
        )
    }
}
