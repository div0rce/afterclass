// Today's game, in Swift: the same prompts, clock, words and order as the site's /daily (docs/DAILY.md). The
// clock shown is a picture of the server's deadline; the server alone decides whether an answer was in time. While
// a prompt is up the game is the whole screen: no tab bar and no way back to press by mistake.
import SwiftUI
import UIKit

/// The game as this phone has it, and everything it asks the server.
@MainActor
final class DailyGame: ObservableObject {
    private struct Turn: Decodable {
        let late: Bool
        let state: Daily
    }
    private struct Said: Encodable {
        let position: Int
        let text: String
    }

    static let longest = 60

    @Published private(set) var state: Daily?
    @Published private(set) var refusal: Refusal?
    @Published private(set) var busy = false
    @Published private(set) var late = false
    /// The campus has no daily game.
    @Published private(set) var missing = false
    /// Goes up with every start, answer and change of player: an answer asked for before it is not shown.
    private var turn = 0

    var playing: Bool { state?.status == .playing }

    func forget() {
        turn += 1
        (state, refusal, busy, late, missing) = (nil, nil, false, false, false)
    }

    func load() async {
        let asked = turn
        do {
            let answer: Daily = try await API.shared.get("/api/v1/daily")
            guard asked == turn else { return }
            (state, refusal, missing) = (answer, nil, false)
        } catch let refusal as Refusal {
            guard asked == turn else { return }
            missing = refusal.status == 404
            self.refusal = missing ? nil : refusal
            // A result on screen stays through a lost connection; a game being played has to know.
            if missing || playing { state = nil }
        } catch {}
    }

    /// The first prompt, or the next one after the clock ran out.
    func start() async {
        await move {
            self.late = false
            let answer: Daily = try await API.shared.send("POST", "/api/v1/daily/start", body: [String: String]())
            return answer
        }
    }

    func answer(_ position: Int, _ text: String) async {
        await move {
            let answer: Turn = try await API.shared.send("POST", "/api/v1/daily/answer", body: Said(position: position, text: text))
            self.late = answer.late
            return answer.state
        }
    }

    private func move(_ ask: () async throws -> Daily) async {
        guard !busy else { return }
        turn += 1
        let mine = turn
        let previous = state?.prompt
        busy = true
        refusal = nil
        do {
            let next = try await ask()
            guard mine == turn else { return }
            (state, refusal, busy) = (next, nil, false)
        } catch {
            guard mine == turn else { return }
            // The prompt closed before the answer landed, or the game went on elsewhere: show where it is.
            await load()
            guard mine == turn else { return }
            busy = false
            if state?.prompt == previous, let said = error as? Refusal, said.status != 409 { refusal = said }
        }
    }
}

