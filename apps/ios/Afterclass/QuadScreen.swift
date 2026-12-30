// Quad, drawn in Swift: the board edge to edge, the game's plate and the player over it, the tag on the pixel in
// play, and the tray under the thumb (docs/IOS.md §1e). The layout is the site's own phone layout
// (apps/web/src/canvas/canvas-view.tsx); what the words say and when is `Quad` (Rules), what happens is `QuadLive`.
import SwiftUI

struct QuadScreen: View {
    let host: String
    let query: String?

    @StateObject private var live: QuadLive
    @StateObject private var sound = QuadSound()
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    /// Not observed here: it changes with every frame of a drag, and only the tag and the view key follow it.
    @State private var sight = QuadSight()

    @State private var picked: Quad.Cell?
    @State private var color: Int?
    @State private var mix = Quad.Mix(0x1D70B8)
    @State private var mixing = false
    @State private var dropping = false
    @State private var armed: Int?
    @State private var placing = false
    @State private var said: Said?
    @State private var learning = false
    @State private var practising = false
    @State private var reporting: Quad.Cell?
    @State private var reason = ""
    @State private var invite: (link: URL, text: String)?
    @State private var jumped = false

    init(host: String, query: String?) {
        self.host = host
        self.query = query
        _live = StateObject(wrappedValue: QuadLive(host: host))
    }

    /// What just happened, said once over the board and then gone. `quiet` is only heard: the board already showed it.
    private struct Said: Equatable {
        let id = UUID()
        let text: String
        var quiet = false
    }

    // MARK: Where things stand

    private static let edge: CGFloat = 12
    private static let deck: CGFloat = 20
    /// The keys along the foot of the board, and the room around them.
    private static let keys: CGFloat = 72
    private static let plate: CGFloat = 44

