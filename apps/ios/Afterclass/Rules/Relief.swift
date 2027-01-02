// A character as a solid thing in a scene with light in it: the site's `relief` (packages/core/src/character/relief.ts),
// and CI holds the pictures to it byte for byte (docs/IOS.md §1l). Each cell is drawn as nine finer ones with its corners
// cut, and lit in flat steps from the left.
import Foundation

struct Relief {
    /// What falls on a person: the light, beside it, the shade, and the edge the light comes from behind.
    struct Light {
        let lit, body, shade, rim: UInt32
    }

    /// How many fine cells a cell becomes, each way.
    static let fine = 3
    /// How deep a fine cell has to be in its own color, toward the light and away from it, to be out of its edge.
    private static let deep = 4
    /// An area of one color narrower than this is a feature of a face or a line, and is left as it is.
    private static let thin = 5
    private static let ink = 0x0B0D1C

    let w: Int
    let h: Int
    /// A color to a fine cell, as 0xRRGGBB, and -1 for none.
    let cells: [Int]

    init(_ picture: Picture, _ light: Light) {
        let (w, h) = (picture.w * Self.fine, picture.h * Self.fine)
        let fine = Self.finer(picture)
        (self.w, self.h) = (w, h)

        func at(_ x: Int, _ y: Int) -> Int { x < 0 || y < 0 || x >= w || y >= h ? -1 : fine[y * w + x] }
        func run(_ x: Int, _ y: Int, _ dx: Int, _ dy: Int, _ color: Int, _ most: Int) -> Int {
            var n = 0
            while n < most, at(x + dx * (n + 1), y + dy * (n + 1)) == color { n += 1 }
            return n
        }
        var cells = [Int](repeating: -1, count: w * h)
        for y in 0 ..< h {
            for x in 0 ..< w {
                let color = fine[y * w + x]
                guard color >= 0 else { continue }
                if color == Self.ink {
                    // The line round somebody catches the light that comes from behind them.
                    cells[y * w + x] = at(x - 1, y) < 0 && at(x - 1, y - 1) < 0 && at(x, y - 1) < 0 ? Int(light.rim) : color
                    continue
                }
                var by = light.body
                let (thin, deep) = (Self.thin, Self.deep)
                if run(x, y, 1, 0, color, thin * 2) + run(x, y, -1, 0, color, thin * 2) + 1 > thin,
                   run(x, y, 0, 1, color, thin * 2) + run(x, y, 0, -1, color, thin * 2) + 1 > thin {
                    let away = min(run(x, y, 1, 0, color, deep), run(x, y, 0, 1, color, deep))
                    let toward = min(run(x, y, -1, 0, color, deep), run(x, y, 0, -1, color, deep))
                    if away < deep, toward >= deep { by = light.shade } else if toward < deep, away >= deep { by = light.lit }
                }
                cells[y * w + x] = Self.under(Int(by), color)
            }
        }
        self.cells = cells
    }

    var picture: Picture { Picture(w: w, h: h, cells: cells.map { $0 < 0 ? nil : UInt32($0) }) }

    /// A color with a light on it. A half goes to the even number, as it does in the browser's own bytes.
    private static func under(_ light: Int, _ color: Int) -> Int {
        [16, 8, 0].reduce(0) { all, shift in
            let n = (color >> shift & 0xFF) * (light >> shift & 0xFF)
            return all << 8 | Int((Double(n) / 255).rounded(.toNearestOrEven))
        }
    }

    /// Each cell as nine, the corner ones taking the color of two neighbors that agree: an edge becomes a slope, not
    /// stairs (Scale3x). Below the last row is that row again, so that nobody's feet are rounded off.
    private static func finer(_ picture: Picture) -> [Int] {
        let (w, h) = (picture.w, picture.h)
        let cells = picture.cells.map { $0.map(Int.init) ?? -1 }
        func at(_ x: Int, _ y: Int) -> Int { x < 0 || y < 0 || x >= w ? -1 : cells[min(y, h - 1) * w + x] }
        var out = [Int](repeating: -1, count: w * h * 9)
        for y in 0 ..< h {
            for x in 0 ..< w {
                let (a, b, c) = (at(x - 1, y - 1), at(x, y - 1), at(x + 1, y - 1))
                let (d, e, f) = (at(x - 1, y), at(x, y), at(x + 1, y))
                let (g, i, j) = (at(x - 1, y + 1), at(x, y + 1), at(x + 1, y + 1))
                var nine = (e, e, e, e, e, e, e, e, e)
                if b != i, d != f {
                    if d == b { nine.0 = d }
                    if (d == b && e != c) || (b == f && e != a) { nine.1 = b }
                    if b == f { nine.2 = f }
                    if (d == b && e != g) || (d == i && e != a) { nine.3 = d }
                    if (b == f && e != j) || (i == f && e != c) { nine.5 = f }
                    if d == i { nine.6 = d }
                    if (d == i && e != j) || (i == f && e != g) { nine.7 = i }
                    if i == f { nine.8 = f }
                }
                let corner = (y * Self.fine * w + x) * Self.fine
                let row = w * Self.fine
                (out[corner], out[corner + 1], out[corner + 2]) = (nine.0, nine.1, nine.2)
                (out[corner + row], out[corner + row + 1], out[corner + row + 2]) = (nine.3, nine.4, nine.5)
                (out[corner + row * 2], out[corner + row * 2 + 1], out[corner + row * 2 + 2]) = (nine.6, nine.7, nine.8)
            }
        }
        return out
    }
}