struct DailyRoom: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.scenePhase) private var phase
    @StateObject private var game = DailyGame()
    /// Grows when the page is pulled, so yesterday is asked for again too.
    @State private var pulls = 0
    /// The game's own cards are up (DailyIntro.swift).
    @State private var how = false

    private var account: Account? { if case .player(let account) = session.who { account } else { nil } }

    var body: some View {
        Group {
            if account != nil, let state = game.state, state.status == .playing {
                DailyPlay(state: state, game: game)
            } else {
                Screen(reload: reload) { stage } content: { rest }
            }
        }
        .background(SwipeBack())
        .toolbar(.hidden, for: .navigationBar)
        .task(id: account?.card?.handle) {
            game.forget()
            if account != nil { await game.load() }
        }
        // Back from another app, maybe past midnight. Never over a game in play.
        .onChange(of: phase) { _, now in
            if now == .active, account != nil, !game.playing, !game.busy { Task { await game.load() } }
        }
        .onChange(of: game.playing) { was, _ in
            // Finished: the tickets and the streak changed with it.
            if was, game.state?.status == .done {
                Native.feel("win")
                Task { await session.refresh() }
            }
        }
        .modifier(DailyIntro(up: $how, game: game, look: account?.card?.look))
        // A game in play is the whole glass, and is left by its own quit alone (docs/IOS.md §1a).
        .inPlay(game.playing, as: "/daily")
    }

    private func reload() async {
        guard account != nil else { return await session.refresh() }
        await game.load()
        pulls += 1
    }

    // MARK: The stage

    @ViewBuilder
    private var stage: some View {
        if session.who == .nobody {
            DailyStart(scene: .crowd, line: "Say what nobody else says.") {
                Button("Sign in") { router.open("/signin?next=/daily") }.buttonStyle(DailyPress(big: true)).frame(maxWidth: .infinity, alignment: .trailing)
            }
        } else if game.missing {
            DailyStart(scene: .quiet, line: "Not open on this campus yet.") { arcade }
        } else if let state = game.state {
            switch state.status {
            case .done:
                if let result = state.result { DailyDone(state: state, result: result, campus: account?.university?.slug ?? "") }
            case .closed:
                DailyStart(scene: .quiet, line: "No game today. Back tomorrow.") { arcade }
            case .ready, .playing:
                DailyStart(scene: .crowd, line: "Say what nobody else says.", how: { how = true }) {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 20) { facts(state) }
                        VStack(alignment: .leading, spacing: 6) { facts(state) }
                    }
                    Button("Start") { Native.feel("thud"); Task { await game.start() } }
                        .buttonStyle(DailyPress(big: true))
                        .disabled(game.busy)
                        // At the end, clear of the way back in the other corner.
                        .frame(maxWidth: .infinity, alignment: .trailing)
                }
            }
        } else if let refusal = game.refusal {
            DailyStart(scene: .quiet, line: refusal.message) {
                Button("Again") { Task { await game.load() } }.buttonStyle(DailyPress())
            }
        } else {
            DailyStart(scene: .crowd, line: " ") {}
        }
    }

    /// No game here today, and something else to play.
    private var arcade: some View {
        Button("Open the arcade") { router.open("/arcade") }.buttonStyle(DailyPress()).frame(maxWidth: .infinity, alignment: .trailing)
    }

    @ViewBuilder
    private func facts(_ state: Daily) -> some View {
        fact("\(state.prompts)", "prompts")
        fact("\(state.seconds)", "seconds each")
        HStack(spacing: 5) {
            Tickets(amount: state.pays.play, sign: true).foregroundStyle(.white)
            Text("to play").foregroundStyle(Look.dim)
        }
        .font(Look.text(.subheadline))
    }

    private func fact(_ number: String, _ words: String) -> some View {
        (Text(number).foregroundColor(.white).fontWeight(.black) + Text(" \(words)").foregroundColor(Look.dim))
            .font(Look.text(.subheadline))
            .fixedSize()
    }

    // MARK: Under it

    @ViewBuilder
    private var rest: some View {
        if account != nil, let refusal = game.refusal, game.state != nil { Notice(text: refusal.message, tone: .bad) }
        if game.late { Notice(text: DailyPlay.late) }
        if let state = game.state, let account {
            if let result = state.result { DailyAnswers(answers: result.answers) }
            DailyYesterday(campus: state.campus, slug: account.university?.slug ?? "")
                .id("\(state.day) \(account.card?.handle ?? "") \(pulls)")
        }
    }
}

// MARK: - The look of the room

private enum Green {
    static let room = Color(hex: Art.room("daily").color)
    static let shade = Color(hex: 0x4D965F)
    static let spent = Color(hex: 0xC4F9D2)
    static let red = Color(hex: 0xFF5C5C)
    static let redShade = Color(hex: 0xB3212B)
    static let redSpent = Color(hex: 0xFFB1B1)
    static let tiers = [Look.line, Color(hex: 0xFFD635), Color(hex: 0x25C26A), Color(hex: 0x51E9F4), Color(hex: 0xC59BFF)]
}

