// The arcade as the server sends it, and the little the page works out from it: a live line in the player's
// own time zone, a countdown, whose turn it is to move, what their character says. Only Foundation in here:
// apps/ios/Checks holds every word to the site's own (apps/web/src/platform/native-arcade.test.ts), without a phone.
import Foundation

/// GET /api/v1/arcade. The order, the words and what can be opened are the server's.
struct Arcade: Decodable, Equatable {
    struct Cover: Decodable, Equatable, Identifiable {
        let key: String
        /// The drawing: `cover.<this>`, and `stage.<this>` when the game has a scene.
        let cover: String
        let name: String
        let tagline: String
        /// Where the game stands. Nil on the stage once it is simply out.
        let when: String?
        /// Only a game that can be played has one.
        let url: String?
        /// The one release the page counts down to.
        let opensAt: String?
        var id: String { key }
    }

    /// The server's clock, in thousandths of a second. Countdowns run on it.
    let now: Double
    let top: Cover?
    let daily: Bool
    let shelf: [Cover]

    /// GET /api/v1/arcade/adults: covers of its own, because the answer above is the same for everybody.
    struct Grown: Decodable { let shelf: [Cover] }

    /// The shelf with those covers on it: after the games that can be played, before the ones for later.
    func shelf(with grown: [Cover]) -> [Cover] {
        let later = shelf.lastIndex { $0.url != nil }.map { $0 + 1 } ?? 0
        return Array(shelf[..<later]) + grown + Array(shelf[later...])
    }

    /// Where Quad is played, wherever it stands on the page.
    var quad: String? { ([top].compactMap { $0 } + shelf).first { $0.cover == "quad" && $0.url != nil }?.url }
}

/// GET /api/v1/arcade/top: the games most of this campus played this week. None until enough people played
/// enough games, and then there is no row.
struct TopPlayed: Decodable, Equatable {
    struct Game: Decodable, Equatable {
        let id: String
        let players: Int
    }
    struct Row: Equatable, Identifiable {
        let id: String
        let name: String
        let players: Int
        let url: String?
    }
    let games: [Game]
    /// What's on has a page to go to.
    let whatsOn: Bool

    /// The row as it is drawn, each game named and opened as the page over it does.
    func row(on page: Arcade) -> [Row] {
        games.compactMap { game in
            if game.id == "daily" { return Row(id: game.id, name: "Daily", players: game.players, url: page.daily ? "/daily" : nil) }
            return ([page.top].compactMap { $0 } + page.shelf).first { $0.cover == game.id }.map { Row(id: game.id, name: $0.name, players: game.players, url: $0.url) }
        }
    }
}

/// Times as the server sends and the site words them.
enum Times {
    private static let reader: ISO8601DateFormatter = {
        let made = ISO8601DateFormatter()
        made.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return made
    }()

    static func date(_ iso: String) -> Date? { reader.date(from: iso) }

    /// A moment taken apart in one time zone.
    struct Parts {
        /// Year, month and day, to compare with another date.
        let date: [Int]
        /// "9" or "9:30", with the minutes only when there are some.
        let clock: String
        let hour: Int
        let period: String
        /// "Mon".
        let weekday: String
        /// "EST", or "GMT+5:30" where English has no short name for it.
        let zone: String

