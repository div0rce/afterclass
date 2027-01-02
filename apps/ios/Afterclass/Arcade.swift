// The arcade, in Swift: this week's game on a stage that runs up behind the clock and the island, with
// somebody standing on it always, today's Daily, and every game of the season on one shelf. What is shown,
// in what order and in which words is the server's (GET /api/v1/arcade), the same answer the site's /arcade
// is drawn from (docs/IOS.md §1j).
import SwiftUI

struct ArcadeFront: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var still
    @StateObject private var floor = ArcadeFloor()
    @StateObject private var deals = Deals()
    /// The pieces far enough on screen to be given a turn, and the one whose turn it is.
    @State private var seen: Set<String> = []
    @State private var playing: String?
    @State private var played: (last: String?, at: Date) = (nil, .distantPast)
    /// How much of the stage's foot what the character says takes (`StageHost` measures it).
    @State private var said: CGFloat = 0

    private static let top = "top"

    #if DEBUG
    /// Who stands on the stage, and on which game's.
    private struct Stood: Equatable {
        let stand: StageStand
        let cover: String?
    }
    #endif

    private var account: Account? {
        if case .player(let account) = session.who { return account }
        return nil
    }
    private var handle: String? { account?.card?.handle }

    /// Who stands on the stage and what they say there (`StageStand`, the site's rule). The page on its way has a
    /// stage too, so they are there before the games are. Somebody who has played on this phone is likely the one
    /// coming in: their place is kept, and no stranger is shown in it meanwhile.
    private var stand: StageStand {
        let who: StageStand.Who = switch session.who {
        case .player: .player
        case .nobody: .visitor
        case .unknown: .loading
        }
        let page = floor.page
        return StageStand(stage: page.map { $0.top != nil } ?? (floor.refusal == nil), who: who, hint: session.finished, card: floor.note, quad: page?.quad != nil)
    }

    /// How tall the stage stands and where its art does, for what is said on it (`StageFit`). Quad's board runs
    /// on behind it; any other game's picture stands on it, under the bar's keys.
    private func room(_ stand: StageStand, art: CGFloat, clock: CGFloat, width: CGFloat) -> StageFit {
        let said = stand.says == nil ? 0 : Double(said)
        let top = Double(clock) + 56
        guard let cover = floor.page?.top?.cover, cover != "quad" else { return StageFit(.board, tall: Double(art), top: top, said: said) }
        return StageFit(.picture, tall: Double(art), top: top, art: Double(OnStage.stands(cover, art: art, width: width)), said: said)
    }

    var body: some View {
        GeometryReader { glass in
            let clock = glass.safeAreaInsets.top
            // Two fifths of the whole glass is art, and never less than the character needs to stand in.
            let art = max(252, ((glass.size.height + clock + glass.safeAreaInsets.bottom) * 0.4).rounded())
            ScrollViewReader { reader in
                ScrollView {
                    sheet(art: art, clock: clock, width: glass.size.width).id(Self.top)
                }
                .scrollIndicators(.hidden)
                .ignoresSafeArea(edges: .top)
                .onChange(of: router.tops[.arcade]) { withAnimation(still ? nil : .snappy) { reader.scrollTo(Self.top, anchor: .top) } }
                #if DEBUG
                .task {
                    guard let at = Rehearsal.at else { return }
                    // The page has its parts once the games are here, and they stay put once the slot has its line.
                    while floor.page == nil || !floor.slotAsked {
                        guard (try? await Task.sleep(for: .milliseconds(100))) != nil else { return }
                    }
                    guard (try? await Task.sleep(for: .seconds(2))) != nil else { return }
                    reader.scrollTo(at, anchor: .top)
                    Rehearsal.reached(at)
                }
                #endif
            }
            .overlay(alignment: .top) { Dusk(clock: clock).ignoresSafeArea(edges: .top) }
        }
        .background(Look.night.ignoresSafeArea())
        // Runs while the page is up, and starts over for another player or on the way back from a game.
        // The games are asked for at once; what is theirs, when it is known who they are.
        .task(id: session.who == .unknown ? nil : handle ?? "") {
            if session.who == .unknown { await floor.load(nil) } else { await floor.stay(handle) }
        }
        // The bus out of a room drives off once there is something to see (docs/IOS.md §1d).
        .onChange(of: floor.page != nil || floor.refusal != nil, initial: true) { _, there in
            if there { router.arrived(.arcade) }
        }
        .task(id: Turn(on: onScreen, moves: !still && phase == .active)) { await takeTurns() }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await floor.woke(handle) } }
        }
        #if DEBUG
        // The camera holds each picture of the stage to who the app says stands on it (Rehearsal.swift).
        .onChange(of: Stood(stand: stand, cover: floor.page?.top?.cover), initial: true) { _, now in Rehearsal.stood(now.stand, on: now.cover) }
        #endif
        .fullScreenCover(item: $deals.open) { deal in DealCover(deal: deal, handle: handle ?? "", deals: deals) }
        // A deal is one player's: the next one on this phone finds none open.
        .onChange(of: handle) { deals.clear() }
    }

    // MARK: The page

    /// Everything that scrolls, with the keys at its top. The pull on it is its own: iOS's wheel would turn
    /// over the art.
    private func sheet(art: CGFloat, clock: CGFloat, width: CGFloat) -> some View {
        let stood = stand
        let fit = room(stood, art: art, clock: clock, width: width)
        return VStack(spacing: 0) {
            if let page = floor.page {
                season(page, stood, art: art, fit: fit, clock: clock)
            } else if let refusal = floor.refusal {
                Bare(icon: "pad", title: refusal.message, key: "Again") { Task { await floor.load(handle) } }
                    .padding(.horizontal, 24)
                    .padding(.top, clock + 60)
            } else {
                Waiting(art: art)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.bottom, 32)
        // Over the sheet and not in the stage, so the one who stands there is the same one while the games are
        // on their way and once they are here. Cut off at the panel's edge: they come up from behind it.
        .overlay(alignment: .top) {
            if stood.figure != nil {
                StageHost(stand: stood, look: account?.card?.look, quadOnTop: floor.page?.top?.cover == "quad", under: floor.page?.top.map { $0.cover != "quad" } ?? false) {
                    heard(stood)
                } room: { takes in
                    // The stage makes room for what is said, and gives it back.
                    withAnimation(still ? nil : .snappy) { said = takes }
                }
                .frame(height: CGFloat(fit.height), alignment: .bottom)
                .clipped()
            }
        }
        .overlay(alignment: .topTrailing) { BarEnd().padding(.top, clock + 2).padding(.trailing, 16) }
        .overlay(alignment: .topLeading) {
            if floor.pulled { Blocks().padding(.top, clock + 9).padding(.leading, 16) }
        }
        .onGeometryChange(for: Bool.self) { $0.frame(in: .scrollView).minY > 110 } action: { far in
            guard far, !floor.pulled else { return }
            Native.feel("tap")
            Task { await floor.pull(handle) }
        }
    }

    @ViewBuilder
    private func season(_ page: Arcade, _ stand: StageStand, art: CGFloat, fit: StageFit, clock: CGFloat) -> some View {
        if let game = page.top {
            // Whatever game it is, the character says their note from its stage (`StageHost`, over the sheet).
            // Only the places to go to stand off it, each a key of its own, and a sponsor's line.
            OnStage(game: game, art: art, fit: fit, clock: clock, playing: playing == game.key, war: floor.war)
                .onGeometryChange(for: Bool.self, of: Glimpsed.enough) { mark(game.key, $0) }
            Panel(game: game, live: floor.live, skew: floor.skew, places: stand.off == .places ? stand.says : nil, now: floor.now, play: go) { follow($0.address(on: page.quad ?? "")) }
            if stand.off == .ticket, let note = floor.note { band(note, page) }
            Group {
                if let line = floor.slot {
                    SlotTicket(line: line, deals: deals, visit: visit)
                } else if !floor.slotAsked {
                    // Its room is kept, so nothing under it moves when it comes.
                    RoundedRectangle(cornerRadius: 14).fill(Look.deck).frame(height: 96).accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 22)
            .id("slot")
        } else {
            Color.clear.frame(height: clock + 56)
            // No game is on a stage to say it from: the note is a band of its own.
            if stand.off != nil, let note = floor.note { band(note, page) }
        }
        if page.daily { DailyBand(today: floor.today) { go("/daily") }.padding(.top, 26) }
        Text("New game every week.")
            .font(Look.display(26))
            .foregroundStyle(Look.paper)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, 16)
            .padding(.top, 34)
            .padding(.bottom, 18)
            .id("shelf")
        shelf(page.shelf(with: floor.grown).filter { Drawing.has("cover.\($0.cover)") })
        if let played = floor.played {
            let row = played.row(on: page)
            if !row.isEmpty { MostPlayed(row: row, play: go).padding(.top, 40) }
            if played.whatsOn { WhatsOnKey { go("/whats-on") }.padding(.top, 28) }
        }
        if let rivalry = floor.rivalry, rivalry.campuses.count > 1 {
            Standing(rivalry: rivalry).padding(.top, 40).onAppear { Views.count("card.rivalry") }
        }
        Asked { go("/schools") }.padding(.top, 40).id("foot")
    }

    /// A note off the stage (`StageStand.off`): a sponsor's ticket, or the whole band where there is no stage.
    @ViewBuilder
    private func band(_ note: Note, _ page: Arcade) -> some View {
        if note.kind == .sponsor {
            // Someone else's words are never the character's: a sponsor keeps its labeled ticket.
            SlotTicket(line: SlotLine(kind: .sponsor, id: note.id ?? "", text: note.text ?? "", href: note.href ?? "", sponsor: note.sponsor), deals: deals) { floor.acted(); visit($0) }
                .padding(.horizontal, 16)
                .padding(.top, 22)
        } else {
            NoteBand(note: note, look: account?.card?.look, now: floor.now) {
                follow(Self.place(of: note, quad: page.quad))
            } jump: {
                follow($0.address(on: page.quad ?? ""))
            }
        }
    }

    private func shelf(_ games: [Arcade.Cover]) -> some View {
        Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 30) {
            ForEach(Array(stride(from: 0, to: games.count, by: 2)), id: \.self) { at in
                GridRow {
                    ForEach(games[at ..< min(at + 2, games.count)]) { game in
                        ShelfCover(game: game, playing: playing == game.key, skew: floor.skew, play: go)
                            .onGeometryChange(for: Bool.self, of: Glimpsed.enough) { mark(game.key, $0) }
                            .zIndex(playing == game.key ? 1 : 0)
                    }
                    if at + 1 == games.count { Color.clear.gridCellUnsizedAxes([.horizontal, .vertical]) }
                }
            }
        }
        .padding(.horizontal, 16)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("This season's games")
    }

    // MARK: Going

    private func go(_ address: String) {
        Native.feel("tap")
        router.open(address)
    }

    /// Where the character asked them to go.
    private func follow(_ address: String?) {
        guard let address else { return }
        floor.acted()
        go(address)
    }

    /// What they said from the stage was pressed, the bubble or the character.
    private func heard(_ stand: StageStand) {
        guard let note = stand.says else { return }
        follow(Self.place(of: note, quad: floor.page?.quad))
    }

    /// Where a note sends them: an offer to its own page, which names the price and asks for 18 or over itself,
    /// a next step in a game to where the server says it is played, and anything else to Quad.
    private static func place(of note: Note, quad: String?) -> String? {
        switch note.kind {
        case .plus: "/plus"
        case .store: "/store"
        case .game: note.href
        default: quad
        }
    }

    /// A slot's key. Ours open here; a sponsor's goes through our counter and on to their site, in Safari.
    private func visit(_ line: SlotLine) {
        Native.feel("tap")
        guard line.kind == .sponsor else { return router.open(line.href) }
        guard let url = URL(string: line.href, relativeTo: URL(string: "https://\(router.site.root)"))?.absoluteURL, router.site.owns(url) else { return }
        UIApplication.shared.open(url)
    }

    // MARK: Turns

    private struct Turn: Equatable {
        let on: [String]
        let moves: Bool
    }

    /// In page order. Quad's mural moves by itself and a cover on the stage only stands, so those take no turn.
    private var onScreen: [String] {
        guard let page = floor.page else { return [] }
        let stage = [page.top].compactMap { $0 }.filter { Drawing.has("stage.\($0.cover)") }
        return (stage + page.shelf(with: floor.grown)).map(\.key).filter(seen.contains)
    }

    private func mark(_ key: String, _ on: Bool) {
        if on { seen.insert(key) } else { seen.remove(key) }
    }

    /// Started over when what is on screen changes: the next turn is due a beat after the last, never at once.
    private func takeTurns() async {
        let on = onScreen, came = Date()
        guard !still, phase == .active else { return playing = nil }
        while true {
            if playing != nil {
                guard await nap(played.at.addingTimeInterval(Turns.play)) else { return }
                playing = nil
            }
            guard await nap(max(came.addingTimeInterval(Turns.first), played.at.addingTimeInterval(Turns.beat(on.count)))),
                  let next = Turns.next(on, after: played.last) else { return }
            played = (next, Date())
            playing = next
        }
    }

    private func nap(_ until: Date) async -> Bool {
        (try? await Task.sleep(for: .seconds(max(0, until.timeIntervalSinceNow)))) != nil
    }
}