/// The room's key: a slab in the heading's face that goes down when pressed.
private struct DailyPress: ButtonStyle {
    var face = Green.room
    var ink = Look.ink
    var shade = Green.shade
    var big = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: 14)
        configuration.label
            .textCase(.uppercase)
            .font(Look.display(big ? 28 : 18))
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .foregroundStyle(ink)
            .padding(.horizontal, big ? 44 : 22)
            .frame(minHeight: big ? 68 : 56)
            .background(face, in: shape)
            .offset(y: configuration.isPressed ? 6 : 0)
            .background(shape.fill(shade).offset(y: 6))
            .padding(.bottom, 6)
            .opacity(enabled ? 1 : 0.45)
            .contentShape(Rectangle())
    }
}

/// The room's green from behind the clock down to the dark front, cut there.
private struct DailyStage<Top: View, Front: View>: View {
    @ViewBuilder let top: Top
    @ViewBuilder let front: Front

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            top.background(alignment: .bottom) { Green.room.frame(height: 1600) }
            VStack(alignment: .leading, spacing: 16) { front }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.vertical, 24)
                .background(Look.ink)
        }
    }
}

private struct DailyStart<Front: View>: View {
    let scene: DailyScene.Kind
    let line: String
    /// Brings the game's own cards back up.
    var how: (() -> Void)?
    @ViewBuilder let front: Front

    var body: some View {
        DailyStage {
            VStack(alignment: .leading, spacing: 0) {
                Text("DAILY")
                    .font(Look.display(92))
                    .tracking(-3)
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .foregroundStyle(Look.ink)
                    .accessibilityLabel("Daily")
                    .accessibilityAddTraits(.isHeader)
                    .padding(.horizontal, 20)
                    .padding(.top, 12)
                DailyScene(kind: scene).aspectRatio(1.05, contentMode: .fit)
            }
        } front: {
            HStack(alignment: .top, spacing: 8) {
                Text(line).font(Look.text(.title2, .heavy)).fixedSize(horizontal: false, vertical: true)
                if let how {
                    Spacer(minLength: 0)
                    HowKey(title: "How Daily works", action: how).padding(.vertical, -8).padding(.trailing, -8)
                }
            }
            front
        }
    }
}

private struct DailyTile: View {
    let points: Int
    var size: CGFloat = 22

    var body: some View {
        Text("\(points)")
            .font(Look.display(size))
            .lineLimit(1)
            .minimumScaleFactor(0.4)
            .foregroundStyle(points == 0 ? Look.dim : Look.ink)
            .padding(4)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Green.tiers[Daily.tier(points)], in: RoundedRectangle(cornerRadius: 8))
            .aspectRatio(1, contentMode: .fit)
    }
}

// MARK: - Playing

private struct DailyPlay: View {
    static let late = "That one came in after the clock. It counts as no answer."
    /// What leaving in the middle does (docs/DAILY.md §1). The game waits where it was until the campus's
    /// midnight; a prompt on the clock does not.
    static let onClock = "The prompt on the clock gets no answer."
    static let between = "The rest wait for you until midnight."

    let state: Daily
    @ObservedObject var game: DailyGame
    @Environment(\.dismiss) private var dismiss
    /// The quit question is kept here and not by the key: each prompt is drawn anew, and the question has
    /// to stay up from one prompt to the next.
    @State private var asking = false

    var body: some View {
        VStack(spacing: 0) {
            if let refusal = game.refusal {
                Notice(text: refusal.message, tone: .bad).padding(.horizontal, 16).padding(.top, 8)
            } else if game.late {
                Notice(text: Self.late).padding(.horizontal, 16).padding(.top, 8)
            }
            if let prompt = state.prompt {
                DailyAsk(prompt: prompt, game: game) { asking = true }.id(prompt.position)
            } else {
                over
            }
        }
        .background { Look.night.ignoresSafeArea() }
        // The clock is white, and the room is mint.
        .overlay(alignment: .top) { Shade(color: Look.night) }
        .quitAsk($asking, cost: state.prompt == nil ? Self.between : Self.onClock) { dismiss() }
    }

