// What the player's own character says on the arcade. The server picks it (POST /api/v1/next) and the player
// follows it or does not. With a game on the stage somebody stands there always, and says it from there
// (`StageHost`, ADR-0066); with none, the note is a band of its own. Who stands and where a note is said is
// `StageStand` (Rules/Lineup.swift), the site's own rule. Its pictures are the site's (apps/web/src/platform/next-card.tsx).
import SwiftUI

/// Somebody on the edge of the panel, over this week's art: the player's own character, or the grey stand-in
/// of a visitor. With nothing to say they idle, and blink. What they say is in a bubble beside them, and the
/// bubble is the key, as they are; a note that lists places has none, each place being a key of its own
/// (`Places`). An offer says who it is for on a counter across the stage's foot, and they stand behind it.
/// Over Quad's board the bubble is level with their head. A scene or a cover stands on what is said instead
/// (`StageFit`), so there the bubble is at the stage's foot, and the stage is told how much of it that takes.
struct StageHost: View {
    let stand: StageStand
    let look: String?
    /// Quad is the game on the stage, so the line need not name it.
    let quadOnTop: Bool
    /// A picture stands on the stage, over what is said.
    let under: Bool
    let follow: () -> Void
    /// How much of the stage's foot what is said takes, and none when nothing is.
    let room: (CGFloat) -> Void
    @Environment(\.accessibilityReduceMotion) private var still
    /// Down behind the panel: their place was kept while nobody knew who is playing.
    @State private var down: Bool
    @State private var speaks: Bool
    /// The bubble is held down: they have their own face back.
    @State private var held = false
    /// Their eyes are shut, for a blink.
    @State private var shut = false

    /// The figure, three points to a cell of its drawing.
    static let size = CGSize(width: 120, height: 162)
    /// Where they stand from the stage's near edge, and the column a scene beside them leaves them.
    static let edge: CGFloat = 14
    static let column = edge + size.width

    /// Their mouth, from the soles up: where a bubble's tail points.
    static let mouth: CGFloat = 82

    init(stand: StageStand, look: String?, quadOnTop: Bool, under: Bool, follow: @escaping () -> Void, room: @escaping (CGFloat) -> Void) {
        self.stand = stand
        self.look = look
        self.quadOnTop = quadOnTop
        self.under = under
        self.follow = follow
        self.room = room
        // Whoever is here when the page comes up stands there, and has said what they say. Only who comes
        // after it comes up from behind the panel, and only what is said after it is said out loud.
        _down = State(initialValue: stand.figure == .wait)
        _speaks = State(initialValue: stand.says != nil)
    }

    /// Nothing to say, and their own face on: they blink now and then.
    private var idle: Bool { stand.figure == .you && stand.says == nil && !still }

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            you
            if let note = stand.says {
                VStack(alignment: .leading, spacing: 0) {
                    said(note)
                        .padding(.leading, Self.column + 11)
                        .padding(.trailing, 12)
                        .padding(.bottom, foot(note))
                    if note.isOffer { counter(note).opacity(speaks ? 1 : 0) }
                }
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { room($0) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .bottomLeading)
        .onChange(of: stand.says == nil) { _, quiet in
            if quiet { room(0) }
        }
        .onChange(of: stand.figure) { _, now in
            if now == .wait || now == nil {
                down = true
            } else if down {
                withAnimation(still ? nil : .spring(duration: 0.5, bounce: 0.25)) { down = false }
            }
        }
        .onChange(of: stand.says) { before, now in
            held = false
            if now == nil {
                speaks = false
            } else if before == nil {
                // They are up before they speak.
                withAnimation(still ? nil : .spring(duration: 0.32, bounce: 0.4).delay(down ? 0.36 : 0)) { speaks = true }
            }
        }
        .task(id: idle) {
            shut = false
            // The site's: every 4.6 seconds, shut for a blink at the end of each turn.
            guard idle, await nap(5.72) else { return }
            while true {
                shut = true
                let blinked = await nap(0.14)
                shut = false
                guard blinked, await nap(4.46) else { return }
            }
        }
    }

