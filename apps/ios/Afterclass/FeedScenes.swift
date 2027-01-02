// What stands in a card's scene (docs/IOS.md §1k): the poster word, one of the site's drawings filled with
// the card's players and numbers, and what is set on top of it. Sizes are the site's own (feed.css): most
// are in units of the drawing board, which is 400 by 440 and cropped to fill the scene.
import SwiftUI
import UIKit

/// The colors of one card, worked out from the room it is about.
struct ReelPaint: Equatable {
    let room, ink: UInt32
    /// The poster word's shade, and the hard shadow under a key.
    var far: Color { Color(hex: Paint.mix(room, Fill.ink, 0.3)) }
    var edge: Color { Color(hex: Paint.mix(room, 0, 0.44)) }
    var field: Color { Color(hex: room) }
    var words: Color { Color(hex: ink) }

    init(_ face: ReelFace) {
        let own = Art.room(face.room)
        let cover = Sketches.all[face.scene.art]
        room = (face.color ?? cover?.color).map(Paint.hex) ?? own.color
        ink = (face.ink ?? cover?.ink).map(Paint.hex) ?? own.ink
    }

    /// A card that is about nothing in particular.
    static let night = ReelPaint(room: 0x2A3070, ink: 0xF7F4EA)
    init(room: UInt32, ink: UInt32) { (self.room, self.ink) = (room, ink) }
}

/// A card's whole scene, played or not.
struct ReelStage: View {
    let card: ReelCard
    let face: ReelFace
    let play: ReelPlay
    let paint: ReelPaint
    /// The reader's own look, for a drawing they stand in.
    let me: String?
    /// This card is the one the reel rests on.
    let live: Bool
    let call: (ReelCard.Call.Side) -> Void
    let vote: (SaidRow) -> Void

    var body: some View {
        GeometryReader { frame in
            let size = frame.size
            ZStack {
                paint.field
                if let word = face.word ?? card.sponsor?.name {
                    PosterWord(word: word, shop: card.sponsor != nil, color: paint.far)
                }
                ReelBoard(scene: face.scene, paint: paint, me: me, live: live, size: size, named: card.kind == "game" || card.round != nil)
                if let call = card.call {
                    CallBlocks(call: call, picked: play.picked, paint: paint, size: size, pick: self.call)
                }
                if let said = card.said {
                    SaidBars(split: play.said?.split ?? said.split, mine: play.said?.mine ?? said.mine, busy: play.busy, paint: paint, size: size, vote: vote)
                }
                if let sponsor = card.sponsor { ShopMarks(sponsor: sponsor, taken: play.deal != nil, size: size) }
                if !play.theirs.isEmpty {
                    TheirHand(theirs: play.theirs, mine: play.mine)
                        .padding(.horizontal, 16)
                        .padding(.bottom, 12)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                }
            }
            .frame(width: size.width, height: size.height)
            .clipped()
        }
    }
}

/// The drawing itself, with what the scene sets on it.
private struct ReelBoard: View {
    let scene: ReelScene
    let paint: ReelPaint
    let me: String?
    let live: Bool
    let size: CGSize
    /// The drawing is a game's cover with its name across its top, which a short screen must not cut.
    let named: Bool

    /// One unit of the drawing board, on this scene.
    private var u: CGFloat { max(size.width / 400, size.height / 440) }

