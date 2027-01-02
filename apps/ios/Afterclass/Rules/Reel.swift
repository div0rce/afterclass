// The feed's cards as the server sends them finished (docs/FEED.md §12), and the reel's own rules: which
// card is next, when more are asked for, how long a card was looked at, the run, and what each sound is
// made of. No views here, so the checks run it without a phone and hold it to the site's numbers.
import Foundation

// MARK: What the server sends

struct ReelEmblem: Decodable, Hashable {
    let shape, fg, bg: String
    var art: ItemArt?
}

struct ReelScore: Decodable, Hashable {
    struct Tile: Decodable, Hashable {
        let points, tier: String
    }
    let total: String
    let tiles: [Tile]
}

/// What stands in a card's scene. Every part but `art` is only there when the scene has it.
struct ReelScene: Decodable, Hashable {
    /// One of the site's drawings by its name in Drawings.json. Empty: the room's color alone.
    var art: String
    var people: [Card]?
    var words: [String: String]?
    var colors: [String: String]?
    var lit: [Int]?
    var light: String?
    var stamps: [String]?
    var item: ItemArt?
    var emblem: ReelEmblem?
    var mystery: Bool?
    var film: String?
    var score: ReelScore?
    var logo: String?
    var hall: ReelHall?
}

/// One of Blackout's halls on its night.
struct ReelHall: Decodable, Hashable {
    let art, day: String
    let lit: Int
}

struct ReelFace: Decodable, Hashable {
    struct Way: Decodable, Hashable {
        let label, href: String
        /// The key read aloud, when its words alone do not say what it opens.
        var said: String?
    }
    struct Tag: Decodable, Hashable {
        let text: String
        var flame: Bool?
    }
    let room: String
    var color, ink, word: String?
    var line: String
    var to, sub: String?
    var key: Way?
    var tag: Tag?
    var you: Bool?
    var people: [Card]
    var scene: ReelScene
}

struct SaidRow: Decodable, Hashable, Identifiable {
    let id, answer: String
    let count, votes: Int
}

struct ReelCard: Decodable, Hashable, Identifiable {
    struct Call: Decodable, Hashable {
        struct Side: Decodable, Hashable, Identifiable {
            let id, answer: String
            let count: Int
            let outcome, word, line: String
        }
        let sides: [Side]
        var top: Int { sides.map(\.count).max() ?? 1 }
    }
    struct Said: Decodable, Hashable {
        let day: String
        let split: [SaidRow]
        let mine: String?
    }
    struct Match: Decodable, Hashable { let left: Int }
    struct Moment: Decodable, Hashable {
        let id: String
        /// How many throws are picked in the card. None: the try is taken and the game opened at `href`.
        let throwCount: Int
        let key: String
        let href: String?
        private enum CodingKeys: String, CodingKey { case id, key, href, throwCount = "throws" }
    }
    struct Sponsor: Decodable, Hashable {
        struct Coupon: Decodable, Hashable { let placementId, offer: String }
        let name, href: String
        let coupon: Coupon?
    }
    /// A game played in the card (docs/FEED.md §7.17): the page that is its picture.
    struct Round: Decodable, Hashable {
        let game, href: String
        /// The other player's round it is played against.
        var moment: String? { URLComponents(string: href)?.queryItems?.first { $0.name == "moment" }?.value }
    }

    let id, kind: String
    /// From the mix: what the reader did with it is reported.
    var mix: Bool?
    var face: ReelFace
    var call: Call?
    var said: Said?
    var match: Match?
    var moment: Moment?
    var sponsor: Sponsor?
    var round: Round?
}

struct ReelNews: Decodable {
    let cards: [ReelCard]
    let until, tag: String
}

struct ReelPage: Decodable {
    let cards: [ReelCard]
    let next: Int?
    let end: ReelFace?
}

/// What a played card says, in the server's words.
struct PlayedWords: Decodable, Hashable {
    let line: String
    var sub: String?
}

// MARK: Playing a card

