// The streak as the server sends it (GET /api/v1/streak), and the little the card works out from it: where
// each freeze stands, how full the day's bar is, and the time left. Only Foundation in here: apps/ios/Checks
// holds it to the site's own answers (apps/web/src/platform/streak-card.ts), without a phone.
import Foundation

struct Streak: Decodable, Equatable {
    struct Daily: Decodable, Equatable, Identifiable {
        let id: String
        let label: String
        let goal: Int
        let progress: Int
        let tickets: Int
        let done: Bool
    }
    let current: Int
    let best: Int
    let freezes: Int
    let maxFreezes: Int
    let playedToday: Bool
    let freezesNeeded: Int
    let comebackDue: Bool
    let comebackTickets: Int
    let endsAt: String
    let dailies: [Daily]
    /// Where the streak stands, in the server's words. Heard, not printed.
    let standing: String

    /// Held, held and about to be spent on a missed day, or an empty place.
    enum Ice: String { case held, due, empty }

    /// Freezes the next play will spend.
    var due: Int { playedToday ? 0 : freezesNeeded }

    var ice: [Ice] {
        (0 ..< max(0, maxFreezes)).map { $0 >= freezes ? .empty : $0 < due ? .due : .held }
    }

    /// What VoiceOver says on the stack of ice, which is one key to the shop.
    var iceLine: String {
        "\(freezes) of \(maxFreezes) freezes held\(due > 0 ? ", \(due) used on your next play" : ""). \(freezes < maxFreezes ? "Get a freeze" : "Open the shop")"
    }

    /// One cut of the day's bar: the same score fills them left to right.
    struct Stop: Identifiable {
        let daily: Daily
        /// 0 to 1.
        let fill: Double
        var id: String { daily.id }
    }

    var stops: [Stop] {
        // By place too, so two with one goal keep the server's order.
        let sorted = dailies.enumerated().sorted { ($0.element.goal, $0.offset) < ($1.element.goal, $1.offset) }.map(\.element)
        let score = sorted.map(\.progress).max() ?? 0
        return sorted.enumerated().map { place, daily in
            let from = place == 0 ? 0 : sorted[place - 1].goal
            let fill = Double(score - from) / Double(max(1, daily.goal - from))
            return Stop(daily: daily, fill: min(1, max(0, fill)))
        }
    }

    /// The end of the campus day.
    var ends: Date? { try? Date(endsAt, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }

    struct Left: Equatable {
        let hours: Int
        let minutes: Int
        var short: String { "\(hours)h \(minutes < 10 ? "0" : "")\(minutes)m" }
    }

    static func left(until end: Date, now: Date) -> Left {
        let minutes = Int(max(0, end.timeIntervalSince(now)) / 60)
        return Left(hours: minutes / 60, minutes: minutes % 60)
    }
}
