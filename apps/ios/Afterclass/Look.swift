// The Afterclass look for Swift screens: the site's colors (apps/web/src/platform/platform.css), its
// pixel icons and its heading face. Icons and room colors come from `Art.swift`, written from the site's own.
import SwiftUI
import UIKit

enum Look {
    static let night = Color("Night")
    static let ink = Color(hex: 0x0B0D1C)
    static let paper = Color(hex: 0xF7F4EA)
    static let dim = Color(hex: 0xA3A8C8)
    static let deck = Color(hex: 0x141838)
    static let deck2 = Color(hex: 0x1E2456)
    static let line = Color(hex: 0x2A3070)

    /// Headings. Grows with the player's own text size.
    static func display(_ size: CGFloat) -> Font { .custom("DelaGothicOne-Regular", size: size, relativeTo: .title) }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// One of the site's pixel icons in the current color.
struct Pixels: View {
    let name: String
    let size: CGFloat

    init(_ name: String, size: CGFloat) {
        self.name = name
        self.size = size
    }

    var body: some View {
        PixelShape(rows: Art.sprites[name] ?? [])
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }

    /// The same icon as a picture, for the tab bar. iOS colors it. Three points to a cell keeps every edge sharp.
    static func image(_ name: String) -> UIImage {
        let rows = Art.sprites[name] ?? []
        let side = CGFloat(max(rows.count, 1) * 3)
        let picture = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { context in
            UIColor.black.setFill()
            context.cgContext.addPath(PixelShape(rows: rows).path(in: CGRect(x: 0, y: 0, width: side, height: side)).cgPath)
            context.cgContext.fillPath()
        }
        return picture.withRenderingMode(.alwaysTemplate)
    }
}

struct PixelShape: Shape {
    let rows: [String]

    func path(in rect: CGRect) -> Path {
        var path = Path()
        guard !rows.isEmpty else { return path }
        let cell = min(rect.width, rect.height) / CGFloat(rows.count)
        for (y, row) in rows.enumerated() {
            // Whole runs, so no hairline shows between two cells.
            var start: Int?
            for (x, mark) in (row + ".").enumerated() {
                if mark == "#" {
                    if start == nil { start = x }
                } else if let from = start {
                    path.addRect(CGRect(x: rect.minX + CGFloat(from) * cell, y: rect.minY + CGFloat(y) * cell, width: CGFloat(x - from) * cell, height: cell))
                    start = nil
                }
            }
        }
        return path
    }
}
