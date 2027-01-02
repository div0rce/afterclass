// One card of the feed: a whole screen (docs/IOS.md §1k). The top is the scene, lit in the color of the game
// the card is about. The bottom is the ink counter it stands on: one line, and the one thing to press. The
// players a card names sit down its right edge, each a way to their profile.
import SwiftUI

struct ReelCardView: View {
    let stop: String
    let card: ReelCard
    /// The sticker that says the catch-up is behind the reader.
    var tag: String?
    /// A key that is the app's own and not a place: "Try again".
    var again: (() -> Void)?
    let me: Card?
    let report: (Card) -> Void
    @ObservedObject var desk: FeedDesk
    let deals: Deals
    @EnvironmentObject private var router: Router
    @Environment(\.openURL) private var openURL
    @Environment(\.accessibilityReduceMotion) private var still

    /// The counter under a round keeps its height from rest to result, so the game above it never changes size.
    static let roundTall: CGFloat = 124
    private static let rest: [CGFloat] = [0]
    private static let shake: [CGFloat] = [0, -8, 8, -4, 0]
    private var play: ReelPlay { desk.play(stop) }
    private var live: Bool { desk.at == stop && desk.up }

    var body: some View {
        let play = play
        let face = card.shown(play)
        let paint = ReelPaint(face)
        VStack(spacing: 0) {
            ReelStage(card: card, face: face, play: play, paint: paint, me: me?.look, live: live) { side in
                desk.call(side, stop, card)
            } vote: { row in
                Task { await desk.vote(row, stop, card) }
            }
            .phaseAnimator(still ? Self.rest : Self.shake, trigger: missed(play)) { scene, x in scene.offset(x: x) } animation: { _ in .linear(duration: 0.07) }
            .overlay { if card.round != nil { RoundPicture(stop: stop, drawn: play.round?.drawn == true, hall: desk.hall) } }
            // A cover has its name across its top, so on a game's card the keys and the sticker go to its foot.
            .overlay(alignment: card.kind == "game" ? .bottomTrailing : .topTrailing) { if play.round?.playing != true { corner(face, paint).padding(16) } }
            .overlay(alignment: card.kind == "game" ? .bottomLeading : .topLeading) {
                if let tag, desk.run.count == 0, play.round?.playing != true { Pinned(text: tag, turn: -4).padding(16) }
            }
            .frame(minHeight: 160)
            counter(face, paint, play)
        }
        .background(Look.ink)
        .clipShape(RoundedRectangle(cornerRadius: 24))
        .contentShape(Rectangle())
        .simultaneousGesture(TapGesture().onEnded { desk.touched() })
        .accessibilityElement(children: .contain)
    }

    /// A call that missed shakes the scene once.
    private func missed(_ play: ReelPlay) -> Bool { card.call?.sides.first { $0.id == play.picked }.map { $0.outcome != "right" } ?? false }

    // MARK: The corner

    @ViewBuilder
    private func corner(_ face: ReelFace, _ paint: ReelPaint) -> some View {
        if card.sponsor != nil {
            Pinned(text: "Sponsored", size: 16)
        } else {
            VStack(alignment: .trailing, spacing: 12) {
                if let tag = face.tag { Pinned(text: tag.text, flame: tag.flame == true) }
                Rail(people: face.people, me: me?.handle, mix: card.mix == true, edge: paint.edge, desk: desk) { router.open("/u/\($0.handle.escaped)") } report: { report($0) } less: {
                    desk.less(stop, card)
                }
            }
        }
    }

    // MARK: The counter

