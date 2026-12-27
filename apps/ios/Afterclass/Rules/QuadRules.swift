// Quad's rules, as far as a screen needs them: what the battery, the banner and the Place key say, where the
// board rests, how a pixel lands, and in which order what the server said goes onto the board. The site has the
// same rules in apps/web/src/canvas and answers a list of questions for this file to answer alike
// (apps/ios/Checks/quad.json, docs/IOS.md §1e). The server decides every placement; nothing here can overrule it.
import Foundation

enum Quad {
    struct Cell: Hashable, Codable {
        let x: Int
        let y: Int
    }

    struct Block: Hashable, Codable {
        let x: Int
        let y: Int
        let w: Int
        let h: Int

        init(x: Int, y: Int, w: Int, h: Int) { (self.x, self.y, self.w, self.h) = (x, y, w, h) }
        init(_ cell: Cell) { self.init(x: cell.x, y: cell.y, w: 1, h: 1) }

        func has(_ cell: Cell) -> Bool { cell.x >= x && cell.y >= y && cell.x < x + w && cell.y < y + h }
        var middle: Cell { Cell(x: x + w / 2, y: y + h / 2) }
    }

    enum Power: String, Codable, CaseIterable { case secondWind = "second_wind", burst, shield }

    enum Kind: String, Codable { case powerHour = "power_hour", finale, frenzy, landRush = "land_rush", supplyDrop = "supply_drop" }

    /// Milliseconds on the server's clock.
    typealias Instant = Double

    /// "5s" under a minute, "1:05" from there, nothing once it is over.
    static func countdown(_ ms: Double) -> String {
        guard ms > 0 else { return "" }
        let total = Int((ms / 1000).rounded(.up))
        let (minutes, seconds) = (total / 60, total % 60)
        return minutes > 0 ? "\(minutes):\(seconds < 10 ? "0" : "")\(seconds)" : "\(seconds)s"
    }
}

// MARK: - What the server says

/// A list that leaves out what this version of the app can't read: a new kind of event or power-up on the
/// server never takes the whole board away from a player who hasn't updated.
struct Known<Item: Decodable>: Decodable {
    let items: [Item]

    private struct Skipped: Decodable { init(from decoder: Decoder) throws {} }

    init(from decoder: Decoder) throws {
        var list = try decoder.unkeyedContainer()
        var read: [Item] = []
        while !list.isAtEnd {
            if let item = try? list.decode(Item.self) { read.append(item) } else { _ = try list.decode(Skipped.self) }
        }
        items = read
    }
}

extension Quad {
    /// GET /canvas/current
    struct Meta: Decodable, Equatable {
        let id: String
        let width: Int
        let height: Int
        let palette: String
        /// The campus's own color, where the server says it.
        let accent: String?
    }

    /// GET /canvas/current/snapshot
    struct Snapshot: Decodable {
        struct Painted: Decodable {
            let x: Int
            let y: Int
            let color: Int
        }

        let seq: Int
        let cells: [Painted]
    }

    struct Refill: Decodable, Equatable {
        let from: Instant
        let until: Instant
    }

    /// The player's own standing: their battery and what they hold.
    struct Me: Decodable, Equatable {
        let charges: Int
        let cap: Int
        let refills: [Refill]
        let nextChargeAt: Instant?
        let freeAt: Instant?
        let powerups: [Power]
        let rally: Bool
    }

    struct Event: Decodable, Equatable, Identifiable {
        let id: String
        let kind: Kind
        let announcedAt: Instant
        let startsAt: Instant
        let endsAt: Instant
        let refillFactor: Double?
        let freeEverySec: Double?
        let zone: Block?

        func runs(at now: Instant) -> Bool { startsAt <= now && now < endsAt }
        /// Announced or running.
        func shows(at now: Instant) -> Bool { announcedAt <= now && now < endsAt }

        /// What it does, in the words the banner has room for.
        var effect: String {
            switch kind {
            case .powerHour, .finale:
                guard let factor = refillFactor, factor > 0, factor < 1 else { return "charges refill faster" }
                return "charges refill \(Quad.short((1 / factor * 10).rounded() / 10))× faster"
            case .frenzy: return "a free pixel every \(Quad.short(freeEverySec ?? 0))s"
            case .landRush: return "every pixel in the marked zone is free"
            case .supplyDrop: return "place once for a power-up"
            }
        }
    }

    struct Shield: Decodable, Equatable, Identifiable {
        let id: String
        let x: Int
        let y: Int
        let w: Int
        let h: Int
        let endsAt: Instant

        var block: Block { Block(x: x, y: y, w: w, h: h) }
    }

    /// The rules in force, in the server's own numbers.
    struct Rules: Decodable, Equatable {
        struct Battery: Decodable, Equatable { let cap: Int }
        struct Powerups: Decodable, Equatable {
            struct Wind: Decodable, Equatable { let enabled: Bool }
            struct Burst: Decodable, Equatable { let enabled: Bool; let size: Int }
            struct Shield: Decodable, Equatable { let enabled: Bool; let size: Int; let durationSec: Double; let relockSec: Double; let maxAreaPct: Double }
            let every: Int
            let holdMax: Int
            let secondWind: Wind
            let burst: Burst
            let shield: Shield
        }
        struct Events: Decodable, Equatable {
            struct PowerHour: Decodable, Equatable { let enabled: Bool; let startHour: Int; let durationMin: Double; let refillFactor: Double }
            struct Finale: Decodable, Equatable { let enabled: Bool; let durationMin: Double; let refillFactor: Double; let frenzyMin: Double }
            struct Frenzy: Decodable, Equatable { let enabled: Bool; let durationSec: Double; let freeEverySec: Double }
            struct Timed: Decodable, Equatable { let enabled: Bool; let durationSec: Double }
            let powerHour: PowerHour
            let finale: Finale
            let frenzy: Frenzy
            let landRush: Timed
            let supplyDrop: Timed
        }
        struct Rally: Decodable, Equatable { let enabled: Bool; let capBonus: Int; let refillFactor: Double }
        let enabled: Bool
        let battery: Battery
        let powerups: Powerups
        let events: Events
        let rally: Rally
    }