    var body: some View {
        ZStack {
            if scene.art == "cover.quad" {
                MuralStage(live: live)
            } else if !scene.art.isEmpty {
                Drawing(Drawing.has(scene.art) ? scene.art : "quiet", playing: live, live: live, fill: fill, top: named)
            }
            if let hall = scene.hall { HallNight(hall: hall) }
            if let score = scene.score { ScoreTray(score: score, paint: paint, size: size) }
            if let film = scene.film { framed { Film(term: film, live: live) } }
            if scene.mystery == true { standing { Mystery(u: u) } } else if scene.art.hasPrefix("drop."), let item = scene.item { standing { ItemView(art: item) } }
            if let emblem = scene.emblem {
                if scene.art.isEmpty {
                    Emblem(emblem: emblem, size: 160, edged: true)
                        .background(RoundedRectangle(cornerRadius: 160 * Emblem.round).fill(Look.ink).offset(x: 12, y: 12))
                        .padding(.bottom, 32)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                } else {
                    standing { Emblem(emblem: emblem, size: 112 * u) }
                }
            }
            if let logo = scene.logo { ShopLogo(path: logo, u: u, size: size) }
            if !scene.art.hasPrefix("drop."), let item = scene.item {
                ItemView(art: item)
                    .frame(width: 96 * u, height: 96 * u)
                    .shadow(color: Look.ink, radius: 0, x: 6 * u, y: 6 * u)
                    .position(x: size.width / 2 - 120 * u, y: size.height - 140 * u)
            }
        }
        .accessibilityHidden(scene.score == nil)
    }

    /// On the plinth a drop's board draws.
    private func standing(@ViewBuilder _ what: () -> some View) -> some View {
        what()
            .frame(width: 112 * u, height: 112 * u)
            // One shadow for the whole of it: without this each part of it throws its own.
            .compositingGroup()
            .shadow(color: Look.ink, radius: 0, x: 6 * u, y: 6 * u)
            .position(x: size.width / 2, y: size.height - 216 * u)
    }

    private func framed(@ViewBuilder _ what: () -> some View) -> some View {
        what()
            .clipShape(RoundedRectangle(cornerRadius: 8 * u))
            .padding(8 * u)
            .frame(width: 208 * u, height: 208 * u)
            .background(Look.ink, in: RoundedRectangle(cornerRadius: 16 * u))
            .background(RoundedRectangle(cornerRadius: 16 * u).fill(Look.ink.opacity(0.35)).offset(x: 8 * u, y: 8 * u))
            .position(x: size.width / 2, y: size.height - 148 * u)
    }

    private var fill: Fill {
        var fill = Fill()
        fill.colors = (scene.colors ?? [:]).mapValues(Paint.hex)
        fill.colors["room"] = paint.room
        fill.colors["$ink"] = paint.ink
        fill.words = scene.words ?? [:]
        fill.lit = Set(scene.lit ?? [])
        let people = scene.people ?? []
        fill.light = scene.light.map(Paint.hex) ?? Cast.person(people.first?.look).tile
        for (at, name) in (scene.stamps ?? []).enumerated() { fill.places["stamp\(at)"] = Sketches.all["stamp.\(name)"] }
        fill.cast = [me ?? ""] + people.map { $0.look ?? "" }
        fill.player = { [me] who, over in
            // "me", or a place among the card's people: "p0", "p1".
            let seat = Int(who.dropFirst()) ?? -1
            let look = who == "me" ? me : people.indices.contains(seat) ? people[seat].look : nil
            let worn = over.reduce(into: [Field: Int]()) { all, pick in
                if let field = Field.allCases.first(where: { "\($0)" == pick.key }) { all[field] = pick.value }
            }
            return Cast.image(Cast.person(look, worn), .big, key: Cast.key(look, worn)).cgImage
        }
        return fill
    }
}

/// The word behind the scene: artwork, one shade off the field. The line under the scene says the same.
struct PosterWord: View {
    let word: String
    /// A shop's name is as long as the shop wrote it, so its size follows its longest word.
    var shop = false
    /// How tall its letters may be, of the scene's width.
    var share: CGFloat = 0.44
    let color: Color