/// Six tenths of a piece on screen is enough to give it a turn.
enum Glimpsed {
    @Sendable static func enough(_ frame: GeometryProxy) -> Bool {
        guard frame.size.height > 0, let glass = frame.bounds(of: .scrollView) else { return false }
        return glass.intersection(CGRect(origin: .zero, size: frame.size)).height >= frame.size.height * 0.6
    }
}

// MARK: - The stage

/// This week's art, from the top of the glass down to the panel. Pulled down it grows; scrolled up it hangs back.
/// Somebody stands at its near end (`StageHost`): Quad's board runs on behind them and behind what they say. A
/// scene or a cover moves over, so they are never stood on top of it, and stands on what they say, so it is
/// never talked over either (`StageFit`).
private struct OnStage: View {
    let game: Arcade.Cover
    /// The stage with nothing said on it, and as it stands now.
    let art: CGFloat
    let fit: StageFit
    let clock: CGFloat
    let playing: Bool
    let war: War
    @Environment(\.accessibilityReduceMotion) private var still

    private var height: CGFloat { CGFloat(fit.height) }

    /// How tall a game's picture stands: a drawn scene, beside whoever is on the stage, or its cover propped up.
    static func stands(_ cover: String, art: CGFloat, width: CGFloat) -> CGFloat {
        Drawing.has("stage.\(cover)") ? max(0, width - StageHost.column) / 2 : art * 0.68 + 18
    }

