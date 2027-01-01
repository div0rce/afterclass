// Which of the moments a page asks for are held as a buzz on this phone (docs/SNITCH.md §4). A night of a
// room game goes on with phones locked in pockets, so the phone itself holds every buzz of it, from the start.
import Foundation

enum Buzzes {
    /// iOS keeps 64 notifications an app has waiting and drops the rest; the daily reminder is one of them.
    static let most = 60
    /// Every buzz held is named with this, so a new night takes the place of the last one and of nothing else.
    static let prefix = "afterclass.buzz."

    /// Seconds from now to each buzz, soonest first: what has passed is left out, and so is anything over a day off.
    /// `at` is milliseconds since 1970, as a page's Date gives it.
    static func waits(_ at: [Double], now: Date) -> [TimeInterval] {
        let waits = Set(at.filter(\.isFinite).map { ($0 / 1000 - now.timeIntervalSince1970).rounded() })
        return Array(waits.filter { $0 > 1 && $0 <= 86_400 }.sorted().prefix(most))
    }

    /// Where a tap on one opens: a path on our own site, never an address.
    static func path(_ path: String?) -> String {
        guard let path, path.hasPrefix("/"), !path.hasPrefix("//") else { return "/" }
        return path
    }
}