    var body: some View {
        Canvas { context, size in
            var type = min(size.width * min(share, 0.44 * CGFloat(Poster.fit(word))), size.height * 0.52)
            if shop { type = min(type, size.width * 1.7 / CGFloat(Poster.span(word))) }
            func set(_ text: String) -> GraphicsContext.ResolvedText {
                context.resolve(Text(text).font(.custom("LeagueGothic-Regular", fixedSize: type)).kerning(-0.01 * type).foregroundStyle(color))
            }
            let endless = CGSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
            let lines = Poster.lines(word.uppercased(), width: Double(size.width) - 32) { Double(set($0).measure(in: endless).width) }
            for (at, line) in lines.enumerated() {
                // Lines are set tighter than the face is tall, as on the site.
                context.draw(set(line), at: CGPoint(x: 16, y: 12 + CGFloat(at) * type * 0.8 - type * 0.2), anchor: .topLeading)
            }
        }
        .accessibilityHidden(true)
    }
}

/// A drop nobody has found yet.
private struct Mystery: View {
    let u: CGFloat
    var body: some View {
        Text("?")
            .font(.custom("DelaGothicOne-Regular", fixedSize: 84 * u))
            .foregroundStyle(Look.ink)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Look.paper, in: RoundedRectangle(cornerRadius: 20 * u))
            .overlay(RoundedRectangle(cornerRadius: 20 * u).strokeBorder(Look.ink, style: StrokeStyle(lineWidth: 5 * u, dash: [12 * u, 8 * u])))
    }
}

/// A crew's emblem, with round corners. On its own it is edged in ink.
private struct Emblem: View {
    let emblem: ReelEmblem
    let size: CGFloat
    var edged = false
    /// How round, as a share of its side (`.ac-emblem`).
    static let round: CGFloat = 0.22

    var body: some View {
        ZStack {
            Color(hex: Paint.hex(emblem.bg))
            if let art = emblem.art { ItemView(art: art) } else { Pixels(emblem.shape, size: size * 0.62).foregroundStyle(Color(hex: Paint.hex(emblem.fg))) }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * Self.round))
        .overlay { if edged { RoundedRectangle(cornerRadius: size * Self.round).strokeBorder(Look.ink, lineWidth: 4) } }
    }
}

/// Yesterday's score: the number is the art, on the tray of its five tiles.
private struct ScoreTray: View {
    let score: ReelScore
    let paint: ReelPaint
    let size: CGSize

    var body: some View {
        VStack(spacing: 16) {
            let type = min(size.width * 0.34, size.height * 0.4)
            Text(score.total)
                .font(.custom("DelaGothicOne-Regular", fixedSize: type))
                .kerning(-0.05 * type)
                .foregroundStyle(Look.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                // The face is taller than its line here, and a text held to less than its height is set smaller.
                .fixedSize(horizontal: false, vertical: true)
                .frame(height: type * 0.9)
            // Five square tiles and what is between them fill the tray.
            let side = max(0, (min(320, size.width - 32) - 48) / CGFloat(max(1, score.tiles.count)))
            HStack(spacing: 8) {
                ForEach(Array(score.tiles.enumerated()), id: \.offset) { _, tile in
                    Text(tile.points)
                        .font(.custom("DelaGothicOne-Regular", fixedSize: 18))
                        .minimumScaleFactor(0.6)
                        .lineLimit(1)
                        .foregroundStyle(tile.tier == "none" ? Look.dim : Look.ink)
                        .frame(width: side, height: side)
                        .background(Self.color(tile.tier), in: RoundedRectangle(cornerRadius: 12))
                }
            }
            .padding(8)
            .background(Look.ink, in: RoundedRectangle(cornerRadius: 20))
            .background(RoundedRectangle(cornerRadius: 20).fill(paint.edge).offset(x: 8, y: 8))
        }
        .padding(16)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(score.total) points. \(score.tiles.map(\.points).joined(separator: ", "))")
    }

    private static func color(_ tier: String) -> Color {
        switch tier {
        case "top": Color(hex: 0x7CF29A)
        case "mid": Color(hex: 0x3DDC84)
        case "low": Color(hex: 0x1F9D57)
        default: Look.deck2
        }
    }
}

// MARK: A finished week, played back

/// GET /api/v1/feed/timelapse/:term
private struct Reeled: Decodable {
    let width, height: Int
    let palette, frames: [String]