enum Throw: String, Codable, CaseIterable, Hashable {
    case rock, paper, scissors
    var name: String { rawValue.capitalized }
    func beats(_ other: Throw) -> Bool {
        switch self {
        case .rock: other == .scissors
        case .paper: other == .rock
        case .scissors: other == .paper
        }
    }
}

/// POST /api/v1/quick
struct QuickAnswer: Decodable, Hashable {
    struct Score: Decodable, Hashable { let outcome: String }
    let mine: [Throw]
    var theirs: [Throw]?
    var opponent: Card?
    var score: Score?
    let left: Int
    let told: PlayedWords?
}

/// POST /api/v1/moments/:id/try
struct TryAnswer: Decodable, Hashable {
    let outcome: String
    let told: PlayedWords?
    /// The throws the reader met: a hand's, or as much of a match as was played.
    let met: [Throw]

    private enum Part: CodingKey { case outcome, told, reveal }
    private enum Shown: CodingKey { case theirs, met }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Part.self)
        outcome = try box.decode(String.self, forKey: .outcome)
        told = try box.decodeIfPresent(PlayedWords.self, forKey: .told)
        // `theirs` is a hand in one game and a score in another.
        let reveal = try? box.nestedContainer(keyedBy: Shown.self, forKey: .reveal)
        met = (try? reveal?.decode([Throw].self, forKey: .theirs)) ?? (try? reveal?.decode([Throw].self, forKey: .met)) ?? []
    }
}

/// POST /api/v1/feed/said
struct SaidAnswer: Decodable, Hashable {
    let split: [SaidRow]
    let mine: String?
    var told: PlayedWords?
}

/// What the page that is a round's picture says of it (apps/web/src/platform/native.ts `roundSays`).
struct RoundWord: Equatable {
    enum Phase: String { case rest, dealing, live, over }
    let id: String
    let phase: Phase
    /// The game stands in the picture. Until it does, its cover is shown.
    let drawn: Bool
    var line, sub, mood: String?
    /// All there is to say of it is known, so the reel may move on.
    var settled = false

    /// Nil for anything a page of ours does not say.
    init?(_ ask: [String: Any]) {
        guard let id = ask["id"] as? String, let phase = (ask["phase"] as? String).flatMap(Phase.init) else { return nil }
        (self.id, self.phase) = (id, phase)
        drawn = ask["drawn"] as? Bool ?? false
        (line, sub, mood) = (ask["line"] as? String, ask["sub"] as? String, ask["mood"] as? String)
        settled = ask["settled"] as? Bool ?? false
    }

    /// The reader's fingers are the game's: the reel does not turn and nothing lies over the picture.
    var playing: Bool { phase == .live || phase == .dealing }
    var scored: Scored? {
        switch mood {
        case "right": .right
        case "wrong": .wrong
        case "level": .level
        default: nil
        }
    }
}

enum Scored { case right, wrong, level }

/// What the reader has done with one card. It outlives the card's view, which goes when it scrolls away.
struct ReelPlay: Equatable {
    var hand: [Throw] = []
    var busy = false
    var note: String?
    /// Refused for good: there is nothing left to try here.
    var gone = false
    var quick: QuickAnswer?
    var tried: TryAnswer?
    /// The try is had and the game was opened once; the key only leads there.
    var taken = false
    var picked: String?
    var said: SaidAnswer?
    /// The shop's deal, once it was taken here.
    var deal: Deal?
    /// What the round in the card last said.
    var round: RoundWord?

    /// Decided: the card can be left.
    var over: Bool { quick != nil || tried != nil || picked != nil || said != nil || gone }
}

extension ReelCard {
    /// How many throws the card asks for.
    var asks: Int { match != nil ? 3 : moment?.throwCount ?? 0 }