    var body: some View {
        GeometryReader { glass in
            let safe = glass.safeAreaInsets
            let full = CGSize(width: glass.size.width, height: glass.size.height + safe.top + safe.bottom)
            let foot = max(Self.edge, safe.bottom)
            let tray = Self.edge + 2 * QuadPaints.tall + 8 + 60 + foot
            // The board runs on under the tray's round corners.
            let stage = CGSize(width: full.width, height: max(0, full.height - tray + Self.deck))
            let top = safe.top + 4
            let told: CGFloat = chip == nil ? 0 : 40
            let pads = Quad.Pads(top: top + Self.plate + 8 + told, right: 0, bottom: Self.keys + Self.deck)
            ZStack(alignment: .top) {
                Look.night
                table(stage, pads)
                VStack(spacing: 8) {
                    hud
                    if let chip { chip }
                }
                .padding(.top, top)
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    toast
                    keys
                    dock(full.width - 2 * Self.edge, foot)
                }
            }
            .frame(width: full.width, height: full.height)
            // Up behind the clock and down behind the home bar: every measure above counts from the edge of the glass.
            .offset(y: -safe.top)
        }
        .overlay { cheers }
        .background(Look.night.ignoresSafeArea())
        .ignoresSafeArea(.keyboard)
        .toolbar(.hidden, for: .navigationBar)
        .background(SwipeBack())
        // A phone in a pocket holds no line; it comes back to a board that is read again.
        .task(id: phase == .background) {
            #if DEBUG
            if Rehearsal.part == "load" { return }
            #endif
            if phase != .background { await live.run() }
        }
        .task(id: handle) {
            guard handle != nil else { return }
            await live.ask()
            if await live.offers() { practising = true }
        }
        .task(id: said) {
            guard let said else { return }
            AccessibilityNotification.Announcement(said.text).post()
            try? await Task.sleep(for: .seconds(5))
            if !Task.isCancelled { self.said = nil }
        }
        .task(id: spent) { if spent, invite == nil { invite = await live.invite() } }
        .onReceive(live.ready) { say("Your next pixel is ready.") }
        .onChange(of: running) { _, now in if now != nil { sound.play(.event) } }
        .onChange(of: live.meta?.id) { _, _ in picked = nil }
        .onReceive(sight.$stage) { arrive($0) }
        .onDisappear { sound.rest() }
        #if DEBUG
        .task(id: live.board == nil) { await rehearse() }
        #endif
        .sheet(isPresented: $learning) { if let game = live.game { QuadHow(game: game) } }
        .fullScreenCover(isPresented: $practising, onDismiss: { Task { await session.refresh() } }) { // it pays once
            QuadLessons(live: live, sound: sound, palette: palette, accent: accent, signedIn: handle != nil)
        }
        .alert("Report this pixel", isPresented: Binding(get: { reporting != nil }, set: { if !$0 { reporting = nil } }), presenting: reporting) { cell in
            TextField("Reason", text: $reason)
            Button("Cancel", role: .cancel) {}
            Button("Report") { report(cell) }
        }
    }

    // MARK: The table and the board on it

    @ViewBuilder
    private func table(_ stage: CGSize, _ pads: Quad.Pads) -> some View {
        if let board = live.board {
            QuadBoard(sight: sight, board: board, palette: palette, pads: pads, marks: marks(board), held: placing) { cell, far in press(cell, far) }
                .frame(width: stage.width, height: stage.height)
            // It steps aside the moment a pixel is on its way: the landing has the stage.
            if let picked, !placing {
                QuadTag(
                    sight: sight, cell: picked, around: reach(board) ?? Quad.Block(picked), board: board, palette: palette, pads: pads, me: handle,
                    story: { await live.story(of: $0) },
                    report: { (reason, reporting) = ("", picked) },
                    close: { self.picked = nil }
                )
                .frame(width: stage.width, height: stage.height, alignment: .topLeading)
                .id(picked)
            }
        } else if live.line == .offline {
            Lost { live.retry() }.frame(width: stage.width, height: stage.height)
        } else {
            QuadGhost(stage: stage, pads: pads)
        }
    }

    private func marks(_ board: Quad.Ledger) -> QuadBoard.Marks {
        QuadBoard.Marks(
            picked: picked, color: picked == nil ? nil : color.map { Quad.rgb($0, palette: palette) }, placing: placing, reach: reach(board),
            shields: live.game?.shields.filter { live.now < $0.endsAt }.map(\.block) ?? [], zone: banner?.zone
        )
    }

    private func reach(_ board: Quad.Ledger) -> Quad.Block? {
        live.game.flatMap { Quad.reach($0, power, at: picked, width: board.width, height: board.height) }
    }

    /// Opened from a link that names a region: the board comes to it once.
    private func arrive(_ stage: CGSize) {
        guard !jumped, stage.width > 0, let board = live.board else { return }
        jumped = true
        guard let block = Quad.jump(query, width: board.width, height: board.height) else { return }
        // Not from inside the pass that laid the board out.
        DispatchQueue.main.async { sight.show(block, least: 8, outlined: true) }
    }

    // MARK: Over the board

    private var hud: some View {
        HStack(spacing: 8) {
            Menu {
                Button("Archive") { router.open("https://\(host)/archives") }
                Button("Scores") { router.open("/scores") }
                Divider()
                Button("How it works") { learning = true }.disabled(live.game == nil)
                Button("Practice round") { practising = true }
                Toggle("Sound", isOn: $sound.on)
            } label: { QuadPlate(line: live.line, here: live.here) }
                .accessibilityLabel("Quad menu")
            Spacer(minLength: 0)
            corner
        }
        .frame(height: Self.plate)
        .padding(.horizontal, 8)
    }

    @ViewBuilder
    private var corner: some View {
        switch session.who {
        case .unknown: EmptyView()
        case .nobody:
            Button("Sign in", action: signIn).buttonStyle(Pill(small: true))
        case .player(let account):
            if let tickets = account.tickets {
                Button { router.open("/shop") } label: {
                    Tickets(amount: tickets)
                        .font(Look.text(.subheadline, .heavy))
                        .foregroundStyle(Look.paper)
                        .padding(.horizontal, 12)
                        .frame(height: 40)
                        .background(Look.deck2, in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens the shop")
            }
            if let card = account.card {
                Button { router.open("/you") } label: { Avatar(card: card, size: 40) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("You")
            }
        }
    }

    /// An achievement earned on the board is cheered on the board.
    @ViewBuilder
    private var cheers: some View {
        if case .player(let account) = session.who, let card = account.card {
            CheersFor(handle: card.handle, unread: account.unread ?? 0) { await session.refresh() }.id(card.handle)
        }
        #if DEBUG
        if Rehearsal.part == "cheer" { Flash(cheer: Cheers.Cheer(id: "", name: "First pixel", tickets: 25), held: 0.5) }
        #endif
    }

    private var banner: Quad.Banner? { live.game.flatMap { live.now == 0 ? nil : Quad.banner($0.events, now: live.now) } }
    private var running: String? { banner.flatMap { $0.running ? $0.id : nil } }

    /// One slim chip, only while there is something to tell.
    private var chip: QuadChip? {
        if let banner {
            return QuadChip(name: banner.title, detail: banner.detail, clock: banner.countdown, lit: banner.running, go: banner.zone.map { zone in { sight.show(zone) } })
        }
        // Held power-ups and spare charges are out of play, so the screen says so.
        return live.game?.rules.enabled == false ? QuadChip(name: "Arcade rules paused", detail: "One pixel, then wait.") : nil
    }

    // MARK: At the foot of the board

    @ViewBuilder
    private var toast: some View {
        if let said, !said.quiet {
            Text(said.text)
                .font(.system(size: 14, weight: .heavy, design: .rounded))
                .foregroundStyle(Look.ink)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(Look.paper, in: RoundedRectangle(cornerRadius: 12))
                .background(RoundedRectangle(cornerRadius: 12).fill(Look.pit).offset(y: 4))
                .padding(.horizontal, Self.edge)
                .padding(.bottom, 4)
                .allowsHitTesting(false)
                .transition(.offset(y: 8).combined(with: .opacity))
        }
    }

    private var keys: some View {
        HStack(alignment: .bottom, spacing: 8) {
            BackKey { dismiss() }
            Spacer(minLength: 0)
            if spent, let invite {
                ShareLink(item: invite.link, message: Text(invite.text)) {
                    HStack(spacing: 8) {
                        Pixels("person", size: 18)
                        Text("Bring a friend").lineLimit(1)
                    }
                    .font(Look.text(.subheadline, .heavy))
                    .foregroundStyle(Look.ink)
                    .padding(.horizontal, 16)
                    .frame(height: 44)
                    .background(Look.paper, in: Capsule())
                }
                .buttonStyle(.plain)
                .padding(.bottom, 4)
                Spacer(minLength: 0)
            }
            QuadViewKey(sight: sight, ready: live.board != nil) { sight.closer(around: picked) }
        }
        .padding(Self.edge)
    }

    private func dock(_ width: CGFloat, _ foot: CGFloat) -> some View {
        let held = live.now == 0 ? [] : live.game?.me?.powerups ?? []
        let room = Self.share(width, held.count)
        return VStack(spacing: 8) {
            if mixing {
                QuadMixer(mix: mix, dropping: dropping, turn: { mix = $0; color = $0.value }, drop: drop) { (mixing, dropping) = (false, false) }
                    .frame(height: 2 * QuadPaints.tall + QuadMixer.more)
            } else {
                QuadPaints(palette: palette, width: width, color: color, pick: { color = $0; Native.feel("pick"); sound.warm() }, mix: openMixer)
            }
            HStack(alignment: .top, spacing: 8) {
                QuadKey(
                    step: step, words: words, charge: charge, me: live.game?.me, now: live.now, accent: accent, narrow: room.key <= 147,
                    press: step == .signin ? signIn : play
                )
                .frame(width: room.key)
                if !held.isEmpty {
                    QuadSlots(held: held, armed: armed, locked: placing, width: room.slot) {
                        armed = $0
                        Native.feel("pick")
                        sound.warm()
                    }
                }
            }
            .frame(height: 60, alignment: .top)
        }
        .disabled(placing)
        .padding([.top, .horizontal], Self.edge)
        .padding(.bottom, foot)
        .background(Look.deck, in: UnevenRoundedRectangle(topLeadingRadius: Self.deck, topTrailingRadius: Self.deck))
        .overlay(alignment: .top) {
            UnevenRoundedRectangle(topLeadingRadius: Self.deck, topTrailingRadius: Self.deck)
                .strokeBorder(Look.line, lineWidth: 2)
                .padding(.bottom, -4)
                .padding(.horizontal, -2)
                .allowsHitTesting(false)
        }
        .background(UnevenRoundedRectangle(topLeadingRadius: Self.deck, topTrailingRadius: Self.deck).fill(Look.pit).offset(y: -4))
    }

    /// The key and the hand share one row: the power-ups give way first, down to a thumb's width, so the key can always say its words.
    private static func share(_ width: CGFloat, _ held: Int) -> (key: CGFloat, slot: CGFloat) {
        guard held > 0 else { return (width, 0) }
        let n = CGFloat(held)
        let slot = max(44, min(56, (width - 140 - 8 * n) / n))
        return (width - n * (slot + 8), slot)
    }

    // MARK: The state of play

    private var palette: String { live.meta?.palette ?? "default" }
    private var accent: UInt32 { live.meta?.accent.flatMap(Quad.rgb(hex:)) ?? 0x1E2456 }

    private var handle: String? {
        guard case .player(let account) = session.who else { return nil }
        return account.card?.handle
    }

    private var power: Quad.Power? {
        guard let armed, let held = live.game?.me?.powerups, held.indices.contains(armed) else { return nil }
        return held[armed]
    }

    /// The battery is empty: the end of a turn, and the moment to pass the link on.
    private var spent: Bool { handle != nil && live.game?.me?.charges == 0 }
    private var paints: Bool { power == nil || power == .burst }
    private var shield: Quad.Shield? { power == .secondWind ? nil : live.game.flatMap { Quad.shield($0.shields, at: picked, now: live.now) } }

    private var turn: Quad.Turn? {
        guard let game = live.game, game.me != nil, live.now > 0 else { return nil }
        return Quad.turn(game, at: picked, now: live.now, burst: power == .burst)
    }

    private var wait: Double { turn.map { $0.can ? 0 : $0.wait } ?? live.cooldown.left }

    private var charge: Double {
        if let me = live.game?.me, live.now > 0 { return Quad.refill(me, now: live.now) }
        return live.cooldown.span > 0 ? 1 - live.cooldown.left / live.cooldown.span : 1
    }

    private var step: Quad.Step {
        let me = live.game?.me
        return Quad.step(
            loaded: live.board == nil && live.line != .offline || live.line == .loading ? nil : live.line == .live,
            signedOut: session.who == .nobody, placing: placing, wait: paints ? wait : 0, hasCell: power == .secondWind || picked != nil, hasColor: !paints || color != nil,
            blocked: power == .secondWind ? me.map { $0.charges >= $0.cap } ?? false : power != .burst && shield != nil
        )
    }

    private var words: String { Quad.says(step, power: power, free: turn?.free ?? false, wait: wait, shield: shield, now: live.now) }

    // MARK: What a press does

    private func say(_ text: String?, quiet: Bool = false) {
        withAnimation(.easeOut(duration: 0.15)) { said = text.map { Said(text: $0, quiet: quiet) } }
    }

    private func signIn() { router.open("/signin?next=" + "https://\(host)/canvas".escaped) }

    /// Picking a pixel never places one: that is a press of its own. Pressing it again lets it go.
    private func press(_ cell: Quad.Cell?, _ far: Bool) {
        sound.warm()
        guard let cell else { return picked = nil }
        if dropping {
            if !far { take(cell) }
            return
        }
        Native.feel("pick")
        picked = picked == cell ? nil : cell
    }

    /// The mixer opens on the color in hand and changes nothing until it is touched. An empty hand gets the color it shows.
    private func openMixer() {
        Native.feel("pick")
        if let color { if color != mix.value { mix = Quad.Mix(Quad.rgb(color, palette: palette), was: mix) } } else { color = mix.value }
        mixing = true
    }

    private func drop() {
        Native.feel("pick")
        picked = nil // the board has to be clear to read
        dropping.toggle()
        say(dropping ? "Tap a pixel to take its color." : nil)
    }

    private func take(_ cell: Quad.Cell) {
        guard let there = live.board?.color(at: cell) else { return say("Nothing painted there. Tap a colored pixel.") }
        Native.feel("pick")
        color = there
        mix = Quad.Mix(Quad.rgb(there, palette: palette), was: mix)
        dropping = false
        say("Picked up \(Quad.name(there, palette: palette)).")
    }

    private var move: QuadLive.Play? {
        switch power {
        case nil: picked.flatMap { cell in color.map { .pixel(cell, color: $0) } }
        case .burst: picked.flatMap { cell in color.map { .burst(cell, color: $0) } }
        case .shield: picked.map { .shield($0) }
        case .secondWind: .secondWind
        }
    }

    /// The one key does the one thing in hand: place, or the armed power-up.
    private func play() {
        guard !placing, let move, let board = live.board else { return }
        let landing = power == .burst ? reach(board) : picked.map { Quad.Block($0) }
        let paint = color.map { Quad.rgb($0, palette: palette) }
        placing = true
        say(nil)
        sound.warm()
        Task {
            defer { placing = false }
            do {
                switch try await live.send(move) {
                case .placed(let placed):
                    let words = Quad.said(cells: placed.hits.count, placed.game)
                    say(words, quiet: words == Quad.placed)
                    let fell = landing.map { block in paint.map { sight.land(block, $0) } ?? false } ?? false
                    let due = fell ? Quad.Landing.drop : 0
                    sound.play(placed.game?.earned.isEmpty == false ? .earn : .place, after: due)
                    // Felt under the thumb as it hits.
                    DispatchQueue.main.asyncAfter(deadline: .now() + due / 1000) { Native.feel("thud") }
                    // The color stays in hand for the next one; the pixel is let go, so a stray press can't spend another charge on it.
                    (armed, picked) = (nil, nil)
                    Task { await session.refresh() } // a pixel pays tickets; the next one doesn't wait for the count
                case .used(let used):
                    armed = nil
                    sound.play(.earn)
                    Native.feel("win")
                    if let shield = used.shield {
                        picked = nil
                        say("Shield up for \(Quad.countdown(shield.endsAt - used.now)).")
                    } else { say("Second Wind: one charge back.") }
                }
            } catch let refusal as Refusal {
                refused(refusal)
            } catch {}
        }
    }

    private func refused(_ refusal: Refusal) {
        Native.feel("warn")
        if refusal.details.reason == "no_powerup" { armed = nil }
        // An account without a name yet has one more step on the site.
        if refusal.details.reason == "name_required" { return router.open("/start") }
        if refusal.status == 401 { Task { await session.refresh() } }
        if refusal.status == 0 { return say(refusal.message) }
        say(refusal.details.reason.flatMap { QuadArt.refusals[$0] } ?? Quad.refused(refusal.status, cooling: refusal.code == "COOLDOWN_ACTIVE", message: refusal.message))
    }

    #if DEBUG
    /// Goes on to what a picture is taken of (scripts/ios/pictures.mjs, which then looks for the pixel it placed).
    private func rehearse() async {
        guard let part = Rehearsal.part, part != "cheer", live.board != nil else { return }
        try? await Task.sleep(for: .seconds(1)) // the board has to have its place first
        if part == "practice" { return practising = true }
        (picked, color) = (part == "place" ? Quad.Cell(x: 12, y: 8) : Quad.Cell(x: 20, y: 17), 5)
        switch part {
        case "pick": sight.closer(around: picked)
        case "mix": openMixer()
        case "place": play()
        default: break
        }
    }
    #endif

    private func report(_ cell: Quad.Cell) {
        let words = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        if words.isEmpty { return say(Quad.reported(422)) }
        Task { say(await live.report(cell, words)) }
    }
}

/// Where the board will be while it is on its way: a blank one that breathes, three steps down and three back up.
private struct QuadGhost: View {
    let stage: CGSize
    let pads: Quad.Pads
    @Environment(\.accessibilityReduceMotion) private var calm
    private static let cells = 16
    private static let breath = [1, 0.775, 0.55, 0.55, 0.775, 1]

    var body: some View {
        let cell = Quad.fit(width: stage.width - 24, height: stage.height - 24, cols: Self.cells, rows: Self.cells, pads: pads).rounded(.down)
        let side = cell * Double(Self.cells)
        let at = CGPoint(x: Quad.rest(stage.width, side, trail: pads.right), y: Quad.rest(stage.height, side, lead: pads.top, trail: pads.bottom))
        TimelineView(.periodic(from: .now, by: 0.4)) { time in
            let step = Int(time.date.timeIntervalSinceReferenceDate / 0.4) % Self.breath.count
            ZStack {
                Rectangle().fill(Look.pit).offset(x: 8, y: 8)
                Look.night
                Look.paper.opacity(0.14)
                Lines(cells: Self.cells).stroke(Look.night, lineWidth: 1)
            }
            .frame(width: side, height: side)
            .compositingGroup()
            .opacity(calm ? 1 : Self.breath[step])
        }
        .offset(x: at.x, y: at.y)
        .frame(width: stage.width, height: stage.height, alignment: .topLeading)
        .accessibilityElement()
        .accessibilityLabel("Loading the board")
    }

    private struct Lines: Shape {
        let cells: Int

        func path(in rect: CGRect) -> Path {
            Path { path in
                for line in 1 ..< cells {
                    let far = rect.width * CGFloat(line) / CGFloat(cells)
                    path.move(to: CGPoint(x: far, y: 0))
                    path.addLine(to: CGPoint(x: far, y: rect.height))
                    path.move(to: CGPoint(x: 0, y: far))
                    path.addLine(to: CGPoint(x: rect.width, y: far))
                }
            }
        }
    }
}

/// The game's name over its live line. Pressing it opens the game's menu.
private struct QuadPlate: View {
    let line: QuadLive.Line
    let here: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                QuadMark(size: 12)
                Text("QUAD").font(Look.pixel(12))
                PixelShape(rows: ["#####", ".###.", "..#.."]).fill(Look.dim).frame(width: 10, height: 6)
            }
            HStack(spacing: 6) {
                dot
                Text(line == .live ? "LIVE" : line == .offline ? "OFFLINE" : "···").fontWeight(.heavy)
                if let here { Text(here).foregroundStyle(Look.dim).lineLimit(1) }
            }
            .font(.system(size: 11, weight: .bold, design: .rounded))
        }
        .foregroundStyle(Look.paper)
        .padding(.horizontal, 6)
        .frame(height: 44)
        // Its words stay readable over a board that was come close to.
        .background(Look.night.opacity(0.86), in: RoundedRectangle(cornerRadius: 10))
        .contentShape(Rectangle())
    }

    /// Steady while connected; only loading blinks, so a dot caught mid-blink never reads as a dropped line.
    @ViewBuilder
    private var dot: some View {
        let face = Color(hex: line == .live ? 0xFF5C5C : 0xFFB35C)
        if line == .loading {
            TimelineView(.periodic(from: .now, by: 0.53)) { time in
                Rectangle().fill(face).opacity(Int(time.date.timeIntervalSinceReferenceDate / 0.53) % 2 == 0 ? 1 : 0)
            }
            .frame(width: 6, height: 6)
        } else {
            Rectangle().fill(face).frame(width: 6, height: 6)
        }
    }
}