    /// A byte a cell: its place in the palette. Anything else is an empty cell.
    func pictures() -> [CGImage] {
        guard width > 0, height > 0, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return [] }
        let colors = palette.map { $0.count == 7 ? Paint.hex($0) : Self.empty }
        return frames.compactMap { frame in
            guard let cells = Data(base64Encoded: frame) else { return nil }
            var bytes = [UInt8](repeating: 255, count: width * height * 4)
            for at in 0 ..< width * height {
                let mark = at < cells.count ? Int(cells[at]) : -1
                let color = colors.indices.contains(mark) ? colors[mark] : Self.empty
                (bytes[at * 4], bytes[at * 4 + 1], bytes[at * 4 + 2]) = (UInt8(color >> 16 & 0xFF), UInt8(color >> 8 & 0xFF), UInt8(color & 0xFF))
            }
            guard let data = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
            return CGImage(
                width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
            )
        }
    }

    private static let empty: UInt32 = 0x1E2456
}

private struct Film: View {
    let term: String
    let live: Bool
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var frames: [CGImage] = []
    @State private var at = 0

    /// The finished board is held this many beats before the film starts over.
    private static let hold = 6
    private struct Roll: Equatable { let on: Bool; let count: Int }

    var body: some View {
        ZStack {
            Look.deck2
            if frames.indices.contains(at) {
                Image(decorative: frames[at], scale: 1).interpolation(.none).resizable().aspectRatio(contentMode: .fit)
            }
        }
        .task(id: term) {
            guard frames.isEmpty, let film: Reeled = try? await API.shared.get("/api/v1/feed/timelapse/\(term.escaped)") else { return }
            let made = await Task.detached(priority: .userInitiated) { film.pictures() }.value
            // First how the week ended.
            (frames, at) = (made, max(0, made.count - 1))
        }
        .task(id: Roll(on: live && !still, count: frames.count)) {
            guard live, !still, frames.count > 1 else { return at = max(0, frames.count - 1) }
            var beat = 0
            while !Task.isCancelled {
                at = min(beat % (frames.count + Self.hold), frames.count - 1)
                beat += 1
                try? await Task.sleep(for: .milliseconds(280))
            }
        }
    }
}

// MARK: A hall on a Blackout night

/// The dark hall, and over it the windows that are lit. Its pictures are the site's; without them the night says enough.
private struct HallNight: View {
    let hall: ReelHall
    @State private var picture: CGImage?

    private static let halls: [String: HallDrawn] = {
        guard let file = Bundle.main.url(forResource: "Blackout", withExtension: "json"), let data = try? Data(contentsOf: file) else { return [:] }
        return (try? JSONDecoder().decode([String: HallDrawn].self, from: data)) ?? [:]
    }()

    var body: some View {
        GeometryReader { room in
            ZStack(alignment: .topLeading) {
                LinearGradient(stops: [.init(color: Color(hex: 0x05060F), location: 0), .init(color: Color(hex: 0x0D1128), location: 0.62), .init(color: Color(hex: 0x141A38), location: 1)], startPoint: .top, endPoint: .bottom)
                if let picture, let drawn = Self.halls[hall.art] {
                    let frame = drawn.frame(on: room.size)
                    Image(decorative: picture, scale: 1).interpolation(.none).resizable().frame(width: frame.width, height: frame.height).offset(x: frame.minX, y: frame.minY)
                }
            }
            .frame(width: room.size.width, height: room.size.height, alignment: .topLeading)
            .clipped()
        }
        .task(id: hall) {
            guard let drawn = Self.halls[hall.art],
                  let dark: Data = try? await API.shared.get("/blackout/\(hall.art).png"), let sheet: Data = try? await API.shared.get("/blackout/\(hall.art)-lit.png")
            else { return }
            let hall = hall
            let made = await Task.detached(priority: .userInitiated) { Self.lit(drawn, hall, dark: dark, sheet: sheet) }.value
            withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .easeOut(duration: 0.4)) { picture = made }
        }
    }

    /// The hall with its lit windows laid on, cell for cell.
    nonisolated private static func lit(_ drawn: HallDrawn, _ hall: ReelHall, dark: Data, sheet: Data) -> CGImage? {
        guard let dark = UIImage(data: dark)?.cgImage, let sheet = UIImage(data: sheet)?.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB),
              let board = CGContext(data: nil, width: dark.width, height: dark.height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        board.interpolationQuality = .none
        board.draw(dark, in: CGRect(x: 0, y: 0, width: dark.width, height: dark.height))
        for pane in drawn.lit(hall) where pane.count == 6 {
            // A picture's rows are counted from its top, a context's from its foot.
            guard let window = sheet.cropping(to: CGRect(x: pane[4], y: pane[5], width: pane[2], height: pane[3])) else { continue }
            board.draw(window, in: CGRect(x: pane[0], y: dark.height - pane[1] - pane[3], width: pane[2], height: pane[3]))
        }
        return board.makeImage()
    }
}