    /// The clock ran out and nothing was sent: the player was away.
    private var over: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("0").font(Look.display(104)).frame(maxWidth: .infinity, alignment: .trailing)
            Text("Time ran out.").font(Look.display(34)).accessibilityAddTraits(.isHeader)
            Button("Next prompt") { Task { await game.start() } }
                .buttonStyle(DailyPress(face: Look.ink, ink: .white, shade: Green.redShade))
                .disabled(game.busy)
            Spacer(minLength: 0)
        }
        .foregroundStyle(Look.ink)
        .padding(.horizontal, 20)
        .overlay(alignment: .topLeading) { QuitMark { asking = true }.foregroundStyle(Look.ink).padding(.leading, 8) }
        .overlay(alignment: .bottom) { DailyScene(kind: .waiting).frame(height: 200).ignoresSafeArea() }
        .background { Green.redSpent.ignoresSafeArea() }
    }
}

/// One prompt: the clock is the stage. It drains from the top and turns red for its last three tenths.
private struct DailyAsk: View {
    let prompt: Daily.Prompt
    @ObservedObject var game: DailyGame
    @State private var text = ""
    @State private var left: Int
    @State private var attempt = Daily.Attempt()
    @FocusState private var typing: Bool
    @Environment(\.accessibilityReduceMotion) private var still
    private let deadline: Date
    /// Asks to leave in the middle of the game (`QuitMark`; the question is `DailyPlay`'s).
    private let quit: () -> Void

    init(prompt: Daily.Prompt, game: DailyGame, quit: @escaping () -> Void) {
        self.prompt = prompt
        self.game = game
        self.quit = quit
        deadline = Daily.time(prompt.deadline) ?? Date()
        _left = State(initialValue: Daily.left(until: deadline, now: Date(), of: prompt.seconds))
    }