    /// GET /canvas/current/game, with the live messages folded in.
    struct Game: Decodable, Equatable {
        let now: Instant
        let rules: Rules
        let cooldownMs: Double
        var events: [Event]
        var shields: [Shield]
        var me: Me?

        private enum Part: CodingKey { case now, rules, cooldownMs, events, shields, me }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            now = try box.decode(Instant.self, forKey: .now)
            rules = try box.decode(Rules.self, forKey: .rules)
            cooldownMs = try box.decode(Double.self, forKey: .cooldownMs)
            events = try box.decode(Known<Event>.self, forKey: .events).items
            shields = try box.decode(Known<Shield>.self, forKey: .shields).items
            me = try box.decodeIfPresent(Me.self, forKey: .me)
        }

        mutating func take(_ event: Event) {
            events.removeAll { $0.id == event.id }
            events.append(event)
            events.sort { $0.startsAt < $1.startsAt }
        }

        mutating func take(_ shield: Shield) {
            shields.removeAll { $0.id == shield.id }
            shields.append(shield)
        }

        mutating func drop(event id: String) { events.removeAll { $0.id == id } }
    }

    /// What a placement did besides the pixel.
    struct Extra: Decodable {
        let free: Bool
        let earned: [Power]
        let lost: [Power]
        let now: Instant?
        let me: Me?

        private enum Part: CodingKey { case free, earned, lost, now, me }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            free = try box.decode(Bool.self, forKey: .free)
            earned = try box.decode(Known<Power>.self, forKey: .earned).items
            lost = try box.decode(Known<Power>.self, forKey: .lost).items
            now = try box.decodeIfPresent(Instant.self, forKey: .now)
            me = try box.decodeIfPresent(Me.self, forKey: .me)
        }
    }

    /// POST /canvas/current/pixels
    struct Placed: Decodable {
        struct Hit: Decodable {
            let at: Cell
            let seq: Int
        }

        let at: Cell
        let color: Int
        let seq: Int
        let cooldownMs: Double
        /// A Burst is several cells, each with a number of its own.
        let cells: [Hit]?
        let game: Extra?

        var hits: [Hit] { cells ?? [Hit(at: at, seq: seq)] }
    }

    /// POST /canvas/current/shields and /powerups/second-wind
    struct Used: Decodable {
        let shield: Shield?
        let now: Instant
        let me: Me?
    }

    /// GET /canvas/current/cooldown
    struct Cooldown: Decodable {
        let cooldownMs: Double
        let remainingMs: Double
    }

    /// GET /canvas/current/pixels/{x}/{y}/history: oldest first.
    struct Story: Decodable {
        struct Owner: Decodable, Equatable { let handle: String? }
        struct Entry: Decodable, Equatable, Identifiable {
            let color: Int
            let seq: Int
            let owner: Owner?
            let placedAt: String
            var id: Int { seq }
        }
        struct Next: Decodable { let nextCursor: String? }

        let data: [Entry]
        let page: Next?

        /// The server sends the oldest first. Keep a moving window until the very last page.
        @MainActor
        static func recent(_ read: (String?) async throws -> Story) async throws -> [Entry] {
            var painters: [Entry] = []
            var cursor: String?
            repeat {
                try Task.checkCancellation()
                let next = try await read(cursor)
                painters += next.data
                if painters.count > 1000 { painters.removeFirst(painters.count - 1000) }
                cursor = next.page?.nextCursor
            } while cursor != nil
            return painters.reversed()
        }
    }

    /// Whose pixel it was. Your own name is no news to you.
    static func painter(_ handle: String?, me: String?) -> String {
        let bare = { (name: String?) in name.map { $0.hasPrefix("@") ? String($0.dropFirst()) : $0 } ?? "" }
        let name = bare(handle)
        if name.isEmpty { return "Someone" }
        return name == bare(me) ? "You" : "@\(name)"
    }

    /// 2, not 2.0.
    static func short(_ value: Double) -> String { value == value.rounded() ? "\(Int(value))" : "\(value)" }
}

extension Quad.Me {
    private enum Part: CodingKey { case charges, cap, refills, nextChargeAt, freeAt, powerups, rally }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Part.self)
        charges = try box.decode(Int.self, forKey: .charges)
        cap = try box.decode(Int.self, forKey: .cap)
        refills = try box.decode([Quad.Refill].self, forKey: .refills)
        nextChargeAt = try box.decodeIfPresent(Quad.Instant.self, forKey: .nextChargeAt)
        freeAt = try box.decodeIfPresent(Quad.Instant.self, forKey: .freeAt)
        powerups = try box.decode(Known<Quad.Power>.self, forKey: .powerups).items
        rally = try box.decode(Bool.self, forKey: .rally)
    }
}

// MARK: - The live line

extension Quad {
    /// Something that happened to one cell, numbered by the server.
    struct Delta: Equatable {
        let at: Cell
        /// Nothing: the cell is empty again.
        let color: Int?
        let seq: Int
    }

