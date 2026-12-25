// Which tab is up and what stands on it. Each tab keeps its own page and its own trail of Swift screens,
// so a tab opens where it was left. Every link in the app ends here: a page's, a Swift screen's, a
// reminder's.
import SwiftUI

/// One step on a tab's trail: the path of a Swift screen, with whatever came after the "?".
struct Page: Hashable {
    let path: String
    var query: String?
}

@MainActor
final class Router: ObservableObject {
    @Published private(set) var tab: MainTab = .feed
    /// The tabs the player has been to. The others load nothing until they are.
    @Published private(set) var opened: Set<MainTab> = [.feed]
    @Published var trails: [MainTab: [Page]] = [:]

    let site: Site
    let session: Session
    private var browsers: [MainTab: Browser] = [:]
    private var reminders: Reminders?

    init(site: Site = .current) {
        self.site = site
        session = Session()
        session.changed = { [weak self] in self?.turnover() }
        reminders = Reminders { [weak self] path in self?.open(path) }
    }

    func browser(_ tab: MainTab) -> Browser {
        if let known = browsers[tab] { return known }
        let made = Browser(site: site, tab: tab)
        made.route = { [weak self] url in self?.take(url, from: tab) ?? false }
        browsers[tab] = made
        return made
    }

    /// A tap on the bar. On the tab already up it goes back to that tab's front page.
    func select(_ next: MainTab) {
        guard next == tab else { return show(next) }
        if trails[next]?.isEmpty == false { trails[next] = [] } else { browser(next).home() }
    }

    /// Open a path on our own root, from a Swift screen or a reminder.
    func open(_ address: String) {
        guard address.hasPrefix("/"), !address.hasPrefix("//"), let url = URL(string: "https://\(site.root)\(address)"), site.owns(url) else { return }
        if take(url, from: tab) { return }
        // A page not drawn in Swift yet: this tab's web page shows it.
        trails[tab] = []
        browser(tab).open(url)
    }

    /// Another tab's front page or a Swift screen: true when it was opened here, so the page that asked stays put.
    private func take(_ url: URL, from asking: MainTab) -> Bool {
        guard url.host?.lowercased() == site.root else { return false }
        switch MainTab.move(to: url.path, from: asking, drawn: Drawn.has) {
        case .here:
            return false
        case .screen:
            trails[asking, default: []].append(Page(path: MainTab.trimmed(url.path), query: url.query))
            return true
        case .tab(let owner):
            // A tab made just now is already on its way to its front page.
            let fresh = browsers[owner] == nil
            let page = browser(owner)
            trails[owner] = []
            // An address that says more than "this tab" is opened as it is; otherwise the tab's own front page.
            if url.query != nil || url.fragment != nil { page.open(url) } else if !fresh, MainTab.standing(at: page.path) != owner { page.home() }
            show(owner)
            return true
        }
    }

    private func show(_ next: MainTab) {
        opened.insert(next)
        tab = next
        browser(next).wake()
    }

    /// The player changed. The page they did it on moves on by itself; what the other tabs show was the last player's.
    private func turnover() {
        for (key, browser) in browsers where key != tab {
            trails[key] = []
            browser.stale = true
        }
    }
}