    private func counter(_ face: ReelFace, _ paint: ReelPaint, _ play: ReelPlay) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let sponsor = card.sponsor {
                (Text("Sponsored · Presented by ") + Text(sponsor.name).foregroundStyle(Look.paper)).modifier(Small())
            }
            if card.asks > 0 { HandRow(asks: card.asks, play: play, paint: paint) { desk.takeBack($0, stop) } }
            if play.round?.playing == true {
                HStack(alignment: .top, spacing: 16) {
                    line(face).frame(maxWidth: .infinity, alignment: .leading)
                    RoundSkip { desk.next() }
                }
            } else { line(face) }
            // A match says how many hands are left under its key; every other card says its small line first.
            if card.match == nil || play.over { small(face.sub) }
            if card.sponsor != nil { small(play.note) }
            act(face, paint, play)
            if card.match != nil, !play.over { small(face.sub) }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .padding(.horizontal, 20)
        .padding(.top, face.you == true ? 28 : 20)
        .padding(.bottom, 24)
        .frame(maxWidth: .infinity, minHeight: card.round == nil ? nil : Self.roundTall, alignment: .topLeading)
        .background(Look.ink)
        .overlay(alignment: .top) {
            if face.you == true { paint.field.frame(height: 8) }
            if desk.going == stop { Filling(color: paint.field) }
        }
    }

    @ViewBuilder
    private func small(_ text: String?) -> some View {
        if let text, !text.isEmpty { Text(text).modifier(Small()) }
    }

    @ViewBuilder
    private func line(_ face: ReelFace) -> some View {
        let words = Balanced { Text(face.line).font(Look.display(24)).foregroundStyle(Look.paper).multilineTextAlignment(.leading).modifier(Tight()) }
        if let to = face.to {
            Button { go(to) } label: { words }.buttonStyle(.plain).accessibilityAddTraits(.isHeader)
        } else {
            words.accessibilityAddTraits(.isHeader)
        }
    }

    /// The one thing to press, as the card stands.
    @ViewBuilder
    private func act(_ face: ReelFace, _ paint: ReelPaint, _ play: ReelPlay) -> some View {
        if let again {
            key("Try again", paint, action: again)
        } else if card.round != nil {
            RoundLost(stop: stop, hall: desk.hall) { key("Try again", paint) { desk.hall.again() } }
        } else if play.over, card.mix == true {
            if desk.going != stop { key("Next", paint) { desk.next() } }
        } else if card.asks > 0 {
            if play.hand.count < card.asks {
                Picks(edge: paint.edge) { desk.put($0, stop, card) }.disabled(play.busy)
            } else {
                key(card.moment?.key ?? "Throw", paint) { Task { await desk.throwHand(stop, card) } }.disabled(play.busy)
            }
        } else if let moment = card.moment {
            if moment.href != nil { key(moment.key, paint) { Task { await desk.leave(stop, card) { router.open($0) } } }.disabled(play.busy) }
        } else if let sponsor = card.sponsor {
            if let coupon = sponsor.coupon, play.deal == nil {
                key("Get this deal", paint) { Task { await desk.claim(coupon, stop, deals) } }.disabled(play.busy)
            } else if let deal = play.deal, let words = deal.key {
                key(words, paint) { deals.show(deal) }
            } else {
                // Through our own counter, which leaves for the shop's site: that is Safari's.
                key("Visit", paint) { if let url = URL(string: "https://\(router.site.root)\(sponsor.href)") { openURL(url) } }
                    .accessibilityLabel("Visit \(sponsor.name). Opens their site")
            }
        } else if let way = face.key {
            key(way.label, paint) { go(way.href) }.accessibilityLabel(way.said ?? way.label)
        }
    }

    private func key(_ label: String, _ paint: ReelPaint, action: @escaping () -> Void) -> some View {
        Button(label, action: action).buttonStyle(ReelKey(paint: paint))
    }

    private func go(_ href: String) {
        desk.done(stop, card)
        router.open(href)
    }
}

/// A text on as few lines as it needs, and those about as long as each other, so no word is left alone on the last.
private struct Balanced: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let text = subviews.first else { return .zero }
        guard let room = proposal.width, room.isFinite, room >= 1 else { return text.sizeThatFits(.unspecified) }
        let tall = text.sizeThatFits(ProposedViewSize(width: room, height: nil)).height
        let width = Poster.narrowest(Int(room)) { width in
            let size = text.sizeThatFits(ProposedViewSize(width: CGFloat(width), height: nil))
            return size.height <= tall + 0.5 && size.width <= CGFloat(width) + 0.5
        }
        return CGSize(width: CGFloat(width), height: tall)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: nil))
    }
}

/// The lines of a headline as close as the site sets them. Before iOS 26 they keep the face's own, wider.
private struct Tight: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) { content.lineHeight(.multiple(factor: 1.1)) } else { content }
    }
}

/// The small line.
private struct Small: ViewModifier {
    func body(content: Content) -> some View {
        content.font(.system(.footnote, design: .rounded).weight(.bold)).foregroundStyle(Look.dim).fixedSize(horizontal: false, vertical: true)
    }
}

