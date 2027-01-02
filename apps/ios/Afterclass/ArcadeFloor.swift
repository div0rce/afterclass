// What the arcade has heard from the server, and when it asks again. The page (`Arcade.swift`) only draws it.
import SwiftUI

@MainActor
final class ArcadeFloor: ObservableObject {
    private struct Today: Decodable {
        let status: String
        let closesAt: String?
    }
    private struct Shown: Encodable { let quad, slot: Bool; let games = true }

    @Published private(set) var page: Arcade?
    /// The covers only a player of 18 or over is sent (ADR-0050). Empty for everybody else, who is told nothing of it.
    @Published private(set) var grown: [Arcade.Cover] = []
    /// Why there is no page. One that is up stays up.
    @Published private(set) var refusal: Refusal?
    @Published private(set) var note: Note?
    @Published private(set) var slot: SlotLine?
    /// The slot was asked, whatever it said: its room is given back when there is no line.
    @Published private(set) var slotAsked = false
    @Published private(set) var live: GameLive.Line?
    @Published private(set) var today = DailyKey(status: nil)
    @Published private(set) var rivalry: Rivalry?
    @Published private(set) var played: TopPlayed?
    @Published private(set) var war = War.asked
    /// The server's clock less the phone's, in seconds. Countdowns run on it, so a phone set wrong opens nothing early.
    @Published private(set) var skew: TimeInterval = 0
    /// A pull on the page is being answered.
    @Published private(set) var pulled = false

    private var player: String?
    private var decision: String?
    private var closes: Date?
    /// The next moment the page itself changes: a game opens, or today's Daily closes.
    private var due: Date?
    private var slotTurn = SlotTurn()
    private var asked = Date.distantPast
    /// The page on its way. It belongs to nobody's visit: a player who looks in and leaves before it is here finds
    /// it next time, where one asked for anew at every visit never came on a slow line.
    private var coming: Task<Arcade, any Error>?

    var now: Date { Date().addingTimeInterval(skew) }

    /// For as long as the page is up: everything at once, then the live line twice a minute, and everything
    /// again when something opens or closes.
    func stay(_ player: String?) async {
        slotTurn.up()
        await load(player)
        while !Task.isCancelled {
            let wait = min(30, max(1, (due?.timeIntervalSince(now) ?? 30) + 1))
            guard (try? await Task.sleep(for: .seconds(wait))) != nil else { return }
            if let due, now >= due { await load(player) } else { await readLive() }
        }
    }

    /// The app is in front again. It says so on its way up too, when all of this was asked a moment ago.
    func woke(_ player: String?) async {
        if Date().timeIntervalSince(asked) > 5 { await load(player) }
    }

    func pull(_ player: String?) async {
        guard !pulled else { return }
        pulled = true
        // Long enough to be seen, however fast the answer.
        async let seen: Void? = try? Task.sleep(for: .milliseconds(600))
        await load(player)
        _ = await seen
        pulled = false
    }

    func load(_ player: String?) async {
        if player != self.player {
            // What the last player was told is not for the next one.
            (note, decision, closes, today, grown, war) = (nil, nil, nil, DailyKey(status: nil), [], .asked)

            self.player = player
        }
        asked = Date()
        do {
            let answer = try await lineup()
            skew = answer.now / 1000 - Date().timeIntervalSince1970
            if page != answer { page = answer }
            refusal = nil
        } catch let said as Refusal {
            refusal = said
            due = now.addingTimeInterval(30)
            return
        } catch { return }
        // Left meanwhile: what is theirs is asked for by the visit that is still here.
        guard !Task.isCancelled, player == self.player else { return }
        async let note: Void = readNote()
        async let slot: Void = readSlot()
        async let live: Void = readLive()
        async let today: Void = readToday()
        async let rivalry: Void = readRivalry()
        async let played: Void = readPlayed()
        async let grown: Void = readGrown()
        async let war: Void = readWar()
        _ = await (note, slot, live, today, rivalry, played, grown, war)

        let ahead = ([page?.top].compactMap { $0 } + (page?.shelf ?? [])).compactMap { $0.opensAt.flatMap(Times.date) } + [closes].compactMap { $0 }
        due = ahead.filter { $0 > now }.min()
    }