    /// Whoever stands here. A character with something to go to is a key too, and never a second one for VoiceOver.
    private var you: some View {
        let note = stand.says
        // What they say is on their face, until it is pressed. Idle, their eyes shut for a blink.
        var face: [Field: Int] = [:]
        if let note {
            if !held { face = note.face }
        } else if shut {
            face = [.eyes: 6]
        }
        return Group {
            if stand.figure == .you {
                Sticker(image: Cast.image(Cast.person(look, face), .big, key: Cast.key(look, face)))
            } else if stand.figure == .nobody {
                // The grey person first run draws before somebody has a name (First.json).
                Sticker(image: Cast.image(named: "stage nobody") {
                    Firsts.rules.book.nobody.first { $0.name == "stand" }?.picture ?? Picture(w: 0, h: 0, cells: [])
                })
            }
        }
        .frame(width: Self.size.width, height: Self.size.height)
        .offset(y: down ? Self.size.height + 8 : 0)
        .padding(.leading, Self.edge)
        .contentShape(Rectangle())
        .onTapGesture { if note?.go != nil { follow() } }
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private func said(_ note: Note) -> some View {
        let line = note.said(quadOnTop: quadOnTop)
        if note.go == nil {
            bubble(note, line, false).accessibilityElement(children: .combine)
        } else {
            Button(action: follow) { Text(line.whole) }
                .buttonStyle(Pressed(held: $held) { bubble(note, line, $0) })
                .accessibilityLabel("\(line.whole) \(note.go ?? "")")
        }
    }

    /// From the bubble down to the stage's foot, or to an offer's counter. Over Quad's board a bubble with a key
    /// is level with their head. Under a picture it is as low as it goes, so the picture keeps its room. One
    /// with no key is a line or two, and stands with its middle at their mouth.
    private func foot(_ note: Note) -> CGFloat {
        if note.isOffer { return 20 }
        if note.go == nil { return 52 }
        return under ? 16 : 56
    }

    /// How far up its near side a bubble with a key has its tail, so the tail's point is at their mouth.
    private func rise(_ note: Note) -> CGFloat {
        // An offer's bubble stands on its counter, which has their mouth nearer the bubble's foot.
        note.isOffer ? 20 : Self.mouth - 6 - foot(note)
    }

    private func bubble(_ note: Note, _ line: Note.Said, _ pressed: Bool) -> some View {
        Bubble(tail: note.go == nil ? .leading : .bottomLeading, rise: rise(note)) {
            ViewThatFits(in: .horizontal) {
                words(note, line, pressed).fixedSize(horizontal: true, vertical: false)
                words(note, line, pressed)
            }
        }
        .scaleEffect(speaks ? (pressed ? 0.97 : 1) : 0.01, anchor: .bottomLeading)
    }

    private func words(_ note: Note, _ line: Note.Said, _ pressed: Bool) -> some View {
        Grid(verticalSpacing: 10) {
            HStack(spacing: 10) {
                NotePicture(note: note, down: pressed)
                NoteLine(said: line)
            }
            if let go = note.go {
                Text(go)
                    .font(Look.display(15))
                    .textCase(.uppercase)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 36)
                    .background(Look.ink, in: RoundedRectangle(cornerRadius: 10))
                    .gridCellUnsizedAxes(.horizontal)
            }
        }
    }

    /// Who an offer is for (ADR-0023), on a counter in its room's color that runs the width of the stage.
    private func counter(_ note: Note) -> some View {
        Text(Note.grown)
            .font(Look.text(.footnote, .semibold))
            .foregroundStyle(Look.ink)
            .multilineTextAlignment(.center)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
            .padding(.horizontal, 16)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity)
            .background(Color(hex: Art.room(note.kind == .plus ? "plus" : "store").color))
            .overlay(alignment: .top) { Look.ink.frame(height: 3) }
    }

    private func nap(_ seconds: Double) async -> Bool { (try? await Task.sleep(for: .seconds(seconds))) != nil }
}

/// The band: the character at its near end, what they say, and one key at the far end. Quad's own red, squared
/// like its board; an offer brings its room's color, and a game its cover's.
struct NoteBand: View {
    let note: Note
    let look: String?
    let now: Date
    let follow: () -> Void
    let jump: (Note.Place) -> Void

    /// The daily game has a room and no cover.
    private var room: Art.Room? { note.kind == .game && note.game == "daily" ? Art.room("daily") : note.isOffer ? Art.room(note.kind == .plus ? "plus" : "store") : nil }

