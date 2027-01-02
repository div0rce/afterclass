// Fat Sandwich, drawn in Swift (docs/SANDWICH.md, docs/IOS.md §1n): the lobby, the first play, a run and how it ended.
// The layout is the site's own (apps/web/src/platform/sandwich.tsx). The rules, the scene and every word of a run come
// from `SandwichScript`; this file is the glass round them.
import AVFoundation
import SwiftUI
import UIKit

/// GET /api/v1/runs/sandwich, the parts the lobby shows.
private struct SandwichHome: Decodable {
    struct Row: Decodable {
        let place: Int
        let player: Card
        let score: Int
        let you: Bool
    }
    let open: Bool
    let best: Int?
    let rung: Int?
    let day: String?
    let top: [Row]
}

// MARK: The game

@MainActor
final class SandwichGame: ObservableObject {
    enum Mode { case wait, shut, practice, scored }

    @Published private(set) var hud: SandwichHud?
    @Published private(set) var mode = Mode.wait
    /// Why the board is not here.
    @Published private(set) var refusal: Refusal?
    @Published fileprivate var home: SandwichHome?
    /// The month's sandwich, as the lobby has it and as a won run leaves it.
    @Published private(set) var built: UIImage?
    /// The game could not be started on this phone.
    @Published private(set) var broken = false

    private let voice = SandwichVoice()
    private var script: SandwichScript?
    private var panes: [Int: WeakPane] = [:]
    private var shownBuilt = ""
    /// Reasons for the clock to stand still: a question on the glass, an app that is out of sight.
    private var held: Set<String> = []

    private struct WeakPane { weak var view: SandwichPane? }

    var live: Bool { hud.map { $0.stage != .lobby && $0.stage != .dealing } ?? false }
    /// Leaving now would lose something.
    var inPlay: Bool {
        guard let stage = hud?.stage else { return false }
        return stage == .run || stage == .teach || stage == .dealing || hud?.end?.sending == true
    }

    func open(still: Bool) {
        guard script == nil, !broken else { return }
        let file = { (name: String, kind: String) in Bundle.main.url(forResource: name, withExtension: kind).flatMap { try? Data(contentsOf: $0) } }
        guard let packed = file("Sandwich", "json"), let food = file("SandwichFood", "png").flatMap({ UIImage(data: $0)?.cgImage }),
              let made = SandwichScript(packed: packed, food: food, still: still, ask: { path, body, answer in Self.ask(path, body, answer) })
        else { return broken = true }
        script = made
        know()
    }

    /// Who is playing decides what a run is: for the board, for practice, or not at all.
    func load(signedIn: Bool?) async {
        guard let signedIn else { return }
        do {
            if signedIn {
                let answer: SandwichHome = try await API.shared.get("/api/v1/runs/sandwich")
                (home, refusal, mode) = (answer, nil, answer.open ? .scored : .shut)
            } else {
                // A visitor is told by the arcade: a game that is on has an address there.
                let arcade: Arcade = try await API.shared.get("/api/v1/arcade")
                let on = ([arcade.top].compactMap { $0 } + arcade.shelf).contains { $0.cover == "sandwich" && $0.url != nil }
                (home, refusal, mode) = (nil, nil, on ? .practice : .shut)
            }
        } catch let said as Refusal {
            // What is on the glass stays.
            if mode == .wait || mode == .shut { refusal = said }
        } catch {}
        know()
    }

    private func know() {
        script?.call("know", mode == .scored, home?.best ?? -1, home?.rung ?? 0, home?.day ?? "")
        script?.call("again")
    }

    private static func ask(_ path: String, _ body: String, _ answer: @escaping (Int, String, String) -> Void) {
        /// The only bodies the game sends: nothing, or the touches of a run.
        struct Sent: Codable { var log: [[Int]]? }
        Task { @MainActor in
            do {
                let sent = try JSONDecoder().decode(Sent.self, from: Data(body.utf8))
                let data: Data = try await API.shared.send("POST", path, body: sent)
                answer(200, String(decoding: data, as: UTF8.self), "")
            } catch {
                let said = error as? Refusal ?? .unreached
                answer(said.status, "", said.message)
            }
        }
    }