        init(_ moment: Date, _ zone: TimeZone) {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            let all = calendar.dateComponents([.year, .month, .day, .hour, .minute, .weekday], from: moment)
            let hour = all.hour ?? 0, minute = all.minute ?? 0
            date = [all.year ?? 0, all.month ?? 0, all.day ?? 0]
            self.hour = hour
            period = hour < 12 ? "AM" : "PM"
            let twelve = hour % 12 == 0 ? 12 : hour % 12
            clock = minute == 0 ? "\(twelve)" : "\(twelve):" + (minute < 10 ? "0" : "") + "\(minute)"
            weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][((all.weekday ?? 1) - 1) % 7]
            let words = DateFormatter()
            words.locale = Locale(identifier: "en_US")
            words.timeZone = zone
            words.dateFormat = "zzz"
            let name = words.string(from: moment)
            // Apple's phones and Macs write London's winter as "GMT+0"; the site writes "GMT".
            self.zone = name == "GMT+0" ? "GMT" : name
        }
    }

    /// "9–10 PM EST", "11 AM–1 PM EST".
    static func range(_ start: Date, _ end: Date, _ zone: TimeZone) -> String {
        let a = Parts(start, zone), b = Parts(end, zone)
        return "\(a.clock)\(a.period == b.period ? "" : " \(a.period)")–\(b.clock) \(b.period) \(b.zone)"
    }

    /// "tonight", "today", "tomorrow" or "Sun": the start's day as seen from `now`.
    static func day(_ start: Date, now: Date, _ zone: TimeZone) -> String {
        let then = Parts(start, zone), today = Parts(now, zone).date
        if then.date == today { return then.hour >= 17 ? "tonight" : "today" }
        // The next calendar date, not 24 hours on: a daylight-saving day is 23 or 25 hours long.
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        if let next = calendar.date(byAdding: .day, value: 1, to: now), Parts(next, zone).date == then.date { return "tomorrow" }
        return then.weekday
    }

    /// What is left until a moment.
    struct Left: Equatable {
        let days, hours, minutes, seconds: Int

        init(until end: Date, now: Date) {
            let s = Int(max(0, end.timeIntervalSince(now)))
            (days, hours, minutes, seconds) = (s / 86_400, s / 3600 % 24, s / 60 % 60, s % 60)
        }

        /// "6d 16h 42m 05s".
        var short: String { "\(days)d \(Self.two(hours))h \(Self.two(minutes))m \(Self.two(seconds))s" }
        static func two(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }
    }

    /// "just now", "12 minutes ago", "3 hours ago", "2 days ago".
    static func ago(_ then: Date, now: Date) -> String {
        let minutes = Int(max(0, now.timeIntervalSince(then)) / 60)
        if minutes < 1 { return "just now" }
        if minutes < 60 { return "\(Words.some(minutes, "minute")) ago" }
        return minutes < 1440 ? "\(Words.some(minutes / 60, "hour")) ago" : "\(Words.some(minutes / 1440, "day")) ago"
    }
}

enum Words {
    /// "1,250", as the site writes it.
    static func plain(_ n: Int) -> String { n.formatted(.number.locale(Locale(identifier: "en_US"))) }
    /// "1 pixel", "1,250 pixels".
    static func some(_ n: Int, _ one: String) -> String { "\(plain(n)) \(one)\(n == 1 ? "" : "s")" }
}

/// One game's row in GET /api/v1/games/live: a real count of people here, or when they are asked to come.
struct GameLive: Decodable {
    struct Window: Decodable {
        let startsAt: String
        let endsAt: String
        var reason: String?
    }
    /// The whole answer.
    struct All: Decodable {
        let now: Double
        let games: [GameLive]
    }
    struct Line: Equatable {
        let text: String
        /// What VoiceOver says: the text is terse.
        let label: String
        /// A live window is on now.
        let lit: Bool
        /// It counts people, and does not name a time.
        let counts: Bool
    }
    let id: String
    let here: Int?
    let window: Window?

    /// A count only when the server sent one; otherwise the next live window, else nothing at all.
    func line(now: Date, zone: TimeZone) -> Line? {
        let from = window.flatMap { Times.date($0.startsAt) }, to = window.flatMap { Times.date($0.endsAt) }
        let lit = from.map { $0 <= now } == true && to.map { now < $0 } == true
        let reason = window?.reason
        if let here {
            // During a calendar window the count says why people are here.
            let why = lit ? reason.map { " · \($0)" } ?? "" : ""
            return Line(text: "\(here) here now\(why)", label: "\(here) signed-in \(here == 1 ? "player" : "players") here now\(why)", lit: lit, counts: true)
        }
        guard let from, let to, to > now else { return nil }
        if lit {
            let end = Times.Parts(to, zone), until = "\(end.clock) \(end.period)"
            return Line(text: "\(reason ?? "Live hour") now, till \(until)", label: "\(reason ?? "Live hour") on now, until \(until)", lit: true, counts: false)
        }
        let when = "\(Times.day(from, now: now, zone)) \(Times.range(from, to, zone))"
        // A calendar window says why it is there.
        if let reason { return Line(text: "\(reason), \(when)", label: "Next live hour, \(reason.lowercased()): \(when)", lit: false, counts: false) }
        return Line(text: "Live \(when)", label: "Next live hour: \(when)", lit: false, counts: false)
    }
}

/// The Daily band's key, from what the server says about today's game for this player.
struct DailyKey: Equatable {
    let text: String
    /// Something to press. Otherwise it only says why not.
    let key: Bool
}

extension DailyKey {
    /// `refused` is the status of an answer that was none.
    init(status: String?, refused: Int = 0) {
        if refused == 404 {
            self.init(text: "Not here yet", key: false)
        } else if status == "closed" {
            self.init(text: "Back tomorrow", key: false)
        } else {
            self.init(text: status == "done" ? "Results" : "Play", key: true)
        }
    }
}

/// The covers on screen take turns to move, one at a time (arcade-motion.tsx).
enum Turns {
    /// A move, start to rest, in seconds.
    static let play = 1.5
    /// The page is looked at before anything on it moves.
    static let first = 0.7

