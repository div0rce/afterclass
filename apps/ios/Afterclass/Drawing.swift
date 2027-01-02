// One of the site's drawings on screen, by its name in Drawings.json: `Drawing("cover.quad")`. What stands
// still is painted once. What moves is painted once too and carried by its move, so a card costs a few
// layers and no drawing per frame. Nothing moves with Reduce Motion (docs/IOS.md §1h).
import SwiftUI
import UIKit

struct Drawing: View {
    let name: String
    /// A cover's or a stage's move: turned on it plays once and rests, turned off it goes back. What comes on
    /// (a how-to's scene) waits off stage for it.
    var playing = false
    /// Moves that go on by themselves (a scene's) go on only while this holds: the card is the one up.
    var live = true
    var fill = Fill()
    /// Held by its top, whatever the frame cuts.
    var top = false
    @Environment(\.accessibilityReduceMotion) private var still

    init(_ name: String, playing: Bool = false, live: Bool = true, fill: Fill = Fill(), top: Bool = false) {
        self.name = name
        self.playing = playing
        self.live = live
        self.fill = fill
        self.top = top
    }

    var body: some View {
        GeometryReader { frame in
            if let sketch = Sketches.all[name] {
                let laid = sketch.laid(on: frame.size, top: top)
                ZStack {
                    ForEach(Array(Layer.of(sketch, fill).enumerated()), id: \.offset) { at, layer in
                        Moving(name: name, at: at, layer: layer, fill: fill, laid: laid, asked: playing && !still, live: live && !still, still: still)
                    }
                }
                .frame(width: frame.size.width, height: frame.size.height)
                .clipped()
            }
        }
        .accessibilityHidden(true)
    }

    /// A cover's own color, and the color of words on it.
    static func color(_ name: String) -> Color { hex(Sketches.all[name]?.color, or: 0x0B0D1C) }
    static func ink(_ name: String) -> Color { hex(Sketches.all[name]?.ink, or: 0xFFFFFF) }
    static func has(_ name: String) -> Bool { Sketches.all[name] != nil }

    private static func hex(_ text: String?, or plain: UInt32) -> Color {
        Color(hex: text.flatMap { UInt32($0.dropFirst(), radix: 16) } ?? plain)
    }
}

enum Sketches {
    static let all: [String: Sketch] = {
        guard let file = Bundle.main.url(forResource: "Drawings", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let all = try? JSONDecoder().decode([String: Sketch].self, from: data)
        else { fatalError("Drawings.json is missing from the app") }
        return all
    }()
}

/// Parts that share one picture: a run of still ones, or one that moves.
private struct Layer {
    var parts: [Sketch.Part]
    var moves: Sketch.Part?
    /// Only the lit cells, or only the unlit ones.
    var lit: Bool?

    static func of(_ sketch: Sketch, _ fill: Fill) -> [Layer] {
        sketch.parts.reduce(into: []) { layers, part in
            if part.cells == 1 {
                layers.append(Layer(parts: [part], lit: false))
                if !fill.lit.isEmpty { layers.append(Layer(parts: [part], moves: Sketch.Part(acts: [blink], marks: []), lit: true)) }
            } else if part.acts != nil {
                layers.append(Layer(parts: [part], moves: part))
            } else if let last = layers.last, last.moves == nil, last.lit == nil {
                layers[layers.count - 1].parts.append(part)
            } else {
                layers.append(Layer(parts: [part]))
            }
        }
    }

    /// `fd-a-blink`, for cells that are lit by what happened and not by how they are drawn.
    private static let blink = Sketch.Act(ms: 1200, ease: .step, ever: 1, keys: [Sketch.Moment(t: 0), Sketch.Moment(t: 1, alpha: 0.35)])
}

private struct Moving: View {
    let name: String
    let at: Int
    let layer: Layer
    let fill: Fill
    let laid: CGAffineTransform
    let asked: Bool
    let live: Bool
    /// Nothing moves on this phone: what would come on is there already.
    let still: Bool
    /// When its move, or the way back, began. Nil while it rests.
    @State private var since: Date?
    /// It played and rests where that left it.
    @State private var done = false

    var body: some View {
        if let part = layer.moves {
            TimelineView(.animation(minimumInterval: nil, paused: since == nil || (part.enters && !live))) { time in
                let pose = pose(part, time.date)
                // A line that draws itself or runs is painted for each frame of its move. All else is carried.
                sheet(Pose(drawn: pose.drawn, run: pose.run))
                    .transformEffect(laid.inverted().concatenating(pose.move).concatenating(laid))
                    .opacity(pose.alpha)
            }
            .task(id: part.loops && !part.enters ? live : asked) {
                // Somebody who comes on and then breathes does both by one clock, from the moment they are asked.
                if part.loops {
                    since = (part.enters ? asked : live) ? .now : nil
                    return
                }
                if part.enters, !asked {
                    (since, done) = (nil, false)
                    return
                }
                guard asked || done || since != nil else { return }
                since = .now
                try? await Task.sleep(for: .milliseconds(Int(part.length) + 20))
                guard !Task.isCancelled else { return }
                done = asked
                since = nil
            }
        } else {
            sheet(Pose())
        }
    }

    private func pose(_ part: Sketch.Part, _ now: Date) -> Pose {
        guard let since else { return done ? part.at(.infinity) : part.enters && !still ? part.at(0) : part.rest }
        return part.at(max(0, now.timeIntervalSince(since) * 1000), asked: part.loops || asked)
    }

    private func sheet(_ pose: Pose) -> some View {
        Sheet(name: name, at: at, layer: layer, fill: fill, laid: laid, pose: pose).equatable()
    }
}

/// One layer, painted. The clock of a move asks for it on every frame, and it is painted again only when it
/// would come out different: painting a whole scene for each frame is what would empty a phone.
private struct Sheet: View, Equatable {
    let name: String
    let at: Int
    let layer: Layer
    let fill: Fill
    let laid: CGAffineTransform
    let pose: Pose

    /// How far past the frame a part is painted, so nothing is cut off when it moves in.
    private static let spare: CGFloat = 40

    static func == (a: Sheet, b: Sheet) -> Bool {
        a.name == b.name && a.at == b.at && a.layer.lit == b.layer.lit && a.laid == b.laid && a.pose == b.pose && a.fill.same(as: b.fill)
    }

    var body: some View {
        Canvas { context, _ in
            context.withCGContext { cg in
                cg.translateBy(x: Self.spare, y: Self.spare)
                cg.concatenate(laid)
                let painter = SketchPainter(fill: fill, context: cg)
                for part in layer.parts { painter.paint(part, pose: pose, lit: layer.lit) }
            }
        }
        .padding(-Self.spare)
    }
}