    // MARK: What the player does

    func play() {
        voice.warm()
        if How.sandwich.seen() { start() } else { teach() }
    }
    func start() {
        How.sandwich.saw()
        script?.call("play")
    }
    func teach() { script?.call("teach") }
    func skip() {
        How.sandwich.saw()
        script?.call("skip")
    }
    func leave() { script?.call("leave") }
    func resend() { script?.call("resend") }
    func drop() { script?.call("drop") }
    func toss() { script?.call("toss") }
    func use(_ prize: Int) { script?.call("use", prize) }
    func hold(_ why: String, _ on: Bool) {
        if on { held.insert(why) } else { held.remove(why) }
        script?.call("hold", !held.isEmpty)
    }
    #if DEBUG
    func skipTo(_ ticks: Int) { script?.call("skipTo", 7, ticks) }
    #endif

    // MARK: A frame

    fileprivate func attach(_ pane: SandwichPane) { panes[pane.surface] = WeakPane(view: pane) }

    fileprivate func sized(_ size: CGSize, _ scale: CGFloat) { script?.call("size", Double(size.width), Double(size.height), Double(scale)) }

    fileprivate func tick(_ now: CFTimeInterval, stale: () -> Void) {
        guard let script, held.isEmpty else { return }
        let frame = script.frame(now * 1000)
        for (id, pane) in panes {
            guard let view = pane.view, let picture = script.easel.picture(of: id) else { continue }
            view.show(picture, id == Easel.stage ? script.size : view.bounds.size)
        }
        guard let frame else { return }
        if let notes = frame.notes { voice.play(notes) }
        // The reel's own feels, by the names the site buzzes with.
        for feel in frame.feel ?? [] { Native.feel(feel == "tap" ? "tap" : feel == "wrong" ? "fail" : "win") }
        if frame.stale == true { stale() }
        if let hud = frame.hud {
            self.hud = hud
            stack(hud)
        }
    }

    private func stack(_ hud: SandwichHud) {
        let won = hud.end?.how == .won
        let now = "\(won) \(hud.end?.built ?? hud.month.built)"
        guard now != shownBuilt else { return }
        shownBuilt = now
        built = script?.built(won: won).map { UIImage(cgImage: $0) }
    }
}

// MARK: Sound

/// A game's own sounds: notes worked out as they are asked for, a few at once. The silent switch silences it.
@MainActor
private final class SandwichVoice {
    private let engine = AVAudioEngine()
    private let players = (0 ..< 4).map { _ in AVAudioPlayerNode() }
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)
    private var next = 0
    private var ready = false

    func warm() {
        guard let format, !engine.isRunning else { return }
        if !ready {
            ready = true
            try? AVAudioSession.sharedInstance().setCategory(.ambient)
            for player in players {
                engine.attach(player)
                engine.connect(player, to: engine.mainMixerNode, format: format)
            }
        }
        try? engine.start()
    }

    func play(_ notes: [Sound.Note]) {
        warm()
        guard engine.isRunning, let format else { return }
        let samples = Sound.samples(notes, rate: format.sampleRate)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)), let channel = buffer.floatChannelData?[0] else { return }
        for (i, sample) in samples.enumerated() { channel[i] = sample }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        let player = players[next]
        next = (next + 1) % players.count
        player.scheduleBuffer(buffer, at: nil, options: .interrupts, completionHandler: nil)
        player.play()
    }
}

// MARK: The glass the scene is drawn on

/// One surface of the scene, its cells kept square and sharp. The counter's also runs the clock and takes the taps.
final class SandwichPane: UIView {
    let surface: Int
    private let game: SandwichGame
    private let stale: () -> Void
    private let sheet = CALayer()
    private var link: CADisplayLink?

