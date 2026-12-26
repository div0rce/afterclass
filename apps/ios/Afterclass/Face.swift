// A player, on screen: their face on its tile, or the whole person. `Figure.swift` works the picture out;
// this keeps it, so a board of fifty players costs one drawing each.
import SwiftUI
import UIKit

/// The head and shoulders, as every avatar shows them.
struct Face: View {
    /// How round the tile's corners are, for its side.
    static let round: CGFloat = 0.22

    let look: String?
    let size: CGFloat
    var over: [Field: Int] = [:]

    var body: some View {
        let who = Cast.person(look, over)
        Person(who: who, kind: .icon, key: Cast.key(look, over))
            .frame(width: size, height: size)
            .background(Color(hex: who.tile))
            .clipShape(RoundedRectangle(cornerRadius: size * Self.round))
            .accessibilityHidden(true)
    }
}

/// The whole person, 40 cells wide and 54 tall, with nothing behind them.
struct Whole: View {
    let look: String?
    var over: [Field: Int] = [:]

    var body: some View {
        Person(who: Cast.person(look, over), kind: .big, key: Cast.key(look, over))
            .aspectRatio(40.0 / 54.0, contentMode: .fit)
            .accessibilityHidden(true)
    }
}

private struct Person: View {
    let who: Figure
    let kind: Figure.Kind
    let key: String

    var body: some View {
        Image(uiImage: Cast.image(who, kind, key: key))
            .interpolation(.none)
            .resizable()
    }
}

/// The art, read once, and the pictures already worked out.
enum Cast {
    static let art: CharacterArt = {
        guard let file = Bundle.main.url(forResource: "Character", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let art = try? JSONDecoder().decode(CharacterArt.self, from: data)
        else { fatalError("Character.json is missing from the app") }
        return art
    }()

    private static let kept: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.countLimit = 600
        return cache
    }()

    /// A look newer than this copy of the app is drawn as a starting character, never as nothing.
    static func person(_ look: String?, _ over: [Field: Int] = [:]) -> Figure {
        let who = look.flatMap { Figure(look: $0, art: art) } ?? Figure(look: art.fallback, art: art)!
        return over.reduce(who) { $0.with($1.key, $1.value) }
    }

    static func key(_ look: String?, _ over: [Field: Int]) -> String {
        (look ?? "") + over.map { "|\($0.key.rawValue)=\($0.value)" }.sorted().joined()
    }

    static func image(_ who: Figure, _ kind: Figure.Kind, _ pose: Figure.Pose = .stand, key: String) -> UIImage {
        keep("\(kind.rawValue) \(pose.rawValue) \(key)") { who.picture(kind, pose) }
    }

    /// A picture worked out somewhere else, kept under a name of its own.
    static func image(named name: String, _ draw: () -> Picture) -> UIImage { keep(name, draw) }

    /// An item's own grid of colors: "." is clear, anything else a base-36 place in its palette.
    static func image(_ grid: ItemArt.Grid) -> UIImage {
        keep("item \(grid.palette.joined()) \(grid.rows.joined(separator: "/"))") {
            let colors = grid.palette.map(Paint.hex)
            let w = grid.rows.first?.count ?? 0
            let cells = grid.rows.flatMap { row in
                row.map { mark -> UInt32? in
                    guard let at = mark == "." ? nil : Int(String(mark), radix: 36), at < colors.count else { return nil }
                    return colors[at]
                }
            }
            return Picture(w: w, h: grid.rows.count, cells: cells)
        }
    }

    /// One point to a cell: the view scales it up with hard edges.
    private static func keep(_ name: String, _ draw: () -> Picture) -> UIImage {
        if let known = kept.object(forKey: name as NSString) { return known }
        let picture = draw()
        guard picture.w > 0, picture.h > 0, picture.cells.count == picture.w * picture.h else { return UIImage() }
        var bytes: [UInt8] = []
        bytes.reserveCapacity(picture.cells.count * 4)
        for cell in picture.cells {
            guard let cell else {
                bytes += [0, 0, 0, 0]
                continue
            }
            bytes += [UInt8(cell >> 16 & 0xFF), UInt8(cell >> 8 & 0xFF), UInt8(cell & 0xFF), 255]
        }
        guard let data = CGDataProvider(data: Data(bytes) as CFData),
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let made = CGImage(
                  width: picture.w, height: picture.h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: picture.w * 4, space: space,
                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                  provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
              )
        else { return UIImage() }
        let image = UIImage(cgImage: made)
        kept.setObject(image, forKey: name as NSString)
        return image
    }
}