    /// The face with what was played laid over it.
    func shown(_ play: ReelPlay) -> ReelFace {
        var face = self.face
        if let side = call?.sides.first(where: { $0.id == play.picked }) {
            face.word = side.word
            face.sub = side.line
        } else if said != nil {
            face.sub = play.note ?? play.said?.told?.sub ?? face.sub
        } else if let quick = play.quick {
            face.line = quick.told?.line ?? face.line
            face.sub = quick.told?.sub
            face.people = quick.opponent.map { [$0] } ?? []
            face.scene.people = face.people
            face.scene.art = quick.score.map { "match.\(Self.mood(won: $0.outcome == "won", lost: $0.outcome == "lost"))" } ?? "match.open"
        } else if let tried = play.tried {
            face.line = tried.told?.line ?? face.line
            face.sub = tried.told?.sub
            face.scene.art = "moment.\(Self.mood(won: tried.outcome == "beat", lost: tried.outcome == "missed"))"
        } else if round != nil {
            if let word = play.round, word.phase == .over, let line = word.line {
                face.line = line
                face.sub = word.sub
            } else if play.round?.playing == true, face.people.isEmpty {
                // What to do is said on the picture while it is played. Under it is only which game it is.
                face.line = face.sub ?? face.line
                face.sub = nil
            }
        } else if sponsor != nil {
            face.sub = play.deal?.line ?? face.sub
        } else if let note = play.note {
            face.line = note
            if moment != nil { face.sub = nil }
        }
        return face
    }

    /// How the other player stands after it: out when the reader won, glad when they lost.
    private static func mood(won: Bool, lost: Bool) -> String { won ? "out" : lost ? "glad" : "plain" }
}

extension ReelPlay {
    /// The other side's throws, once they are known, and the reader's that met them.
    var theirs: [Throw] { quick?.theirs ?? tried?.met ?? [] }
    var mine: [Throw] {
        if let quick { return quick.mine }
        return tried == nil ? hand : Array(hand.prefix(theirs.count))
    }

    var scored: Scored? {
        switch quick?.score?.outcome ?? tried?.outcome {
        case "won", "beat": return .right
        case "lost", "missed": return .wrong
        // A hand that waits has no result yet, so it neither carries a run on nor ends it.
        default: return quick == nil && tried == nil ? nil : .level
        }
    }
}

// MARK: The reel

/// Every card the reader has, in order: the catch-up, then the mix, which has no end but the day's.
struct Reel {
    enum Stop: Identifiable, Hashable {
        case card(ReelCard, place: String, tag: String?)
        case retry
        case end(ReelFace)

        var id: String {
            switch self {
            case .card(let card, let place, _): "\(place) \(card.id)"
            case .retry: "retry"
            case .end: "end"
            }
        }
    }

    /// Empty pages of the mix read in a row before the reel waits for the reader to move again.
    static let emptyPages = 6

    private(set) var news: [ReelCard]
    private(set) var until: String
    private(set) var tag: String
    private(set) var mix: [ReelCard] = []
    private(set) var next: Int?
    private(set) var end: ReelFace?
    private(set) var over = false
    var failed = false
    /// Quick matches the reader has thrown.
    private(set) var played: Set<String> = []

    init(_ news: ReelNews) {
        self.news = news.cards
        until = news.until
        tag = news.tag
    }

    /// The mix as it is drawn. A match nobody has thrown yet holds back the match right behind it: two of the
    /// same empty card in a row is one card twice.
    var shown: [ReelCard] {
        mix.reduce(into: []) { out, card in
            if card.match != nil, let last = out.last, last.match != nil, !played.contains(last.id) { return }
            out.append(card)
        }
    }

    /// The reel ends on such a match: there is more, and it comes once the match is thrown.
    var held: Bool {
        guard shown.count < mix.count, let last = shown.last else { return false }
        return last.match != nil && !played.contains(last.id)
    }

    var stops: [Stop] {
        let below = shown.enumerated().map { Stop.card($1, place: "mix", tag: $0 == 0 ? tag : nil) }
        var all = news.map { Stop.card($0, place: "news", tag: nil) } + below
        if failed { all.append(.retry) } else if over, !held, let end { all.append(.end(end)) }
        return all
    }

    /// True on the first card below the catch-up and past it: the reader has caught up.
    func caughtUp(at stop: String) -> Bool { !stop.hasPrefix("news ") }

    /// More is asked for two cards before the reader reaches the last one.
    func wantsMore(at stop: String?) -> Bool {
        guard !over, !failed, !held else { return false }
        let all = stops
        let here = all.firstIndex { $0.id == stop } ?? 0
        return here + 2 >= all.count - 1
    }