// MARK: Call it

/// Two answers as two blocks on the counter, each the key that calls it.
private struct CallBlocks: View {
    let call: ReelCard.Call
    let picked: String?
    let paint: ReelPaint
    let size: CGSize
    let pick: (ReelCard.Call.Side) -> Void
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        HStack(alignment: .bottom, spacing: 16) {
            ForEach(Array(call.sides.enumerated()), id: \.element.id) { at, side in
                Button { pick(side) } label: { block(side) }
                    .buttonStyle(Rise(on: picked == nil))
                    .frame(height: height(side, at))
                    .disabled(picked != nil)
                    .accessibilityLabel(picked == nil ? side.answer : "\(side.answer): \(side.count.said) \(side.count == 1 ? "player" : "players")")
            }
        }
        .animation(still ? nil : .spring(duration: 0.52, bounce: 0.3), value: picked)
        .padding(.horizontal, 16)
        .frame(maxHeight: .infinity, alignment: .bottom)
    }

    private func height(_ side: ReelCard.Call.Side, _ at: Int) -> CGFloat {
        guard picked != nil else { return size.height * (at == 0 ? 0.46 : 0.4) }
        return size.height * (0.2 + 0.44 * CGFloat(side.count) / CGFloat(max(1, call.top)))
    }

    private func block(_ side: ReelCard.Call.Side) -> some View {
        let lost = picked != nil && side.count < call.top
        let shape = UnevenRoundedRectangle(topLeadingRadius: 20, topTrailingRadius: 20)
        return VStack(alignment: .leading, spacing: 8) {
            if picked != nil {
                let type = min(size.width * 0.16, size.height * 0.14)
                Running(to: side.count, still: still)
                    .font(.custom("DelaGothicOne-Regular", fixedSize: type))
                    .kerning(-0.04 * type)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            Text(side.answer).font(Look.display(18)).multilineTextAlignment(.leading).minimumScaleFactor(0.6)
            if picked == side.id {
                Text("YOU")
                    .font(Look.text(.footnote, .heavy))
                    .foregroundStyle(Look.ink)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(lost ? Look.bad : Look.good, in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .foregroundStyle(lost ? Look.paper : Look.ink)
        .padding(.horizontal, 12)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(lost ? Look.ink : Look.paper, in: shape)
        // Its foot is behind the counter, so the line has no foot either.
        .overlay(shape.strokeBorder(Look.ink, lineWidth: 4).padding(.bottom, -4))
        .background(shape.fill(paint.edge).offset(x: 8))
        .contentShape(shape)
    }

    private struct Rise: ButtonStyle {
        let on: Bool
        func makeBody(configuration: Configuration) -> some View { configuration.label.offset(y: configuration.isPressed && on ? 4 : 0) }
    }
}

/// A number that runs up to its value once it is shown.
private struct Running: View {
    let to: Int
    let still: Bool
    @State private var part = 0.0

    var body: some View {
        Count(part: still ? 1 : part, to: to)
            .onAppear { withAnimation(.easeOut(duration: 0.5)) { part = 1 } }
    }

    private struct Count: View, Animatable {
        var part: Double
        let to: Int
        var animatableData: Double {
            get { part }
            set { part = newValue }
        }
        var body: some View { Text(Int((Double(to) * part).rounded()).said).monospacedDigit() }
    }
}

// MARK: What the campus said

/// A bar for each answer, as long as its share of the most given one, with the key that upvotes it.
private struct SaidBars: View {
    let split: [SaidRow]
    let mine: String?
    let busy: Bool
    let paint: ReelPaint
    let size: CGSize
    let vote: (SaidRow) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(split.enumerated()), id: \.element.id) { at, row in
                HStack(spacing: 12) {
                    bar(row, first: at == 0)
                    Text(row.count.said).font(Look.display(24)).foregroundStyle(Look.ink).lineLimit(1).minimumScaleFactor(0.6)
                    Spacer(minLength: 0)
                    Button { vote(row) } label: {
                        HStack(spacing: 4) {
                            Up().frame(width: 16, height: 16)
                            Text(row.votes.said).font(Look.display(18)).lineLimit(1)
                        }
                    }
                    .buttonStyle(UpKey(taken: mine == row.id, edge: paint.edge))
                    .disabled(busy || mine != nil)
                    .opacity(mine != nil && mine != row.id ? 0.55 : 1)
                    .accessibilityLabel(label(row))
                }
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .padding(.horizontal, 16)
        .padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    }

    private func bar(_ row: SaidRow, first: Bool) -> some View {
        let share = CGFloat(row.count) / CGFloat(max(1, split.first?.count ?? 1))
        let shape = RoundedRectangle(cornerRadius: 12)
        return Text(row.answer)
            .font(Look.display(18))
            .minimumScaleFactor(0.6)
            .lineLimit(2)
            .foregroundStyle(first ? Look.ink : Look.paper)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(width: (size.width - 32) * (0.28 + 0.36 * share), alignment: .leading)
            .frame(minHeight: 56)
            .background(first ? Look.paper : Look.ink, in: shape)
            .overlay(shape.strokeBorder(Look.ink, lineWidth: 4))
            .background(shape.fill(paint.edge).offset(x: 6, y: 6))
    }

    /// What VoiceOver says on an answer's key (`upLabel` in feed-said.tsx).
    private func label(_ row: SaidRow) -> String {
        let votes = "\(row.votes.said) \(row.votes == 1 ? "upvote" : "upvotes")"
        if mine == row.id { return "You upvoted \(row.answer). \(votes)" }
        return mine == nil ? "Upvote \(row.answer). \(votes)" : "\(row.answer): \(votes)"
    }

    private struct Up: Shape {
        func path(in rect: CGRect) -> Path {
            let k = rect.width / 12
            let corners: [(CGFloat, CGFloat)] = [(6, 1), (11, 8), (8, 8), (8, 11), (4, 11), (4, 8), (1, 8)]
            var path = Path()
            path.addLines(corners.map { x, y in CGPoint(x: rect.minX + x * k, y: rect.minY + y * k) })
            path.closeSubpath()
            return path
        }
    }

    private struct UpKey: ButtonStyle {
        let taken: Bool
        let edge: Color
        func makeBody(configuration: Configuration) -> some View {
            let shape = RoundedRectangle(cornerRadius: 12)
            let down: CGFloat = configuration.isPressed ? 4 : 0
            configuration.label
                .foregroundStyle(taken ? Look.paper : Look.ink)
                .padding(.horizontal, 8)
                .frame(minWidth: 56, minHeight: 48)
                .background(taken ? Look.ink : Look.paper, in: shape)
                .overlay(shape.strokeBorder(Look.ink, lineWidth: 4))
                .offset(x: down, y: down)
                .background(shape.fill(edge).offset(x: 4, y: 4))
        }
    }
}

// MARK: Hands

/// One throw, in the color of what it lies on.
struct ThrowArt: View {
    let move: Throw
    let color: UInt32
    var body: some View {
        Drawing("throw.\(move.rawValue)", fill: Fill(colors: ["$ink": color])).frame(width: 32, height: 32)
    }
}

/// A throw's place in a hand: a square, smaller when a long hand meets a narrow phone.
struct ThrowPlace<Inside: View>: View {
    @ViewBuilder let inside: Inside
    var body: some View { Color.clear.aspectRatio(1, contentMode: .fit).frame(maxWidth: 56).overlay { inside } }
}

/// The other player's hand, laid on the scene in front of them.
private struct TheirHand: View {
    let theirs, mine: [Throw]

    var body: some View {
        HStack(spacing: 8) {
            ForEach(Array(theirs.enumerated()), id: \.offset) { at, move in
                let took = mine.indices.contains(at) && move.beats(mine[at])
                let shape = RoundedRectangle(cornerRadius: 12)
                ThrowPlace {
                    ThrowArt(move: move, color: took ? 0xF7F4EA : Fill.ink)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(took ? Look.ink : Look.paper, in: shape)
                        .overlay(shape.strokeBorder(Look.ink, lineWidth: 4))
                        .background(shape.fill(Look.ink).offset(x: 4, y: 4))
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Against \(theirs.map(\.name).joined(separator: ", "))")
    }
}

// MARK: A shop's card

/// What marks a sponsored card as not a card of the game: the dashed frame and the sticker, and the deal as
/// a ticket on the counter: once taken it turns to paper and stands straight.
private struct ShopMarks: View {
    let sponsor: ReelCard.Sponsor
    let taken: Bool
    let size: CGSize

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 24)
                .strokeBorder(Look.ink, style: StrokeStyle(lineWidth: 4, dash: [12, 8]))
                .padding(8)
                .opacity(0.4)
                .accessibilityHidden(true)
            if let coupon = sponsor.coupon {
                ticket(coupon)
                    .padding(.trailing, 16)
                    .padding(.bottom, 60 * max(size.width / 400, size.height / 440))
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            }
        }
        .allowsHitTesting(false)
    }

    private func ticket(_ coupon: ReelCard.Sponsor.Coupon) -> some View {
        let shape = RoundedRectangle(cornerRadius: 12)
        return Text(coupon.offer).font(.system(size: 14, weight: .bold, design: .rounded)).multilineTextAlignment(.center).frame(width: min(176, size.width * 0.48) - 32)
        .foregroundStyle(Look.ink)
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(minHeight: 72)
        .background(taken ? Look.paper : Color(hex: 0xFFD84D), in: shape)
        .overlay {
            // A notch cut from each side.
            HStack {
                Circle().fill(Look.ink).frame(width: 16).offset(x: -8)
                Spacer(minLength: 0)
                Circle().fill(Look.ink).frame(width: 16).offset(x: 8)
            }
            .clipShape(shape)
        }
        .overlay(shape.strokeBorder(Look.ink, lineWidth: 4))
        .background(shape.fill(Look.ink).offset(x: 4, y: 4))
        .rotationEffect(.degrees(taken ? 0 : -4))
    }
}

/// A shop's logo on the sign its drawing hangs out: a file of ours, so no third party sees who looked.
private struct ShopLogo: View {
    let path: String
    let u: CGFloat
    let size: CGSize
    @State private var picture: UIImage?

    var body: some View {
        ZStack {
            if let picture {
                Image(uiImage: picture)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(width: 48 * u, height: 48 * u)
                    .frame(width: 68 * u, height: 68 * u)
                    .background(Look.paper, in: Circle())
                    .overlay(Circle().stroke(Look.ink, lineWidth: 4 * u))
                    // The board is cut at its top when it is taller than the scene, never at its foot.
                    .position(x: size.width / 2, y: size.height - (440 - 122) * u)
            }
        }
        .frame(width: size.width, height: size.height)
        .task(id: path) {
            guard path.hasPrefix("/"), let file: Data = try? await API.shared.get(path) else { return }
            picture = UIImage(data: file)
        }
    }
}
