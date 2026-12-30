// The three tabs under the player's thumb, and which address belongs to which. Only Foundation in here:
// apps/ios/Checks runs these rules on their own, without a phone.
import Foundation

enum MainTab: String, CaseIterable, Identifiable {
    /// Left to right, the same order as the site's own bar (`TABS` in apps/web/src/platform/rooms.ts).
    case feed, arcade, room

    var id: String { rawValue }
    /// Where the tab stands when it is opened, or tapped again.
    var path: String { "/\(rawValue)" }

    /// The tab whose own front page this path is. A page further in belongs to whichever tab opened it.
    static func standing(at path: String) -> MainTab? {
        allCases.first { $0.path == trimmed(path) }
    }

    /// "/feed/" and "/feed" are one page.
    static func trimmed(_ path: String) -> String {
        path.count > 1 && path.hasSuffix("/") ? String(path.dropLast()) : path
    }

    /// Where an address on our own root is shown.
    enum Move: Equatable {
        /// The tab that asked carries on by itself.
        case here
        /// Another tab's front page: that tab comes forward.
        case tab(MainTab)
        /// A screen drawn in Swift.
        case screen
    }

    /// `drawn` says whether a path has a screen in Swift (`Drawn.has`). `over`: something standing on the tab
    /// asked, not its front page, so a link to that front page puts away what is over it.
    static func move(to path: String, from here: MainTab, over: Bool = false, drawn: (String) -> Bool) -> Move {
        if drawn(trimmed(path)) { return .screen }
        if let owner = standing(at: path), owner != here || over { return .tab(owner) }
        return .here
    }

    /// Swift screens that fill the glass, so the bar steps aside for them and they carry their own way out: these, and every player's room.
    static let whole: Set<String> = ["/canvas", "/character", "/room"]
    static func fills(_ path: String) -> Bool { whole.contains(path) || Room.visited(path) != nil }

    /// Whether a tab stands without the bar. Only what is on top of it is asked: the last step of its trail, or its
    /// front page. `drawn` is a front page in Swift; `asked` holds what wants no bar over it just now: pages of the
    /// site by `Page.mark`, Swift screens by path (a game being played). A tab keeps its answer while another one is up, so the bar never has to change after it is back.
    static func bare(_ tab: MainTab, top: Page?, drawn: Bool, asked: Set<String>, fills: (String) -> Bool = MainTab.fills) -> Bool {
        if let top { return top.web == nil ? fills(top.path) || asked.contains(top.path) : asked.contains(Page.mark(top.web)) }
        return drawn ? fills(tab.path) || asked.contains(tab.path) : asked.contains(Page.mark(nil))
    }
}