    enum Message: Equatable {
        case subscribed(String)
        case cell(Delta)
        /// A block was wiped, or the season paused or went on: the board is read again.
        case reread
        /// The season ended: another board, maybe of another size, stands in its place.
        case replaced
        case event(Event)
        case cancelled(String)
        case shield(Shield)
        case rules

        /// Nothing for a message this version of the app doesn't know, or one that isn't whole.
        init?(_ text: String) {
            struct Head: Decodable { let type: String }
            struct Subscribed: Decodable { let canvasId: String }
            struct Placed: Decodable { let at: Cell; let color: Int; let seq: Int }
            struct Undone: Decodable { let at: Cell; let color: Int?; let seq: Int }
            struct Life: Decodable { let status: String }
            struct Announced: Decodable { let event: Event }
            struct Cancelled: Decodable { let id: String }
            struct Raised: Decodable { let shield: Shield }
            let data = Data(text.utf8)
            func read<Body: Decodable>(_ body: Body.Type) -> Body? { try? JSONDecoder().decode(body, from: data) }
            var found: Message?
            switch read(Head.self)?.type {
            case "CanvasSubscribed": found = read(Subscribed.self).map { .subscribed($0.canvasId) }
            case "PixelPlaced": found = read(Placed.self).map { .cell(Delta(at: $0.at, color: $0.color, seq: $0.seq)) }
            case "PixelRolledBack": found = read(Undone.self).map { .cell(Delta(at: $0.at, color: $0.color, seq: $0.seq)) }
            case "RegionRolledBack": found = .reread
            case "CanvasLifecycleChanged": found = read(Life.self).map { $0.status == "archived" ? .replaced : .reread }
            case "GameEventAnnounced": found = read(Announced.self).map { .event($0.event) }
            case "GameEventCancelled": found = read(Cancelled.self).map { .cancelled($0.id) }
            case "ShieldRaised": found = read(Raised.self).map { .shield($0.shield) }
            case "GameRulesChanged": found = .rules
            default: break
            }
            guard let found else { return nil }
            self = found
        }
    }

    /// The board's cells and how far they have come. Every change has a number, and only the next number is ever
    /// painted: a change that arrives before its turn waits, and one that never comes is fetched with the board.
    struct Ledger {
        static let empty = -1

        let width: Int
        let height: Int
        private(set) var cells: [Int]
        private(set) var seq = 0
        /// False while the board is being read: what arrives meanwhile waits.
        private(set) var fresh = false
        private var waiting: [Delta] = []

        enum Outcome: Equatable {
            case painted
            /// Seen before, or not on this board.
            case known
            /// Kept for after the read that is under way.
            case kept
            /// One went missing: read the board again.
            case behind
        }

        init(width: Int, height: Int) {
            (self.width, self.height) = (max(0, width), max(0, height))
            cells = Array(repeating: Ledger.empty, count: self.width * self.height)
        }

        func holds(_ cell: Cell) -> Bool { cell.x >= 0 && cell.y >= 0 && cell.x < width && cell.y < height }

        /// The color on a cell, or nothing while it is empty.
        func color(at cell: Cell) -> Int? {
            guard holds(cell) else { return nil }
            let color = cells[cell.y * width + cell.x]
            return color == Ledger.empty ? nil : color
        }

        /// The board is about to be read again.
        mutating func stale() { fresh = false }

        /// The board as just read, and everything that waited for it, in the server's order. False: one of those
        /// is still too early, so the board has to be read once more.
        mutating func load(_ snapshot: Snapshot) -> Bool {
            cells = Array(repeating: Ledger.empty, count: width * height)
            for cell in snapshot.cells where holds(Cell(x: cell.x, y: cell.y)) { cells[cell.y * width + cell.x] = cell.color }
            seq = snapshot.seq
            var early: [Delta] = []
            for delta in waiting.sorted(by: { $0.seq < $1.seq }) where delta.seq > seq {
                if !paint(delta) { early.append(delta) }
            }
            waiting = early
            fresh = early.isEmpty
            return fresh
        }

        mutating func take(_ delta: Delta) -> Outcome {
            guard fresh else {
                waiting.append(delta)
                return .kept
            }
            guard delta.seq > seq else { return .known }
            if paint(delta) { return .painted }
            // Off this board: its number can't be skipped by guessing, so it counts as missing.
            waiting.append(delta)
            fresh = false
            return .behind
        }

        private mutating func paint(_ delta: Delta) -> Bool {
            guard delta.seq == seq + 1, holds(delta.at) else { return false }
            cells[delta.at.y * width + delta.at.x] = delta.color ?? Ledger.empty
            seq = delta.seq
            return true
        }
    }

    /// How long to wait before trying the server again, in seconds: longer each time, and by chance, so a
    /// deploy never brings every phone back in the same second.
    static func patience(after tries: Int, chance: Double) -> Double { chance * min(30, pow(2, Double(min(tries, 10)))) }
}

// MARK: - The rules, told

extension Quad {
    /// One part of "How it works": a heading, its words, and a line for each thing in it.
    struct Told: Equatable {
        let title: String
        let text: String
        var lines: [Line] = []

        struct Line: Equatable {
            let name: String
            let text: String
        }
    }

