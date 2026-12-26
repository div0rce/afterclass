// Quad's line to the server: the board, the player's battery, the events, and every placement. The live
// line is opened before the board is read, so nothing that happens in between is lost (docs/REALTIME.md),
// and every answer goes through the same ledger (`Quad.Ledger`). The server decides; this only holds what it said.
import Combine
import Foundation
import WebKit

@MainActor
final class QuadLive: ObservableObject {
    enum Line { case loading, live, offline }

    /// What a press of the one key sends.
    enum Play: Equatable {
        case pixel(Quad.Cell, color: Int)
        case burst(Quad.Cell, color: Int)
        case shield(Quad.Cell)
        case secondWind
    }

    /// What came of it.
    enum Answer {
        case placed(Quad.Placed)
        case used(Quad.Used)
    }

    @Published private(set) var line: Line = .loading
    @Published private(set) var meta: Quad.Meta?
    /// Nothing until the board has been read once.
    @Published private(set) var board: Quad.Ledger?
    @Published private(set) var game: Quad.Game?
    /// The server's clock, once a second while something counts down. 0 until it has said what time it is.
    @Published private(set) var now: Quad.Instant = 0
    /// The plain wait, on a board played without a battery.
    @Published private(set) var cooldown: (left: Double, span: Double) = (0, 0)
    @Published private(set) var here: String?
    /// The wait just ended.
    let ready = PassthroughSubject<Void, Never>()

    let host: String
    private let site: Site
    private let api: API
    private var ledger = Quad.Ledger(width: 0, height: 0)
    private var socket: URLSessionWebSocketTask?
    private var reading: Task<Void, Never>?
    /// Something asked for the board while it was being read.
    private var more = false
    private var nap: Task<Void, Never>?
    private var tries = 0
    private var heard = Date.distantPast
    private var again: Task<Void, Never>?
    /// The server's clock less this phone's, in ms, so a wrong phone clock changes nothing.
    private var offset: Double = 0
    private var cools: Date?
    private var intent: (play: Play, key: String)?

    init(host: String, site: Site = .current) {
        self.host = host
        self.site = site
        api = API(site: site, host: host)
    }

    private static let path = "/api/v1/canvas/current"

    // MARK: On the line

