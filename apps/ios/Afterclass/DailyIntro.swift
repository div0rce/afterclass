// Today's game introduces itself the first time a player opens it (docs/DAILY.md, docs/FRONTEND.md §9b-3): three
// pictures read left to right, then the game. The scenes are the site's own drawings (Drawings.json), the words
// and the numbers are in Rules/HowRules.swift. `HowSheet` holds any game's cards; the other games are pages of
// the site and bring their own.
import SwiftUI

/// The cards over today's game: by themselves once, and again whenever its "?" is pressed.
struct DailyIntro: ViewModifier {
    @Binding var up: Bool
    @ObservedObject var game: DailyGame
    /// The reader's own character, who is in every scene.
    let look: String?
    /// The last key leads into the game. The clock only starts once the cards are off the screen.
    @State private var on = false

    func body(content: Content) -> some View {
        content
            .onChange(of: game.state?.status, initial: true) { if opens { up = true } }
            .fullScreenCover(isPresented: $up) {
                guard on else { return }
                on = false
                Task { await game.start() }
            } content: {
                if let day = game.state {
                    HowSheet(title: "How Daily works", cards: HowCard.daily(day), last: "Play", look: look) { play in
                        How.daily.saw()
                        on = play
                        up = false
                    }
                } else {
                    // Nothing to say it with: straight back to the game.
                    Look.ink.ignoresSafeArea().onAppear { up = false }
                }
            }
    }

    private var opens: Bool {
        #if DEBUG
        // A photograph of the game is of the game, unless it is asked for the cards.
        if Rehearsal.open != nil { return Rehearsal.part?.hasPrefix("how") == true }
        #endif
        return How.opens(game.state, seen: How.daily.seen())
    }
}

/// The "?" beside what it explains.
struct HowKey: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text("?")
                .font(.custom("DelaGothicOne-Regular", fixedSize: 15))
                .frame(width: 28, height: 28)
                .overlay(Circle().strokeBorder(lineWidth: 2.5))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(Look.dim)
        .accessibilityLabel(title)
    }
}

/// A game's cards in a row, over the whole screen: a swipe or the key turns to the next, and any of them can be left.
struct HowSheet: View {
    let title: String
    let cards: [HowCard]
    let last: String
    let look: String?
    /// True when the last key was pressed, false for the cross.
    let leave: (Bool) -> Void

    @State private var at: String?
    /// The cards that have been arrived at: their scenes stay as they came to rest.
    @State private var met: Set<String> = []
    @Environment(\.accessibilityReduceMotion) private var still

    private var here: Int { cards.firstIndex { $0.id == at } ?? 0 }

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                ForEach(Array(cards.enumerated()), id: \.element.id) { place, card in
                    page(place, card)
                        .padding(.horizontal, 12)
                        .containerRelativeFrame([.horizontal, .vertical])
                        .accessibilityHidden(place != here)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $at)
        .scrollIndicators(.hidden)
        .frame(maxWidth: 432)
        .overlay(alignment: .topTrailing) {
            Cross(label: "Close") { leave(false) }.padding(.top, 8).padding(.trailing, 20)
        }
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
        .background { Look.ink.ignoresSafeArea() }
        .preferredColorScheme(.dark)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
        .accessibilityAction(.escape) { leave(false) }
        .onAppear {
            at = cards.first?.id
            #if DEBUG
            if let place = Rehearsal.part?.split(separator: ".").last.flatMap({ Int($0) }), cards.indices.contains(place - 1) { at = cards[place - 1].id }
            #endif
        }
        .onChange(of: at) { _, now in
            if let now { met.insert(now) }
        }
    }

    private func turn(_ by: Int) {
        guard cards.indices.contains(here + by) else { return }
        withAnimation(still ? nil : .snappy(duration: 0.35)) { at = cards[here + by].id }
    }

    private func page(_ place: Int, _ card: HowCard) -> some View {
        let room = ReelPaint(room: card.room, ink: Fill.ink)
        return VStack(spacing: 0) {
            ZStack {
                room.field
                // Six letters stop short of the cross.
                PosterWord(word: card.word, share: 0.37, color: room.far)
                Drawing(card.art, playing: met.contains(card.id), live: at == card.id, fill: fill(card))
            }
            .clipped()
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 8) {
                Pips(here: place, of: cards.count, color: Color(hex: card.lamp))
                Text(card.line)
                    .font(Look.display(24))
                    .foregroundStyle(Look.paper)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(card.sub)
                    .font(.system(.footnote, design: .rounded).weight(.bold))
                    .foregroundStyle(Look.dim)
                    .fixedSize(horizontal: false, vertical: true)
                keys(place, card)
            }
            .multilineTextAlignment(.leading)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.horizontal, 20)
            .padding(.top, 20)
            .padding(.bottom, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Look.ink)
        }
        .clipShape(RoundedRectangle(cornerRadius: 24))
    }

    private func keys(_ place: Int, _ card: HowCard) -> some View {
        HStack(spacing: 12) {
            if place > 0 {
                Button { turn(-1) } label: { Pixels("undo", size: 22) }
                    .buttonStyle(Round())
                    .accessibilityLabel("Back")
            }
            Button(place == cards.count - 1 ? last : "Next") {
                Native.feel("tap")
                if place == cards.count - 1 { leave(true) } else { turn(1) }
            }
            .buttonStyle(ReelKey(paint: ReelPaint(room: card.lamp, ink: Fill.ink)))
        }
    }

    private func fill(_ card: HowCard) -> Fill {
        var fill = Fill()
        fill.colors["room"] = card.room
        fill.words = card.says
        fill.cast = [look ?? ""]
        // "me", or the look of one of the friends from first run.
        fill.player = { [look] who, over in
            let face = who == "me" ? look : who
            let worn = over.reduce(into: [Field: Int]()) { all, pick in
                if let field = Field.allCases.first(where: { "\($0)" == pick.key }) { all[field] = pick.value }
            }
            return Cast.image(Cast.person(face, worn), .big, over["play"] == 1 ? .play : .stand, key: Cast.key(face, worn)).cgImage
        }
        return fill
    }

    /// How far along: the one you are on blinks.
    private struct Pips: View {
        let here, of: Int
        let color: Color
        @Environment(\.accessibilityReduceMotion) private var still

        var body: some View {
            TimelineView(.periodic(from: .now, by: 0.55)) { time in
                let low = !still && Int(time.date.timeIntervalSinceReferenceDate / 0.55) % 2 == 1
                HStack(spacing: 4) {
                    ForEach(0 ..< of, id: \.self) { place in
                        Rectangle()
                            .fill(place <= here ? color : Look.paper.opacity(0.16))
                            .opacity(place == here && low ? 0.45 : 1)
                            .frame(width: 26, height: 10)
                    }
                }
            }
            .accessibilityHidden(true)
        }
    }

    /// One card back, beside the way on.
    private struct Round: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .foregroundStyle(Look.paper)
                .frame(width: 56, height: 56)
                .background(Look.deck2, in: Circle())
                .offset(y: configuration.isPressed ? 8 : 0)
                .background(Circle().fill(Color(hex: 0x0F1330)).offset(y: 8))
                .contentShape(Circle())
                .padding(.top, 12)
                .padding(.bottom, 8)
        }
    }
}