    /// The one after `last` on the page, round and round.
    static func next(_ onScreen: [String], after last: String?) -> String? {
        guard !onScreen.isEmpty else { return nil }
        let at = last.flatMap { onScreen.firstIndex(of: $0) } ?? -1
        return onScreen[(at + 1) % onScreen.count]
    }

    /// From one move's start to the next: two seconds with a shelf to go round, longer for one alone.
    static func beat(_ onScreen: Int) -> Double { max(2, 5 / Double(max(1, onScreen))) }
}

/// What the player's own character says on the arcade (POST /api/v1/next). The server picks it; none is no card.
struct Note: Decodable, Equatable {
    struct Answer: Decodable {
        let decisionId: String
        let card: Note?
    }
    enum Kind: String, Decodable {
        case play = "play_quad", game = "play_game", territory, sponsor = "sponsor_offer", plus = "plus_offer", store = "store_offer"
    }
    /// A place on the canvas where some of theirs were painted over.
    struct Place: Decodable, Equatable, Identifiable {
        let x, y, w, h, cells, painters: Int
        let latestAt: Double
        var id: String { "\(x),\(y)" }

        var spot: String { "Near (\(x + w / 2), \(y + h / 2))" }
        func why(now: Date) -> [String] {
            [Words.some(cells, "pixel"), Words.some(painters, "painter"), Times.ago(Date(timeIntervalSince1970: latestAt / 1000), now: now)]
        }
        /// Quad opened on it.
        func address(on quad: String) -> String? {
            guard var parts = URLComponents(string: quad) else { return nil }
            parts.path = "/canvas"
            parts.percentEncodedQuery = "at=\(x)%2C\(y)%2C\(w)%2C\(h)"
            return parts.string
        }
    }
    struct Pulse: Decodable, Equatable {
        let regions: [Place]
        let more: Int
        var foot: String { "\(more > 0 ? "And \(Words.some(more, "more pixel")) elsewhere. " : "")Most of your pixels first, then most painters, then newest." }
    }
    /// A line with its weight in the middle.
    struct Said: Equatable {
        /// Whose line it is, small above it: a game's name.
        var above = ""
        var before = "", strong = "", after = ""
        var whole: String { (above.isEmpty ? "" : above + " ") + before + strong + after }
    }

    let kind: Kind
    var cells: Int?
    var pulse: Pulse?
    /// A sponsor's line.
    var id, sponsor, text, href: String?
    /// The player's next step in a game: which, what it is called and the line. `href` is where it is played.
    var game, name, line: String?

    /// The places to go to, when there are some.
    var places: [Place] { kind == .territory ? pulse?.regions ?? [] : [] }
    var isOffer: Bool { kind == .plus || kind == .store }

    /// With Quad on the stage right there, the line need not name it.
    func said(quadOnTop: Bool) -> Said {
        switch kind {
        case .play: Said(before: quadOnTop ? "No pixel today?" : "No Quad today?")
        case .game: Said(above: name ?? "", before: line ?? "")
        case .territory: Said(before: "We lost ", strong: cells == 1 ? "a pixel." : "\(Words.some(cells ?? 0, "pixel")).")
        case .plus: Said(strong: "Afterclass+", after: " is open.")
        case .store: Said(strong: "The store", after: " is open.")
        case .sponsor: Said()
        }
    }

    /// The key at its end. None when each place is a key of its own.
    var go: String? {
        switch kind {
        case .play: "Place"
        case .game: "Play"
        case .territory: places.isEmpty ? "Fix it" : nil
        case .plus, .store: "See it"
        case .sponsor: nil
        }
    }

    /// Who an offer is for.
    static let grown = "For 18 or older. Everything free stays free."

    /// Laid over the character's own face: asking for a pixel, and robbed of some.
    var face: [Field: Int] {
        switch kind {
        case .play: [.eyes: 9, .brows: 6, .mouth: 3]
        case .territory: [.brows: 7, .mouth: 10]
        default: [:]
        }
    }

    /// Nine squares of theirs, `n` of them somebody else's color now: which, in the order they are taken.
    static func taken(_ n: Int) -> ArraySlice<Int> { [2, 1, 5, 4, 8, 0, 7, 3, 6].prefix(max(0, min(n, 8))) }
    /// Colors other players paint in. Which color is whose is not known, so none stands for anyone.
    static let rivals: [UInt32] = [0x2450A4, 0xFFD635, 0x00A368, 0x51E9F4, 0x811E9F, 0xFFA800]
}

