// The game as the player holds it. It opens in the small tray under the chat and in the tall sheet,
// so every screen is laid out from the room it is given.
import SwiftUI

struct GameView: View {
    @ObservedObject var game: Game

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Ink.night.ignoresSafeArea())
            .preferredColorScheme(.dark)
    }

    @ViewBuilder private var content: some View {
        switch game.stage {
        case .opening:
            Choice(title: "Pick one", score: nil, pick: game.pick)
        case .answering(let duel):
            Choice(title: "Your throw", score: Score(duel, game.me), pick: game.pick)
        case .leading(let duel):
            Choice(title: "Round \(duel.round)", score: Score(duel, game.me), pick: game.pick)
        case .reveal(let duel):
            Clash(duel: duel, me: game.me, key: duel.isOver ? "Send it" : "Next round", act: game.goOn)
        case .over(let duel):
            Clash(duel: duel, me: game.me, key: "Rematch", act: game.start)
        case .ready(let duel):
            Held(duel: duel, me: game.me, line: "Now hit send")
        case .waiting(let duel):
            Held(duel: duel, me: game.me, line: "Their throw")
        case .watching:
            Aside(line: "Two are playing", key: "New game", act: game.start)
        case .stuck:
            Aside(line: "That didn\u{2019}t go in", key: "Try again", act: game.retry)
        case .unreadable:
            Aside(line: "This card is torn", key: "New game", act: game.start)
        }
    }
}

/// Rounds won, as pips: the player's in yellow, theirs in paper.
struct Score: View {
    let mine: Int
    let theirs: Int

    init(_ duel: Duel, _ me: Side) {
        mine = duel.wins(me)
        theirs = duel.wins(me.other)
    }

    var body: some View {
        HStack(spacing: 14) {
            pips(mine, Ink.ticket)
            pips(theirs, Ink.paper)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("You \(mine), them \(theirs)")
    }

    private func pips(_ won: Int, _ color: Color) -> some View {
        HStack(spacing: 5) {
            ForEach(0 ..< Duel.winsNeeded, id: \.self) { index in
                Rectangle()
                    .fill(index < won ? color : .clear)
                    .overlay(Rectangle().strokeBorder(color, lineWidth: 2.5))
                    .frame(width: 16, height: 16)
            }
        }
    }
}

/// The cover, and every band of it is a key.
struct Choice: View {
    let title: String
    let score: Score?
    let pick: (Throw) -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(title)
                    .font(.display(20))
                    .foregroundStyle(Ink.paper)
                    .lineLimit(1)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 12)
                score
            }
            .padding(.horizontal, 18)
            .frame(height: 48)
            // Columns in the tray; in the sheet the bands lie down and stack, as on the arcade's cover.
            GeometryReader { room in
                let bands = room.size.height > room.size.width ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 0))
                bands {
                    ForEach(Throw.allCases, id: \.self) { hand in
                        Button { pick(hand) } label: { Band(hand: hand).contentShape(Rectangle()) }
                            .buttonStyle(Press())
                            .accessibilityLabel(hand.name)
                    }
                }
            }
            .ignoresSafeArea(edges: .bottom)
        }
    }
}

/// A band dips when a finger is on it.
struct Press: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .overlay(Ink.ink.opacity(configuration.isPressed ? 0.28 : 0))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
            .sensoryFeedback(.impact, trigger: configuration.isPressed) { _, down in down }
    }
}

/// Both hands of a round, theirs against the player's, and how it went.
struct Clash: View {
    let duel: Duel
    let me: Side
    let key: String
    let act: () -> Void
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var landed = false
    /// A test draws the round as it ends up, not on its way there.
    static var settled = false

    /// The last round both players threw in.
    private var round: Int { duel.roundsPlayed }

    var word: String {
        if let winner = duel.winner { return winner == me ? "You won" : "You lost" }
        if duel.isOver { return "A draw" }
        guard let taker = duel.taker(ofRound: round) else { return "Tie" }
        return taker == me ? "Your round" : "Their round"
    }

    private var took: Bool? { duel.taker(ofRound: round).map { $0 == me } }

