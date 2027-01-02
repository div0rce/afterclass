// What the player's own character says on the arcade. The server picks it (POST /api/v1/next) and the player
// follows it or does not: on Quad's stage the character stands there and asks, anywhere else they have a band
// of their own. Its pictures are the site's (apps/web/src/platform/next-card.tsx).
import SwiftUI

/// The character on the edge of the panel, over the board, with what they say in a bubble. All of it is one
/// key, unless it lists places: then each place is a key of its own (`Places`).
struct Asker: View {
    let note: Note
    let look: String?
    let follow: () -> Void
    @Environment(\.accessibilityReduceMotion) private var still
    /// They come up from behind the panel, then speak.
    @State private var up = false
    @State private var speaks = false

    var body: some View {
        Group {
            if note.go == nil {
                standing(false).accessibilityElement(children: .combine)
            } else {
                Button(action: follow) { Text(note.said(quadOnTop: true).whole) }
                    .buttonStyle(Pressed { standing($0) })
                    .accessibilityLabel("\(note.said(quadOnTop: true).whole) \(note.go ?? "")")
            }
        }
        .onAppear {
            guard !up else { return }
            withAnimation(still ? nil : .spring(duration: 0.5, bounce: 0.25)) { up = true }
            withAnimation(still ? nil : .spring(duration: 0.32, bounce: 0.4).delay(0.36)) { speaks = true }
        }
    }

    private func standing(_ down: Bool) -> some View {
        HStack(alignment: .bottom, spacing: 11) {
            // Pressed, they have their own face back.
            Sticker(look: look, over: down ? [:] : note.face)
                .frame(width: 120, height: 162)
                .offset(y: up ? 0 : 170)
            Bubble(tail: note.go == nil ? .leading : .bottomLeading) {
                ViewThatFits(in: .horizontal) {
                    words(down).fixedSize(horizontal: true, vertical: false)
                    words(down)
                }
            }
            .scaleEffect(speaks ? (down ? 0.97 : 1) : 0.01, anchor: .bottomLeading)
            .padding(.bottom, note.go == nil ? 74 : 56)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func words(_ down: Bool) -> some View {
        Grid(verticalSpacing: 10) {
            HStack(spacing: 10) {
                NotePicture(note: note, down: down)
                NoteLine(said: note.said(quadOnTop: true))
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
    @ViewBuilder let drawn: (Bool) -> Drawn
    func makeBody(configuration: Configuration) -> some View { drawn(configuration.isPressed).contentShape(Rectangle()) }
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

/// A whole character cut out like a sticker, so they read over a board as busy as they are.
private struct Sticker: View {
    let look: String?
    let over: [Field: Int]
    /// One cell of the drawing at this size.
    private static let edge: CGFloat = 3
    private static let around: [CGSize] = [-edge, 0, edge].flatMap { (x: CGFloat) -> [CGSize] in
        [CGSize(width: x, height: -edge), CGSize(width: x, height: 0), CGSize(width: x, height: edge)]
    }

    var body: some View {
        let picture = Image(uiImage: Cast.image(Cast.person(look, over), .big, key: Cast.key(look, over))).interpolation(.none).resizable()
        ZStack {
            ForEach(Self.around.indices, id: \.self) { n in picture.renderingMode(.template).foregroundStyle(.white).offset(Self.around[n]) }
            picture
        }
        .accessibilityHidden(true)
    }
}

/// What somebody says: white, edged in ink, on a hard shadow, its tail toward their mouth.
private struct Bubble<Words: View>: View {
    /// Which height of the near side the tail is at: its middle, or near its foot.
    let tail: Alignment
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
            .overlay(alignment: tail) { Tail().fill(Look.ink).frame(width: 13, height: 20).offset(x: -10, y: foot ? -33 : 0) }
            .overlay(alignment: tail) { Tail().fill(.white).frame(width: 12, height: 11).offset(x: -5, y: foot ? -38 : 0) }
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
            Drawing("cover.\(note.game ?? "")")
                .frame(width: 44, height: 44)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Look.ink, lineWidth: 2))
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