/// An event, announced or running.
struct QuadChip: View {
    let name: String
    let detail: String
    var clock = ""
    var lit = false
    /// Shows where it is on the board, when it is somewhere.
    var go: (() -> Void)?

    var body: some View {
        if let go { Button(action: go) { face }.buttonStyle(.plain).accessibilityHint("Shows the zone") } else { face }
    }

    private var face: some View {
        HStack(spacing: 12) {
            Text(name.uppercased()).font(Look.pixel(10)).fixedSize()
            Text(detail).font(.system(size: 14, design: .rounded)).lineLimit(1)
            if !clock.isEmpty { Text(clock).font(Look.pixel(10)).fixedSize() }
        }
        .foregroundStyle(lit ? Look.ink : Look.paper)
        .padding(.horizontal, 12)
        .frame(height: 32)
        .background(lit ? Look.paper : Look.deck, in: Capsule())
        .background(Capsule().fill(Look.pit).offset(y: 4))
        .padding(.horizontal, 8)
        .accessibilityElement(children: .combine)
    }
}

/// One key for the view, where two fingers do the rest: in to cells a thumb can press, and back out to the whole board.
private struct QuadViewKey: View {
    @ObservedObject var sight: QuadSight
    let ready: Bool
    let closer: () -> Void

    private static let near = ["..###.....", ".#...#....", "#..#..#...", "#.###.#...", "#..#..#...", ".#...#....", "..###.#...", "......##..", ".......##.", "........##"]
    private static let whole = ["####..####", "#........#", "#........#", "#..####..#", "...####...", "...####...", "#..####..#", "#........#", "#........#", "####..####"]