/// The line that fills while the reel waits to move on.
private struct Filling: View {
    let color: Color
    @State private var full = false
    var body: some View {
        color
            .frame(height: 4)
            .scaleEffect(x: full ? 1 : 0, anchor: .leading)
            .onAppear { withAnimation(.linear(duration: Double(Poster.advance) / 1000)) { full = true } }
            .accessibilityHidden(true)
    }
}

/// The card's key: as wide as the counter, on a hard shadow it goes down onto.
struct ReelKey: ButtonStyle {
    let paint: ReelPaint
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: 16)
        configuration.label
            .font(Look.display(18))
            .textCase(.uppercase)
            .multilineTextAlignment(.center)
            .foregroundStyle(paint.words)
            .padding(.horizontal, 24)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(paint.field, in: shape)
            .offset(y: configuration.isPressed ? 8 : 0)
            .background(shape.fill(paint.edge).offset(y: 8))
            .opacity(enabled ? 1 : 0.55)
            .contentShape(shape)
            .padding(.top, 12)
            .padding(.bottom, 8)
    }
}

/// A sticker pinned to the scene.
struct Pinned: View {
    let text: String
    var flame = false
    var size: CGFloat = 18
    var turn: Double = 4

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 12)
        HStack(spacing: 8) {
            if flame { Pixels("flame", size: 18) }
            Text(text).font(.custom("DelaGothicOne-Regular", fixedSize: size)).textCase(.uppercase).lineLimit(1)
        }
        .foregroundStyle(Look.ink)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Look.paper, in: shape)
        .overlay(shape.strokeBorder(Look.ink, lineWidth: 4))
        .background(shape.fill(Look.ink).offset(x: 4, y: 4))
        .rotationEffect(.degrees(turn))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Throwing

/// The reader's hand: a place for each throw. One picked too fast is taken back with a tap.
private struct HandRow: View {
    let asks: Int
    let play: ReelPlay
    let paint: ReelPaint
    let takeBack: (Int) -> Void