    private var low: Bool { left <= Daily.low(of: prompt.seconds) }
    private var empty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top) {
                // The one way out of a game in play, before the dots that count its prompts.
                QuitMark(press: quit).padding(.leading, -12)
                dots
                Spacer(minLength: 16)
                Text("\(left)")
                    .font(Look.display(104))
                    .monospacedDigit()
                    .lineLimit(1)
                    .frame(height: 92)
                    .accessibilityLabel("\(left) seconds left")
            }
            VStack(alignment: .leading, spacing: 8) {
                if prompt.kind == "opinion" {
                    Text("OPINION")
                        .font(Look.text(.subheadline, .black))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 4)
                        .background(Look.ink, in: RoundedRectangle(cornerRadius: 8))
                        .rotationEffect(.degrees(-3))
                        .accessibilityLabel("Opinion")
                }
                Text(prompt.text)
                    .font(Look.display(30))
                    .minimumScaleFactor(0.5)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            Spacer(minLength: 0)
            entry
            // Their heads stand just under the bubble however much room the keyboard leaves.
            Color.clear
                .frame(minHeight: 72, maxHeight: 200)
                .overlay(alignment: .top) { DailyScene(kind: .waiting).frame(height: 200) }
                .clipped()
                .padding(.horizontal, -20)
                .layoutPriority(1)
        }
        .foregroundStyle(Look.ink)
        .padding(.horizontal, 20)
        .padding(.top, 8)
        // The game is one screen: past this size the prompt would push the answer box off it.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .background { drain.ignoresSafeArea() }
        .sensoryFeedback(.warning, trigger: low) { _, now in now }
        .task(id: attempt.sending) {
            guard !attempt.sending, !attempt.expired else { return }
            typing = true
            await run()
        }
    }

    private var dots: some View {
        HStack(spacing: 8) {
            ForEach(1 ... max(1, prompt.of), id: \.self) { step in
                RoundedRectangle(cornerRadius: 4)
                    .fill(step < prompt.position ? Look.ink : step == prompt.position ? .white : .clear)
                    .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Look.ink, lineWidth: 3))
                    .frame(width: 20, height: 20)
            }
        }
        .padding(.top, 10)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Prompt \(prompt.position) of \(prompt.of)")
    }

    private var entry: some View {
        HStack(spacing: 12) {
            TextField("", text: $text, prompt: Text("Your answer").foregroundColor(Color(hex: 0x6B7080)))
                .font(Look.text(.title3, .heavy))
                .foregroundStyle(Look.ink)
                .tint(Look.ink)
                .focused($typing)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .submitLabel(.send)
                .onSubmit { if empty { typing = true } else { lock() } }
                .onChange(of: text) { _, now in if now.count > DailyGame.longest { text = String(now.prefix(DailyGame.longest)) } }
                .disabled(attempt.sending || attempt.expired)
                .padding(.horizontal, 16)
                .frame(minHeight: 56)
                .background { bubble }
                .accessibilityLabel("Your answer")
            Button(attempt.expired ? "Again" : "Lock in") { lock() }
                .buttonStyle(DailyPress(face: Look.ink, ink: .white, shade: low ? Green.redShade : Green.shade))
                .fixedSize()
                .disabled(attempt.sending || (empty && !attempt.expired))
        }
    }

    /// The answer box is the player's speech bubble: its tail points at them in the crowd below.
    private var bubble: some View {
        ZStack {
            DailyBubble(tail: DailyScene.you - 20).fill(Look.ink).offset(x: 5, y: 5)
            DailyBubble(tail: DailyScene.you - 20).fill(.white)
            DailyBubble(tail: DailyScene.you - 20).stroke(Look.ink, style: StrokeStyle(lineWidth: 3, lineJoin: .round))
        }
    }

    private var drain: some View {
        TimelineView(.animation(minimumInterval: still ? 1 : 1.0 / 30)) { clock in
            let gone = 1 - min(1, max(0, deadline.timeIntervalSince(clock.date) / Double(max(1, prompt.seconds))))
            GeometryReader { room in
                (low ? Green.red : Green.room)
                    .overlay(alignment: .top) { (low ? Green.redSpent : Green.spent).frame(height: room.size.height * gone) }
            }
        }
    }

    private func lock(automatic: Bool = false) {
        guard !game.busy, game.state?.prompt == prompt, attempt.begin(automatic: automatic) else { return }
        Native.feel("tap")
        Task {
            await game.answer(prompt.position, text)
            // A failed send can come back to this very prompt. Keep the answer and its original deadline.
            guard game.state?.prompt == prompt else { return }
            attempt.retry()
        }
    }

    /// Time is up: whatever is typed goes in. The server decides whether it made it.
    private func run() async {
        while !Task.isCancelled, !attempt.sending {
            let now = Daily.left(until: deadline, now: Date(), of: prompt.seconds)
            if now != left { left = now }
            if now == 0 { return lock(automatic: true) }
            try? await Task.sleep(for: .milliseconds(100))
        }
    }
}

private struct DailyBubble: Shape {
    let tail: CGFloat

    func path(in box: CGRect) -> Path {
        let r: CGFloat = 14
        let at = min(max(box.minX + tail, box.minX + r + 12), box.maxX - r - 12)
        var path = Path()
        path.move(to: CGPoint(x: box.minX + r, y: box.minY))
        path.addArc(tangent1End: CGPoint(x: box.maxX, y: box.minY), tangent2End: CGPoint(x: box.maxX, y: box.maxY), radius: r)
        path.addArc(tangent1End: CGPoint(x: box.maxX, y: box.maxY), tangent2End: CGPoint(x: box.minX, y: box.maxY), radius: r)
        path.addLine(to: CGPoint(x: at + 12, y: box.maxY))
        path.addLine(to: CGPoint(x: at, y: box.maxY + 14))
        path.addLine(to: CGPoint(x: at - 12, y: box.maxY))
        path.addArc(tangent1End: CGPoint(x: box.minX, y: box.maxY), tangent2End: CGPoint(x: box.minX, y: box.minY), radius: r)
        path.addArc(tangent1End: CGPoint(x: box.minX, y: box.minY), tangent2End: CGPoint(x: box.maxX, y: box.minY), radius: r)
        path.closeSubpath()
        return path
    }
}