/// Who stands on the arcade's stage and what they say there: the site's `stand()` (apps/web/src/platform/on-stage.ts,
/// ADR-0066). The server still picks the note; this only says where it is shown. Somebody is there always.
struct StageStand: Equatable {
    /// Who is playing, as far as the page knows: signed in, signed out, or not heard yet. Named as the site names them.
    enum Who: String { case player = "in", visitor = "out", loading }
    /// The player's own character, the grey stand-in of a visitor, or the place kept while a returning player's
    /// account is read, so nobody is shown a stranger first.
    enum Figure: String { case you, nobody, wait }
    /// What stands off the stage: a sponsor's ticket, the places of Quad Pulse (each a key of its own), or the
    /// whole band where no game is on a stage to say it from.
    enum Off: String { case ticket, places, band }

    /// Nil: no stage.
    var figure: Figure?
    /// The note the character says from the stage. Nil: they idle.
    var says: Note?
    var off: Off?

    /// `stage`: a game is on the stage this week. `hint`: somebody has played on this phone, so a player is likely
    /// on their way in. `card`: the server's note for this visit. `quad`: Quad can be played, so a note about it
    /// has somewhere to go.
    init(stage: Bool, who: Who, hint: Bool = false, card: Note?, quad: Bool) {
        // Only a player who is known has a note.
        let heard = who == .player ? card : nil
        let note = heard.flatMap { ($0.kind == .play || $0.kind == .territory) && !quad ? nil : $0 }
        guard stage else {
            off = note.map { $0.kind == .sponsor ? .ticket : .band }
            return
        }
        figure = who == .player ? .you : who == .visitor || !hint ? .nobody : .wait
        guard let note else { return }
        // Someone else's words are never the character's: a sponsor keeps its labeled ticket.
        if note.kind == .sponsor {
            off = .ticket
            return
        }
        says = note
        off = note.places.isEmpty ? nil : .places
    }
}

/// How tall the arcade's stage stands and where its art does, for what is said on it (ADR-0066). Quad's board
/// runs on behind whoever stands there and whatever they say. A drawn scene, or a cover propped up, is never
/// talked over: it stands on what is said, and the stage is as tall as it takes to keep it under the bar's keys.
struct StageFit: Equatable {
    /// Quad's board, which fills the stage, or a picture that stands on it whole.
    enum Art { case board, picture }
    /// Between a picture's foot and what is said under it.
    static let gap = 8.0

    let height: Double
    /// How far a picture's foot stands off the panel.
    let lift: Double

    /// `tall`: the stage with nothing said. `top`: where the bar's keys end. `art`: how tall the picture stands.
    /// `said`: how much of the stage's foot what is said takes, and none when nothing is.
    init(_ kind: Art, tall: Double, top: Double, art: Double = 0, said: Double) {
        let said = max(0, said)
        switch kind {
        case .board:
            lift = 0
            height = max(tall, said > 0 ? top + said : 0)
        case .picture:
            lift = said > 0 ? said + Self.gap : 0
            // Idle, it stands on the panel as it always has, whatever is over it.
            height = max(tall, said > 0 ? top + art + lift : 0)
        }
    }
}

/// GET /api/v1/next/game: what to play after a round of something else. None when nothing else is open.
struct NextGame: Decodable {
    struct Offer: Decodable, Equatable { let game, name, line, key, href: String }
    let next: Offer?
}

/// Whether the slot is asked for now. The server counts one view for each request and a sponsor is told that
/// count, so it is one request each time the page comes up, however often the rest of the page is asked for.
struct SlotTurn {
    private var due = false
    /// The page came up, and who is looking is known.
    mutating func up() { due = true }
    /// True once, when there is a game for the line to stand under. A load that was `left` for a newer one never
    /// takes the newer one's turn: its request would be dropped, and the slot would stay empty for the whole visit.
    mutating func take(_ game: Bool, left: Bool = false) -> Bool {
        guard game, !left else { return false }
        defer { due = false }
        return due
    }
}

/// This week's points by campus (GET /api/v1/rivalry). Fewer than two campuses is no rivalry.
struct Rivalry: Decodable, Equatable {
    struct Campus: Decodable, Equatable, Identifiable {
        let slug: String
        let name: String
        let rank, points, players: Int
        var id: String { slug }
    }
    let weekEnd: String
    let campuses: [Campus]

    /// Each campus's bar, as a share of the leader's points.
    var shares: [Double] {
        let top = max(1, campuses.map(\.points).max() ?? 1)
        return campuses.map { max(0.04, Double($0.points) / Double(top)) }
    }

    /// "Mon 7 PM EST": when it starts over, in the player's time.
    func resets(_ zone: TimeZone) -> String {
        guard let end = Times.date(weekEnd) else { return "" }
        let then = Times.Parts(end, zone)
        return "\(then.weekday) \(then.hour % 12 == 0 ? 12 : then.hour % 12) \(then.period) \(then.zone)"
    }
}
