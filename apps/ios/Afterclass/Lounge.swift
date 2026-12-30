// The lounge first run happens in, moving (docs/IOS.md §1l): three friends on a couch with their phones out, a
// seat kept for the player, and a screen on the wall flipping through what is in Afterclass. The same scene as
// the site's (apps/web/src/platform/lounge.tsx), from its own drawings. Everything steps on one slow beat, like a sprite
// sheet; with less motion asked for, the beat stops on a frame that already says it all. What is in it and who
// does what is LoungeRules.swift.
import SwiftUI
import UIKit

/// The lounge, read once.
@MainActor
enum Lounging {
    static let rules: LoungeRules = {
        guard let file = Bundle.main.url(forResource: "Lounge", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let book = try? JSONDecoder().decode(LoungeBook.self, from: data)
        else { fatalError("Lounge.json is missing from the app") }
        return LoungeRules(book: book)
    }()

    fileprivate static func image(_ name: String) -> UIImage {
        Cast.image(named: "lounge \(name)") { rules.book.drawing(name)?.picture ?? Picture(w: 0, h: 0, cells: []) }
    }
}

/// The one beat for everything that keeps time with the lounge: the line under it says what is on the screen.
@MainActor
final class Tempo: ObservableObject {
    @Published fileprivate(set) var beat = LoungeRules.still
}

struct Lounge: View {
    /// What is on the wall: the shows by turns, Afterclass alone, or the player's room with what they put in it.
    enum Channel: Equatable {
        case shows([String])
        case sign
        case room(look: String?, pieces: [String])
    }

    /// Who is in the seat that was kept for the player: no one, somebody without a name yet, or them.
    enum Seat: Equatable {
        case open
        case nobody
        case taken(look: String)
    }

    @ObservedObject var tempo: Tempo
    let channel: Channel
    let seat: Seat
    /// Go up to the seat: what is being typed decides who is in it.
    var near = false
    /// Half the scene is under the keyboard: the couch goes down to the edge of what is left, and their faces with it.
    var typing = false
    /// Each new number gets a laugh out of everybody.
    var cheer = 0
    /// How much of its top is under the phone's own clock.
    var clock: CGFloat = 0
    /// The panel under it stands where it belongs. Until then there is no telling what there is room for on the wall.
    var settled = true
    /// The player is in: their phone is out too, nobody stops laughing, and paper falls.
    var party = false

    @Environment(\.accessibilityReduceMotion) private var calm
    @Environment(\.displayScale) private var scale
    @Environment(\.scenePhase) private var phase
    /// The beat the last laugh began on.
    @State private var cheered: Int?

    private var beat: Int { tempo.beat }