// MARK: - Done

private struct DailyDone: View {
    let state: Daily
    let result: Daily.Result
    let campus: String

    var body: some View {
        DailyStage {
            VStack(alignment: .leading, spacing: 12) {
                Text("\(result.score)")
                    .font(Look.display(120))
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .foregroundStyle(Look.ink)
                    .accessibilityLabel("Score \(result.score)")
                    .accessibilityAddTraits(.isHeader)
                HStack(spacing: 8) {
                    ForEach(Array(result.answers.enumerated()), id: \.element.id) { i, answer in DailyDrop(order: i) { DailyTile(points: answer.points, size: 26) } }
                }
                .padding(8)
                .background(Look.ink, in: RoundedRectangle(cornerRadius: 16))
                .background(RoundedRectangle(cornerRadius: 16).fill(Green.shade).offset(x: 6, y: 6))
                // Each answer says its points in the list below.
                .accessibilityHidden(true)
                DailyScene(kind: .crowd).aspectRatio(2.1, contentMode: .fit).padding(.horizontal, -20)
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
        } front: {
            place.font(Look.text(.title3)).fixedSize(horizontal: false, vertical: true)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 20) { DailyShare(result: result, campus: campus, day: nil); paid }
                VStack(alignment: .leading, spacing: 14) { DailyShare(result: result, campus: campus, day: nil); paid }
            }
            if !result.settled { DailyRemind(opens: Daily.time(state.closesAt)) }
        }
    }

    private var place: Text {
        if let rank = result.rank {
            let place = "#\(rank.said) of \(result.players.said)"
            let end = result.settled ? "" : " so far · Final at midnight"
            // Below the better half the share is not sent: the place itself is said.
            guard let top = result.topPercent else { return Text(place).fontWeight(.black) + Text(" at \(state.campus)\(end)") }
            return Text("Top \(top)%").fontWeight(.black) + Text(" at \(state.campus)" + (result.settled ? " · \(place)" : end))
        }
        return Text("\(Daily.label(result.day)) · \(result.players.said) \(result.players == 1 ? "player" : "players") so far · Final at midnight")
    }

    private var paid: some View {
        HStack(spacing: 6) {
            Tickets(amount: result.tickets.play, sign: true)
            if let score = result.tickets.score {
                Text("+").accessibilityHidden(true)
                Tickets(amount: score, sign: true)
            } else {
                Text("now · up to \(state.pays.scoreMax.said) more at midnight").foregroundStyle(Look.dim).fixedSize(horizontal: false, vertical: true)
            }
        }
        .font(Look.text(.subheadline, .heavy))
    }
}

/// A tile falls onto the tray after the one before it.
private struct DailyDrop<Tile: View>: View {
    let order: Int
    @ViewBuilder let tile: Tile
    @State private var down = false
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        tile
            .opacity(down ? 1 : 0)
            .offset(y: down ? 0 : -28)
            .scaleEffect(down ? 1 : 0.6)
            .onAppear {
                if still { down = true } else { withAnimation(.spring(duration: 0.42, bounce: 0.35).delay(Double(order) * 0.11 + 0.12)) { down = true } }
            }
    }
}

/// Hands a result to the iOS share sheet, and counts it when it went somewhere.
private struct DailyShare: View {
    private struct Of: Encodable { let day: String? }

    let result: Daily.Result
    let campus: String
    /// The day it was, when that is not today.
    let day: String?
    var face = Green.room
    var ink = Look.ink

    var body: some View {
        Button("Share", action: share).buttonStyle(DailyPress(face: face, ink: ink)).fixedSize()
    }

