// What stands over a tab's front page, one thing on top of another, and where a new one goes. Only Foundation
// in here: apps/ios/Checks runs these rules on their own, without a phone.
import Foundation

/// One step into a tab: a screen drawn in Swift, or (`web`) a page of the site on its own.
struct Page: Hashable {
    let path: String
    var query: String?
    var web: URL?
    /// The game's host, for a board: two campuses' boards are two screens.
    var host: String?
    /// What follows "#": the part of the screen the address names.
    var spot: String?

    /// How a page of the site is told from the others on its tab: by the address it was opened for, the front page by none.
    static func mark(_ web: URL?) -> String { web?.absoluteString ?? "" }

    /// Signing in and setting up are over once they lead somewhere: the way back must not go through them again.
    var passing: Bool {
        web.map { Page.passes($0.path) } ?? false
    }

    /// Signing in and first run: they have a way back of their own, and leaving halfway loses the player's place.
    static func passes(_ path: String) -> Bool {
        let first = path.split(separator: "/").first
        return first == "signin" || first == "start"
    }
}

extension [Page] {
    /// The trail with this Swift screen on top. One already on it is gone back to, never opened a second time.
    func showing(_ screen: Page) -> [Page] {
        var trail = self
        if let at = trail.firstIndex(where: { $0.web == nil && $0.path == screen.path && $0.host == screen.host }) {
            trail.removeSubrange(at...)
        } else {
            while trail.last?.passing == true { trail.removeLast() }
            // From one counter of the shop on a page of the site to one drawn in Swift: the same walk along the same row.
            if ShopCounter.stands(at: screen.path), let top = trail.last, top.web != nil, ShopCounter.stands(at: top.path) { trail.removeLast() }
        }
        return trail + [screen]
    }

    /// Along the row of the shop's counters: the next one stands where the last one stood, so the way back leads out of
    /// the shop and not through every counter they looked at.
    func along(to next: Page) -> [Page] {
        var trail = self
        while let top = trail.last, ShopCounter.stands(at: top.path) { trail.removeLast() }
        return trail + [next]
    }

    /// The trail once the player backs out of signing in or setting up: what it was opened over. Nothing when neither is on top.
    var backedOut: [Page]? {
        guard last?.passing == true else { return nil }
        var trail = self
        while trail.last?.passing == true { trail.removeLast() }
        return trail
    }
}

enum Named {
    /// The one part after `root` in a path: "ada" in "/u/ada". Nothing for the root itself or anything deeper.
    static func end(of path: String, under root: String) -> String? {
        guard path.hasPrefix(root + "/") else { return nil }
        let end = path.dropFirst(root.count + 1)
        return end.isEmpty || end.contains("/") ? nil : String(end)
    }
}
