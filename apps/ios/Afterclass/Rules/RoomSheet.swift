// The sheet a room is painted on, and the few strokes it takes: flat colors with a hard edge, a drawing
// laid cell by cell, a surface laid in the plane of a wall or the floor, a shadow. It is worked out in
// numbers and not by the screen, so a room comes out the same on every phone, off the main thread, and in
// the checks (docs/ROOM.md §2). Only Foundation in here.
import Foundation

extension Room {
    /// How a flat surface lies on the screen: which way each of its edges runs, and where its corner lands.
    struct Plane {
        let a, b, c, d: Double
        let at: Dot

        /// Along the long wall and down; along the short one and down; over the floor.
        static func long(_ at: Dot) -> Plane { Plane(a: 1, b: 0.5, c: 0, d: 1, at: at) }
        static func short(_ at: Dot) -> Plane { Plane(a: -1, b: 0.5, c: 0, d: 1, at: at) }
        static func floor(_ at: Dot) -> Plane { Plane(a: 1, b: 0.5, c: -1, d: 0.5, at: at) }

        func on(_ u: Double, _ v: Double) -> Dot { Dot(x: a * u + c * v + at.x, y: b * u + d * v + at.y) }
        /// The point of the surface that lands on a point of the screen.
        func under(_ p: Dot) -> Dot {
            let x = p.x - at.x, y = p.y - at.y, det = a * d - b * c
            return Dot(x: (d * x - c * y) / det, y: (a * y - b * x) / det)
        }
    }

    /// A color with how much of it: 0xAARRGGBB, not multiplied. Zero is nothing.
    struct Ink: Hashable {
        let argb: UInt32

        init(_ rgb: UInt32, _ alpha: Double = 1) { argb = UInt32((alpha * 255).rounded()) << 24 | rgb & 0xFFFFFF }
        static let none = Ink(0, 0)
    }

    struct Sheet {
        let w: Int
        let h: Int
        /// Pixels to a cell of the room, along each side.
        let scale: Int
        /// Where the sheet's first pixel is, in cells from the back corner.
        var from: Dot
        /// 0xAARRGGBB, multiplied: what a picture on the screen is made of.
        var dots: [UInt32]

        init(from: Dot, w: Double, h: Double, scale: Int) {
            self.from = from
            self.scale = scale
            self.w = Int((w * Double(scale)).rounded(.up))
            self.h = Int((h * Double(scale)).rounded(.up))
            dots = Array(repeating: 0, count: self.w * self.h)
        }

        /// The middle of a pixel, in cells from the back corner.
        @inline(__always)
        private func middle(_ x: Int, _ y: Int) -> Dot { Dot(x: (Double(x) + 0.5) / Double(scale) + from.x, y: (Double(y) + 0.5) / Double(scale) + from.y) }
        /// The first pixel whose middle is at or past a place, along either side.
        private func column(_ x: Double) -> Int { Int(((x - from.x) * Double(scale) - 0.5).rounded(.up)) }
        private func row(_ y: Double) -> Int { Int(((y - from.y) * Double(scale) - 0.5).rounded(.up)) }

        @inline(__always)
        private static func multiplied(_ ink: UInt32) -> UInt32 {
            let a = ink >> 24
            if a == 255 { return ink }
            func part(_ shift: UInt32) -> UInt32 { (((ink >> shift & 0xFF) * a + 127) / 255) << shift }
            return a << 24 | part(16) | part(8) | part(0)
        }

        @inline(__always)
        private static func over(_ top: UInt32, _ under: UInt32) -> UInt32 {
            let left = 255 - (top >> 24)
            if left == 0 { return top }
            func part(_ shift: UInt32) -> UInt32 { ((top >> shift & 0xFF) + ((under >> shift & 0xFF) * left + 127) / 255) << shift }
            return part(24) | part(16) | part(8) | part(0)
        }

        /// The runs of pixels whose middles are inside a shape, row by row.
        private func runs(_ shape: [Dot], _ run: (Int, Range<Int>) -> Void) {
            guard let top = shape.map(\.y).min(), let foot = shape.map(\.y).max() else { return }
            for y in stride(from: max(0, row(top)), to: min(h, row(foot)), by: 1) {
                let at = middle(0, y).y
                var cuts: [Double] = []
                for i in shape.indices {
                    let p = shape[i], q = shape[(i + 1) % shape.count]
                    if (p.y <= at) != (q.y <= at) { cuts.append(p.x + (at - p.y) / (q.y - p.y) * (q.x - p.x)) }
                }
                cuts.sort()
                for i in stride(from: 0, to: cuts.count - 1, by: 2) {
                    let a = max(0, column(cuts[i])), b = min(w, column(cuts[i + 1]))
                    if a < b { run(y, a ..< b) }
                }
            }
        }