    var body: some View {
        GeometryReader { frame in
            let y = frame.frame(in: .scrollView).minY
            scene(frame.size, live: y > -height)
                .frame(width: frame.size.width, height: height)
                .clipped()
                .scaleEffect((height + max(0, y)) / height, anchor: .bottom)
                .offset(y: still ? 0 : max(0, -y) * 0.3)
        }
        .frame(height: height)
        .overlay(alignment: .bottom) {
            // Quad's red paints itself up into the board.
            if game.cover == "quad" { Dissolve(color: Drawing.color("cover.quad")) }
        }
        // Under the bar's keys, and only over the campus's own placements: what is being played.
        .overlay(alignment: .topTrailing) {
            if game.cover == "quad", case .campus(let board) = war {
                Text(board.note)
                    .font(Look.text(.footnote, .heavy))
                    .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    .foregroundStyle(Look.ink)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Look.paper, in: RoundedRectangle(cornerRadius: 8))
                    .padding(.top, clock + 50)
                    .padding(.trailing, 16)
            }
        }
    }

    @ViewBuilder
    private func scene(_ size: CGSize, live: Bool) -> some View {
        let color = Drawing.color("cover.\(game.cover)")
        if game.cover == "quad" {
            MuralStage(live: live, war: war)
        } else if Drawing.has("stage.\(game.cover)") {
            // The whole scene stands on the panel, or on what is said, clear of the clock and beside whoever
            // stands there: its frame hangs below its foot by as much as there is over it.
            let foot = height - CGFloat(fit.lift)
            Drawing("stage.\(game.cover)", playing: playing)
                .frame(height: max(foot, 2 * foot - Self.stands(game.cover, art: art, width: size.width)))
                .frame(height: height, alignment: .top)
                .padding(.leading, StageHost.column)
                .background(color)
        } else {
            // A game with no scene yet: its cover, propped up whole.
            ZStack(alignment: .bottom) {
                Look.deck2
                Drawing("cover.\(game.cover)")
                    .aspectRatio(3.0 / 4.0, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                    .background(RoundedRectangle(cornerRadius: 14).fill(Look.ink).offset(x: 8, y: 8))
                    .rotationEffect(.degrees(3))
                    .frame(height: art * 0.68)
                    .padding(.bottom, 18 + CGFloat(fit.lift))
                    .padding(.leading, StageHost.column)
            }
        }
    }
}