    /// The games, asked for once however many are waiting. The answer is the same for everybody.
    private func lineup() async throws -> Arcade {
        let task = coming ?? Task { try await API.shared.get("/api/v1/arcade") }
        coming = task
        defer { if coming == task { coming = nil } }
        return try await task.value
    }

    /// The player followed what their character said. Told once; a failure is nobody's problem.
    func acted() {
        guard let decision else { return }
        self.decision = nil
        Task { let _: Nothing? = try? await API.shared.send("POST", "/api/v1/next/\(decision.escaped)/acted", body: [String: String]()) }
    }

    private func readNote() async {
        guard let player, let page else { return }
        #if DEBUG
        // A note given on the launch line stands in for the server's, so every kind can be photographed on the stage
        // (Rehearsal.swift). Nothing was decided, so nothing is told of it being followed.
        if let given = Rehearsal.note { return (note, decision) = (given.card, nil) }
        #endif
        let shown = Shown(quad: page.quad != nil, slot: page.top != nil)
        guard let answer: Note.Answer = try? await API.shared.send("POST", "/api/v1/next", body: shown), player == self.player else { return }
        (note, decision) = (answer.card, answer.decisionId)
    }

    private func readSlot() async {
        guard slotTurn.take(page?.top != nil, left: Task.isCancelled) else { return }
        do {
            let answer: SlotLine.Answer = try await API.shared.send("POST", "/api/v1/slots/game", body: [String: String]())
            slot = answer.line
            slotAsked = true
        } catch is CancellationError {
        } catch { slotAsked = true }
    }

    private func readLive() async {
        guard let game = page?.top, game.url != nil else { return live = nil }
        guard let answer: GameLive.All = try? await API.shared.get("/api/v1/games/live") else { return }
        let line = answer.games.first { $0.id == game.cover }?.line(now: Date(timeIntervalSince1970: answer.now / 1000), zone: .current)
        if line != live { live = line }
    }

    private func readToday() async {
        guard let player, page?.daily == true else { return }
        do {
            let answer: Today = try await API.shared.get("/api/v1/daily")
            guard player == self.player else { return }
            (today, closes) = (DailyKey(status: answer.status), answer.closesAt.flatMap(Times.date))
        } catch let said as Refusal {
            if player == self.player { today = DailyKey(status: nil, refused: said.status) }
        } catch {}
    }

    private func readGrown() async {
        guard let player else { return }
        guard let answer: Arcade.Grown = try? await API.shared.get("/api/v1/arcade/adults"), player == self.player else { return }
        if grown != answer.shelf { grown = answer.shelf }
    }

    private func readPlayed() async {
        guard let answer: TopPlayed = try? await API.shared.get("/api/v1/arcade/top") else { return }
        played = answer
    }

    /// Whose war stands on Quad's stage. Asked once a player: a board that is up is not swapped for another.
    private func readWar() async {
        guard page?.top?.cover == "quad", war == .asked else { return }
        // A slow line gets the made-up war rather than an empty stage.
        let late = Task {
            try await Task.sleep(for: .seconds(2))
            if war == .asked { war = .made }
        }
        defer { late.cancel() }
        let player = player
        let answer: CampusWar.Answer? = try? await API.shared.get("/api/v1/quad/war")
        guard !Task.isCancelled, player == self.player, war == .asked else { return }
        war = answer?.war.flatMap(CampusWar.init).map(War.campus) ?? .made
    }

    private func readRivalry() async {
        guard let answer: Rivalry = try? await API.shared.get("/api/v1/rivalry") else { return }
        rivalry = answer
    }
}