    var body: some View {
        VStack(spacing: 0) {
            if note.go == nil {
                band(false).accessibilityElement(children: .combine)
            } else {
                Button(action: follow) { Text(note.said(quadOnTop: false).whole) }
                    .buttonStyle(Pressed { band($0) })
                    .accessibilityLabel("\(note.said(quadOnTop: false).whole) \(note.go ?? "")")
            }
            if note.isOffer {
                Text(Note.grown)
                    .font(Look.text(.footnote, .semibold))
                    .foregroundStyle(Look.ink)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 9)
                    .frame(maxWidth: .infinity)
                    .overlay(alignment: .top) { Look.ink.frame(height: 3) }
            }
            if !note.places.isEmpty { Places(note: note, now: now, jump: jump).foregroundStyle(.white).padding(16) }
        }
        .background {
            if let room { Color(hex: room.color) } else if note.kind == .game { Drawing.color("cover.\(note.game ?? "")") } else { Squares() }
        }
    }

    private func band(_ down: Bool) -> some View {
        HStack(spacing: 12) {
            Image(uiImage: Cast.image(Cast.person(look, down ? [:] : note.face), .icon, key: Cast.key(look, down ? [:] : note.face)))
                .interpolation(.none)
                .resizable()
                .frame(width: 80, height: 80)
                // The drawing keeps a margin on both sides of the head.
                .padding(.leading, -4)
                .padding(.trailing, -12)
                .frame(maxHeight: .infinity, alignment: .bottom)
            Bubble(tail: .leading) {
                HStack(spacing: 10) {
                    // The words or the small picture: a game's band is in its own color and says its name.
                    if note.kind != .game { NotePicture(note: note, down: down) }
                    NoteLine(said: note.said(quadOnTop: false))
                }
            }
            .padding(.vertical, 14)
            Spacer(minLength: 0)
            if let go = note.go {
                Text(go)
                    .font(Look.display(16))
                    .textCase(.uppercase)
                    .lineLimit(1)
                    .fixedSize()
                    .foregroundStyle(Look.ink)
                    .padding(.horizontal, 14)
                    .frame(height: 44)
                    .background(.white, in: RoundedRectangle(cornerRadius: 14))
                    .offset(y: down ? 5 : 0)
                    .background(RoundedRectangle(cornerRadius: 14).fill(Look.ink).offset(y: 5))
                    .padding(.bottom, 5)
            }
        }
        .padding(.trailing, 16)
        .frame(maxWidth: .infinity, minHeight: 88, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .contentShape(Rectangle())
    }
}

/// Where some of theirs were painted over: each a key to that part of the board.
struct Places: View {
    let note: Note
    let now: Date
    let jump: (Note.Place) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(note.places) { place in
                Button { jump(place) } label: {
                    HStack(spacing: 12) {
                        Patch(lost: place.cells)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(place.spot).font(Look.text(.body, .heavy))
                            Text(place.why(now: now).joined(separator: " · ")).font(Look.text(.footnote, .semibold)).opacity(0.75)
                        }
                        Spacer(minLength: 0)
                        Text("Go").font(Look.display(15)).textCase(.uppercase)
                    }
                    .foregroundStyle(Look.ink)
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, minHeight: 56)
                }
                .buttonStyle(Plank())
            }
            if let foot = note.pulse?.foot { Text(foot).font(Look.text(.footnote, .semibold)) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Where it changed")
    }
}

// MARK: - Pieces

/// Draws a key from whether it is down, so more than its shade can answer the finger.
private struct Pressed<Drawn: View>: ButtonStyle {
    /// Told when it goes down and comes up, for what is drawn beside it.
    var held: Binding<Bool>?
    @ViewBuilder let drawn: (Bool) -> Drawn
    func makeBody(configuration: Configuration) -> some View {
        drawn(configuration.isPressed)
            .contentShape(Rectangle())
            .onChange(of: configuration.isPressed) { _, now in held?.wrappedValue = now }
    }
}

/// A white plank on a hard shadow.
private struct Plank: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(.white, in: RoundedRectangle(cornerRadius: 12))
            .offset(y: configuration.isPressed ? 4 : 0)
            .background(RoundedRectangle(cornerRadius: 12).fill(Look.ink).offset(y: 4))
            .padding(.bottom, 4)
            .contentShape(Rectangle())
    }
}

/// Somebody whole, cut out like a sticker, so they read over a board as busy as they are.
private struct Sticker: View {
    /// Forty cells by 54, one point to a cell.
    let image: UIImage
    /// One cell of the drawing at this size.
    private static let edge: CGFloat = 3
    private static let around: [CGSize] = [-edge, 0, edge].flatMap { (x: CGFloat) -> [CGSize] in
        [CGSize(width: x, height: -edge), CGSize(width: x, height: 0), CGSize(width: x, height: edge)]
    }

    var body: some View {
        let picture = Image(uiImage: image).interpolation(.none).resizable()
        ZStack {
            ForEach(Self.around.indices, id: \.self) { n in picture.renderingMode(.template).foregroundStyle(.white).offset(Self.around[n]) }
            picture
        }
        .accessibilityHidden(true)
    }
}

/// What somebody says: white, edged in ink, on a hard shadow, its tail toward their mouth.
private struct Bubble<Words: View>: View {
    /// Which height of the near side the tail is at: its middle, or `rise` up from its foot.
    let tail: Alignment
    var rise: CGFloat = 20
    @ViewBuilder let words: Words