    private func share() {
        var items: [Any] = [result.share]
        if let link = Daily.link(root: Site.current.root, campus: campus) { items.append(link) }
        let day = day
        Sharing.sheet(items) { let _: Nothing? = try? await API.shared.send("POST", "/api/v1/daily/shared", body: Of(day: day)) }
    }
}

/// The ask on a finished game: one key, one line. Once on, each finished game holds tomorrow's reminder.
private struct DailyRemind: View {
    let opens: Date?
    @State private var allowed: String?
    @State private var on = false
    @State private var justOn = false
    @State private var busy = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Group {
            if allowed == "off" {
                Text(Remind.blocked).font(Look.text(.subheadline)).foregroundStyle(Look.dim)
            } else if allowed != nil, !on {
                Button { Task { await turnOn() } } label: { row(Remind.line, Remind.detail) }.buttonStyle(.plain).disabled(busy)
            } else if justOn {
                row("On.", "\(Remind.detail) Off in Settings.").accessibilityElement(children: .combine)
            }
        }
        .task { await look() }
        // Maybe back from iPhone Settings.
        .onChange(of: phase) { _, now in if now == .active { Task { await look() } } }
    }

    private func row(_ line: String, _ detail: String) -> some View {
        HStack(spacing: 12) {
            Pixels("bell", size: 21).foregroundStyle(Look.ticket)
            VStack(alignment: .leading, spacing: 2) {
                Text(line).font(Look.text(.subheadline, .heavy)).foregroundStyle(.white)
                Text(detail).font(Look.text(.footnote)).foregroundStyle(Look.dim)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(Look.deck2, in: RoundedRectangle(cornerRadius: 14))
        .contentShape(Rectangle())
    }

    private func look() async {
        let state = await Native.permission()
        allowed = state
        on = state == "on" && Native.reminding
        if on { await hold() }
    }

    private func turnOn() async {
        busy = true
        let state = await Native.ask()
        if state == "on" {
            Native.reminding = true
            await hold()
            Native.feel("win")
            justOn = true
        }
        on = state == "on"
        allowed = state
        busy = false
    }

    /// Shown once the game is finished, so now is when they finished; one already held for the next game stays.
    private func hold() async {
        guard let opens else { return }
        let at = Remind.due(finished: Date(), opens: opens, held: Native.heldAt, zone: .current)
        _ = await Native.remind(at: at, title: Remind.title, body: Remind.body, path: Remind.path)
    }
}

private struct DailyAnswers: View {
    let answers: [Daily.Answer]

    var body: some View {
        VStack(spacing: 8) {
            ForEach(answers) { one in
                HStack(spacing: 16) {
                    DailyTile(points: one.points, size: 20).frame(width: 56)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(one.answer ?? one.typed ?? "No answer").font(Look.text(.headline, .heavy)).foregroundStyle(Look.paper)
                        Group {
                            Text(one.prompt)
                            if let note = one.note { Text(note) }
                        }
                        .font(Look.text(.subheadline, .semibold))
                        .foregroundStyle(Look.dim)
                    }
                    Spacer(minLength: 0)
                }
                .padding(12)
                .background(Look.deck, in: RoundedRectangle(cornerRadius: 16))
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: - Yesterday

private struct DailyYesterday: View {
    let campus: String
    let slug: String
    @State private var day: DailyDay?
    @State private var mine: Daily.Result?
    @State private var board: DailyBoard?
    @State private var scope = "campus"

    private static let scopes = [Art.Named(key: "campus", label: "Campus"), Art.Named(key: "friends", label: "Friends"), Art.Named(key: "crew", label: "My crew")]
    private static let nobody = ["campus": "Nobody is on this board yet.", "friends": "None of your friends played that day.", "crew": "Nobody in your crew played that day."]

    var body: some View {
        // A stack even while empty: a view with nothing in it never appears, so it would never ask.
        VStack(alignment: .leading, spacing: 28) {
            if let day {
                if let mine, mine.settled { settled(mine) }
                Part(title: "What the campus said · \(Daily.label(day.day))") {
                    VStack(spacing: 16) { ForEach(day.prompts) { split($0) } }
                }
                Part(title: "Standings") {
                    Choices(options: Self.scopes, room: Art.room("daily"), value: $scope)
                    if let board { rows(board) }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task {
            // No settled day yet: there is nothing to show, and that is no error.
            guard let latest: DailyDay = try? await API.shared.get("/api/v1/daily/days/latest") else { return }
            mine = try? await API.shared.get("/api/v1/daily/results/\(latest.day)")
            day = latest
        }
        .task(id: "\(day?.day ?? "") \(scope)") {
            guard let day else { return }
            board = nil
            board = try? await API.shared.get("/api/v1/daily/board?scope=\(scope)&day=\(day.day)")
        }
    }

    /// The player's own settled day: the tiles, the final place, and the key that shares it.
    private func settled(_ result: Daily.Result) -> some View {
        VStack(spacing: 16) {
            HStack(spacing: 8) { ForEach(result.answers) { DailyTile(points: $0.points) } }
                .padding(8)
                .background(Look.ink, in: RoundedRectangle(cornerRadius: 16))
                .accessibilityHidden(true)
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(result.score)").font(Look.display(40))
                    Text(Daily.label(result.day) + (result.topPercent.map { " · Top \($0)% at \(campus)" } ?? result.rank.map { " · #\($0.said) of \(result.players.said)" } ?? "")).font(Look.text(.subheadline, .heavy))
                }
                .accessibilityElement(children: .combine)
                Spacer(minLength: 0)
                DailyShare(result: result, campus: slug, day: result.day, face: Look.ink, ink: .white)
            }
        }
        .foregroundStyle(Look.ink)
        .padding(16)
        .background(Green.room, in: RoundedRectangle(cornerRadius: 20))
    }

    private func split(_ prompt: DailyDay.Prompt) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(prompt.text).font(Look.text(.headline, .heavy)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
            if prompt.split.isEmpty {
                Text("Nobody landed an answer on the list.").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
            } else {
                VStack(spacing: 4) {
                    ForEach(Array(prompt.split.prefix(5).enumerated()), id: \.offset) { i, row in
                        HStack(spacing: 12) {
                            Text(row.answer)
                            Spacer(minLength: 0)
                            Text(row.count.said).monospacedDigit()
                        }
                        .font(Look.text(.body, .heavy))
                        .foregroundStyle(Look.paper)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .frame(minHeight: 40)
                        .background(alignment: .leading) {
                            GeometryReader { room in
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(Green.room.opacity(i == 0 ? 0.5 : 0.3))
                                    .frame(width: max(4, room.size.width * CGFloat(row.count) / CGFloat(max(1, prompt.players))))
                            }
                        }
                        .background(Look.night, in: RoundedRectangle(cornerRadius: 8))
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            Text("\(prompt.players.said) \(prompt.players == 1 ? "player" : "players")" + (prompt.split.count > 5 ? " · \(prompt.split.count - 5) more answers" : ""))
                .font(Look.text(.footnote)).foregroundStyle(Look.dim)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Look.deck, in: RoundedRectangle(cornerRadius: 16))
    }

    @ViewBuilder
    private func rows(_ board: DailyBoard) -> some View {
        if board.rows.isEmpty {
            Text(Self.nobody[scope] ?? "").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
        } else {
            VStack(spacing: 4) {
                ForEach(board.rows) { row in
                    HStack(spacing: 12) {
                        Text("#\(row.rank.said)").monospacedDigit().frame(minWidth: 44, alignment: .leading)
                        Text("@\(row.handle)").lineLimit(1)
                        Spacer(minLength: 0)
                        Text(row.score.said).fontWeight(.black).monospacedDigit()
                    }
                    .font(Look.text())
                    .foregroundStyle(row.you ? Look.ink : Look.paper)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .background(row.you ? Green.room : Look.deck, in: RoundedRectangle(cornerRadius: 12))
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}
