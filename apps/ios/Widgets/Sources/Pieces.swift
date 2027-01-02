// What the widgets are drawn with: the app's colors, letters and pixels (`Look.swift`, `Art.swift`, `Fire.swift`).
import SwiftUI
import WidgetKit

enum Ground {
    static let night = Color(hex: 0x0B0E24)
    static let ticket = Color(hex: 0xFFD635)
    static let good = Color(hex: 0x3DDC84)
}

extension Font {
    /// The heading face at a set size: a widget's box does not grow with the player's text.
    static func big(_ size: CGFloat) -> Font { .custom("DelaGothicOne-Regular", fixedSize: size) }
}

extension Image {
    /// Pixels stay pixels, in their own colors also where iOS tints the Home Screen.
    @ViewBuilder
    func owned() -> some View {
        if #available(iOS 18.0, *) { widgetAccentedRenderingMode(.fullColor) } else { self }
    }
}

extension CGImage {
    /// A stage of the streak's fire, a pixel to a cell.
    static func fire(_ days: Int) -> CGImage? {
        let paint = Fire.palette.map { 0xFF00_0000 | (UInt32($0.dropFirst(), radix: 16) ?? 0) }
        let dots = Fire.stages[Fire.stage(days)].rows.flatMap { row in row.map { mark in Int(String(mark), radix: 36).map { paint[$0] } ?? 0 } }
        return CGImage.dots(dots, w: Fire.width, h: Fire.height)
    }

    /// Quad's board, a pixel to a cell.
    static func board(_ meta: Quad.Meta, _ snapshot: Quad.Snapshot) -> CGImage? {
        guard meta.width > 0, meta.height > 0, meta.width * meta.height <= 1_000_000 else { return nil }
        var dots = [UInt32](repeating: 0xFF00_0000 | Quad.bare, count: meta.width * meta.height)
        // A board has few colors and many cells.
        var known: [Int: UInt32] = [:]
        for cell in snapshot.cells where (0 ..< meta.width).contains(cell.x) && (0 ..< meta.height).contains(cell.y) {
            let paint = known[cell.color] ?? (0xFF00_0000 | Quad.rgb(cell.color, palette: meta.palette))
            known[cell.color] = paint
            dots[cell.y * meta.width + cell.x] = paint
        }
        return CGImage.dots(dots, w: meta.width, h: meta.height)
    }
}

/// An icon over a word or a number, in the lock screen's round place.
struct Round: View {
    let icon: String
    let word: String

    var body: some View {
        VStack(spacing: 3) {
            Pixels(icon, size: 27).widgetAccentable()
            Text(word).font(.system(size: 17, weight: .heavy)).minimumScaleFactor(0.6).lineLimit(1)
        }
        .padding(8)
    }
}

/// An icon beside two lines, in the lock screen's wide place.
struct Wide: View {
    let icon: String
    let title: String
    let line: String?

    var body: some View {
        HStack(spacing: 10) {
            Pixels(icon, size: 36).widgetAccentable()
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.system(size: 17, weight: .heavy))
                if let line { Text(line).font(.system(size: 15, weight: .semibold)).opacity(0.75) }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            Spacer(minLength: 0)
        }
    }
}