        /// A shape in one color.
        mutating func fill(_ shape: [Dot], _ ink: Ink) {
            let top = Self.multiplied(ink.argb)
            var all: [(Int, Range<Int>)] = []
            runs(shape) { all.append(($0, $1)) }
            let w = w
            dots.withUnsafeMutableBufferPointer { dots in
                for (y, xs) in all { for x in xs { dots[y * w + x] = Self.over(top, dots[y * w + x]) } }
            }
        }

        /// A box, `w` by `h` cells.
        mutating func fill(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ ink: Ink) {
            fill([Dot(x: x, y: y), Dot(x: x + w, y: y), Dot(x: x + w, y: y + h), Dot(x: x, y: y + h)], ink)
        }

        /// A surface in its plane: `paint` says what is at a point of it, in cells along it and down (or across) it.
        mutating func lay(_ plane: Plane, x: Double = 0, y: Double = 0, w: Double, h: Double, _ paint: (Double, Double) -> Ink) {
            var all: [(Int, Range<Int>, Dot)] = []
            runs([plane.on(x, y), plane.on(x + w, y), plane.on(x + w, y + h), plane.on(x, y + h)]) { all.append(($0, $1, plane.under(middle($1.lowerBound, $0)))) }
            let across = self.w
            // One pixel to the right is always the same step along the surface.
            let step = 1 / Double(scale), here = plane.under(Dot(x: 0, y: 0)), next = plane.under(Dot(x: step, y: 0))
            let du = next.x - here.x, dv = next.y - here.y
            dots.withUnsafeMutableBufferPointer { dots in
                for (row, xs, start) in all {
                    var u = start.x, v = start.y
                    for col in xs {
                        let ink = paint(min(max(u, x), x + w), min(max(v, y), y + h)).argb
                        if ink >> 24 != 0 { dots[row * across + col] = Self.over(Self.multiplied(ink), dots[row * across + col]) }
                        u += du
                        v += dv
                    }
                }
            }
        }

        /// A drawing, upright on the screen, its first cell at a place and `fine` of its cells to one of the room.
        mutating func draw(_ cells: Cells, at: Dot, fine: Int, opacity: Double = 1) {
            let colors = cells.palette.map { Self.multiplied(Ink($0, opacity).argb) }
            let side = Double(fine) / Double(scale)
            let xs = max(0, column(at.x)) ..< max(0, column(at.x), min(w, column(at.x + Double(cells.w) / Double(fine))))
            let ys = max(0, row(at.y)) ..< max(0, row(at.y), min(h, row(at.y + Double(cells.h) / Double(fine))))
            guard !xs.isEmpty, !ys.isEmpty else { return }
            let first = middle(xs.lowerBound, ys.lowerBound)
            let across = w
            let lines = ys.map { min(cells.h - 1, max(0, Int((first.y - at.y) * Double(fine) + Double($0 - ys.lowerBound) * side))) * cells.w }
            let columns = xs.map { min(cells.w - 1, max(0, Int((first.x - at.x) * Double(fine) + Double($0 - xs.lowerBound) * side))) }
            dots.withUnsafeMutableBufferPointer { dots in
                cells.at.withUnsafeBufferPointer { ink in
                    for (line, y) in zip(lines, ys) {
                        for (n, x) in zip(columns, xs) {
                            let mark = ink[line + n]
                            if mark != Cells.clear { dots[y * across + x] = Self.over(colors[Int(mark)], dots[y * across + x]) }
                        }
                    }
                }
            }
        }

        /// Another sheet of the same size over this one, all of it as faint as `opacity`.
        mutating func lay(_ other: Sheet, opacity: Double = 1) {
            let part = UInt32((opacity * 255).rounded())
            dots.withUnsafeMutableBufferPointer { dots in
                other.dots.withUnsafeBufferPointer { top in
                    for i in dots.indices where top[i] != 0 {
                        let ink = top[i]
                        func faint(_ shift: UInt32) -> UInt32 { (((ink >> shift & 0xFF) * part + 127) / 255) << shift }
                        dots[i] = Self.over(part == 255 ? ink : faint(24) | faint(16) | faint(8) | faint(0), dots[i])
                    }
                }
            }
        }

        // MARK: Shadows and light

        /// What is only seen through: most of its color gone, a little brighter, and three parts in ten of it left.
        mutating func fade() {
            for i in dots.indices where dots[i] != 0 {
                let ink = dots[i], a = Double(ink >> 24)
                let (r, g, b) = (Double(ink >> 16 & 0xFF), Double(ink >> 8 & 0xFF), Double(ink & 0xFF))
                let grey = (0.213 * r + 0.715 * g + 0.072 * b) * 0.65
                func part(_ of: Double) -> UInt32 { UInt32((min(a, (of * 0.35 + grey) * 1.2) * 0.3).rounded()) }
                dots[i] = UInt32((a * 0.3).rounded()) << 24 | part(r) << 16 | part(g) << 8 | part(b)
            }
        }

