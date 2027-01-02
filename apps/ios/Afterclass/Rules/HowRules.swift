// What a game says of itself the first time a player opens it (docs/FRONTEND.md §9b-3): the site's own cards, word
// for word. The numbers on them are the server's. Only Foundation in here: apps/ios/Checks holds every line to
// the site's (how.json, written by apps/web/src/platform/native-how.test.ts).
import Foundation

/// One card: a scene, a line, a small line.
struct HowCard: Equatable, Identifiable {
    let id: String
    /// Set big behind the scene, like a poster.
    let word: String
    let line: String
    let sub: String
    /// The scene, by its name in Drawings.json, and what it is handed to show.
    let art: String
    var says: [String: String] = [:]
    /// The scene's color, and the color of what is pressed on it.
    let room: UInt32
    let lamp: UInt32

    static func daily(_ day: Daily) -> [HowCard] {
        [
            HowCard(id: "prompts", word: "\(day.seconds.said)s", line: "\(day.prompts.said) prompts, \(day.seconds.said) seconds each.", sub: "Type fast. The clock does not stop.", art: "how.daily.prompts", says: ["seconds": day.seconds.said], room: 0x7CF29A, lamp: 0x7CF29A),
            HowCard(id: "rare", word: "Rare", line: "Say what nobody else says.", sub: "The fewer who said it, the more points.", art: "how.daily.rare", room: 0xA98BFF, lamp: 0xA98BFF),
            HowCard(id: "once", word: "Once", line: "One go a day. Scores land at campus midnight.", sub: "\(day.pays.play.said) tickets now, up to \(day.pays.scoreMax.said) more then.", art: "how.daily.once", says: ["tickets": "+\(day.pays.play.said)"], room: 0x2A3070, lamp: 0xFFD635),
        ]
    }
}

/// Which games have introduced themselves on this phone.
enum How: String, CaseIterable {
    case daily, sandwich

    /// Raised when the cards say something new, so they are shown once more.
    private var version: Int { 1 }
    private var mark: String { "ac.how.\(rawValue).\(version)" }

    func seen(in store: UserDefaults = .standard) -> Bool { store.bool(forKey: mark) }
    func saw(in store: UserDefaults = .standard) { store.set(true, forKey: mark) }

    /// Somebody new has just been through first run on this phone: to them every game is a new one.
    static func startOver(in store: UserDefaults = .standard) {
        for how in allCases { store.removeObject(forKey: how.mark) }
    }

    /// Today's game introduces itself only while it waits to be started: never over one in play, and never over a result.
    static func opens(_ day: Daily?, seen: Bool) -> Bool { day?.status == .ready && !seen }
}
