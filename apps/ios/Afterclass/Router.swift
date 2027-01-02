// Which tab is up and what stands on it. Each tab keeps its own page and its own trail of Swift screens,
// so a tab opens where it was left. Every link in the app ends here: a page's, a Swift screen's, a
// reminder's.
import SwiftUI

@MainActor
final class Router: ObservableObject {
    /// What the app stands in: first run, the tabs, or neither yet. First run stays up until it is done (`begin`).
    @Published private(set) var door: Setup.Door
    /// Goes up when first run is to open at its beginning, whoever has been through it on this phone.
    @Published private(set) var openings = 0
    /// An address asked for while the tabs were not up. It opens when they are.
    private(set) var wanted: String?

    @Published private(set) var tab: MainTab = .feed
    /// The tab before this one: where leaving the room goes.
    private(set) var before: MainTab?
    /// The tabs the player has been to. The others load nothing until they are.
    @Published private(set) var opened: Set<MainTab> = [.feed]
    @Published var trails: [MainTab: [Page]] = [:] {
        didSet {
            // Back on the tab's front, by the key, a swipe or a tap on the bar: what stood over it may have changed what it shows.
            if oldValue[tab]?.isEmpty == false, trails[tab]?.isEmpty != false { wake(tab) }
        }
    }
    /// What a front drawn in Swift listens to (`Fronts`): tapped again, up again, and the address it was asked with.
    @Published private(set) var tops: [MainTab: Int] = [:]
    @Published private(set) var wakes: [MainTab: Int] = [:]
    @Published private(set) var asked: [MainTab: URL] = [:]

    /// Pages that want no tab bar over them, on screen or not (`MainTab.bare` asks the one on top).
    @Published private var bared: [MainTab: Set<String>] = [:]
    /// What says a round is in play, by tab: pages of the site by `Page.mark`, Swift screens by path. Published for the
    /// one thing that follows it from above the tabs: iOS's own way home waits for a second swipe (`Tabs`).
    @Published private var playing: [MainTab: Set<String>] = [:]

    let site: Site
    let session: Session
    let motion = Motion()
    private var browsers: [MainTab: Browser] = [:]
    private var reminders: Reminders?

    init(site: Site = .current) {
        self.site = site
        session = Session()
        door = session.door
        session.changed = { [weak self] in self?.turnover() }
        session.settled = { [weak self] in self.map { $0.stand(at: $0.session.door) } }
        // A reminder tapped in the middle of a round opens nothing: the round's own quit is the way out of it.
        reminders = Reminders { [weak self] path in
            guard let self, InPlay.opens(inPlay: self.inPlay) else { return }
            self.open(path)
        }
    }

    func browser(_ tab: MainTab) -> Browser {
        if let known = browsers[tab] { return known }
        let made = Browser(site: site, tab: tab)
        made.route = { [weak self, weak made] url in self?.take(url, from: tab, on: made) ?? false }
        made.landed = { [weak self] in
            // A page came through, so the server can be asked again who is playing.
            if let session = self?.session, session.who == .unknown { Task { await session.refresh() } }
        }
        browsers[tab] = made
        return made
    }

    /// A page of the site on its own, over the front of the tab that is up.
    func page(_ url: URL) -> Browser {
        let here = tab
        let made = Browser(site: site, tab: here, over: url)
        made.route = { [weak self, weak made] url in self?.take(url, from: here, over: true, on: made) ?? false }
        made.leave = { [weak self] in self?.backOut(of: here) ?? false }
        return made
    }

    private func face(_ tab: MainTab) -> Front.Face { Front.face(tab, session.who, unreached: session.unreached) }
    private func drawn(_ tab: MainTab) -> Bool { face(tab) != .web }

    /// A tap on the bar. On the tab already up it goes back to that tab's front page.
    func select(_ next: MainTab) {
        guard next == tab else { return show(next) }
        if trails[next]?.isEmpty == false { trails[next] = [] } else if drawn(next) { tops[next, default: 0] += 1 } else { browser(next).home() }
    }