    init(_ game: SandwichGame, _ surface: Int, stale: @escaping () -> Void) {
        (self.game, self.surface, self.stale) = (game, surface, stale)
        super.init(frame: .zero)
        clipsToBounds = true
        sheet.magnificationFilter = .nearest
        sheet.minificationFilter = .nearest
        layer.addSublayer(sheet)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func show(_ picture: CGImage, _ size: CGSize) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        sheet.contents = picture
        sheet.frame = CGRect(origin: .zero, size: size)
        CATransaction.commit()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if surface == Easel.stage { game.sized(bounds.size, traitCollection.displayScale) }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        link?.invalidate()
        link = nil
        guard window != nil else { return }
        game.attach(self)
        guard surface == Easel.stage else { return }
        let link = CADisplayLink(target: self, selector: #selector(tick))
        // The rules step sixty times a second, one a frame.
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 60, preferred: 60)
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    @objc private func tick(_ link: CADisplayLink) { game.tick(link.timestamp, stale: stale) }

    /// A drop is timed, so it counts from the moment the finger is down, not when it lifts.
    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { game.drop() }
}

private struct SandwichSurface: UIViewRepresentable {
    let game: SandwichGame
    let surface: Int
    var stale: () -> Void = {}

    func makeUIView(context: Context) -> SandwichPane { SandwichPane(game, surface, stale: stale) }
    func updateUIView(_ view: SandwichPane, context: Context) {}
}

// MARK: The screen

struct SandwichScreen: View {
    static let path = "/sandwich"
    private static let table = "/sandwich#table"

    @StateObject private var game = SandwichGame()
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.scenePhase) private var phase
    @State private var leaving = false

    private var signedIn: Bool? {
        switch session.who {
        case .unknown: nil
        case .nobody: false
        case .player: true
        }
    }

    var body: some View {
        Group {
            if game.live, let hud = game.hud { table(hud) } else { lobby }
        }
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { game.open(still: still) }
        .task(id: signedIn) { await load() }
        .onChange(of: phase, initial: true) { _, now in game.hold("away", now != .active) }
        .onChange(of: leaving) { _, asking in game.hold("asking", asking) }
        .onChange(of: game.live) { _, live in
            if !live { leaving = false }
            router.bare(Self.table, on: router.tab, live)
        }
        // The counter is the whole glass until its result is put away, which is longer than a run is in play.
        .onAppear { router.bare(Self.table, on: router.tab, game.live) }
        .onDisappear { router.clear(Self.table) }
        // Left by its own quit alone while a run or the first play is on (docs/IOS.md §1a).
        .inPlay(game.inPlay, as: Self.path)
        #if DEBUG
        .task(id: game.mode) { await rehearse() }
        #endif
    }

    private func load() async { await game.load(signedIn: signedIn) }

    #if DEBUG
    /// For a picture of a screen no address leads to (`Rehearsal.part`): the first play, a run well on its way, and its end.
    private func rehearse() async {
        guard game.mode != .wait, let part = Rehearsal.part else { return }
        try? await Task.sleep(for: .seconds(1))
        switch part {
        case "teach": game.teach()
        case "run": game.skipTo(1500)
        case "over": game.skipTo(3000)
        default: break
        }
    }
    #endif

    private func surface(_ id: Int) -> some View { SandwichSurface(game: game, surface: id) { Task { await load() } } }

    // MARK: The lobby

    private var lobby: some View {
        Screen(reload: load) { front } content: {
            switch game.mode {
            case .shut:
                Notice(text: "Fat Sandwich isn't open here yet.")
                Button("Back to the arcade") { router.open("/arcade") }.buttonStyle(Pill.quiet(wide: true)).besideBack()
            case .wait where game.refusal != nil:
                Notice(text: game.refusal?.message ?? "", tone: .bad)
                Button("Again") { Task { await load() } }.buttonStyle(Pill(wide: true)).besideBack()
            default:
                if let problem = game.hud?.problem, !problem.isEmpty { Notice(text: problem, tone: .bad) }
                if let refusal = game.refusal { Notice(text: refusal.message, tone: .bad) }
                Button(game.hud?.stage == .dealing ? "Order up…" : "Play") { game.play() }
                    .buttonStyle(Pill(wide: true))
                    .disabled(game.mode == .wait || game.hud?.stage != .lobby)
                if let month = game.hud?.month { self.month(month) }
                if game.mode == .scored, let home = game.home { board(home) }
                if game.mode == .practice, signedIn == false { signIn("This is practice.") }
            }
        }
    }

