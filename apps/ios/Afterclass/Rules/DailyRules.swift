// Today's game as the server sends it (docs/DAILY.md), and the little the phone works out for itself: the
// seconds left on the server's deadline, a tile's color, the words under an answer. The server alone decides
// whether an answer was in time. Only Foundation in here: apps/ios/Checks holds it to the site's own answers.
import Foundation

struct Daily: Decodable, Equatable {
    enum Status: String, Decodable { case closed, ready, playing, done }

    struct Prompt: Decodable, Equatable {
        let position: Int
        let of: Int
        let kind: String
        let text: String
        let deadline: String
        let seconds: Int
    }

    struct Answer: Decodable, Equatable, Identifiable {
        let position: Int
        let prompt: String
        let typed: String?
        let answer: String?
        let unlisted: Bool
        let addedLate: Bool
        let points: Int
        let count: Int?
        let players: Int?
        var id: Int { position }

        /// What it came to, in a few words. Nothing when there is nothing to add.
        var note: String? {
            if addedLate { return "You were right. We added it." }
            if unlisted { return "Not on the list yet. We check before midnight." }
            if typed == nil { return "Time ran out." }
            guard let count, let players else { return nil }
            return "\(count) of \(players) said this"
        }
    }

    struct Result: Decodable, Equatable {
        struct Paid: Decodable, Equatable {
            let play: Int
            let score: Int?
        }
        let day: String
        let settled: Bool
        let score: Int
        let answers: [Answer]
        let players: Int
        let rank: Int?
        let topPercent: Int?
        let tickets: Paid
        let share: String
    }

    struct Pays: Decodable, Equatable {
        let play: Int
        let scoreMax: Int
    }

    let status: Status
    let day: String
    let closesAt: String
    let campus: String
    let prompts: Int
    let seconds: Int
    let prompt: Prompt?
    let result: Result?
    let pays: Pays

    // MARK: The clock

    /// One press at a time. The clock may send once per prompt. If that fails too, retry by hand.
    struct Attempt {
        private(set) var sending = false
        private(set) var expired = false

        mutating func begin(automatic: Bool) -> Bool {
            guard !sending, !automatic || !expired else { return false }
            sending = true
            if automatic { expired = true }
            return true
        }

        mutating func retry() { sending = false }
    }

    /// A time as the server writes it.
    static func time(_ text: String) -> Date? {
        let exact = ISO8601DateFormatter()
        exact.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return exact.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }

    /// Whole seconds left before `deadline`, never below zero and never above what the prompt allows.
    static func left(until deadline: Date, now: Date, of allowance: Int) -> Int {
        min(allowance, max(0, Int(deadline.timeIntervalSince(now).rounded(.up))))
    }

    /// The last three tenths, when the stage turns red.
    static func low(of seconds: Int) -> Int { max(2, Int((Double(seconds) * 0.3).rounded())) }

    /// The color of a tile, 0 (nothing) to 4 (nearly nobody else said it).
    static func tier(_ points: Int) -> Int { points >= 90 ? 4 : points >= 70 ? 3 : points >= 40 ? 2 : points > 0 ? 1 : 0 }

    /// "Dec 25" for "2026-12-25".
    static func label(_ day: String) -> String {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        guard parts.count == 3, (1 ... 12).contains(parts[1]) else { return day }
        return "\(months[parts[1] - 1]) \(parts[2])"
    }

    /// The address a result is shared with: the daily page at this campus, marked as shared.
    static func link(root: String, campus: String) -> URL? {
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = root
        parts.path = "/daily"
        parts.queryItems = [URLQueryItem(name: "campus", value: campus), URLQueryItem(name: "utm_source", value: "daily"), URLQueryItem(name: "utm_medium", value: "share")]
        return parts.url
    }
}

/// How the campus answered a day that is over, and who did best.
struct DailyDay: Decodable, Equatable {
    struct Row: Decodable, Equatable { let answer: String; let count: Int }
    struct Prompt: Decodable, Equatable, Identifiable {
        let position: Int
        let text: String
        let players: Int
        let split: [Row]
        var id: Int { position }
    }
    let day: String
    let prompts: [Prompt]
}

struct DailyBoard: Decodable, Equatable {
    struct Row: Decodable, Equatable, Identifiable {
        let rank: Int
        let handle: String
        let score: Int
        let you: Bool
        var id: String { handle }
    }
    let rows: [Row]
}

/// The one reminder the phone holds: when it is due. The push's own rule (packages/core/src/push), on this phone's clock.
enum Remind {
    static let line = "Remind me when tomorrow's opens."
    static let detail = "One a day at most."
    static let blocked = "Notifications are off for Afterclass. Turn them on in iPhone Settings."
    static let title = "Afterclass"
    static let body = "Today's is open."
    static let path = "/daily"

    /// The time of day they played, the next day; never in the quiet hours, nor before the next game opens. One
    /// already held for after that opening stands.
    static func due(finished: Date, opens: Date, held: Date?, zone: TimeZone) -> Date {
        if let held, held > finished, held >= opens { return held }
        let due = send(after: finished, zone)
        if due >= opens { return due }
        var at = opens
        while quiet(at, zone) { at += 60 }
        return at
    }

    private static func minute(_ at: Date, _ zone: TimeZone) -> Int {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let parts = calendar.dateComponents([.hour, .minute], from: at)
        return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
    }

    /// 1 AM to 9 AM.
    private static func quiet(_ at: Date, _ zone: TimeZone) -> Bool { (60 ..< 540).contains(minute(at, zone)) }

    private static func send(after finished: Date, _ zone: TimeZone) -> Date {
        let due = finished + 23.5 * 3600
        let now = minute(due, zone)
        guard (60 ..< 540).contains(now) else { return due }
        return due + Double((now < 300 ? 50 : 540) - now) * 60
    }
}