    /// The rules in force, in the server's own numbers.
    static func told(_ game: Game) -> [Told] {
        let (rules, power, event) = (game.rules, game.rules.powerups, game.rules.events)
        let span = { (seconds: Double) in seconds.truncatingRemainder(dividingBy: 60) == 0 ? "\(short(seconds / 60)) min" : "\(short(seconds))s" }
        let times = { (factor: Double) in "\(short((1 / factor * 10).rounded() / 10))×" }
        let cooldown = span((game.cooldownMs / 1000).rounded())
        guard rules.enabled else {
            return [Told(title: "One pixel at a time", text: "The arcade rules are switched off right now. Everyone places one pixel, then waits \(cooldown).")]
        }
        var powers: [Told.Line] = []
        if power.secondWind.enabled { powers.append(.init(name: "Second Wind", text: "gives one charge back at once.")) }
        if power.burst.enabled { powers.append(.init(name: "Burst", text: "paints a \(power.burst.size)×\(power.burst.size) block in your color for one charge. Shielded cells are left alone.")) }
        if power.shield.enabled {
            let shield = power.shield
            powers.append(.init(name: "Shield", text: "closes a \(shield.size)×\(shield.size) block to everyone, you included, for \(span(shield.durationSec)). The same spot cannot be shielded again for \(span(shield.relockSec)), and at most \(short(shield.maxAreaPct))% of the canvas is ever shielded."))
        }
        var events: [Told.Line] = []
        if event.powerHour.enabled { events.append(.init(name: "Power Hour", text: "every day at \(event.powerHour.startHour):00 campus time, charges refill \(times(event.powerHour.refillFactor)) faster for \(short(event.powerHour.durationMin)) minutes.")) }
        if event.finale.enabled { events.append(.init(name: "Finale", text: "the last \(short(event.finale.durationMin)) minutes of a canvas refill \(times(event.finale.refillFactor)) faster and close with a \(short(event.finale.frenzyMin))-minute Frenzy.")) }
        if event.frenzy.enabled { events.append(.init(name: "Frenzy", text: "for \(span(event.frenzy.durationSec)), a free pixel every \(short(event.frenzy.freeEverySec))s on top of your battery.")) }
        if event.landRush.enabled { events.append(.init(name: "Land Rush", text: "for \(span(event.landRush.durationSec)), every pixel inside the zone marked on the board is free. No charge, no wait, no limit, and anything there can be painted over. Your battery is left as it was.")) }
        if event.supplyDrop.enabled { events.append(.init(name: "Supply Drop", text: "for \(span(event.supplyDrop.durationSec)), your next pixel comes with a power-up, once.")) }
        var all = [
            Told(title: "Battery", text: "You bank up to \(rules.battery.cap) charges and start full. Spend them back to back: each pixel spends one, and every charge comes back on its own timer, about \(cooldown) right now. A charge spent while the canvas is busy takes longer; one already on its way never slows down."),
            Told(title: "Power-ups", text: "Every \(power.every)th pixel you place earns one at random. You can hold \(power.holdMax); with a full hand a new one is lost. Tap one to arm it, then press the button.", lines: powers),
            Told(title: "Events", text: "Events are for everyone at once and are always announced on this screen. Nobody can buy or start one for themselves.", lines: events),
        ]
        if rules.rally.enabled {
            let more = rules.rally.capBonus > 0 ? "\(rules.rally.capBonus) more charge in your battery and " : ""
            all.append(Told(title: "Rally", text: "Bring three friends who play and you get Rally for this canvas: \(more)charges that refill \(short(((1 - rules.rally.refillFactor) * 100).rounded()))% sooner."))
        }
        all.append(Told(title: "Fair play", text: "The server decides every placement, charge and power-up. Tickets never buy charges, power-ups or events."))
        return all
    }
}

// MARK: - Whose turn it is

extension Quad {
    struct Turn: Equatable {
        /// A pixel here would be taken now, as far as the screen knows.
        let can: Bool
        /// And would cost no charge.
        let free: Bool
        /// Otherwise: how long until one would be.
        let wait: Double

        static let open = Turn(can: true, free: false, wait: 0)
        static let gift = Turn(can: true, free: true, wait: 0)
    }

    static func turn(_ game: Game, at cell: Cell?, now: Instant, burst: Bool = false) -> Turn {
        game.me.map { turn($0, game.events, at: cell, now: now, burst: burst) } ?? .open
    }

    static func turn(_ me: Me, _ events: [Event], at cell: Cell?, now: Instant, burst: Bool) -> Turn {
        // Inside a Land Rush's zone every pixel is free, one after another.
        if !burst, events.contains(where: { $0.kind == .landRush && $0.runs(at: now) && $0.zone.map { zone in cell.map(zone.has) ?? true } == true }) { return .gift }
        let charged = me.charges > 0 || (me.nextChargeAt.map { $0 <= now } ?? false)
        let frenzy = burst ? nil : events.first { $0.kind != .landRush && $0.freeEverySec != nil && $0.runs(at: now) }
        // One that started since the server answered gives its first free pixel at its start.
        let freeFrom = frenzy.map { me.freeAt ?? $0.startsAt }
        if let freeFrom, freeFrom <= now { return .gift }
        if charged { return .open }
        let soonest = min(me.nextChargeAt ?? .infinity, freeFrom ?? .infinity)
        // Nothing to count down to: let the press through and the server answer.
        return soonest.isFinite ? Turn(can: false, free: false, wait: max(0, soonest - now)) : .open
    }

    /// How full each pip is, 0 to 1: the banked charges, then each one on its way back, on its own timer.
    static func pips(_ me: Me, now: Instant) -> [Double] {
        let coming = me.refills.suffix(max(0, me.cap)).map { $0.until <= $0.from ? 1 : max(0, min(1, (now - $0.from) / ($0.until - $0.from))) }
        let all = Array(repeating: 1.0, count: max(0, min(me.charges, me.cap))) + coming + Array(repeating: 0.0, count: max(0, me.cap))
        return Array(all.prefix(max(0, me.cap)))
    }