/// What this week's game is, and the one key that plays it.
private struct Panel: View {
    let game: Arcade.Cover
    let live: GameLive.Line?
    let skew: TimeInterval
    /// The note on the stage, when it lists places.
    let places: Note?
    let now: Date
    let play: (String) -> Void
    let jump: (Note.Place) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let when = game.when { Text(when).font(Look.text(.subheadline, .heavy)).padding(.bottom, 8) }
            name
            Text(game.tagline).font(Look.text()).padding(.top, 12)
            if let url = game.url {
                Button("Play now") { play(url) }.buttonStyle(Big()).padding(.top, 18)
                if let live { LiveLine(line: live, ink: Drawing.ink("cover.\(game.cover)")).padding(.top, 14) }
            } else if let opens = game.opensAt.flatMap(Times.date) {
                HStack(spacing: 6) {
                    Text("Starts in")
                    Countdown(until: opens, skew: skew, label: "\(game.name) starts in")
                }
                .font(Look.text(.title3, .heavy))
                .padding(.top, 18)
            }
            if let places, !places.places.isEmpty { Places(note: places, now: now, jump: jump).padding(.top, 20) }
        }
        .foregroundStyle(Drawing.ink("cover.\(game.cover)"))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .padding(.top, 18)
        .padding(.bottom, 24)
        .background(Drawing.color("cover.\(game.cover)"))
    }

    @ViewBuilder
    private var name: some View {
        if Drawing.has("wordmark.\(game.cover)") {
            Drawing("wordmark.\(game.cover)")
                .frame(width: 252, height: 252 * 5.4 / 23.4)
                .accessibilityElement()
                .accessibilityLabel(game.name)
                .accessibilityAddTraits(.isHeader)
        } else {
            Text(game.name).font(Look.display(44)).lineLimit(1).minimumScaleFactor(0.4).accessibilityAddTraits(.isHeader)
        }
    }
}

