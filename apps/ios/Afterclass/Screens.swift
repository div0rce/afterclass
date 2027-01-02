// The screens drawn in Swift. Everything else is still the site's own page. To add one: a file of its
// own with the view, its path in `Drawn.paths`, and one case in `Screens` (docs/IOS.md §1a). A tap on that path
// anywhere, in a page or in Swift, opens it from then on.
import SwiftUI

enum Drawn {
    /// Exact paths on the platform root.
    static let paths: [String] = ["/notifications", "/shop", "/locker", "/you", "/character", "/daily", "/friends", "/scores", "/achievements", "/invite", "/settings", "/guilds", "/passing", "/sandwich"]

    /// Pages with a name at the end of their address, such as a player's "/u/<name>".
    static let named: [String] = ["/u", "/guilds", "/room"]

    static func has(_ path: String) -> Bool { paths.contains(path) || named.contains { Named.end(of: path, under: $0) != nil } }
}

/// A tab whose front page is drawn in Swift. To draw one: its view in `Fronts`, and here when it shows.
enum Front {
    enum Face {
        /// The site's own page, as every tab begins.
        case web
        case swift
        /// Not known yet which (the session is being read): the night with the mark on it.
        case wait
    }

    /// The feed is only for a player past first run; the arcade is for a visitor too. Each tab has its own rule.
    /// When the session could not be read (`unreached`), the site's page comes up: it says there is no signal, or shows the wall.
    static func face(_ tab: MainTab, _ who: Session.Who, unreached: Bool) -> Face {
        switch tab {
        case .feed:
            switch who {
            case .unknown: unreached ? .web : .wait
            case .nobody: .web
            case .player(let account): account.finished ? .swift : .web
            }
        case .arcade: .swift
        // For everyone, and from the start: signed out it is a shut door with the way in on it, and until the session is read a floor on its way.
        case .room: .swift
        }
    }
}

/// The front pages themselves. A front opens everything with `router.open`. It goes back to its top when
/// `router.tops[tab]` changes (a second tap on the bar), and asks the server again when
/// `router.wakes[tab]` does (its tab is up again). `router.asked[tab]` is the whole address when one with
/// a query or a fragment brought the tab up.
struct Fronts: View {
    let tab: MainTab
    @EnvironmentObject private var session: Session

    var body: some View {
        switch tab {
        case .arcade: ArcadeFront()
        case .feed:
            // Another player's feed is another feed: nothing of the last one is left on screen.
            if case .player(let account) = session.who { FeedFront(account: account).id(account.card?.handle) }
        case .room: RoomScreen()
        }
    }
}

struct Screens: View {
    let page: Page

    var body: some View {
        if let url = page.web { WebPage(url: url) } else { drawn }
    }

    @ViewBuilder
    private var drawn: some View {
        switch page.path {
        case "/notifications": Inbox()
        case "/shop": Shop(spot: page.spot)
        case "/locker": Locker()
        case "/you": You()
        case "/character": CharacterScreen()
        case "/passing": PassingRoom()
        case "/sandwich": SandwichScreen()
        case "/daily": DailyRoom()
        case "/friends": Friends()
        case "/scores": Scores(query: page.query)
        case "/achievements": Achievements()
        case "/invite": Invite()
        case "/settings": SettingsScreen()
        case "/guilds": Crews()
        case "/canvas": if let host = page.host { QuadScreen(host: host, query: page.query) }
        default:
            if let name = Named.end(of: page.path, under: "/u") { Profile(handle: name) }
            if let name = Named.end(of: page.path, under: "/guilds") { CrewPage(slug: name.lowercased()) }
            if let name = Room.visited(page.path) { RoomScreen(handle: name).background(SwipeBack()) }
        }
    }
}

/// What every Swift screen stands on: the night to the edges of the glass, the heading, the content, and
/// the way back under the thumb. `reload` is the pull on the list.
struct Screen<Head: View, Content: View>: View {
    let reload: () async -> Void
    /// Runs from edge to edge, above the content.
    @ViewBuilder let head: Head
    @ViewBuilder let content: Content
    @Environment(\.dismiss) private var dismiss
    @Environment(\.inPlay) private var inPlay

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                head
                VStack(alignment: .leading, spacing: 28) { content }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Lane.margin)
            }
            // The last row clears the way back.
            .padding(.bottom, 84)
        }
        .refreshable { await reload() }
        .background(Look.night.ignoresSafeArea())
        .overlay(alignment: .top) { Shade(color: Look.night) }
        .overlay(alignment: .bottomLeading) {
            // A round in play is left by its own quit, never by the way back.
            if !inPlay { BackKey { dismiss() }.padding(Lane.edge) }
        }
        .toolbar(.hidden, for: .navigationBar)
        .background(SwipeBack())
    }
}

private struct InPlayKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// A round is in play on the Swift screen this is read in: no way back by key or by swipe (docs/IOS.md §1a).
    var inPlay: Bool {
        get { self[InPlayKey.self] }
        set { self[InPlayKey.self] = newValue }
    }
}

extension View {
    /// A Swift screen that is a game says when a round is on, by its own path. The tab bar, the way back and the
    /// swipe from the edge are off until it is over, and the screen's own quit (`QuitKey`) is the way out. Put it
    /// last, after the screen's `SwipeBack`. A page of the site says the same through the bridge (`Browser.play`).
    func inPlay(_ on: Bool, as mark: String) -> some View { modifier(InPlayScreen(on: on, mark: mark)) }
}

private struct InPlayScreen: ViewModifier {
    let on: Bool
    let mark: String
    @EnvironmentObject private var router: Router