    var body: some View {
        let theirs = play.theirs
        // A match stops when it is decided, so throws it never reached are not shown.
        let thrown = play.mine
        HStack(spacing: 8) {
            ForEach(0 ..< (play.over && !play.gone ? thrown.count : asks), id: \.self) { at in
                ThrowPlace {
                    if thrown.indices.contains(at) {
                        let took = theirs.indices.contains(at) && thrown[at].beats(theirs[at])
                        Button { takeBack(at) } label: {
                            ThrowArt(move: thrown[at], color: took ? paint.ink : 0xF7F4EA)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .background(took ? paint.field : Look.deck2, in: RoundedRectangle(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                        .allowsHitTesting(!play.over && !play.busy)
                        .accessibilityLabel(play.over ? thrown[at].name : "Take back throw \(at + 1), \(thrown[at].name)")
                    } else {
                        RoundedRectangle(cornerRadius: 12)
                            .strokeBorder(Look.line, style: StrokeStyle(lineWidth: 4, dash: [8, 6]))
                            .accessibilityHidden(true)
                    }
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct Picks: View {
    let edge: Color
    let pick: (Throw) -> Void

    var body: some View {
        HStack(spacing: 12) {
            ForEach(Throw.allCases, id: \.self) { move in
                Button { pick(move) } label: { ThrowArt(move: move, color: Fill.ink) }
                    .buttonStyle(Tile(edge: edge))
                    .accessibilityLabel(move.name)
            }
        }
        .padding(.top, 12)
        .padding(.bottom, 8)
    }

    private struct Tile: ButtonStyle {
        let edge: Color
        func makeBody(configuration: Configuration) -> some View {
            let shape = RoundedRectangle(cornerRadius: 16)
            configuration.label
                .frame(maxWidth: .infinity, minHeight: 64)
                .background(Look.paper, in: shape)
                .offset(y: configuration.isPressed ? 8 : 0)
                .background(shape.fill(edge).offset(y: 8))
                .contentShape(shape)
        }
    }
}

// MARK: The rail

/// The players on the card, the flag that reports one, and on a card of the mix the reader's say in what comes next.
private struct Rail: View {
    let people: [Card]
    let me: String?
    let mix: Bool
    let edge: Color
    @ObservedObject var desk: FeedDesk
    let visit: (Card) -> Void
    let report: (Card) -> Void
    let less: () -> Void
    /// With more than one player on the card the flag asks which: their faces become the choice.
    @State private var picking = false
    @State private var open = false

    private static let red = Color(hex: 0xFF5C5C)
    private var others: [Card] { people.filter { $0.handle != me } }

    var body: some View {
        VStack(spacing: 12) {
            ForEach(people, id: \.handle) { player in
                Button {
                    if picking {
                        picking = false
                        report(player)
                    } else { visit(player) }
                } label: { Face(look: player.look, size: 44) }
                    .buttonStyle(Knob(edge: edge, line: picking ? Self.red : Look.ink))
                    .disabled(picking && player.handle == me)
                    .accessibilityLabel(picking ? "Report @\(player.handle)" : "@\(player.handle)")
            }
            if let only = others.first {
                Button { if others.count == 1 { report(only) } else { picking.toggle() } } label: {
                    Pixels(picking ? "cross" : "flag", size: 20)
                }
                .buttonStyle(Knob(edge: edge, face: Look.paper, ink: Look.ink, line: picking ? Self.red : Look.ink))
                .accessibilityLabel(others.count == 1 ? "Report @\(only.handle)" : picking ? "Cancel the report" : "Report a player on this card")
            }
            if mix {
                Button(action: less) { Pixels("cross", size: 20) }
                    .buttonStyle(Knob(edge: edge))
                    .accessibilityLabel("Show less like this")
                Button { open.toggle() } label: { Pixels(open ? "cross" : "gear", size: 20) }
                    .buttonStyle(Knob(edge: edge))
                    .accessibilityLabel("Sound and auto-advance")
                    .overlay(alignment: .bottomTrailing) {
                        if open { switches.offset(x: -64) }
                    }
            }
        }
    }

    private var switches: some View {
        let shape = RoundedRectangle(cornerRadius: 16)
        return VStack(spacing: 4) {
            Toggle("Sound", isOn: $desk.sound).frame(minHeight: 44)
            Toggle("Next card by itself", isOn: $desk.auto).frame(minHeight: 44)
        }
        .font(.system(size: 14, weight: .bold, design: .rounded))
        .tint(Look.good)
        .foregroundStyle(Look.paper)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .frame(width: 232)
        .background(Look.ink, in: shape)
        .overlay(shape.strokeBorder(Look.paper, lineWidth: 4))
        .background(shape.fill(edge).offset(x: 4, y: 4))
    }

    private struct Knob: ButtonStyle {
        let edge: Color
        var face = Look.ink
        var ink = Look.paper
        var line = Look.ink
        func makeBody(configuration: Configuration) -> some View {
            let shape = RoundedRectangle(cornerRadius: 16)
            let down: CGFloat = configuration.isPressed ? 4 : 0
            configuration.label
                .foregroundStyle(ink)
                .frame(width: 52, height: 52)
                .background(face, in: shape)
                .overlay(shape.strokeBorder(line, lineWidth: 4))
                .offset(x: down, y: down)
                .background(shape.fill(edge).offset(x: 4, y: 4))
                .contentShape(shape)
        }
    }
}

// MARK: The run

/// The run, pinned over the reel: the number and a pip for each step to the next mark.
struct RunBadge: View {
    let run: ReelRun
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 12)
        HStack(spacing: 8) {
            Text(run.count.said).font(.custom("DelaGothicOne-Regular", fixedSize: 24))
            VStack(alignment: .leading, spacing: 4) {
                Text("IN A ROW").font(.system(size: 14, weight: .heavy, design: .rounded))
                HStack(spacing: 4) {
                    ForEach(run.last ..< run.next, id: \.self) { step in
                        RoundedRectangle(cornerRadius: 2).fill(Look.ink.opacity(step < run.count ? 1 : 0.24)).frame(width: 8, height: 8)
                    }
                }
            }
        }
        .foregroundStyle(Look.ink)
        .padding(.vertical, 8)
        .padding(.leading, 12)
        .padding(.trailing, 16)
        .background(run.marked ? Look.good : Look.paper, in: shape)
        .overlay(shape.strokeBorder(Look.ink, lineWidth: 4))
        .background(shape.fill(Look.ink).offset(x: 4, y: 4))
        .rotationEffect(.degrees(-3))
        .phaseAnimator(still ? [1.0] : [1.0, 1.4, 1.0], trigger: run.count) { badge, size in badge.scaleEffect(size) } animation: { size in
            size > 1 ? nil : .spring(duration: run.marked ? 0.48 : 0.24, bounce: 0.4)
        }
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Run of \(run.count). Next mark at \(run.next).")
    }
}