    /// The counter with two cooks at it, its sky run on up behind the clock.
    private var front: some View {
        surface(Easel.stage)
            .frame(maxWidth: .infinity)
            .frame(height: 380)
            .allowsHitTesting(false)
            .overlay { if game.broken { Text("This phone can't draw the counter.").font(Look.text()).foregroundStyle(Look.paper) } }
            .overlay(alignment: .topLeading) {
                VStack(alignment: .leading, spacing: 6) {
                    // Two lines of their own, set close: the font's own leading leaves a gap a third line would fit in.
                    VStack(alignment: .leading, spacing: -14) {
                        Text("FAT")
                        Text("SANDWICH")
                    }
                    .font(Look.display(38)).lineLimit(1).minimumScaleFactor(0.6)
                    .accessibilityElement(children: .ignore).accessibilityLabel("Fat Sandwich").accessibilityAddTraits(.isHeader)
                    if let special = game.hud?.special, game.mode == .practice || game.mode == .scored {
                        Text("Today: \(special.name)").font(Look.text(.body, .heavy)).foregroundStyle(Look.ticket)
                        Text(special.line).font(Look.text(.subheadline, .heavy))
                    } else {
                        Text("Stack it higher than the cook.").font(Look.text(.body, .heavy))
                    }
                }
                .foregroundStyle(Look.paper)
                .modifier(Inked())
                .padding(.leading, Lane.margin)
                .padding(.trailing, 64)
                .padding(.top, 12)
            }
            .overlay(alignment: .topTrailing) {
                if game.mode == .practice || game.mode == .scored {
                    HowKey(title: "How to play") { game.teach() }.padding(8)
                }
            }
            .background(alignment: .bottom) { Color(hex: 0x5B3F8C).frame(height: 1200) }
            .clipShape(OpenTop())
    }