/// A real count of the people here, or when everybody is asked to come.
private struct LiveLine: View {
    let line: GameLive.Line
    let ink: Color
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var low = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Rectangle()
                .fill(line.counts || line.lit ? Look.good : ink.opacity(0.55))
                .frame(width: 8, height: 8)
                .opacity(line.lit && low ? 0.35 : 1)
                .animation(line.lit && !still ? .easeInOut(duration: 0.8).repeatForever(autoreverses: true) : nil, value: low)
                .onAppear { low = line.lit && !still }
            Text(line.text).font(Look.text(.subheadline, .heavy)).monospacedDigit()
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(line.label)
    }
}

/// "6d 16h 42m 05s", on the server's clock.
private struct Countdown: View {
    let until: Date
    let skew: TimeInterval
    let label: String

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            let left = Times.Left(until: until, now: time.date.addingTimeInterval(skew))
            Text(left.short)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .accessibilityLabel("\(label) \(left.days) days \(left.hours) hours \(left.minutes) minutes")
        }
    }
}

/// The big key: white, on a hard shadow in ink.
private struct Big: ButtonStyle {
    var size: CGFloat = 22
    var depth: CGFloat = 6
    var wide = true

    func makeBody(configuration: Configuration) -> some View {
        let down = configuration.isPressed
        configuration.label
            .font(Look.display(size))
            .textCase(.uppercase)
            .lineLimit(1)
            .foregroundStyle(Look.ink)
            .padding(.horizontal, wide ? 20 : 16)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: wide ? 56 : 44)
            .background(.white, in: Capsule())
            .offset(y: down ? depth : 0)
            .background(Capsule().fill(Look.ink).offset(y: depth))
            .padding(.bottom, depth)
            .contentShape(Rectangle())
    }
}

/// The panel's color, taking the board over cell by cell from below. Always the same cells.
private struct Dissolve: View {
    let color: Color
    /// How much of each row is taken, from the bottom up.
    private static let rows = [0.86, 0.66, 0.44, 0.26, 0.13, 0.05]
    private static let cell: CGFloat = 6