    /// Who is playing became known, or changed.
    private func stand(at settled: Setup.Door) {
        var next = settled
        #if DEBUG
        // A photograph of first run, whoever is playing.
        if Rehearsal.open == Setup.path { next = session.who == .unknown ? .wait : .start }
        #endif
        guard door != .start, door != next else { return }
        door = next
        guard next == .app, let address = wanted else { return }
        wanted = nil
        open(address)
    }

    /// First run is over, or a player who had been through it is back in: to the tabs, with every page read again, and
    /// on to the address the server named.
    func begin(at next: String) {
        wanted = nil
        trails = [:]
        asked = [:]
        browsers.values.forEach { $0.stale = true }
        door = .app
        show(.feed)
        if next != MainTab.feed.path { open(next) }
    }

    /// The site sent its page to first run or to sign-in. Both are Swift, so the page stays where it was, and who is
    /// playing decides what comes up.
    private func turned(_ page: Browser, to url: URL) {
        let next = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "next" }?.value
        let start = MainTab.trimmed(url.path) == Setup.path
        Task {
            await session.refresh()
            if session.door == .start {
                wanted = next
                if start, session.who == .nobody { startOver() }
            } else if let next {
                // In already, so there was nothing to do there.
                open(next)
            } else if !page.ready {
                page.home()
            }
        }
    }

    /// First run from its beginning, whoever has been through it on this phone.
    private func startOver() {
        session.forget()
        openings += 1
    }

    /// Open a path on our own root, or a whole address on one of our hosts (a game), from a Swift screen or a reminder.
    func open(_ address: String) {
        guard door == .app else {
            if let next = Setup.after(address) { wanted = next }
            // Asked for by name, by nobody in particular (an account that was just deleted): from its beginning.
            if MainTab.trimmed(address) == Setup.path, session.who == .nobody { startOver() }
            return
        }
        let whole = address.hasPrefix("/") && !address.hasPrefix("//") ? "https://\(site.root)\(address)" : address
        guard let url = URL(string: whole), site.owns(url) else { return }
        if take(url, from: tab, over: trails[tab]?.isEmpty == false) { return }
        // Over whatever Swift is up, so the way back leads to it: a screen on the trail, or the tab's own front.
        if drawn(tab) || trails[tab]?.isEmpty == false { return trails[tab, default: []].append(Page(path: url.path, query: url.query, web: url)) }
        // A page not drawn in Swift yet: this tab's web page shows it.
        browser(tab).open(url)
    }

    /// A widget was tapped (docs/IOS.md §6). Like a reminder, it does not pull the player out of a round.
    func knock(_ url: URL) {
        guard let door = Glance.door(url), InPlay.opens(inPlay: inPlay) else { return }
        open(door)
    }

    /// Another tab's front page or a Swift screen: true when it was opened here, so the page that asked stays put.
    private func take(_ url: URL, from asking: MainTab, over: Bool = false, on page: Browser? = nil) -> Bool {
        // A board stands on a game's own host, so it is asked about before the root's paths are.
        if let host = site.board(url) {
            trails[asking] = (trails[asking] ?? []).showing(Page(path: "/canvas", query: url.query, host: host))
            return true
        }
        guard url.host?.lowercased() == site.root else { return false }
        if Setup.leads(to: MainTab.trimmed(url.path)) {
            turned(page ?? browser(asking), to: url)
            return true
        }
        // Back out of signing in leads to the site's front door. Over a Swift screen, that is the screen it was opened from.
        if over, url.path.isEmpty || url.path == "/", backOut(of: asking) { return true }
        switch MainTab.move(to: url.path, from: asking, over: over, drawn: Drawn.has) {
        case .here:
            guard MainTab.standing(at: url.path) == asking else { return false }
            // A page over a Swift front that leads back to the front.
            if drawn(asking) {
                come(to: asking, with: url)
                return true
            }
            // The site brought the player to the tab's front page: setup may be behind them now, which can change who draws it.
            if session.who != .nobody { Task { await session.refresh() } }
            return false
        case .screen:
            trails[asking] = (trails[asking] ?? []).showing(Page(path: MainTab.trimmed(url.path), query: url.query, spot: url.fragment))
            return true
        case .tab(let owner) where drawn(owner):
            come(to: owner, with: url)
            show(owner)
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

    /// Out of signing in, back to what it was opened over: false when it stands over nothing of the app's.
    private func backOut(of tab: MainTab) -> Bool {
        guard let left = trails[tab]?.backedOut else { return false }
        trails[tab] = left
        return true
    }

    /// Back to a tab's Swift front, with the address when it says more than "this tab".
    private func come(to tab: MainTab, with url: URL) {
        trails[tab] = []
        asked[tab] = url.query != nil || url.fragment != nil ? url : nil
    }

    /// A tab's front says it has something to show, so the bus that brought the player drives off (`Motion.swift`).
    func arrived(_ tab: MainTab) { motion.arrived(tab) }

    private func show(_ next: MainTab) {
        if next != tab {
            before = tab
            motion.go(from: tab, to: next, campus: session.campus)
        }
        opened.insert(next)
        tab = next
        wake(next)
        Task {
            if !drawn(next) { await browser(next).painted() }
            motion.drawn(next)
        }
    }

    private func wake(_ tab: MainTab) {
        if drawn(tab) { wakes[tab, default: 0] += 1 } else { browser(tab).wake() }
    }

    func isBare(_ tab: MainTab) -> Bool {
        MainTab.bare(tab, top: trails[tab]?.last, drawn: drawn(tab), asked: bared[tab] ?? [])
    }

    func bare(_ page: Browser, _ on: Bool) {
        bare(Page.mark(page.over), on: page.tab, on)
    }

    /// A Swift screen says it by its own path, for as long as it wants the whole glass.
    func bare(_ mark: String, on tab: MainTab, _ on: Bool) {
        guard bared[tab, default: []].contains(mark) != on else { return }
        if on { bared[tab, default: []].insert(mark) } else { bared[tab]?.remove(mark) }
    }

    /// The Swift screen is gone, whichever tab it stood on.
    func clear(_ mark: String) {
        for tab in MainTab.allCases {
            bare(mark, on: tab, false)
            play(mark, on: tab, false)
        }
    }

    /// A round is in play on the tab that is up (Rules/InPlay.swift).
    var inPlay: Bool { playing[tab]?.isEmpty == false }

    func play(_ page: Browser, _ on: Bool) {
        play(Page.mark(page.over), on: page.tab, on)
    }

    /// A Swift screen says it by its own path, like `bare`.
    func play(_ mark: String, on tab: MainTab, _ on: Bool) {
        guard playing[tab, default: []].contains(mark) != on else { return }
        if on { playing[tab, default: []].insert(mark) } else { playing[tab]?.remove(mark) }
    }

    /// The Swift screen the player is looking at, or nothing when it is a page of the site.
    var front: String? {
        guard door == .app else { return door == .start ? Setup.path : nil }
        return front(of: tab)
    }

    private func front(of tab: MainTab) -> String? {
        if let top = trails[tab]?.last { return top.web == nil ? top.path : nil }
        return face(tab) == .swift ? tab.path : nil
    }

    /// The player changed. The page they did it on moves on by itself; what every other page shows was the last
    /// player's, the one under a Swift screen included.
    private func turnover() {
        for (key, browser) in browsers where key != tab || trails[key]?.isEmpty == false { browser.stale = true }
        // A Swift front reads the session itself; what was opened over it was the last player's.
        for key in MainTab.allCases where key != tab { trails[key] = [] }
    }
}
