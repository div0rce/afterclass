// The daily game's crowd (apps/web/src/platform/daily-art.tsx): everybody saying the same thing, and the one
// who doesn't. Drawn in the scene's own units, so a figure here is the figure there.
import SwiftUI

struct DailyScene: View {
    enum Kind {
        /// Two rows of the same answer, and you.
        case crowd
        /// The same without you: no game today.
        case quiet
        /// The campus waiting under a prompt, and you among them, your speech bubble the answer box above.
        case waiting
    }

    /// Where the player stands in the waiting crowd, across a scene 200 points high.
    static let you: CGFloat = 110 * 200 / 180

    let kind: Kind
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: still || kind == .quiet)) { clock in
            let beat = still ? 0 : clock.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 2.4) / 2.4
            Canvas { canvas, size in draw(&canvas, size, beat) }
        }
        .accessibilityHidden(true)
    }

    private static let field = Color(hex: 0x7CF29A)
    private static let far = Color(hex: 0x2F8F55)
    private static let pink = Color(hex: 0xFF4D8F)

    private func draw(_ canvas: inout GraphicsContext, _ size: CGSize, _ beat: Double) {
        if kind == .waiting {
            // Cut from the left at one scale, so the player stands at the same place on every screen.
            let scale = max(size.width / 1200, size.height / 180)
            canvas.translateBy(x: 0, y: size.height - 300 * scale)
            canvas.scaleBy(x: scale, y: scale)
            for i in 0 ..< 13 { one(canvas, 40 + CGFloat(i) * 92, 196, 30, Self.far, look: 40 + i * 92 < 110 ? 1 : -1, says: false) }
            for x in [-8, 216, 328, 440, 552, 664, 776, 888, 1000, 1112, 1224] { one(canvas, CGFloat(x), 268, 42, Look.ink, look: x < 110 ? 1 : -1, says: false) }
            odd(canvas, 110, 250, 44, beat, says: false)
        } else {
            let scale = max(size.width / 600, size.height / 300)
            canvas.translateBy(x: (size.width - 600 * scale) / 2, y: size.height - 300 * scale)
            canvas.scaleBy(x: scale, y: scale)
            for x in [40, 132, 224, 316, 408, 500, 592] { one(canvas, CGFloat(x), 196, 30, Self.far, look: x < 328 ? 1 : -1, says: true) }
            for x in [-8, 104, 216, 440, 552] { one(canvas, CGFloat(x), 268, 42, Look.ink, look: x < 328 ? 1 : -1, says: true) }
            if kind == .quiet { one(canvas, 328, 268, 42, Look.ink, look: 0, says: true) } else { odd(canvas, 328, 248, 44, beat, says: true) }
        }
    }

    private func ball(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }

    private func lines(_ points: [(CGFloat, CGFloat)], closed: Bool = false) -> Path {
        var path = Path()
        path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
        if closed { path.closeSubpath() }
        return path
    }

    /// One of the crowd: a head and two eyes, with the thing everybody says over it, or turned up toward the prompt.
    private func one(_ sheet: GraphicsContext, _ x: CGFloat, _ y: CGFloat, _ r: CGFloat, _ fill: Color, look: CGFloat, says: Bool) {
        var canvas = sheet
        canvas.translateBy(x: x, y: y)
        let eye = r * 0.26
        let up = says ? r * 0.1 : r * 0.16
        if says {
            canvas.fill(Path(roundedRect: CGRect(x: -r * 0.62, y: -r * 2.15, width: r * 1.24, height: r * 0.78), cornerRadius: r * 0.2), with: .color(fill))
            canvas.fill(lines([(-r * 0.2, -r * 1.4), (0, -r * 1.12), (r * 0.2, -r * 1.4)], closed: true), with: .color(fill))
            canvas.stroke(lines([(-r * 0.36, -r * 1.76), (r * 0.36, -r * 1.76)]), with: .color(Self.field), style: StrokeStyle(lineWidth: r * 0.16, lineCap: .round))
        }
        var body = ball(0, 0, r)
        body.addRect(CGRect(x: -r, y: 0, width: 2 * r, height: 8 * r))
        canvas.fill(body, with: .color(fill))
        for side in [-r * 0.36, r * 0.36] {
            canvas.fill(ball(side, -up, eye), with: .color(.white))
            canvas.fill(ball(side + look * eye * (says ? 0.5 : 0.4), says ? -up : -up - eye * 0.4, eye * 0.5), with: .color(Look.ink))
        }
    }

    /// The one who says something else: brighter, a little taller, with a star nobody else has.
    private func odd(_ sheet: GraphicsContext, _ x: CGFloat, _ y: CGFloat, _ r: CGFloat, _ beat: Double, says: Bool) {
        var canvas = sheet
        canvas.translateBy(x: x, y: y + Self.at(beat, [(0.55, 0), (0.7, -14), (0.82, 0), (0.9, -5), (1, 0)]))
        let ink = GraphicsContext.Shading.color(Look.ink)
        if says {
            var bubble = canvas
            bubble.translateBy(x: 0, y: -60)
            bubble.rotate(by: .degrees(Self.at(beat, [(0.55, 0), (0.72, -5), (0.88, 3), (1, 0)])))
            bubble.translateBy(x: 0, y: 60)
            let box = CGRect(x: -r * 1.1, y: -r * 3.3, width: r * 2.2, height: r * 1.7)
            let tail = lines([(-r * 0.3, -r * 1.62), (0, -r * 1.2), (r * 0.3, -r * 1.62)], closed: true)
            bubble.fill(Path(roundedRect: box.offsetBy(dx: 5, dy: 5), cornerRadius: r * 0.4), with: ink)
            bubble.fill(Path(roundedRect: box, cornerRadius: r * 0.4), with: .color(.white))
            bubble.stroke(Path(roundedRect: box, cornerRadius: r * 0.4), with: ink, lineWidth: 4)
            bubble.fill(tail, with: .color(.white))
            bubble.stroke(tail, with: ink, style: StrokeStyle(lineWidth: 4, lineJoin: .round))
            bubble.stroke(lines([(-r * 0.34, -r * 1.66), (r * 0.34, -r * 1.66)]), with: .color(.white), lineWidth: 6)
            bubble.translateBy(x: 0, y: -r * 2.45)
            bubble.scaleBy(x: r / 34, y: r / 34)
            let star = lines([(0, -22), (6.5, -8.5), (21, -6.8), (10.4, 3.4), (13, 18), (0, 11), (-13, 18), (-10.4, 3.4), (-21, -6.8), (-6.5, -8.5)], closed: true)
            bubble.fill(star, with: .color(Self.pink))
            bubble.stroke(star, with: ink, style: StrokeStyle(lineWidth: 3.5, lineJoin: .round))
        }
        canvas.fill(ball(0, 0, r), with: .color(Self.pink))
        canvas.stroke(ball(0, 0, r), with: ink, lineWidth: 4)
        let coat = lines([(-r, 0), (-r, r * 8), (r, r * 8), (r, 0)])
        canvas.fill(coat, with: .color(Self.pink))
        canvas.stroke(coat, with: ink, lineWidth: 4)
        canvas.stroke(lines([(-r + 2, 0), (r - 2, 0)]), with: .color(Self.pink), lineWidth: 6)
        for side in [-r * 0.36, r * 0.36] {
            canvas.fill(ball(side, -r * 0.12, r * 0.27), with: .color(.white))
            canvas.fill(ball(side, -r * 0.18, r * 0.13), with: ink)
        }
        var smile = Path()
        smile.move(to: CGPoint(x: -r * 0.3, y: r * 0.34))
        smile.addQuadCurve(to: CGPoint(x: r * 0.3, y: r * 0.34), control: CGPoint(x: 0, y: r * 0.7))
        canvas.stroke(smile, with: ink, style: StrokeStyle(lineWidth: 4.5, lineCap: .round))
    }

    /// The value at `beat` between stops, easing in and out of each; 0 before the first.
    private static func at(_ beat: Double, _ stops: [(Double, Double)]) -> CGFloat {
        var from = (0.0, 0.0)
        for stop in stops {
            if beat <= stop.0 {
                let part = (beat - from.0) / (stop.0 - from.0)
                return CGFloat(from.1 + (stop.1 - from.1) * part * part * (3 - 2 * part))
            }
            from = stop
        }
        return 0
    }
}