    /// How far along the next charge is, 0 to 1.
    static func refill(_ me: Me, now: Instant) -> Double { pips(me, now: now).first { $0 < 1 } ?? 0 }

    /// "2:05" while a charge is out, else nothing.
    static func wait(_ me: Me, now: Instant) -> String {
        guard let next = me.nextChargeAt, me.charges < me.cap else { return "" }
        return countdown(max(1000, next - now))
    }

    static func battery(_ me: Me, now: Instant) -> String {
        let clock = wait(me, now: now)
        return "\(me.charges) of \(me.cap) charges, " + (clock.isEmpty ? "full" : "next in \(clock)")
    }

    /// When to ask the server again: a charge lands, an event starts or ends.
    static func refresh(_ game: Game, now: Instant) -> Instant? {
        ([game.me?.nextChargeAt].compactMap { $0 } + game.events.flatMap { [$0.startsAt, $0.endsAt] }).filter { $0 > now }.min()
    }

    struct Banner: Equatable {
        let id: String
        let kind: Kind
        let running: Bool
        let title: String
        let detail: String
        let countdown: String
        let zone: Block?
    }

    /// The one event the board tells: what runs (ending soonest) before what is coming.
    static func banner(_ events: [Event], now: Instant) -> Banner? {
        let live = events.filter { $0.shows(at: now) }
        let running = live.filter { $0.runs(at: now) }.sorted { $0.endsAt < $1.endsAt }
        // The closing Frenzy says more than the Finale around it.
        guard let event = running.first(where: { $0.freeEverySec != nil }) ?? running.first ?? live.min(by: { $0.startsAt < $1.startsAt }) else { return nil }
        let on = event.runs(at: now)
        return Banner(id: event.id, kind: event.kind, running: on, title: QuadArt.events[event.kind.rawValue] ?? "", detail: on ? event.effect : "starts soon", countdown: countdown((on ? event.endsAt : event.startsAt) - now), zone: on ? event.zone : nil)
    }

    static func shield(_ shields: [Shield], at cell: Cell?, now: Instant) -> Shield? {
        cell.flatMap { cell in shields.first { now < $0.endsAt && $0.block.has(cell) } }
    }

    /// The block a power-up in hand would cover around a cell.
    static func reach(_ game: Game, _ power: Power?, at cell: Cell?, width: Int, height: Int) -> Block? {
        guard let cell, let power else { return nil }
        switch power {
        case .secondWind: return nil
        case .shield:
            // Moved, not cut, to stay on the board.
            let size = game.rules.powerups.shield.size
            let (w, h) = (min(size, width), min(size, height))
            return Block(x: max(0, min(cell.x - size / 2, width - w)), y: max(0, min(cell.y - size / 2, height - h)), w: w, h: h)
        case .burst: return block(around: cell, game.rules.powerups.burst.size, width: width, height: height)
        }
    }

    /// What a Burst on a cell paints: the block around it, cut to the board.
    static func block(around cell: Cell, _ size: Int, width: Int, height: Int) -> Block {
        let half = size / 2
        let (x, y) = (max(0, cell.x - half), max(0, cell.y - half))
        return Block(x: x, y: y, w: min(width, cell.x + half + 1) - x, h: min(height, cell.y + half + 1) - y)
    }

    /// What the one key under the board is for right now.
    enum Step: String { case loading, offline, signin, placing, cooldown, color = "pick-color", cell = "pick-pixel", blocked, ready }

    static func step(loaded: Bool?, signedOut: Bool, placing: Bool, wait: Double, hasCell: Bool, hasColor: Bool, blocked: Bool) -> Step {
        guard let loaded else { return .loading }
        if !loaded { return .offline }
        if signedOut { return .signin }
        if placing { return .placing }
        if wait > 0 { return .cooldown }
        if !hasColor { return .color }
        if !hasCell { return .cell }
        return blocked ? .blocked : .ready
    }

    /// The words on that key. `power` is the power-up in hand, `shield` the one standing on the picked cell.
    static func says(_ step: Step, power: Power? = nil, free: Bool = false, wait: Double = 0, shield: Shield? = nil, now: Instant = 0) -> String {
        switch step {
        case .loading: "Pick a color"
        case .offline: "Offline"
        case .signin: "Sign in to place"
        case .placing: "Placing…"
        case .cooldown: "Next in \(countdown(wait))"
        case .color: "Pick a color"
        case .cell: power == .shield ? "Pick a spot" : "Pick a pixel"
        case .blocked: shield.map { "Shielded \(countdown($0.endsAt - now))" } ?? "Battery full"
        case .ready:
            switch power {
            case .burst: "Burst here"
            case .shield: "Raise shield"
            case .secondWind: "Use Second Wind"
            case nil: free ? "Place free pixel" : "Place pixel"
            }
        }
    }

    /// One pixel and nothing more to tell: the board has already shown it.
    static let placed = "Pixel placed."

    static func said(cells: Int, _ extra: Extra?) -> String {
        let name = { (power: Power) in QuadArt.powers[power.rawValue] ?? "" }
        let first = cells > 1 ? "Burst landed: \(cells) pixels." : extra?.free == true ? "Free pixel placed." : placed
        let earned = (extra?.earned ?? []).map { "You earned \(name($0))." }
        let lost = (extra?.lost ?? []).map { "Slots full: a \(name($0)) was lost." }
        return ([first] + earned + lost).joined(separator: " ")
    }