    var body: some View {
        GeometryReader { space in
            let cell = LoungeRules.cell(across: space.size.width, scale: scale)
            // The world is one picture as tall as it is drawn, standing on the panel: when the panel grows, all of it
            // rides up together.
            let grid = Spot(cell: cell, x: (space.size.width / 2 * scale).rounded() / scale, y: CGFloat(LoungeRules.sky) * cell)
            let tall = CGFloat(LoungeRules.sky + LoungeRules.foot) * cell
            let face = (x: grid.x + CGFloat(rules.yours) * cell, y: grid.y + CGFloat(rules.book.faceY) * cell)
            let clear = space.size.height - clock
            let far = near || typing ? 1 : LoungeRules.far(cell: cell, scale: scale, height: clear)
            let edge = CGFloat(LoungeRules.foot - LoungeRules.sunk - rules.book.faceY)
            world(grid, signed: settled && LoungeRules.shows(.name, cell: cell, height: clear), lit: settled && !near && LoungeRules.shows(.lights, cell: cell, height: clear))
                .frame(width: space.size.width, height: tall, alignment: .topLeading)
                // It moves as one thing. Without this each drawing in it finds its own way to where it is going, and one
                // that is new on a beat is there before the rest.
                .geometryGroup()
                // The face in the seat comes to the middle, and the friends stay at its shoulders. Going back, the couch
                // stays on the edge of the panel.
                .scaleEffect(near ? (space.size.width <= 380 ? 1.6 : 5.0 / 3) : far, anchor: UnitPoint(x: face.x / max(space.size.width, 1), y: face.y / tall))
                .offset(
                    x: -CGFloat(rules.yours) * cell * (near ? 1 : 1 - far),
                    y: near ? 4 * cell : typing ? 0 : LoungeRules.lowered(cell: cell, height: clear) + edge * cell * (1 - far)
                )
                .animation(calm ? nil : .timingCurve(0.3, 0.9, 0.3, 1, duration: 0.42), value: near)
                .offset(y: typing ? CGFloat(LoungeRules.sunk) * cell : 0)
                .frame(width: space.size.width, height: space.size.height, alignment: .bottom)
        }
        .background(Color(hex: 0x3A2F9E))
        .clipped()
        .accessibilityHidden(true)
        .allowsHitTesting(false)
        .onChange(of: cheer) { cheered = beat }
        // Counts while it is looked at; otherwise it stands still.
        .task(id: calm || phase == .background) {
            if calm { tempo.beat = LoungeRules.still }
            while !calm, phase != .background, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(LoungeRules.beat))
                if !Task.isCancelled { tempo.beat += 1 }
            }
        }
    }

    private var rules: LoungeRules { Lounging.rules }

    private typealias Now = (show: LoungeBook.Show, into: Int, round: Int)

    /// What is on, when it is the shows.
    private var now: Now? {
        guard case .shows(let keys) = channel else { return nil }
        let shows = rules.book.shows.filter { keys.contains($0.key) }
        guard !shows.isEmpty else { return nil }
        let at = LoungeRules.showing(beat, of: shows.count)
        return (shows[at.show], at.into, at.round)
    }

    /// The word on the frame of the screen. A room the player is filling has none.
    private func label(_ now: Now?) -> String? {
        if case .room = channel { return nil }
        return now?.show.label ?? rules.book.shows.first?.label
    }

    private var you: String? { if case .taken(let look) = seat { look } else { nil } }

    @ViewBuilder
    private func world(_ grid: Spot, signed: Bool, lit: Bool) -> some View {
        let happy = party || cheered.map { beat - $0 < LoungeRules.cheer } == true
        let acts = rules.acts(beat, happy: happy)
        let places = rules.places
        let now = now
        let face = rules.book.faceY

        ZStack(alignment: .topLeading) {
            Placed(name: "room", grid: grid)
            // Close up, and over a tall panel, they would hang across how far along you are.
            Placed(name: beat % 2 == 1 ? "lights.odd" : "lights.even", grid: grid)
                .modifier(Hanging(up: lit, calm: calm))
            ZStack(alignment: .topLeading) {
                Word("AFTERCLASS", size: 13, spacing: 0.02, color: 0x0B0D1C, edge: 2).at(0, -11, grid)
                Word("AFTERCLASS", size: 13, spacing: 0.02, color: 0xFFD635).at(0, -12, grid)
            }
            .modifier(Hanging(up: signed, calm: calm))
            Wall(channel: channel, now: now, beat: beat, you: you, cell: grid.cell, calm: calm)
                .offset(x: grid.x + CGFloat(LoungeRules.screen.x) * grid.cell, y: grid.y + CGFloat(LoungeRules.screen.y) * grid.cell)
            if let word = label(now) { Word(word.uppercased(), size: 7, spacing: 0.06, color: 0xF7F4EA).at(0, 85, grid) }
            ForEach(acts.indices, id: \.self) { i in
                Sitter(look: rules.book.friends[i], over: acts[i].over, pose: acts[i].pose, x: places[i], y: face, grid: grid)
            }
            yours(happy: happy, grid)
            if !near {
                ForEach(acts.indices, id: \.self) { i in
                    if acts[i].ha {
                        // Beside whoever is laughing at an end of the couch.
                        Word("HA", size: 9, color: 0xFFFFFF, edge: 1.5, tilt: i == 2 ? 12 : -12).at(i == 2 ? 53 : -53, face - 22 - beat % 2 * 2, grid)
                    }
                }
            }
            if party { Papers(beat: beat, grid: grid) }
        }
    }

    @ViewBuilder
    private func yours(happy: Bool, _ grid: Spot) -> some View {
        let act = rules.you(beat, happy: happy, party: party)
        switch seat {
        case .open:
            Placed(name: "arrow", grid: grid).offset(y: beat % 2 == 0 ? -4 * grid.cell : 0)
        case .nobody:
            Placed(name: "nobody", grid: grid, dx: rules.yours, dy: rules.book.faceY)
                .modifier(Steps(by: Self.landing, each: 0.08, cell: grid.cell, calm: calm))
                .id("nobody")
        case .taken(let look):
            Sitter(look: look, over: act.over, pose: act.pose, x: rules.yours, y: rules.book.faceY, grid: grid)
                .modifier(Steps(by: Self.landing, each: 0.08, cell: grid.cell, calm: calm))
                .id(look)
        }
    }

    /// Whoever has just sat down, or just changed, sinks into the cushion and comes up to where it holds them.
    private static let landing: [CGFloat] = [3, 2, 1]
}