    var body: some View {
        Button { sight.zoomed ? sight.fit() : closer() } label: {
            PixelShape(rows: sight.zoomed ? Self.whole : Self.near)
                .fill(Look.paper)
                .frame(width: 20, height: 20)
                .frame(width: 52, height: 52)
                .background(Look.deck2, in: Circle())
                .overlay(Circle().strokeBorder(Look.line, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .disabled(!ready)
        .accessibilityLabel(sight.zoomed ? "Show the whole board" : "Zoom in")
    }
}

/// The rules in force, in the server's own numbers.
private struct QuadHow: View {
    let game: Quad.Game
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack {
                    Text("How Quad works").font(Look.display(24)).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 8)
                    Button { dismiss() } label: {
                        Pixels("cross", size: 16).foregroundStyle(Look.dim).frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Close")
                }
                ForEach(Array(Quad.told(game).enumerated()), id: \.offset) { _, part in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(part.title).font(Look.text(.headline, .heavy)).accessibilityAddTraits(.isHeader)
                        Text(part.text).foregroundStyle(Color(hex: 0xD9DBEA))
                        ForEach(Array(part.lines.enumerated()), id: \.offset) { _, line in
                            (Text(line.name).fontWeight(.heavy).foregroundStyle(Look.paper) + Text(" " + line.text).foregroundStyle(Color(hex: 0xD9DBEA)))
                        }
                    }
                    .font(Look.text(.subheadline, .medium))
                }
            }
            .foregroundStyle(Look.paper)
            .padding(20)
        }
        .background(Look.deck)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