    /// What to say when the server took no pixel and gave no reason the app knows.
    static func refused(_ status: Int, cooling: Bool, message: String? = nil) -> String {
        switch status {
        case 401: "Sign in to place a pixel."
        case 403: "You are not allowed to place here."
        case 404: "No active canvas is open for placement."
        case 422: message ?? "That placement was not valid."
        case 429: cooling ? "On cooldown — wait a moment before placing again." : "Too many requests — slow down."
        default: message ?? "Could not place the pixel. Try again."
        }
    }

    static func reported(_ status: Int) -> String {
        switch status {
        case 201: "Report submitted — thank you."
        case 401: "Sign in to report."
        case 422: "Please enter a reason."
        case 429: "Too many reports — slow down."
        default: "Could not submit the report. Try again."
        }
    }

    /// Whether an answer settles a play. After one that doesn't, the same press is sent again under the same key.
    static func settled(_ status: Int) -> Bool { status > 0 && status < 500 }
}

// MARK: - Where the board stands

extension Quad {
    /// The strips of controls along the stage's edges.
    struct Pads: Equatable, Codable {
        var top: Double
        var right: Double
        var bottom: Double
    }

    /// The size of one cell with the whole board in view: clear of the controls when that costs little, else
    /// clear of the top ones alone, else the whole stage.
    static func fit(width: Double, height: Double, cols: Int, rows: Int, pads: Pads) -> Double {
        let cell = { (w: Double, h: Double) in max(0, min(w / Double(cols), h / Double(rows))) }
        let full = cell(width, height)
        let clear = [cell(width - pads.right, height - pads.top - pads.bottom), cell(width, height - pads.top)]
        return clear.first { $0 >= full * (1 - 0.12) } ?? full
    }

    /// In whole pixels of the glass, so every cell is as wide as the next and none blurs.
    static func crisp(_ cell: Double, scale: Double) -> Double { cell >= 3 ? (cell * scale).rounded(.down) / scale : cell }

    /// The closest the board comes: a cell is then a target for a thumb, however many there are.
    static func closest(_ cell: Double) -> Double { cell > 0 ? max(8, 40 / cell) : 8 }

    /// Where a board that fits comes to rest along one side: in the middle, clear of the controls if it can be.
    static func rest(_ stage: Double, _ size: Double, lead: Double = 0, trail: Double = 0) -> Double {
        let far = stage - size - trail
        return lead <= far ? min(far, max(lead, (stage - size) / 2)) : max(0, min(lead, stage - size))
    }

    /// Where a picked cell's tag stands: beside the cell, never under a control, its tail always on the cell.
    struct Spot: Equatable, Codable {
        let above: Bool
        let left: Double
        let width: Double
        let tail: Double
        /// The tag's near edge: its foot above the cell, its head below it.
        let edge: Double
        let tallest: Double
        /// No room for who painted it, only for what it is.
        let brief: Bool
    }

    static func spot(middle: Double, top: Double, height: Double, stageWidth: Double, stageHeight: Double, pads: Pads) -> Spot? {
        let (gap, margin) = (12.0, 12.0)
        if middle < 0 || middle > stageWidth || top + height < 0 || top > stageHeight { return nil }
        let width = min(248, stageWidth - 2 * margin)
        let left = min(stageWidth - margin - width, max(margin, middle - width / 2))
        let above = top - gap - pads.top
        let below = stageHeight - pads.bottom - (top + height) - gap
        let up = above >= 168 || above >= below
        let room = up ? above : below
        return Spot(above: up, left: left, width: width, tail: min(width - 20, max(20, middle - left)), edge: up ? top - gap : top + height + gap, tallest: max(96, min(202, room)), brief: room < 96)
    }
}

extension Quad {
    /// How far a glide has come after `t` of its time, both 0 to 1: the site's own curve, cubic-bezier(0.2, 0.7, 0.2, 1).
    static func eased(_ t: Double) -> Double {
        guard t > 0 else { return 0 }
        guard t < 1 else { return 1 }
        func along(_ s: Double, _ a: Double, _ b: Double) -> Double { 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s }
        var (low, high) = (0.0, 1.0)
        for _ in 0 ..< 24 {
            let half = (low + high) / 2
            if along(half, 0.2, 0.2) < t { low = half } else { high = half }
        }
        return along(low, 0.7, 1)
    }

    /// The region a link asks for, "at=x,y,w,h". Nothing when it is malformed or off the board; cut to it when it runs past an edge.
    static func jump(_ query: String?, width: Int, height: Int) -> Block? {
        // Read by hand: URLComponents stops the app on a query with a character it doesn't like.
        let asked = (query ?? "").split(separator: "&").first { $0.hasPrefix("at=") }?.dropFirst(3)
        let words = (asked.flatMap { String($0).removingPercentEncoding } ?? "").split(separator: ",", omittingEmptySubsequences: false)
        let numbers = words.compactMap { (1 ... 5).contains($0.count) && $0.allSatisfy { ("0" ... "9").contains($0) } ? Int($0) : nil }
        guard words.count == 4, numbers.count == 4 else { return nil }
        let (x, y, w, h) = (numbers[0], numbers[1], numbers[2], numbers[3])
        guard w > 0, h > 0, x < width, y < height else { return nil }
        return Block(x: x, y: y, w: min(w, width - x), h: min(h, height - y))
    }
}

// MARK: - Who else is here

extension Quad {
    /// GET /games/live, one game's part: how many are playing, or when the next live hour is. The server sends no
    /// count while it is a small one.
    struct Live: Decodable {
        struct Window: Decodable {
            let startsAt: String
            let endsAt: String
            let reason: String?
            let reasonShort: String?
        }