    var body: some View {
        let mine = duel.hand(of: me, inRound: round) ?? .rock
        let theirs = duel.hand(of: me.other, inRound: round) ?? .rock
        let up = landed || Clash.settled || still
        GeometryReader { all in
            // The tray is too short for a word between the hands, so there it stands over the score.
            let wide = all.size.width > all.size.height
            VStack(spacing: 0) {
                GeometryReader { room in
                    let half = wide ? CGSize(width: room.size.width / 2, height: room.size.height) : CGSize(width: room.size.width, height: room.size.height / 2)
                    let away: CGFloat = up ? 0 : 1
                    ZStack {
                        side(theirs, won: took == false, turn: wide ? -90 : 180, in: half)
                            .offset(x: wide ? half.width * away : 0, y: wide ? 0 : -half.height * away)
                            .position(x: wide ? half.width * 1.5 : half.width / 2, y: half.height / 2)
                        side(mine, won: took == true, turn: wide ? 90 : 0, in: half)
                            .offset(x: wide ? -half.width * away : 0, y: wide ? 0 : half.height * away)
                            .position(x: half.width / 2, y: wide ? half.height / 2 : half.height * 1.5)
                        if !wide {
                            Text(word)
                                .font(.display(min(44, room.size.width * 0.1)))
                                .foregroundStyle(Ink.paper)
                                .lineLimit(1)
                                .fixedSize()
                                .padding(.horizontal, 20)
                                .padding(.vertical, 6)
                                .background(Ink.ink)
                                .rotationEffect(.degrees(-4))
                                .scaleEffect(up ? 1 : 1.6)
                                .opacity(up ? 1 : 0)
                                .position(x: room.size.width / 2, y: room.size.height / 2)
                        }
                    }
                    .clipped()
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(word). You threw \(mine.name.lowercased()), they threw \(theirs.name.lowercased()).")
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 6) {
                        if wide {
                            Text(word)
                                .font(.display(19))
                                .foregroundStyle(Ink.paper)
                                .lineLimit(1)
                                .minimumScaleFactor(0.7)
                                .accessibilityHidden(true)
                        }
                        Score(duel, me)
                    }
                    Spacer(minLength: 0)
                    Slab(title: key, act: act).fixedSize()
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
            }
        }
        .onAppear {
            withAnimation(.spring(response: 0.32, dampingFraction: 0.62).delay(0.12)) { landed = true }
        }
        .sensoryFeedback(took == true ? .success : .impact(weight: .heavy), trigger: landed)
    }

    private func side(_ hand: Throw, won: Bool, turn: Double, in room: CGSize) -> some View {
        let across = turn.truncatingRemainder(dividingBy: 180) != 0
        let tall = min(across ? room.width * 0.74 : room.height * 0.74, (across ? room.height : room.width) * 1.05)
        return ZStack {
            won ? Ink.ticket : Ink.blue
            Hand(hand: hand, skin: Ink.paper)
                .frame(width: tall * 0.8, height: tall)
                .rotationEffect(.degrees(turn))
                .opacity(won || took == nil ? 1 : 0.7)
        }
        .frame(width: room.width, height: room.height)
        .clipped()
    }
}

/// The player's own hand, held until the other one answers. A finished game that is not sent yet keeps its result.
struct Held: View {
    let duel: Duel
    let me: Side
    let line: String

    var body: some View {
        let hand = duel.made.last ?? .rock
        VStack(spacing: 0) {
            Hand(hand: hand, skin: Ink.ticket)
                .frame(maxWidth: 360, maxHeight: 450)
                .padding(.top, 18)
                .frame(maxHeight: .infinity)
            Text(line)
                .font(.display(26))
                .foregroundStyle(Ink.paper)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.vertical, 16)
        }
        .padding(.horizontal, 18)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Ink.blue.ignoresSafeArea())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("You threw \(hand.name.lowercased()). \(line).")
    }
}

/// Nothing to throw here: a faded hand, why, and a way on.
struct Aside: View {
    let line: String
    let key: String
    let act: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Hand(hand: .paper, skin: Ink.paper)
                .frame(maxHeight: 200)
                .rotationEffect(.degrees(24))
                .opacity(0.4)
            Text(line)
                .font(.display(22))
                .foregroundStyle(Ink.paper)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Slab(title: key, act: act)
        }
        .padding(18)
    }
}

/// The site's key: a flat yellow slab with a hard shadow.
struct Slab: View {
    let title: String
    let act: () -> Void

    var body: some View {
        Button(action: act) {
            Text(title)
                .font(.display(17))
                .foregroundStyle(Ink.night)
                .lineLimit(1)
                .padding(.horizontal, 24)
                .frame(minHeight: 48)
                .background(Ink.ticket)
                .background(Color.black.offset(x: 4, y: 4))
        }
        .buttonStyle(.plain)
    }
}