    /// Takes a page of the mix in. False: it had no card, and there is more behind it.
    mutating func take(_ page: ReelPage) -> Bool {
        failed = false
        let have = Set(mix.map(\.id))
        let fresh = page.cards.filter { !have.contains($0.id) }
        mix += fresh
        next = page.next
        if page.next == nil {
            over = true
            end = page.end
        }
        return over || !page.cards.isEmpty
    }

    mutating func threw(_ id: String) { played.insert(id) }
    mutating func drop(_ id: String) { mix.removeAll { $0.id == id } }

    /// The catch-up read again when the feed comes back up: the cards already there say what is true now.
    /// None is added or taken away under the reader.
    mutating func freshen(_ again: ReelNews) {
        let now = Dictionary(again.cards.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        news = news.map { now[$0.id] ?? $0 }
    }

    /// The stop after this one, or the one before.
    func beside(_ stop: String?, by: Int) -> String? {
        let all = stops
        let at = (all.firstIndex { $0.id == stop } ?? 0) + by
        return all.indices.contains(at) ? all[at].id : nil
    }
}

/// How long a card was looked at, told to the server once it has been seen for a second and again when it is
/// left. Times are milliseconds on any clock that only runs forward.
struct Dwell {
    /// The shortest look worth telling: a card flicked past says as much as one stayed on.
    static let flick = 200.0
    static let seen = 1000.0

    private var since: Double?
    private var total = 0.0
    private var sent = 0.0

    mutating func begin(_ now: Double) { if since == nil { since = now } }
    mutating func pause(_ now: Double) {
        if let since { total += now - since }
        since = nil
    }

    func length(_ now: Double) -> Double { total + (since.map { now - $0 } ?? 0) }
    /// How long until the first word about it. Nil once it was told.
    func wait(_ now: Double) -> Double? { sent < Self.seen ? Swift.max(0, Self.seen - length(now)) + 20 : nil }

    /// The length to tell, if there is anything new to tell.
    mutating func due(_ now: Double) -> Int? {
        let ms = length(now).rounded()
        guard ms >= Self.flick, ms > sent else { return nil }
        sent = ms
        return Int(ms)
    }
}

/// How many calls, matches and moments in a row went right on this visit. It is kept nowhere and pays nothing.
struct ReelRun: Equatable {
    static let marks = [3, 5, 10, 15, 20, 30]
    private(set) var count = 0

    var next: Int { Self.marks.first { $0 > count } ?? (count / 10 + 1) * 10 }
    /// Where the pips start counting from.
    var last: Int {
        guard let at = Self.marks.firstIndex(of: next) else { return next - 10 }
        return at == 0 ? 0 : Self.marks[at - 1]
    }
    var marked: Bool { count > 0 && (Self.marks.contains(count) || (count > 30 && count % 10 == 0)) }

    /// `calm`: a reader who said they are under 18 feels the result, and no run is counted.
    mutating func score(_ how: Scored, calm: Bool) -> Sound {
        switch how {
        case .level: return .tap
        case .wrong:
            count = 0
            return .wrong
        case .right:
            if calm { return .right }
            count += 1
            return marked ? .mark : .right
        }
    }
}

// MARK: Sound

/// Each sound of the reel is two or three notes, made here: there is no audio file.
enum Sound: String, CaseIterable {
    case turn, tap, right, wrong, mark

    struct Note: Equatable, Decodable {
        let from: Double
        var to: Double?
        let at, length: Double
        let wave: String
        let gain: Double
        private enum CodingKeys: String, CodingKey { case from, to, at, wave, gain, length = "for" }

        init(_ from: Double, to: Double? = nil, at: Double, for length: Double, _ wave: String, _ gain: Double) {
            (self.from, self.to, self.at, self.length, self.wave, self.gain) = (from, to, at, length, wave, gain)
        }
    }