    private func month(_ month: SandwichHud.Month) -> some View {
        HStack(spacing: 16) {
            sandwich
            VStack(alignment: .leading, spacing: 4) {
                Text(month.title).font(Look.display(22)).foregroundStyle(Look.paper)
                Text(month.line).font(Look.text(.body, .semibold)).foregroundStyle(Look.dim)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var sandwich: some View {
        if let built = game.built {
            Image(uiImage: built).interpolation(.none).accessibilityHidden(true)
        }
    }

    private func board(_ home: SandwichHome) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Today").font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                Spacer()
                if let best = home.best { Text("Your best \(best)").font(Look.text(.footnote)).foregroundStyle(Look.dim) }
            }
            if home.top.isEmpty { Text("Nobody has stacked one yet today.").font(Look.text()).foregroundStyle(Look.dim).padding(.vertical, 8) }
            ForEach(home.top, id: \.player.handle) { row in
                HStack(spacing: 12) {
                    Text("\(row.place)").font(Look.display(16)).frame(width: 20, alignment: .leading)
                    Avatar(card: row.player, size: 32)
                    Text(row.you ? "You" : "@\(row.player.handle)").font(Look.text(.body, .heavy)).lineLimit(1)
                    Spacer(minLength: 0)
                    Text("\(row.score)").font(Look.display(16)).monospacedDigit()
                }
                .foregroundStyle(row.you ? Look.ticket : Look.paper)
                .frame(minHeight: 48)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func signIn(_ line: String) -> some View {
        HStack(spacing: 12) {
            Text(line).font(Look.text(.body, .semibold)).foregroundStyle(Look.dim)
            Button("Sign in") { router.open("/signin?next=\(Self.path)") }.buttonStyle(Pill.quiet(small: true))
        }
    }

    // MARK: A run

    private func table(_ hud: SandwichHud) -> some View {
        VStack(spacing: 0) {
            ZStack(alignment: .top) {
                surface(Easel.stage)
                    .ignoresSafeArea(edges: .top)
                    .accessibilityElement()
                    .accessibilityLabel("The counter. Drop the food.")
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { game.drop() }
                    .allowsHitTesting(hud.end == nil)
                top(hud).allowsHitTesting(false)
                Called(n: hud.big.n, text: hud.big.text).frame(maxHeight: .infinity).padding(.bottom, 120).allowsHitTesting(false)
                if let coach = hud.coach, coach.at == "counter" { card(coach).padding(.top, 112) }
            }
            .overlay(alignment: .bottom) { if let coach = hud.coach, coach.at != "counter" { card(coach).padding(.bottom, 12) } }
            dock(hud)
        }
        .overlay { if let end = hud.end, !hud.ringing { result(hud, end) } }
        .background(Look.night.ignoresSafeArea())
        .background(SwipeBack(on: false))
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .quitAsk($leaving, cost: "This run is not scored.") { game.leave() }
    }

    private func top(_ hud: SandwichHud) -> some View {
        HStack(alignment: .top, spacing: 8) {
            plate(hud, 0).frame(maxWidth: .infinity, alignment: .leading)
            Text("\(hud.left)")
                .font(.custom("DelaGothicOne-Regular", fixedSize: 24)).monospacedDigit()
                .foregroundStyle(hud.late ? Look.ink : Look.paper)
                .padding(8)
                .frame(minWidth: 52)
                .background(hud.late ? Look.bad : Look.ink, in: RoundedRectangle(cornerRadius: 12))
                .accessibilityLabel("\(hud.left) seconds left")
            plate(hud, 1).frame(maxWidth: .infinity, alignment: .trailing)
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
    }

    private func plate(_ hud: SandwichHud, _ seat: Int) -> some View {
        let mine = seat == 0
        return VStack(alignment: mine ? .leading : .trailing, spacing: 4) {
            HStack(spacing: 8) {
                if mine { bun(Easel.mine) }
                Text("\(hud.counts[seat])").font(.custom("DelaGothicOne-Regular", fixedSize: 36)).monospacedDigit()
                if !mine { bun(Easel.theirs) }
            }
            Text(mine ? "You" : hud.cook).font(Look.text(.footnote, .heavy)).lineLimit(1)
            Called(n: hud.says[seat].n, text: hud.says[seat].text, size: 18, color: hud.says[seat].bad ? Color(hex: 0xFF9C8F) : Look.ticket, rise: 8, lasts: 0.9)
                .frame(height: 24)
        }
        .foregroundStyle(Look.paper)
        .modifier(Inked())
        .accessibilityElement(children: .combine)
    }

    private func bun(_ id: Int) -> some View { surface(id).frame(width: 52, height: 44).accessibilityHidden(true) }

    // MARK: Under the thumb

    private func dock(_ hud: SandwichHud) -> some View {
        VStack(spacing: 12) {
            ZStack {
                HStack(spacing: 8) {
                    ForEach(0 ..< max(hud.need, 1), id: \.self) { i in
                        RoundedRectangle(cornerRadius: 7)
                            .fill(i < hud.has ? Look.ticket : .clear)
                            .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(i < hud.has ? Look.ticket : Look.dim, lineWidth: 2))
                            .frame(width: 20, height: 20)
                    }
                    Text("in a row wins a prize").font(Look.text(.subheadline)).foregroundStyle(Look.dim).lineLimit(1).minimumScaleFactor(0.7)
                }
                .opacity(hud.prize ? 0 : 1)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(hud.has) of \(hud.need) in a row")
                .accessibilityHidden(hud.prize)
                if hud.prize {
                    HStack(spacing: 8) {
                        ForEach(Array(["Press", "Giant", "Rush"].enumerated()), id: \.offset) { i, word in
                            Quick(face: Color(hex: 0xFF8A4C), edge: Color(hex: 0xA8481A), tall: 48, on: hud.keys[i + 1], lit: hud.coach?.at == "prizes", say: word, act: { game.use(i) }) { Text(word) }
                        }
                    }
                }
            }
            .frame(height: 52)
            HStack(spacing: 4) {
                Quick(face: Look.ticket, edge: Color(hex: 0xA88300), tall: 60, on: hud.keys[0], lit: hud.coach?.at == "throw", say: "Throw grease, \(hud.grease) left", act: game.toss) {
                    HStack(spacing: 12) {
                        Text("Throw grease")
                        HStack(spacing: 5) {
                            ForEach(0 ..< 3, id: \.self) { i in
                                Circle().strokeBorder(lineWidth: 2).background(Circle().fill(i < hud.grease ? AnyShapeStyle(.foreground) : AnyShapeStyle(.clear))).frame(width: 14, height: 14)
                            }
                        }
                    }
                }
                if hud.stage == .run {
                    Button("Quit") { leaving = true }
                        .font(Look.text(.body, .heavy)).foregroundStyle(Look.dim)
                        .frame(minWidth: 64, minHeight: 60)
                        .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 12)
        .background(Look.night.ignoresSafeArea(edges: .bottom))
    }

    /// The coach's line, by what it is about. After the last one, the key that starts a real run.
    private func card(_ coach: SandwichHud.Coach) -> some View {
        VStack(spacing: 10) {
            Text("Practice").font(Look.text(.caption, .heavy)).foregroundStyle(Look.ticket)
            if coach.say.isEmpty {
                Button("Play") { game.start() }.buttonStyle(Pill(wide: true))
            } else {
                Text(coach.say).font(Look.display(19)).foregroundStyle(Look.paper).multilineTextAlignment(.center)
                Button("Skip") { game.skip() }
                    .font(Look.text(.footnote, .heavy)).foregroundStyle(Look.dim)
                    .frame(minWidth: 64, minHeight: 44)
                    .contentShape(Rectangle())
                    .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 12)
        .padding(.bottom, coach.say.isEmpty ? 14 : 2)
        .frame(maxWidth: 300)
        .background(Look.deck, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(Look.ink, lineWidth: 2))
        .onChange(of: coach.say, initial: true) { _, say in if !say.isEmpty { AccessibilityNotification.Announcement(say).post() } }
    }

    // MARK: How it ended

    private func result(_ hud: SandwichHud, _ end: SandwichHud.End) -> some View {
        GeometryReader { glass in ScrollView {
            VStack(spacing: 10) {
                Text(end.title.uppercased())
                    .font(.custom("LeagueGothic-Regular", fixedSize: 92)).lineLimit(1).minimumScaleFactor(0.5)
                    .foregroundStyle(end.how == .won ? Look.ticket : Look.paper)
                    .accessibilityLabel(end.title)
                    .accessibilityAddTraits(.isHeader)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("\(hud.counts[0])").font(Look.display(44)).foregroundStyle(Look.paper)
                    Text("to \(hud.counts[1])").font(Look.display(24)).foregroundStyle(Look.dim)
                }
                // One line each, always there, so nothing under them moves when the answer lands.
                Text(end.near.isEmpty ? " " : end.near).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).multilineTextAlignment(.center)
                Text(end.place.map(place) ?? " ").font(Look.text(.body, .heavy)).foregroundStyle(Look.dim)
                HStack(spacing: 12) {
                    sandwich
                    VStack(alignment: .leading, spacing: 4) {
                        Text(end.next).font(Look.display(18)).foregroundStyle(Look.paper)
                        Text(end.run).font(Look.text(.body, .semibold)).foregroundStyle(Look.dim)
                    }
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)
                if end.unsent { Button("Send it again") { game.resend() }.buttonStyle(Pill(wide: true)) }
                HStack(spacing: 12) {
                    Button(end.key) { game.start() }.buttonStyle(end.unsent ? Pill.quiet(wide: true) : Pill(wide: true))
                    Button("Done") { game.leave() }.buttonStyle(Pill.quiet(wide: true))
                }
                .disabled(end.sending)
                .padding(.top, 8)
                if signedIn == true { NextRound(after: "sandwich") { router.open($0) } }
                if signedIn == false { signIn("To get on today's board:") }
            }
            .frame(maxWidth: 340)
            .padding(24)
            .frame(maxWidth: .infinity, minHeight: glass.size.height)
        }.scrollBounceBehavior(.basedOnSize) }
        .background(Look.night.opacity(0.88).ignoresSafeArea())
    }

    private static let ordinal: NumberFormatter = {
        let made = NumberFormatter()
        made.locale = Locale(identifier: "en_US")
        made.numberStyle = .ordinal
        return made
    }()
    private func place(_ at: [Int]) -> String {
        "\(Self.ordinal.string(from: at[0] as NSNumber) ?? "\(at[0])") of \(at[1].said) today"
    }
}

// MARK: Pieces

/// What to play after a round: one line about another game and its key (apps/web/src/platform/next-game.tsx). The
/// server picks it. Its room is kept while the answer is on its way, so the keys above never move.
private struct NextRound: View {
    let after: String
    let open: (String) -> Void
    @State private var next: NextGame.Offer?

    var body: some View {
        Group {
            if let next {
                Button { open(next.href) } label: {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(next.name).font(Look.text(.footnote, .heavy))
                            Text(next.line).font(Look.text(.subheadline, .semibold))
                        }
                        Spacer(minLength: 0)
                        Text("Play").font(Look.text(.subheadline, .heavy)).underline()
                    }
                    .multilineTextAlignment(.leading)
                    .foregroundStyle(Look.paper)
                    .frame(minHeight: 52)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            } else {
                Color.clear.accessibilityHidden(true)
            }
        }
        .frame(minHeight: 52)
        .overlay(alignment: .top) { if next != nil { Look.paper.opacity(0.28).frame(height: 2) } }
        .task {
            let answer: NextGame? = try? await API.shared.get("/api/v1/next/game?after=\(after)")
            next = answer?.next
        }
    }
}

/// The food's own ink edge and hard drop, round words that lie on the scene.
private struct Inked: ViewModifier {
    func body(content: Content) -> some View {
        content
            .shadow(color: Look.ink, radius: 0, x: 2, y: 0)
            .shadow(color: Look.ink, radius: 0, x: -2, y: 0)
            .shadow(color: Look.ink, radius: 0, x: 0, y: -2)
            .shadow(color: Look.ink, radius: 0, x: 0, y: 3)
    }
}

/// A word that is called out and gone, once each time `n` goes up.
private struct Called: View {
    let n: Int
    let text: String
    var size: CGFloat = 52
    var color = Look.ticket
    var rise: CGFloat = 0
    var lasts = 1.1
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var up = false

    var body: some View {
        Text(text)
            .font(.custom("DelaGothicOne-Regular", fixedSize: size))
            .lineLimit(1).minimumScaleFactor(0.5)
            .foregroundStyle(color)
            .modifier(Inked())
            .scaleEffect(rise == 0 && !up && !still ? 1.4 : 1)
            .offset(y: up || still ? 0 : rise)
            .opacity(up ? 1 : 0)
            .accessibilityHidden(true)
            .task(id: n) {
                up = false
                guard n > 0, !text.isEmpty else { return }
                withAnimation(.easeOut(duration: 0.16)) { up = true }
                try? await Task.sleep(for: .seconds(lasts))
                if !Task.isCancelled { withAnimation(.easeOut(duration: 0.2)) { up = false } }
            }
    }
}

/// A key that answers the moment it is touched: a throw is timed like a drop is.
private struct Quick<Label: View>: View {
    let face: Color
    let edge: Color
    let tall: CGFloat
    let on: Bool
    var lit = false
    let say: String
    let act: () -> Void
    @ViewBuilder let label: Label
    @State private var down = false

    var body: some View {
        label
            .font(.custom("DelaGothicOne-Regular", fixedSize: 17))
            .lineLimit(1).minimumScaleFactor(0.7)
            .foregroundStyle(on ? Look.ink : Look.dim)
            .frame(maxWidth: .infinity, minHeight: tall)
            .background(on ? face : Look.deck2, in: RoundedRectangle(cornerRadius: 16))
            .overlay { if lit { RoundedRectangle(cornerRadius: 16).strokeBorder(Look.paper, lineWidth: 3) } }
            .offset(y: down ? 3 : 0)
            .background { RoundedRectangle(cornerRadius: 16).fill(edge).offset(y: 4).opacity(on ? 1 : 0) }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { _ in
                guard !down, on else { return }
                down = true
                act()
            }.onEnded { _ in down = false })
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(say)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { if on { act() } }
    }
}