    var body: some View {
        Canvas { context, size in
            let lots = Mural.seeded(5)
            var taken = Path()
            for (row, share) in Self.rows.enumerated() {
                for column in 0 ..< Int((size.width / Self.cell).rounded(.up)) where lots() < share {
                    taken.addRect(CGRect(x: CGFloat(column) * Self.cell, y: size.height - CGFloat(row + 1) * Self.cell, width: Self.cell, height: Self.cell))
                }
            }
            context.fill(taken, with: .color(color))
        }
        .frame(height: CGFloat(Self.rows.count) * Self.cell)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Night over the clock and the island, thinning out below them, so the time reads over any art and nothing is cut off there.
private struct Dusk: View {
    let clock: CGFloat

    var body: some View {
        LinearGradient(stops: [
            .init(color: Look.night.opacity(0.82), location: 0),
            .init(color: Look.night.opacity(0.72), location: 0.45),
            .init(color: Look.night.opacity(0.34), location: 0.72),
            .init(color: Look.night.opacity(0), location: 1),
        ], startPoint: .top, endPoint: .bottom)
            .frame(height: max(32, clock * 1.55))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Three pixels taking turns, beside the island, while a pull is answered.
private struct Blocks: View {
    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.18)) { time in
            let at = Int(time.date.timeIntervalSinceReferenceDate / 0.18) % 3
            HStack(spacing: 4) {
                ForEach(0 ..< 3, id: \.self) { n in Look.ticket.opacity(n == at ? 1 : 0.3).frame(width: 9, height: 9) }
            }
            .padding(8)
            .background(Look.deck)
        }
        .accessibilityElement()
        .accessibilityLabel("Loading")
    }
}

/// The page's own shapes while it is on the way.
private struct Waiting: View {
    let art: CGFloat

    var body: some View {
        VStack(spacing: 0) {
            Look.deck.frame(height: art)
            Look.deck2.frame(height: 250)
            HStack(spacing: 12) {
                ForEach(0 ..< 2, id: \.self) { _ in RoundedRectangle(cornerRadius: 14).fill(Look.deck).aspectRatio(3.0 / 4.0, contentMode: .fit) }
            }
            .padding(.horizontal, 16)
            .padding(.top, 40)
        }
        .accessibilityElement()
        .accessibilityLabel("Loading")
    }
}

// MARK: - Below the stage

/// Today's Daily, from edge to edge: its crowd, its name and its key. The whole band is the key.
private struct DailyBand: View {
    let today: DailyKey
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack(spacing: 12) {
                Drawing("daily.band").frame(maxWidth: 260)
                Text("Daily").font(Look.display(32)).textCase(.uppercase).lineLimit(1).fixedSize()
                if today.key {
                    // Drawn as a key: a press anywhere on the band is a press on it.
                    Text(today.text).font(Look.display(16)).textCase(.uppercase).lineLimit(1).fixedSize()
                        .padding(.horizontal, 16)
                        .frame(height: 44)
                        .background(.white, in: RoundedRectangle(cornerRadius: 14))
                        .background(RoundedRectangle(cornerRadius: 14).fill(Look.ink).offset(y: 5))
                        .padding(.bottom, 5)
                } else {
                    Text(today.text).font(Look.text(.subheadline, .heavy)).multilineTextAlignment(.trailing).frame(maxWidth: 84, alignment: .trailing)
                }
            }
            .foregroundStyle(Look.ink)
            .padding(.trailing, 16)
            .frame(maxWidth: .infinity)
            .frame(height: 104)
            .background(Color(hex: Art.room("daily").color))
            .contentShape(Rectangle())
        }
        .buttonStyle(Dip())
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityLabel("Today's Daily. \(today.text)")
    }
}