        let id: String
        let here: Int?
        let window: Window?

        /// A few characters for the plate, or nothing when there is nothing true to say.
        func short(now: Date, zone: TimeZone) -> String? {
            if let here { return "\(here) here" }
            guard let window, let start = Quad.date(window.startsAt), let end = Quad.date(window.endsAt), end > now else { return nil }
            if start <= now { return window.reason == nil ? "live hour" : window.reasonShort ?? "live hour" }
            var days = Calendar(identifier: .gregorian)
            days.timeZone = zone
            let words = DateFormatter()
            words.locale = Locale(identifier: "en_US_POSIX")
            words.timeZone = zone
            words.dateFormat = days.component(.minute, from: start) == 0 ? "h a" : "h:mm a"
            let clock = words.string(from: start)
            words.dateFormat = "EEE"
            // The next date on the calendar, not a day of hours from now: a daylight-saving day is 23 or 25 of them.
            let tomorrow = days.date(byAdding: .day, value: 1, to: now)
            let day = days.isDate(start, inSameDayAs: now) ? "" : tomorrow.map { days.isDate(start, inSameDayAs: $0) } == true ? "tmrw " : words.string(from: start) + " "
            return "next \(day)\(clock)"
        }
    }

    /// A time as the server writes it.
    static func date(_ iso: String) -> Date? {
        let reader = ISO8601DateFormatter()
        reader.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return reader.date(from: iso)
    }
}

// MARK: - How a pixel lands

extension Quad {
    /// One moment of a landing, measured in cells.
    struct Landing: Equatable {
        struct Chip: Equatable {
            let x: Double
            let y: Double
            let size: Double
            let tone: Tone
        }
        enum Tone: String { case color, light, dark }

        /// The pixel in the air: how much bigger than its cell on each side, and how high.
        let grow: Double?
        let lift: Double
        /// It hits, and the cell lights up.
        let flash: Bool
        /// The square ring the hit sends out: how far, how thick.
        let ring: (out: Double, thick: Double)?
        let chips: [Chip]

        static let drop = 130.0
        static let whole = 620.0
        /// How far past the cell anything flies.
        static let reach = 3.5

        private static let thrown: [(Double, Double)] = [(-2.6, 1.6), (-1.9, 2.6), (-1.3, 1.1), (-0.8, 3.1), (-0.3, 1.9), (0.4, 2.8), (0.9, 1.3), (1.4, 2.9), (2, 1.7), (2.7, 2.2)]
        private static let tones: [Tone] = [.color, .light, .color, .color, .dark]
        /// Down to an eighth of a cell, and halves upward as the site rounds them: chips step, they never slide.
        private static func step(_ value: Double) -> Double { (value * 8 + 0.5).rounded(.down) / 8 }

        /// Nothing once it is over. `dropped` is false for a cell that is only pointed out: a ring and no more.
        init?(at ms: Double, dropped: Bool = true) {
            let since = dropped ? ms - Landing.drop : ms
            let last = Landing.whole - Landing.drop
            guard ms >= 0, since < last else { return nil }
            if since < 0 {
                let fall = pow(ms / Landing.drop, 2)
                (grow, lift, flash, ring, chips) = (0.9 * (1 - fall), 1 - fall, false, nil, [])
                return
            }
            let t = since / last
            let wave = t / 0.45
            (grow, lift) = (nil, 0)
            flash = dropped && since < 60
            ring = wave < 1 ? (Landing.step(0.125 + 1.25 * (1 - pow(1 - wave, 2))), max(0.125, Landing.step(0.375 * (1 - wave)))) : nil
            chips = !dropped ? [] : Landing.thrown.enumerated().map { i, way in
                let (far, toss) = way
                return Chip(x: Landing.step(far * (1 - pow(1 - t, 2))), y: Landing.step(4 * t * (t - 1) * toss + 1.75 * t * t), size: Landing.step((i % 2 == 1 ? 0.375 : 0.5) * (1 - pow(t, 4))), tone: Landing.tones[i % Landing.tones.count])
            }.filter { $0.size > 0 }
        }

        static func == (a: Landing, b: Landing) -> Bool {
            a.grow == b.grow && a.lift == b.lift && a.flash == b.flash && a.ring?.out == b.ring?.out && a.ring?.thick == b.ring?.thick && a.chips == b.chips
        }
    }
}

// MARK: - How it sounds

extension Quad {
    /// One of the game's sounds as a wave: square, and gone in a breath. `after` seconds of silence come first, for a
    /// sound that belongs to something still falling.
    static func wave(_ notes: [[Double]], after: Double, rate: Double) -> [Float] {
        let (loud, still) = (0.05, 0.0001)
        let ends = notes.map { $0[1] + $0[2] }.max() ?? 0
        var out = [Float](repeating: 0, count: Int(((after + ends) * rate).rounded(.up)))
        for note in notes {
            let (pitch, start, length) = (note[0], after + note[1], note[2])
            for i in Int(start * rate) ..< min(out.count, Int((start + length) * rate)) {
                let t = Double(i) / rate - start
                let up = (t * pitch).truncatingRemainder(dividingBy: 1) < 0.5
                out[i] += Float((up ? 1 : -1) * loud * pow(still / loud, t / length))
            }
        }
        return out
    }
}

// MARK: - Color

extension Quad {
    /// A mixed color is stored as its RGB value, this far above the palette's own numbers.
    static let mixed = 1_000_000
    /// A cell nobody has painted.
    static let bare: UInt32 = 0xF4F4F4