    func body(content: Content) -> some View {
        content
            .environment(\.inPlay, on)
            // Said on every appearing, not only the first: a screen another stood over is back without having changed.
            .onAppear { say(on) }
            .onChange(of: on) { _, now in say(now) }
            .onDisappear { router.clear(mark) }
    }

    private func say(_ now: Bool) {
        router.bare(mark, on: router.tab, now)
        router.play(mark, on: router.tab, now)
    }
}

/// The one way out of a round on a Swift screen: a key, then iOS's own question with what leaving costs.
/// "Keep playing" is the answer a stray tap gives.
struct QuitKey: View {
    static let stay = "Keep playing"

    var label = "Quit"
    /// What leaving does, true and at most eight words.
    let cost: String
    let quit: () -> Void
    @State private var asking = false

    var body: some View {
        QuitMark(label: label) { asking = true }
            .quitAsk($asking, label: label, cost: cost, quit: quit)
    }
}

/// The key alone, for a screen that keeps the question itself (`quitAsk`): a game whose parts are drawn anew
/// as it goes on, where a question kept by the key would go with the part the key stands on.
struct QuitMark: View {
    var label = "Quit"
    let press: () -> Void

    var body: some View {
        Button(action: press) {
            // In the ink of the screen it stands on.
            Pixels("cross", size: 17)
                .frame(width: Lane.key, height: Lane.key)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

extension View {
    /// The question a quit key asks: what leaving costs, the quit, and "Keep playing".
    func quitAsk(_ asking: Binding<Bool>, label: String = "Quit", cost: String, quit: @escaping () -> Void) -> some View {
        alert("\(label)?", isPresented: asking) {
            Button(label, role: .destructive, action: quit)
            Button(QuitKey.stay, role: .cancel) {}
        } message: {
            Text(cost)
        }
    }
}

/// The way back, under the thumb.
struct BackKey: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Pixels("undo", size: 21)
                .foregroundStyle(Look.paper)
                .frame(width: Lane.key, height: Lane.key)
                .background(Look.deck2, in: Circle())
                .overlay(Circle().strokeBorder(Look.line, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Back")
    }
}

extension View {
    /// For a wide button that can come to rest at the foot of a screen: it stops short of the back key (`Rules/Lane.swift`).
    func besideBack() -> some View { multilineTextAlignment(.center).padding(.horizontal, Lane.beside) }
}

/// A page of the site opened over something drawn in Swift, with its own history and the way back.
struct WebPage: View {
    let url: URL
    @EnvironmentObject private var router: Router
    @Environment(\.dismiss) private var dismiss
    @State private var browser: Browser?

    var body: some View {
        ZStack {
            Look.night.ignoresSafeArea()
            if let browser {
                WebStand(browser: browser)
                    .overlay(alignment: .bottomLeading) { WebBack(browser: browser) { dismiss() } }
            }
        }
        // Again when a Swift screen opened over it is put away.
        .onAppear { if let browser { browser.wake() } else { browser = router.page(url) } }
        .toolbar(.hidden, for: .navigationBar)
    }
}

/// The way back from a page over a Swift front, by key and by swipe. First run and signing in draw their own,
/// so ours stands aside there, unless the page is lost and so is its key. A game in play has its own quit, and
/// ours stands aside for the whole round.
private struct WebBack: View {
    @ObservedObject var browser: Browser
    let leave: () -> Void

    /// Ours to show: not over signing in or first run, and never over a round in play (Rules/InPlay.swift).
    private var on: Bool { InPlay.wayBack(lost: browser.lost, passing: browser.passing, inPlay: browser.inPlay) }

    var body: some View {
        if on {
            BackKey { if browser.view.canGoBack { browser.view.goBack() } else { leave() } }.padding(16)
        }
        SwipeBack(on: on).frame(width: 0, height: 0)
    }
}

/// The plain heading, for a screen without a room color of its own.
struct Heading: View {
    let title: String

    var body: some View {
        Text(title)
            .font(Look.display(32))
            .foregroundStyle(Look.paper)
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, 16)
            .padding(.top, 12)
    }
}

extension Screen where Head == Heading {
    init(title: String, reload: @escaping () async -> Void, @ViewBuilder content: () -> Content) {
        self.init(reload: reload, head: { Heading(title: title) }, content: content)
    }
}

/// A screen with nothing to list: the icon, one line and one key.
struct Bare: View {
    let icon: String
    let title: String
    let key: String
    let action: () -> Void

    var body: some View {
        VStack(spacing: 22) {
            Pixels(icon, size: 72).foregroundStyle(Look.dim)
            Text(title).font(Look.display(22)).foregroundStyle(Look.paper).multilineTextAlignment(.center)
            Key(title: key, action: action)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 72)
    }
}

/// iOS turns its own swipe from the left edge off when the navigation bar is hidden. This keeps it.
struct SwipeBack: UIViewControllerRepresentable {
    var on = true
    /// A round on the Swift screen it stands behind turns it off too.
    @Environment(\.inPlay) private var inPlay
    func makeUIViewController(context: Context) -> Holder { Holder() }
    func updateUIViewController(_ holder: Holder, context: Context) { holder.on = on && !inPlay }

    final class Holder: UIViewController, UIGestureRecognizerDelegate {
        var on = true

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            navigationController?.interactivePopGestureRecognizer?.delegate = self
            navigationController?.interactivePopGestureRecognizer?.isEnabled = true
        }

        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            on && (navigationController?.viewControllers.count ?? 0) > 1
        }
    }
}
