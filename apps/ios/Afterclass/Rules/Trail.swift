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

    /// A board takes the whole screen, the tab bar's place too.
    var whole: Bool { host != nil }

    /// Signing in and setting up are over once they lead somewhere: the way back must not go through them again.
    var passing: Bool {
        guard let steps = web?.path.split(separator: "/") else { return false }
        return steps.first == "signin" || steps.first == "start"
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
        }
        return trail + [screen]
    }
}