/// A picture that is a key gives a little under the finger.
private struct Dip: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// One game on the shelf: its cover, where it stands and its line. Only one that can be played is a key.
private struct ShelfCover: View {
    let game: Arcade.Cover
    let playing: Bool
    let skew: TimeInterval
    let play: (String) -> Void
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let url = game.url {
                Button { play(url) } label: { cover }
                    .buttonStyle(Dip())
                    .accessibilityLabel("Play \(game.name)")
            } else {
                cover.accessibilityElement().accessibilityLabel(game.name)
            }
            if let when = game.when { Text(when).font(Look.display(18)).foregroundStyle(Look.paper).padding(.top, 12) }
            Text(game.tagline).font(Look.text(.subheadline, .medium)).foregroundStyle(Look.dim).padding(.top, 3)
            if let opens = game.opensAt.flatMap(Times.date) {
                Countdown(until: opens, skew: skew, label: "\(game.name) is out in")
                    .font(Look.text(.subheadline, .heavy))
                    .foregroundStyle(Look.paper)
                    .padding(.top, 6)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// On its turn it is lifted off the page, with its own color under it.
    private var cover: some View {
        Drawing("cover.\(game.cover)", playing: playing)
            .aspectRatio(3.0 / 4.0, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .background(RoundedRectangle(cornerRadius: 14).fill(Drawing.color("cover.\(game.cover)")).offset(x: playing ? 8 : 0, y: playing ? 8 : 0))
            .rotationEffect(.degrees(playing ? -1.2 : 0))
            .offset(x: playing ? -5 : 0, y: playing ? -6 : 0)
            .animation(still ? nil : .spring(duration: 0.3, bounce: 0.4), value: playing)
    }
}

/// The arcade's own covers in the order of how many different people played each this week.
private struct MostPlayed: View {
    let row: [TopPlayed.Row]
    let play: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Top played this week").font(Look.text(.title3, .heavy)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader).padding(.horizontal, 16)
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    ForEach(row) { game in
                        VStack(alignment: .leading, spacing: 8) {
                            if let url = game.url {
                                Button { play(url) } label: { cover(game) }.buttonStyle(Dip()).accessibilityLabel("Play \(game.name)")
                            } else {
                                cover(game).accessibilityElement().accessibilityLabel(game.name)
                            }
                            Text("\(game.players.said) played").font(Look.text(.subheadline, .bold)).foregroundStyle(Look.dim)
                        }
                        .frame(width: 140)
                    }
                }
                .padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func cover(_ game: TopPlayed.Row) -> some View {
        Group {
            if game.id == "daily" {
                // It has a band of its own over the page and no cover: its crowd under its name.
                Color(hex: Art.room("daily").color)
                    .overlay(alignment: .bottom) { Drawing("daily.scene").aspectRatio(2, contentMode: .fill) }
                    .overlay(alignment: .topLeading) { Text("Daily").font(Look.display(28)).textCase(.uppercase).foregroundStyle(Look.ink).lineLimit(1).padding(10) }
            } else {
                Drawing("cover.\(game.id)")
            }
        }
        .aspectRatio(3.0 / 4.0, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }
}

/// The way to what the campus has on: three posters and its name.
private struct WhatsOnKey: View {
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack(spacing: 20) {
                Drawing("whats-on").aspectRatio(300.0 / 116.0, contentMode: .fit).frame(width: 180)
                Text("What's on").font(Look.text(.title3, .heavy)).foregroundStyle(Look.paper)
            }
            .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(Dip())
        .padding(.horizontal, 16)
    }
}

/// This week's points by campus. Only ever with a real rival in it.
private struct Standing: View {
    let rivalry: Rivalry

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Campus rivalry").font(Look.display(24)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
            Text("This week's points, every game. Resets \(rivalry.resets(.current)).").font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim)
            ForEach(Array(zip(rivalry.campuses, rivalry.shares)), id: \.0.id) { campus, share in
                let lead = campus.rank == 1
                VStack(alignment: .leading, spacing: 5) {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text("#\(campus.rank)").font(Look.display(16)).foregroundStyle(lead ? Look.ticket : Look.dim)
                        Text(campus.name).lineLimit(1)
                        Spacer(minLength: 8)
                        Text("\(campus.points.said) pts").monospacedDigit().fixedSize()
                    }
                    .font(Look.text(.body, .heavy))
                    .foregroundStyle(Look.paper)
                    GeometryReader { room in
                        Look.deck2.overlay(alignment: .leading) { (lead ? Look.ticket : Look.dim).frame(width: room.size.width * share) }
                    }
                    .frame(height: 10)
                    Text(Words.some(campus.players, "player")).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 22)
        .background(Look.deck)
    }
}

/// For a student whose school is not here yet: after the games, never ahead of them.
private struct Asked: View {
    let ask: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            (Text("Don't see your school?").foregroundStyle(Look.paper).fontWeight(.heavy)
                + Text(" Ask for it. Every student who asks is counted.").foregroundStyle(Look.dim))
                .font(Look.text(.body, .semibold))
            Button("Bring Afterclass to your campus", action: ask).buttonStyle(Pill(face: Look.paper, small: true))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
    }
}
