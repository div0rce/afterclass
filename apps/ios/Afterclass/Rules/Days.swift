// A day the server sent (YYYY-MM-DD, counted in UTC) in the site's words (`dayLabel` in social.tsx).
import Foundation

enum Days {
    private static let calendar: Calendar = {
        var made = Calendar(identifier: .gregorian)
        made.timeZone = TimeZone(identifier: "UTC")!
        return made
    }()

    /// "today", "yesterday", "Nov 28", or with its year when that is long ago.
    static func label(_ day: String, now: Date) -> String {
        let parts = day.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let then = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return day }
        let days = Int((calendar.startOfDay(for: now).timeIntervalSince(then) / 86_400).rounded())
        if days <= 0 { return "today" }
        if days == 1 { return "yesterday" }
        return Daily.label(String(day.prefix(10))) + (days > 300 ? ", \(parts[0])" : "")
    }
}