// MARK: - Laying things out in cells

private extension Lounge {
    /// Where the lounge's own zero is on the glass, and how wide a cell is.
    struct Spot {
        let cell: CGFloat
        let x: CGFloat
        let y: CGFloat
    }

    /// A picture, `cell` points to each of its cells, with hard edges.
    struct Cells: View {
        let image: UIImage
        let cell: CGFloat

        var body: some View {
            Image(uiImage: image)
                .interpolation(.none)
                .resizable()
                .frame(width: image.size.width * cell, height: image.size.height * cell)
        }
    }

    /// One of the lounge's drawings at its own place, moved by whole cells.
    struct Placed: View {
        let name: String
        let grid: Spot
        var dx = 0
        var dy = 0

        var body: some View {
            if let drawing = Lounging.rules.book.drawing(name) {
                Cells(image: Lounging.image(name), cell: grid.cell)
                    .offset(x: grid.x + CGFloat(drawing.x + dx) * grid.cell, y: grid.y + CGFloat(drawing.y + dy) * grid.cell)
            }
        }
    }

    /// What is hung on the wall, there or not. It goes at once and comes back a moment later: while the panel changes
    /// there can be room for it that is gone again before anybody has looked.
    struct Hanging: ViewModifier {
        let up: Bool
        let calm: Bool

        func body(content: Content) -> some View {
            content
                .opacity(up ? 1 : 0)
                .animation(calm ? nil : up ? .linear(duration: 0.2).delay(0.15) : .linear(duration: 0.1), value: up)
        }
    }

    /// Somebody in the lounge: the middle of their face at x, y.
    struct Sitter: View {
        let look: String
        let over: [Field: Int]
        let pose: Figure.Pose
        let x: Int
        let y: Int
        let grid: Spot

        var body: some View {
            Cells(image: Cast.image(Cast.person(look, over), .big, pose, key: Cast.key(look, over)), cell: grid.cell)
                .offset(x: grid.x + CGFloat(x - 20) * grid.cell, y: grid.y + CGFloat(y - 21) * grid.cell)
        }
    }

    /// Moves what it is on down by these many cells, one after the other, and leaves it where it belongs. Sprites step;
    /// they never slide. It starts over with the view it is on.
    struct Steps: ViewModifier {
        let by: [CGFloat]
        let each: Double
        let cell: CGFloat
        let calm: Bool
        @State private var at = 0

        func body(content: Content) -> some View {
            content
                .offset(y: !calm && at < by.count ? by[at] * cell : 0)
                .task {
                    while at < by.count, !Task.isCancelled {
                        try? await Task.sleep(for: .seconds(each))
                        at += 1
                    }
                }
        }
    }