    /// Holds the line for as long as the screen is up: `task` ends it when the screen goes, or the app does.
    func run() async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.hold() }
            group.addTask { await self.tick() }
            group.addTask { await self.count() }
        }
        socket?.cancel(with: .goingAway, reason: nil)
        (socket, reading, again) = (nil, nil, nil)
        line = .loading // what is seen on the way back in is the board as it was
    }

    private func hold() async {
        tries = 0
        while !Task.isCancelled {
            try? await sit()
            if Task.isCancelled { return }
            tries += 1
            // One quick drop is nobody's business. A board that never came, or a second miss, is said.
            if board == nil || tries > 1 { line = .offline }
            let wait = Task { _ = try? await Task.sleep(for: .seconds(Quad.patience(after: tries, chance: .random(in: 0.2 ... 1)))) }
            nap = wait
            await withTaskCancellationHandler { await wait.value } onCancel: { wait.cancel() }
        }
    }

    /// Straight to another try, from a press.
    func retry() {
        line = .loading
        nap?.cancel()
    }

    /// One stay on the line, from the board's name to the line going quiet.
    private func sit() async throws {
        let found: Quad.Meta = try await through { try await self.api.get(Self.path) }
        if found.id != meta?.id || found.width != ledger.width || found.height != ledger.height {
            ledger = Quad.Ledger(width: found.width, height: found.height)
            board = nil
        }
        meta = found
        ledger.stale()
        again?.cancel()
        Task { await self.reload() }

        let socket = try await api.socket(Self.path + "/ws")
        self.socket?.cancel()
        self.socket = socket
        defer {
            socket.cancel(with: .goingAway, reason: nil)
            reading?.cancel()
            reading = nil
        }
        socket.resume()
        let watch = Task { await self.watch(socket) }
        defer { watch.cancel() }
        do {
            try await withTaskCancellationHandler {
                try await listen(to: socket, on: found)
            } onCancel: {
                socket.cancel(with: .goingAway, reason: nil)
            }
        } catch {
            // No line, but a board can still be shown and played on.
            if board == nil, !Task.isCancelled { try await read(found) }
            throw error
        }
    }

    private func listen(to socket: URLSessionWebSocketTask, on found: Quad.Meta) async throws {
        let ask = String(decoding: try JSONEncoder().encode(["type": "SubscribeCanvas", "canvasId": found.id]), as: UTF8.self)
        try await socket.send(.string(ask))
        while true {
            guard case .string(let text) = try await socket.receive(), let said = Quad.Message(text) else { continue }
            heard = Date()
            switch said {
            case .subscribed(let id):
                guard id == found.id else { throw Refusal.unread }
                tries = 0
                line = board == nil ? .loading : .live
                fetch(found)
            case .cell(let delta): take(delta, on: found)
            case .reread: fetch(found)
            // Another board stands here now: come in again, from the start.
            case .replaced: throw Refusal.unread
            case .event(let event): game?.take(event); plan()
            case .cancelled(let id): game?.drop(event: id); plan()
            case .shield(let shield): game?.take(shield)
            case .rules: after(.random(in: 0 ... 3))
            }
        }
    }

    /// A phone in a tunnel hears nothing, not even that the line is gone. So the line is asked every 15 seconds, and
    /// one that never opened by then is given up too.
    private func watch(_ socket: URLSessionWebSocketTask) async {
        heard = .distantPast
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(15))
            if Task.isCancelled { return }
            if Date().timeIntervalSince(heard) > 45 { return socket.cancel(with: .abnormalClosure, reason: nil) }
            socket.sendPing { [weak self] error in
                guard error == nil else { return }
                Task { @MainActor in self?.heard = Date() }
            }
        }
    }

    // MARK: The board

    private func take(_ delta: Quad.Delta, on found: Quad.Meta) {
        switch ledger.take(delta) {
        case .painted: board = ledger
        case .behind: fetch(found)
        case .known, .kept: break
        }
    }

    /// One read at a time; what asks meanwhile gets one more after it, since that one may be too early.
    private func fetch(_ found: Quad.Meta) {
        ledger.stale()
        more = reading != nil
        if more { return }
        let socket = socket
        reading = Task {
            // Without its board the line is no use: let go, and come in again.
            do { try await read(found) } catch { socket?.cancel(with: .goingAway, reason: nil) }
            if !Task.isCancelled { reading = nil }
        }
    }

    private func read(_ found: Quad.Meta) async throws {
        for turn in 0 ..< 5 {
            if turn > 0 { try await Task.sleep(for: .seconds(Quad.patience(after: turn, chance: .random(in: 0.2 ... 0.6)))) }
            more = false
            let snapshot: Quad.Snapshot = try await api.get(Self.path + "/snapshot")
            try Task.checkCancellation()
            guard meta?.id == found.id else { throw CancellationError() }
            let whole = ledger.load(snapshot)
            board = ledger
            if socket?.state == .running { line = .live }
            if whole, !more { return }
            ledger.stale()
        }
        throw Refusal.unread
    }

    /// Who painted a cell, newest first: every page of it, and the same pixel's own color with each.
    func story(of cell: Quad.Cell) async -> [Quad.Story.Entry]? {
        var all: [Quad.Story.Entry] = []
        var cursor: String?
        repeat {
            let more = cursor.map { "&cursor=\($0.escaped)" } ?? ""
            guard let page: Quad.Story = try? await api.get(Self.path + "/pixels/\(cell.x)/\(cell.y)/history?limit=200\(more)") else { return nil }
            all += page.data
            cursor = page.page?.nextCursor
        } while cursor != nil && all.count < 1000
        return all.reversed()
    }

    // MARK: The player

    /// Where the player stands. A failed ask keeps what we knew.
    func reload() async {
        guard let next: Quad.Game = try? await api.get(Self.path + "/game") else { return }
        offset = next.now - Date().timeIntervalSince1970 * 1000
        game = next
        now = next.now
        plan()
    }

    /// A player back from before may still be waiting for the last pixel, on a board without a battery.
    func ask() async {
        await reload()
        if let wait: Quad.Cooldown = try? await api.get(Self.path + "/cooldown"), wait.remainingMs > 0 { cool(wait.remainingMs, of: wait.cooldownMs) }
    }

    /// Ask again when a charge lands or an event starts or ends: the refill times change there. Spread over 3
    /// seconds, so a whole campus never asks in the same one.
    private func plan() {
        guard let game, let at = Quad.refresh(game, now: clock) else { return }
        after(min(at - clock, 3_600_000) / 1000 + 0.3 + .random(in: 0 ... 3))
    }

    private func after(_ seconds: Double) {
        again?.cancel()
        again = Task {
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { await reload() }
        }
    }

    private var clock: Quad.Instant { Date().timeIntervalSince1970 * 1000 + offset }

    private func tick() async {
        while !Task.isCancelled {
            if game != nil { now = clock }
            if let ends = cools {
                cooldown.left = max(0, ends.timeIntervalSinceNow * 1000)
                if cooldown.left == 0 {
                    cools = nil
                    if game?.me == nil { ready.send() }
                }
            }
            try? await Task.sleep(for: .seconds(1))
        }
    }

    private func cool(_ left: Double, of span: Double? = nil) {
        cools = Date(timeIntervalSinceNow: left / 1000)
        cooldown = (left, max(left, span ?? left))
    }

    private func stand(_ me: Quad.Me, _ at: Quad.Instant?) {
        if let at { offset = at - Date().timeIntervalSince1970 * 1000 }
        game?.me = me
        now = clock
        plan()
    }

    // MARK: Playing

    /// One press, one command: pressed again after a lost answer, it goes out under the same key, so nothing is
    /// ever paid for twice.
    func send(_ play: Play) async throws -> Answer {
        struct Command: Encodable { var at: Quad.Cell?; var color: Int?; var use: String? }
        let key = intent?.play == play ? intent!.key : UUID().uuidString.lowercased()
        intent = (play, key)
        let headers = ["Idempotency-Key": key]
        let on = meta
        do {
            switch play {
            case .pixel(let cell, let color), .burst(let cell, let color):
                var command = Command(at: cell, color: color)
                if case .burst = play { command.use = "burst" }
                let placed: Quad.Placed = try await api.send("POST", Self.path + "/pixels", body: command, headers: headers)
                intent = nil
                if let on, on.id == meta?.id {
                    for hit in placed.hits { take(Quad.Delta(at: hit.at, color: placed.color, seq: hit.seq), on: on) }
                }
                if let me = placed.game?.me { stand(me, placed.game?.now) } else if game?.me != nil { after(0) } else if placed.cooldownMs > 0 { cool(placed.cooldownMs) }
                return .placed(placed)
            case .shield(let cell):
                return try await use("/shields", Command(at: cell), headers)
            case .secondWind:
                return try await use("/powerups/second-wind", Command(), headers)
            }
        } catch let refusal as Refusal {
            if Quad.settled(refusal.status) { intent = nil }
            // The server knows better than the screen did: with a battery, ask where it stands; without one, wait as told.
            if game?.me != nil, refusal.status == 409 || refusal.status == 429 { after(0) } else if let wait = refusal.details.retryAfterMs, wait > 0 { cool(wait) }
            throw refusal
        }
    }

    private func use(_ path: String, _ command: some Encodable, _ headers: [String: String]) async throws -> Answer {
        let used: Quad.Used = try await api.send("POST", Self.path + path, body: command, headers: headers)
        intent = nil
        if let me = used.me { stand(me, used.now) } else { after(0) }
        if let shield = used.shield { game?.take(shield) }
        return .used(used)
    }

    /// The words to show for a report, taken or not.
    func report(_ cell: Quad.Cell, _ reason: String) async -> String {
        struct Report: Encodable { let targetRef: String; let reason: String }
        do {
            let _: Nothing = try await api.send("POST", "/api/v1/reports", body: Report(targetRef: "pixel:\(cell.x),\(cell.y)", reason: reason))
            return Quad.reported(201)
        } catch let refusal as Refusal where refusal.status > 0 {
            return Quad.reported(refusal.status)
        } catch {
            return Refusal.unreached.message
        }
    }

    // MARK: Around the board

    /// How many are here, every half a minute.
    private func count() async {
        struct Lives: Decodable { let now: Double; let games: [Quad.Live] }
        while !Task.isCancelled {
            if let lives: Lives = try? await api.get("/api/v1/games/live") {
                here = lives.games.first { $0.id == "quad" }?.short(now: Date(timeIntervalSince1970: lives.now / 1000), zone: .current)
            }
            try? await Task.sleep(for: .seconds(30))
        }
    }

    /// What "Bring a friend" hands over: the player's own link, to this game when there is one.
    func invite() async -> (link: URL, text: String)? {
        struct Invites: Decodable {
            struct Links: Decodable { let platform: String; let game: String? }
            struct Game: Decodable { let name: String }
            let links: Links
            let game: Game?
        }
        guard let mine: Invites = try? await api.get("/api/v1/invites"), let link = URL(string: mine.links.game ?? mine.links.platform) else { return nil }
        if mine.links.game != nil, let game = mine.game { return (link, "Play \(game.name) with me on Afterclass:") }
        return (link, "Come play on Afterclass with me:")
    }

    /// Whether the practice round is offered unasked: to a player who has neither finished nor closed this one.
    func offers() async -> Bool {
        struct Status: Decodable { let version: Int; let completed: Bool }
        guard UserDefaults.standard.integer(forKey: Self.closed) < QuadArt.practiceVersion, let mine: Status = try? await api.get("/api/v1/tutorials/quad") else { return false }
        return mine.version == QuadArt.practiceVersion && !mine.completed
    }

    /// Closed once, it is not offered again on this phone. The menu still has it.
    static func leave() { UserDefaults.standard.set(QuadArt.practiceVersion, forKey: closed) }
    private static let closed = "quad.practice.closed"

    /// The practice round is over: the tickets it paid, once per player, or why it could not be written down.
    func practised() async -> (granted: Int, problem: String?) {
        struct Done: Encodable { let version: Int }
        struct Paid: Decodable { let granted: Int }
        do {
            let paid: Paid = try await api.send("POST", "/api/v1/tutorials/quad/complete", body: Done(version: QuadArt.practiceVersion))
            return (paid.granted, nil)
        } catch { return (0, (error as? Refusal)?.message ?? Refusal.unread.message) }
    }

    /// A private test site stands behind a wall that answers with a redirect, and each host has its own door. The
    /// player already went in on the root, so a page nobody sees opens this one. A release has no wall.
    private func through<Value>(_ ask: () async throws -> Value) async throws -> Value {
        do { return try await ask() } catch let refusal as Refusal where (300 ..< 400).contains(refusal.status) && !site.gates.isEmpty {
            guard let door = URL(string: "https://\(host)\(Self.path)") else { throw refusal }
            let page = WKWebView()
            page.load(URLRequest(url: door))
            for _ in 0 ..< 40 {
                try await Task.sleep(for: .milliseconds(250))
                if !page.isLoading, page.url?.host == host { break }
            }
            return try await ask()
        }
    }
}
