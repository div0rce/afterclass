// Written from the site's own hallway (apps/web/src/platform/passing-art.tsx) by passing.test.tsx beside it.
// Do not edit: change it there, then run that test with `-u`.
import CoreGraphics

enum Corridor {
    struct Block {
        let x, y, w, h: CGFloat
        let color: UInt32
        var opacity = 1.0
    }
    struct Spot {
        /// The middle of the person, and their soles.
        let x, feet: CGFloat
    }

    static let width: CGFloat = 196
    static let height: CGFloat = 160
    static let wall: UInt32 = 0x232A63

    /// Back to front.
    static let blocks: [Block] = [
        Block(x: 0, y: 0, w: 196, h: 112, color: 0x232A63),
        Block(x: 14, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 42, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 70, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 98, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 126, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 154, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 182, y: 0, w: 2, h: 112, color: 0x1C2254),
        Block(x: 0, y: 108, w: 196, h: 6, color: 0x141838),
        Block(x: 0, y: 114, w: 196, h: 46, color: 0xA0562B),
        Block(x: 0, y: 114, w: 196, h: 2, color: 0xC47A45),
        Block(x: 4, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 32, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 60, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 88, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 116, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 144, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 172, y: 116, w: 2, h: 44, color: 0x7D4220),
        Block(x: 14, y: 16, w: 52, h: 98, color: 0x0B0D1C),
        Block(x: 18, y: 20, w: 44, h: 94, color: 0xFFE27A),
        Block(x: 22, y: 24, w: 36, h: 90, color: 0xFFF3C4),
        Block(x: 62, y: 20, w: 16, h: 94, color: 0x7D4220),
        Block(x: 62, y: 20, w: 16, h: 4, color: 0x5E3118),
        Block(x: 74, y: 68, w: 2, h: 6, color: 0xFFCC00),
        Block(x: 18, y: 116, w: 60, h: 16, color: 0xFFE27A),
        Block(x: 18, y: 132, w: 76, h: 28, color: 0xFFE27A, opacity: 0.35),
        Block(x: 106, y: 24, w: 72, h: 48, color: 0x0B0D1C),
        Block(x: 104, y: 22, w: 72, h: 48, color: 0x0B0D1C),
        Block(x: 106, y: 24, w: 68, h: 44, color: 0xC98D5E),
        Block(x: 112, y: 30, w: 16, h: 20, color: 0xF7F4EA),
        Block(x: 132, y: 28, w: 14, h: 14, color: 0x51E9F4),
        Block(x: 132, y: 48, w: 14, h: 14, color: 0xFF4D8F),
        Block(x: 152, y: 34, w: 14, h: 24, color: 0xB6F03C),
        Block(x: 118, y: 28, w: 4, h: 4, color: 0xD00F36),
        Block(x: 158, y: 32, w: 4, h: 4, color: 0xD00F36),
    ]

    /// The player first, then whoever they passed.
    static let spots: [Spot] = [
        Spot(x: 98, feet: 146),
        Spot(x: 54, feet: 148),
        Spot(x: 142, feet: 148),
        Spot(x: 22, feet: 144),
        Spot(x: 174, feet: 144),
        Spot(x: 76, feet: 130),
        Spot(x: 120, feet: 130),
        Spot(x: 34, feet: 128),
        Spot(x: 160, feet: 128),
    ]
}