    /// Comes up from its foot, a little too big and back.
    struct Popping<Content: View>: View {
        var anchor: UnitPoint = .bottom
        let calm: Bool
        @ViewBuilder let content: Content
        @State private var up = false

        var body: some View {
            content
                .scaleEffect(calm || up ? 1 : 0.2, anchor: anchor)
                .onAppear { withAnimation(.timingCurve(0.2, 1.6, 0.4, 1, duration: 0.24)) { up = true } }
        }
    }

    /// A word set in the heading face, its middle and its baseline at one place, with an edge of ink round it.
    struct Word {
        let text: String
        let size: CGFloat
        let spacing: CGFloat
        let color: UInt32
        let edge: CGFloat
        let tilt: Double

        init(_ text: String, size: CGFloat, spacing: CGFloat = 0, color: UInt32, edge: CGFloat = 0, tilt: Double = 0) {
            (self.text, self.size, self.spacing, self.color, self.edge, self.tilt) = (text, size, spacing, color, edge, tilt)
        }

        @MainActor
        func at(_ x: Int, _ y: Int, _ grid: Spot) -> some View {
            let made = Letters.made(text, size: size * grid.cell, spacing: spacing, color: color, edge: edge * grid.cell)
            return Image(uiImage: made.image)
                .rotationEffect(.degrees(tilt), anchor: UnitPoint(x: 0.5, y: made.base / max(made.image.size.height, 1)))
                .offset(x: grid.x + CGFloat(x) * grid.cell - made.image.size.width / 2, y: grid.y + CGFloat(y) * grid.cell - made.base)
        }
    }

    /// Words as pictures: SwiftUI has no outline for text, and the edge must not cost anything on every beat.
    @MainActor
    enum Letters {
        struct Made {
            let image: UIImage
            /// How far down the baseline is.
            let base: CGFloat
        }

        private static var kept: [String: Made] = [:]

        static func made(_ text: String, size: CGFloat, spacing: CGFloat, color: UInt32, edge: CGFloat) -> Made {
            let name = "\(text) \(size) \(color) \(edge)"
            if let known = kept[name] { return known }
            let font = UIFont(name: "DelaGothicOne-Regular", size: size) ?? .systemFont(ofSize: size, weight: .black)
            func words(_ color: UInt32) -> NSAttributedString {
                NSAttributedString(string: text, attributes: [.font: font, .kern: spacing * size, .foregroundColor: UIColor(Color(hex: color))])
            }
            let room = words(color).size()
            let whole = CGSize(width: (room.width + edge * 2).rounded(.up), height: (room.height + edge * 2).rounded(.up))
            let image = UIGraphicsImageRenderer(size: whole).image { _ in
                if edge > 0 {
                    // Round and round by the width of the edge.
                    for turn in 0 ..< 16 {
                        let angle = Double(turn) / 16 * 2 * .pi
                        words(0x0B0D1C).draw(at: CGPoint(x: edge + CGFloat(cos(angle)) * edge, y: edge + CGFloat(sin(angle)) * edge))
                    }
                }
                words(color).draw(at: CGPoint(x: edge, y: edge))
            }
            let made = Made(image: image, base: edge + font.ascender)
            kept[name] = made
            return made
        }
    }

    // MARK: The screen on the wall

    struct Wall: View {
        let channel: Channel
        let now: (show: LoungeBook.Show, into: Int, round: Int)?
        let beat: Int
        /// Who is in the room on the screen: nobody, until somebody is in the seat.
        let you: String?
        let cell: CGFloat
        let calm: Bool

        private var rules: LoungeRules { Lounging.rules }
        private var grid: Spot { Spot(cell: cell, x: 0, y: 0) }

        var body: some View {
            ZStack(alignment: .topLeading) {
                if let now {
                    if LoungeRules.snowing(beat, into: now.into) {
                        Cells(image: Cast.image(named: "snow \(beat % 11)") { LoungeRules.snow(beat % 11) }, cell: cell)
                    } else {
                        showing(now.show.key, into: now.into, round: now.round)
                    }
                } else if case .room(let look, let pieces) = channel {
                    room(look, pieces)
                } else {
                    sign
                }
            }
            .frame(width: CGFloat(LoungeRules.screen.w) * cell, height: CGFloat(LoungeRules.screen.h) * cell, alignment: .topLeading)
            .clipped()
        }

