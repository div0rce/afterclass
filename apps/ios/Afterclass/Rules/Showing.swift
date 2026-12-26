// Which screen drawn in Swift is in front, and what the server hears about it: the same two counts the
// site's pages send (docs/ANALYTICS.md §13.1 and §13.9, surface-view.tsx). A page of the site counts itself.
import Foundation

struct Showing {
    enum Said: Equatable {
        /// It came to the front.
        case shown(String)
        /// It left, after this many milliseconds in front.
        case left(String, Int)
    }

    private var surface: String?
    /// Since when it has been in front. Nothing while the app is away.
    private var since: Date?
    private var awayAt: Date?

    /// `path` is the Swift screen in front, or nothing when a page of the site is.
    mutating func turn(to path: String?, awake: Bool, now: Date) -> [Said] {
        let next = path.flatMap(Surfaces.of)
        var said: [Said] = []
        if next != surface {
            said += leave(now)
            surface = next
            awayAt = nil
            guard let next, awake else { return said }
            since = now
            return said + [.shown(next)]
        }
        guard let surface else { return said }
        if !awake, since != nil {
            said += leave(now)
            awayAt = now
        } else if awake, since == nil {
            // Back within the idle window is the same visit. After it, or shown for the first time, it is a new one.
            if awayAt.map({ now.timeIntervalSince($0) >= Surfaces.idle }) ?? true { said.append(.shown(surface)) }
            since = now
        }
        return said
    }

    private mutating func leave(_ now: Date) -> [Said] {
        guard let surface, let since else { return [] }
        self.since = nil
        let ms = Int(now.timeIntervalSince(since) * 1000)
        return ms < 1000 ? [] : [.left(surface, ms)]
    }
}