    var notes: [Note] {
        switch self {
        case .turn: [Note(240, to: 180, at: 0, for: 0.04, "triangle", 0.05)]
        case .tap: [Note(520, at: 0, for: 0.03, "square", 0.04)]
        case .right: [Note(523, at: 0, for: 0.07, "square", 0.05), Note(659, at: 0.07, for: 0.07, "square", 0.05), Note(784, at: 0.14, for: 0.12, "square", 0.05)]
        case .wrong: [Note(196, to: 131, at: 0, for: 0.2, "sawtooth", 0.05)]
        case .mark:
            [
                Note(523, at: 0, for: 0.06, "square", 0.05), Note(659, at: 0.06, for: 0.06, "square", 0.05),
                Note(784, at: 0.12, for: 0.06, "square", 0.05), Note(1047, at: 0.18, for: 0.22, "triangle", 0.07),
            ]
        }
    }

    /// How it feels in the hand (`Native.feel`). A press has no feel of its own here.
    var feel: String? {
        switch self {
        case .right, .mark: "win"
        case .wrong: "fail"
        case .turn, .tap: nil
        }
    }

    /// The sound as samples, one channel.
    func samples(rate: Double) -> [Float] { Self.samples(notes, rate: rate) }

    /// Any few notes as samples, one channel: a game's own sounds are made the same way.
    static func samples(_ notes: [Note], rate: Double) -> [Float] {
        let length = notes.map { $0.at + $0.length }.max() ?? 0
        var out = [Float](repeating: 0, count: Int((length * rate).rounded(.up)) + 1)
        for note in notes {
            let first = Int(note.at * rate)
            let count = Int(note.length * rate)
            var turn = 0.0
            for i in 0 ..< count where first + i < out.count {
                let t = Double(i) / rate
                let pitch = note.from + ((note.to ?? note.from) - note.from) * t / note.length
                // Up in five thousandths of a second, then down to nothing: no click at either end.
                let loud = t < 0.005 ? t / 0.005 : 1 - (t - 0.005) / (note.length - 0.005)
                out[first + i] += Float(wave(note.wave, turn) * note.gain * loud)
                turn = (turn + pitch / rate).truncatingRemainder(dividingBy: 1)
            }
        }
        return out
    }

    private static func wave(_ name: String, _ turn: Double) -> Double {
        switch name {
        case "square": turn < 0.5 ? 1 : -1
        case "sawtooth": turn < 0.5 ? 2 * turn : 2 * turn - 2
        default: turn < 0.25 ? 4 * turn : turn < 0.75 ? 2 - 4 * turn : 4 * turn - 4
        }
    }
}

// MARK: The poster word

enum Poster {
    /// How long after a card is played the reel moves on by itself. Long enough to read a result.
    static let advance = 1800

    /// How many letters a shop's name must fit on one line: its longest word, never fewer than four.
    static func span(_ name: String) -> Int { max(4, name.split(whereSeparator: \.isWhitespace).map(\.count).max() ?? 0) }

    /// Five letters fill the width. A longer word is set smaller, so it stays whole.
    static func fit(_ text: String) -> Double { min(1, 5 / Double(text.split(whereSeparator: \.isWhitespace).map(\.count).max() ?? 5)) }

    /// The smallest whole width up to `room` that still holds, when every wider one does too.
    static func narrowest(_ room: Int, holds: (Int) -> Bool) -> Int {
        var (low, high) = (1, max(1, room))
        while low < high {
            let middle = (low + high) / 2
            if holds(middle) { high = middle } else { low = middle + 1 }
        }
        return high
    }

    /// The word set on lines no wider than `width`: broken between words, and inside one only when it is wider alone.
    static func lines(_ text: String, width: Double, measure: (String) -> Double) -> [String] {
        var lines: [String] = []
        var line = ""
        for word in text.split(whereSeparator: \.isWhitespace).map(String.init) {
            let longer = line.isEmpty ? word : "\(line) \(word)"
            if measure(longer) <= width {
                line = longer
                continue
            }
            if !line.isEmpty { lines.append(line) }
            line = ""
            for letter in word {
                if !line.isEmpty, measure(line + String(letter)) > width {
                    lines.append(line)
                    line = ""
                }
                line.append(letter)
            }
        }
        if !line.isEmpty { lines.append(line) }
        return lines
    }
}