        @ViewBuilder
        private func showing(_ show: String, into: Int, round: Int) -> some View {
            switch show {
            case "quad":
                let n = round % rules.book.boards.count
                let placed = rules.placed(n, into: into)
                Cells(image: Cast.image(named: "board \(n) \(placed)") { rules.board(n, placed: placed) }, cell: cell)
            case "daily":
                if into < LoungeRules.scored {
                    Placed(name: "daily", grid: grid)
                    Word("Name a topping", size: 8.5, color: 0xFFFFFF, edge: 1.5).at(48, 12, grid)
                } else {
                    Placed(name: "score", grid: grid)
                    Popping(calm: calm) {
                        Word("+100", size: 25, color: 0xFFFFFF, edge: 1.5).at(48, 34, grid)
                            .frame(width: 96 * cell, height: 36 * cell, alignment: .topLeading)
                    }
                }
            // The player's room, filling up.
            case "room": room(you, rules.pieces(into: into))
            default: sign
            }
        }

        /// Afterclass itself: its A, and the pixel at its shoulder that is never quite still.
        private var sign: some View {
            ZStack(alignment: .topLeading) {
                Placed(name: beat % 2 == 1 ? "sign.odd" : "sign.even", grid: grid)
                Word("A", size: 42, color: 0xF7F4EA).at(46, 42, grid)
            }
        }

        private func room(_ look: String?, _ pieces: [String]) -> some View {
            ZStack(alignment: .topLeading) {
                Placed(name: "dorm", grid: grid)
                ForEach(rules.book.pieces.filter { pieces.contains($0.key) }) { piece in
                    Placed(name: piece.key, grid: grid)
                        .modifier(Steps(by: [-40, -33, -27, -20, -13, -7], each: 0.053, cell: cell, calm: calm))
                }
                if let look {
                    Cells(image: Cast.image(Cast.person(look), .room, key: Cast.key(look, [:])), cell: cell)
                        .offset(x: 40 * cell, y: 25 * cell)
                }
            }
        }
    }

    /// Paper falling when the player is in.
    struct Papers: View {
        let beat: Int
        let grid: Spot

        var body: some View {
            ForEach(Array(LoungeRules.confetti(beat).enumerated()), id: \.offset) { _, one in
                Color(hex: one.color)
                    .frame(width: CGFloat(one.w) * grid.cell, height: CGFloat(one.h) * grid.cell)
                    .offset(x: grid.x + CGFloat(one.x) * grid.cell, y: grid.y + CGFloat(one.y) * grid.cell)
            }
        }
    }
}

// MARK: - A thing on a key

/// A piece of the room by itself, as large as whole screen pixels to a cell let it be.
struct LoungeThing: View {
    let thing: LoungeBook.Thing
    let tall: CGFloat
    @Environment(\.displayScale) private var scale

    var body: some View {
        let box = thing.at
        Lounge.Cells(image: Cast.image(named: "thing \(thing.key)") { cut(box) }, cell: max(1, (tall * scale / CGFloat(box[3])).rounded(.down)) / scale)
            .accessibilityHidden(true)
    }

    private func cut(_ box: [Int]) -> Picture {
        var cells = [UInt32?](repeating: nil, count: box[2] * box[3])
        if let drawing = Lounging.rules.book.drawing(thing.key) {
            let picture = drawing.picture
            for (i, cell) in picture.cells.enumerated() {
                let (x, y) = (drawing.x - box[0] + i % picture.w, drawing.y - box[1] + i / picture.w)
                if (0 ..< box[2]).contains(x), (0 ..< box[3]).contains(y) { cells[y * box[2] + x] = cell }
            }
        }
        return Picture(w: box[2], h: box[3], cells: cells)
    }
}