        /// Shapes laid down as one, so where two cross it is no darker.
        struct Shadow {
            fileprivate var on: [Bool]
        }

        func shadow() -> Shadow { Shadow(on: Array(repeating: false, count: w * h)) }

        func cast(_ shape: [Dot], on shadow: inout Shadow) {
            runs(shape) { y, xs in for x in xs { shadow.on[y * w + x] = true } }
        }

        func cast(_ cells: Cells, at: Dot, fine: Int, on shadow: inout Shadow) {
            let side = 1 / Double(fine)
            for y in 0 ..< cells.h {
                var x = 0
                while x < cells.w {
                    guard cells.painted(x, y) else { x += 1; continue }
                    let start = x
                    while cells.painted(x, y) { x += 1 }
                    let xs = max(0, column(at.x + Double(start) * side)) ..< max(0, column(at.x + Double(start) * side), min(w, column(at.x + Double(x) * side)))
                    for row in max(0, row(at.y + Double(y) * side)) ..< max(0, row(at.y + Double(y) * side), min(h, row(at.y + Double(y + 1) * side))) {
                        for col in xs { shadow.on[row * w + col] = true }
                    }
                }
            }
        }

        /// The shadow in one color, cut off at the edge of what it falls on.
        mutating func lay(_ shadow: Shadow, inside edge: [Dot], _ ink: Ink) {
            let top = Self.multiplied(ink.argb)
            var all: [(Int, Range<Int>)] = []
            runs(edge) { all.append(($0, $1)) }
            let w = w
            dots.withUnsafeMutableBufferPointer { dots in
                for (y, xs) in all { for x in xs where shadow.on[y * w + x] { dots[y * w + x] = Self.over(top, dots[y * w + x]) } }
            }
        }

        /// A round of light: its middle on a cell, and the color what it lights is multiplied by.
        struct Glow {
            let x: Double
            let y: Double
            let r: Double
            let color: UInt32
        }

        /// Only the part where this one is not as `was`, cut to its size: laid over `was`, it makes this. Nil when they are one.
        func changed(from was: Sheet) -> Sheet? {
            guard was.w == w, was.h == h else { return nil }
            var (x0, y0, x1, y1) = (w, h, -1, -1)
            for y in 0 ..< h {
                for x in 0 ..< w where dots[y * w + x] != was.dots[y * w + x] { (x0, y0, x1, y1) = (min(x0, x), min(y0, y), max(x1, x), max(y1, y)) }
            }
            guard x1 >= x0 else { return nil }
            let side = Double(scale)
            var part = Sheet(from: Dot(x: from.x + Double(x0) / side, y: from.y + Double(y0) / side), w: Double(x1 - x0 + 1) / side, h: Double(y1 - y0 + 1) / side, scale: scale)
            for y in 0 ..< part.h {
                for x in 0 ..< part.w {
                    let i = (y + y0) * w + x + x0
                    if dots[i] != was.dots[i] { part.dots[y * part.w + x] = dots[i] }
                }
            }
            return part
        }

        /// Everything inside `edge` multiplied by one color, except where a round of light lies: there, by the last one's.
        mutating func tint(_ edge: [Dot], _ color: UInt32, _ glows: [Glow]) {
            var by: [UInt32] = []
            if !glows.isEmpty {
                by = Array(repeating: color, count: w * h)
                for glow in glows {
                    let tall = (glow.r + 0.5).rounded(.down)
                    for y in stride(from: -tall, to: tall, by: 1) {
                        let part = (y + 0.5) / tall
                        let half = (glow.r * max(0, 1 - part * part).squareRoot() + 0.5).rounded(.down)
                        guard half > 0 else { continue }
                        let xs = max(0, column(glow.x - half)) ..< max(0, column(glow.x - half), min(w, column(glow.x + half)))
                        for line in max(0, row(glow.y + y)) ..< max(0, row(glow.y + y), min(h, row(glow.y + y + 1))) { for x in xs { by[line * w + x] = glow.color } }
                    }
                }
            }
            var all: [(Int, Range<Int>)] = []
            runs(edge) { all.append(($0, $1)) }
            let w = w
            dots.withUnsafeMutableBufferPointer { dots in
                for (y, xs) in all {
                    for x in xs {
                        let i = y * w + x
                        let ink = dots[i], with = by.isEmpty ? color : by[i]
                        func part(_ shift: UInt32) -> UInt32 { (((ink >> shift & 0xFF) * (with >> shift & 0xFF) + 127) / 255) << shift }
                        dots[i] = ink & 0xFF00_0000 | part(16) | part(8) | part(0)
                    }
                }
            }
        }
    }
}