    var body: some View {
        let foot = tail == .bottomLeading
        words
            .foregroundStyle(Look.ink)
            .padding(.horizontal, 15)
            .padding(.top, 13)
            .padding(.bottom, 14)
            .background {
                let shape = RoundedRectangle(cornerRadius: 14)
                shape.fill(Look.ink).offset(x: 4, y: 4)
                shape.fill(.white)
                shape.strokeBorder(Look.ink, lineWidth: 3)
            }
            .overlay(alignment: tail) { Tail().fill(Look.ink).frame(width: 13, height: 20).offset(x: -10, y: foot ? -rise : 0) }
            .overlay(alignment: tail) { Tail().fill(.white).frame(width: 12, height: 11).offset(x: -5, y: foot ? -rise - 5 : 0) }
    }

    private struct Tail: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: rect.maxX, y: rect.minY))
                path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + rect.height * 0.7))
                path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
                path.closeSubpath()
            }
        }
    }
}

private struct NoteLine: View {
    let said: Note.Said
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            if !said.above.isEmpty { Text(said.above).font(Look.text(.footnote, .heavy)) }
            (Text(said.before) + Text(said.strong).monospacedDigit() + Text(said.after)).font(Look.text(.body, .heavy))
        }
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// The small picture of what is said.
private struct NotePicture: View {
    let note: Note
    let down: Bool

    var body: some View {
        switch note.kind {
        case .play: Hole(filled: down)
        case .game:
            if let game = note.game, Drawing.has("cover.\(game)") {
                Drawing("cover.\(game)")
                    .frame(width: 44, height: 44)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Look.ink, lineWidth: 2))
            } else {
                // The daily game has a room and no cover.
                Pixels(Art.room(note.game == "daily" ? "daily" : "games").icon, size: 27)
            }
        case .territory: Patch(lost: note.cells ?? 0)
        case .plus, .store: Pixels(Art.room(note.kind == .plus ? "plus" : "store").icon, size: 27)
        case .sponsor: EmptyView()
        }
    }
}

/// Today's pixel: the empty square it belongs in. The pixel drops in, sits a moment and is gone again. It
/// takes a player to make it stay.
private struct Hole: View {
    let filled: Bool
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var there = false

    var body: some View {
        Rectangle()
            .strokeBorder(Look.ink, style: StrokeStyle(lineWidth: 3, dash: [4, 3]))
            .frame(width: 28, height: 28)
            .overlay {
                Look.ticket
                    .overlay(Rectangle().strokeBorder(Look.ink, lineWidth: 3))
                    .opacity(filled || there ? 1 : 0)
                    .offset(y: filled || there ? 0 : -10)
            }
            .task(id: still) {
                there = false
                guard !still, await nap(0.9) else { return }
                while true {
                    withAnimation(.easeIn(duration: 0.16)) { there = true }
                    guard await nap(1.4) else { return }
                    there = false
                    guard await nap(1.8) else { return }
                }
            }
            .accessibilityHidden(true)
    }

    private func nap(_ seconds: Double) async -> Bool { (try? await Task.sleep(for: .seconds(seconds))) != nil }
}

/// Nine squares of theirs, some of them in other players' colors now: the true number while it is under nine.
private struct Patch: View {
    let lost: Int

    var body: some View {
        Canvas { context, _ in
            context.fill(Path(CGRect(x: 0, y: 0, width: 33, height: 33)), with: .color(Look.ink))
            context.fill(Path(CGRect(x: 3, y: 3, width: 27, height: 27)), with: .color(Drawing.color("cover.quad")))
            for (n, at) in Note.taken(lost).enumerated() {
                let cell = CGRect(x: 3 + at % 3 * 9, y: 3 + at / 3 * 9, width: 9, height: 9)
                context.fill(Path(cell), with: .color(Color(hex: Note.rivals[n % Note.rivals.count])))
            }
        }
        .frame(width: 33, height: 33)
        .accessibilityHidden(true)
    }
}

/// Quad's red, squared like its board.
private struct Squares: View {
    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Drawing.color("cover.quad")))
            var lines = Path()
            for x in stride(from: 0, to: size.width, by: 12) { lines.addRect(CGRect(x: x, y: 0, width: 1, height: size.height)) }
            for y in stride(from: 0, to: size.height, by: 12) { lines.addRect(CGRect(x: 0, y: y, width: size.width, height: 1)) }
            context.fill(lines, with: .color(Look.ink.opacity(0.16)))
        }
    }
}