    static func shades(_ palette: String) -> [QuadArt.Shade] { QuadArt.palettes[palette] ?? QuadArt.palettes["default"] ?? [] }

    /// The color of a value on the board, as 0xRRGGBB.
    static func rgb(_ value: Int, palette: String) -> UInt32 {
        if let shade = shades(palette).first(where: { $0.index == value }) { return shade.rgb }
        return value >= mixed && value <= mixed + 0xFFFFFF ? UInt32(value - mixed) : bare
    }

    /// "#1D70B8" as a number.
    static func rgb(hex: String) -> UInt32? {
        let digits = hex.hasPrefix("#") ? hex.dropFirst() : hex[...]
        return digits.count == 6 ? UInt32(digits, radix: 16) : nil
    }

    /// `share` of one color over another, 0 to 1.
    static func blend(_ rgb: UInt32, _ share: Double, over ground: UInt32) -> UInt32 {
        [16, 8, 0].reduce(UInt32(0)) { all, shift in
            let (a, b) = (Double(rgb >> shift & 0xFF), Double(ground >> shift & 0xFF))
            return all | UInt32((b + (a - b) * share + 0.5).rounded(.down)) << shift
        }
    }

    /// What a person would call it. A mixed color goes by the closest one that has a name.
    static func name(_ value: Int, palette: String) -> String {
        let own = shades(palette)
        if let shade = own.first(where: { $0.index == value }) { return shade.name }
        guard value >= mixed, value <= mixed + 0xFFFFFF else { return "color \(value)" }
        let at = look(UInt32(value - mixed))
        func far(_ rgb: UInt32) -> Double {
            let to = look(rgb)
            return pow(at.0 - to.0, 2) + pow(at.1 - to.1, 2) + pow(at.2 - to.2, 2)
        }
        var best = (name: "", far: Double.infinity)
        for (name, rgb) in own.map({ ($0.name, $0.rgb) }) + QuadArt.words.map({ ($0.name, $0.rgb) }) {
            let gap = far(rgb)
            if gap < best.far { best = (name, gap) }
        }
        return best.name
    }

    /// OKLab: distances in it match how far apart two colors look.
    private static func look(_ rgb: UInt32) -> (Double, Double, Double) {
        func channel(_ shift: UInt32) -> Double {
            let c = Double(rgb >> shift & 0xFF) / 255
            return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        let (r, g, b) = (channel(16), channel(8), channel(0))
        let l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
        let m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
        let s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
        return (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)
    }

    /// The mixer's color: hue 0 to 359, the other two 0 to 100.
    struct Mix: Equatable {
        var h: Double
        var s: Double
        var v: Double

        static let lastHue = 359.0
        /// How far the thumb stays inside each edge of the shades.
        static let inset = 16.0

        init(h: Double, s: Double, v: Double) { (self.h, self.s, self.v) = (h, s, v) }

        /// A gray has no hue and black no strength either: those stay as they were, so passing through white never loses the color.
        init(_ rgb: UInt32, was: Mix = Mix(h: 0, s: 0, v: 0)) {
            let (r, g, b) = (Double(rgb >> 16 & 0xFF) / 255, Double(rgb >> 8 & 0xFF) / 255, Double(rgb & 0xFF) / 255)
            let top = max(r, g, b)
            let span = top - min(r, g, b)
            if top == 0 { self.init(h: was.h, s: was.s, v: 0); return }
            if span == 0 { self.init(h: was.h, s: 0, v: top * 100); return }
            let turn = top == r ? ((g - b) / span).truncatingRemainder(dividingBy: 6) : top == g ? (b - r) / span + 2 : (r - g) / span + 4
            self.init(h: (turn * 60 + 360).truncatingRemainder(dividingBy: 360), s: span / top * 100, v: top * 100)
        }

        var rgb: UInt32 {
            let hue = (h.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
            let value = v / 100
            let chroma = value * (s / 100)
            let side = chroma * (1 - abs((hue / 60).truncatingRemainder(dividingBy: 2) - 1))
            let base = value - chroma
            let (r, g, b) = hue < 60 ? (chroma, side, 0) : hue < 120 ? (side, chroma, 0) : hue < 180 ? (0, chroma, side) : hue < 240 ? (0, side, chroma) : hue < 300 ? (side, 0, chroma) : (chroma, 0, side)
            func byte(_ part: Double) -> UInt32 { UInt32(max(0, min(255, ((part + base) * 255 + 0.5).rounded(.down)))) }
            return byte(r) << 16 | byte(g) << 8 | byte(b)
        }

        /// The value a pixel of this color is stored as.
        var value: Int { Quad.mixed + Int(rgb) }

        /// Another hue. White, gray and black have none to show, so they take a full one: the strip always answers.
        func turned(to hue: Double) -> Mix {
            let h = max(0, min(Mix.lastHue, (hue + 0.5).rounded(.down)))
            return s < 12 || v < 12 ? Mix(h: h, s: 85, v: 90) : Mix(h: h, s: s, v: v)
        }

        /// The shade at a point of the field, 0 to 1 from its top left.
        func shaded(x: Double, y: Double) -> Mix {
            let whole = { (part: Double) in max(0, min(100, (part * 100 + 0.5).rounded(.down))) }
            return Mix(h: h, s: whole(x), v: whole(1 - y))
        }

        /// Where a finger `at` points along a side stands, 0 to 1, on the thumb's own scale.
        static func along(_ at: Double, _ length: Double) -> Double { max(0, min(1, (at - inset) / max(1, length - 2 * inset))) }
    }
}
