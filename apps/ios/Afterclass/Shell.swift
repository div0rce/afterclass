// What the player sees: first run, or a real tab bar with the site's page or a screen drawn in Swift on each
// tab. The one thing a page cannot draw for itself lives here too: the "no signal" screen.
import SwiftUI
import UIKit

struct Shell: View {
    @StateObject private var router = Router()
    @Environment(\.scenePhase) private var phase
    @State private var views = Views()
    /// First run's places are in the daytime, with dark numbers on the phone's own clock. Everything else is at night.
    @State private var day = false

    var body: some View {
        Group {
            switch router.door {
            case .wait: Opening()
            case .lost: ZStack { Look.night.ignoresSafeArea(); Lost { Task { await router.session.refresh() } } }
            case .start: Start(router: router).id(router.openings)
            case .app: Tabs(router: router)
            }
        }
        .onPreferenceChange(Daylight.self) { day = $0 }
        .preferredColorScheme(day ? .light : .dark)
        .background(Counted(views: views, router: router, session: router.session, awake: phase == .active))
        // On the way out, while the app is still in front.
        .onChange(of: phase) { before, _ in if before == .active { Glances.left(router.session) } }
        .onOpenURL { router.knock($0) }
        .environmentObject(router)
        .environmentObject(router.session)
        #if DEBUG
        .task { await Rehearsal.play(on: router) }
        #endif
    }
}

/// The three tabs, for a player past first run.
private struct Tabs: View {
    @ObservedObject var router: Router

    var body: some View {
        // Through `select`, so a second tap on the tab that is up goes back to its front page.
        TabView(selection: Binding(get: { router.tab }, set: { router.select($0) })) {
            ForEach(MainTab.allCases) { tab in
                Stand(tab: tab)
                    .tabItem {
                        Image(uiImage: Self.icons[tab] ?? UIImage())
                        Text(room(tab).label)
                    }
                    .tag(tab)
            }
        }
        .tint(Color(hex: room(router.tab).color))
        .sensoryFeedback(.selection, trigger: router.tab)
        .overlay { RideOver(motion: router.motion) }
        .modifier(PassingCarried())
        // A round in play (Rules/InPlay.swift): a thumb that slips off the bottom of a game only brings up iOS's own bar, and
        // it takes a second swipe to go home, as in any game on the phone. Nothing is taken away, and iOS may not grant it.
        .defersSystemGestures(on: router.inPlay ? .bottom : [])
        .persistentSystemOverlays(router.inPlay ? .hidden : .automatic)
    }

    private static let icons = Dictionary(uniqueKeysWithValues: MainTab.allCases.map { ($0, Pixels.image(room($0).icon)) })
    /// The site calls the arcade's room "games".
    private static func room(_ tab: MainTab) -> Art.Room { Art.rooms[tab == .arcade ? "games" : tab.rawValue]! }
    private func room(_ tab: MainTab) -> Art.Room { Self.room(tab) }
}

/// Says which Swift screen is in front, whenever that changes. It draws nothing.
private struct Counted: View {
    let views: Views
    @ObservedObject var router: Router
    @ObservedObject var session: Session
    let awake: Bool

    var body: some View {
        Color.clear
            .onChange(of: router.front, initial: true) { views.turn(to: router.front, awake: awake) }
            .onChange(of: awake) { views.turn(to: router.front, awake: awake) }
    }
}

/// One tab: its front page, drawn by the site or in Swift (`Front`), and the trail of screens over it.
private struct Stand: View {
    let tab: MainTab
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session

    var body: some View {
        stand.modifier(TabStep(tab: tab, motion: router.motion))
    }

    @ViewBuilder
    private var stand: some View {
        if router.opened.contains(tab) {
            NavigationStack(path: Binding(get: { router.trails[tab] ?? [] }, set: { router.trails[tab] = $0 })) {
                front
                    .toolbar(.hidden, for: .navigationBar)
                    .navigationDestination(for: Page.self) { Screens(page: $0) }
            }
            // Said once, outside the stack: said inside it, iOS leaves the bar standing over a page that wants the whole screen.
            // And every tab says what the one on screen wants. Left to answer for itself, a room that finished loading
            // off screen took the bar away from the feed, and coming back to it locked the app.
            .toolbar(router.isBare(router.tab) ? .hidden : .visible, for: .tabBar)
            // Solid enough to read over a page: iOS clears it when it sees no list of its own underneath.
            .toolbarBackground(.visible, for: .tabBar)
        } else {
            Look.night.ignoresSafeArea()
        }
    }

    @ViewBuilder
    private var front: some View {
        switch Front.face(tab, session.who, unreached: session.unreached) {
        case .web: WebStand(browser: router.browser(tab))
        case .swift: Fronts(tab: tab)
        case .wait: Opening()
        }
    }
}

/// One tab's page of the site.
struct WebStand: View {
    @ObservedObject var browser: Browser
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session

    private var showing: Bool { browser.ready && !browser.lost }
    /// The tab bar steps aside for a page that wants the whole screen or has no bar, and for a round in play. While
    /// a page is on its way or lost the bar stays, so there is always somewhere to go and it never comes and goes
    /// as the app opens.
    private var bare: Bool {
        if browser.lost { return false }
        return browser.ready && (!browser.tabs || browser.bleed || browser.inPlay)
    }

    var body: some View {
        ZStack {
            // Behind everything, in the page's own color once it has one.
            Look.night.ignoresSafeArea()
            if showing, let tint = browser.tint {
                Color(uiColor: tint).ignoresSafeArea()
            }
            // Our pages run to the edges of the glass and keep clear of the clock, the island and the tab bar
            // themselves (`env(safe-area-inset-*)`). A sign-in wall knows nothing of that, so it stays inside.
            BrowserView(browser: browser)
                .ignoresSafeArea(.container, edges: browser.edge ? .all : [])
                // The web view makes room for the keyboard itself. SwiftUI making room too moved the page twice.
                .ignoresSafeArea(.keyboard)
                .opacity(showing ? 1 : 0)
            if browser.lost {
                Lost { browser.again() }
            } else if !browser.drawn {
                Opening()
            }
        }
        .overlay(alignment: .top) {
            if showing && browser.edge && !browser.bleed { Shade(color: browser.tint.map(Color.init(uiColor:)) ?? Look.night) }
        }
        // Never taken back when the page goes off screen: a tab that asked for its bar again behind the player's back
        // came up with it, dropped it a moment later, and the page jumped.
        .onAppear { router.bare(browser, bare) }
        .onChange(of: bare) { _, now in router.bare(browser, now) }
        // The router knows a round is on, so a reminder's tap does not pull the player out of it. Said on every
        // appearing, like the bar: a page a Swift screen stood over is back without having changed.
        .onAppear { router.play(browser, browser.inPlay) }
        .onChange(of: browser.inPlay) { _, now in router.play(browser, now) }
        .onDisappear { router.play(browser, false) }
        .onChange(of: browser.ready || browser.lost, initial: true) { _, there in
            if there { router.arrived(browser.tab) }
        }
        .onChange(of: browser.ready && browser.edge) { _, ours in if ours { session.arrived() } }
    }
}

/// Behind the clock, so what scrolls under it never fights it.
struct Shade: View {
    let color: Color
    var body: some View {
        GeometryReader { room in
            LinearGradient(stops: [.init(color: color, location: 0), .init(color: color.opacity(0.85), location: 0.7), .init(color: color.opacity(0), location: 1)], startPoint: .top, endPoint: .bottom)
                .frame(height: room.safeAreaInsets.top)
                .offset(y: -room.safeAreaInsets.top)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The night and the mark, until there is something to show. In the middle of the glass, with the bar or without it,
/// so it stands still from the app's first frame to its first page.
struct Opening: View {
    var body: some View {
        ZStack { Look.night; Mark() }
            .ignoresSafeArea()
            .accessibilityElement()
            .accessibilityLabel("Afterclass")
    }
}

/// The mark from the app icon: the A and its ticket-yellow pixel.
struct Mark: View {
    var size: CGFloat = 120
    var body: some View {
        Text("A")
            .font(.custom("DelaGothicOne-Regular", size: size))
            .foregroundStyle(Color(red: 0.969, green: 0.957, blue: 0.918))
            .overlay(alignment: .topTrailing) {
                Rectangle().fill(Color.accentColor)
                    .frame(width: size * 0.2, height: size * 0.2)
                    .offset(x: size * 0.18, y: size * 0.02)
            }
            .accessibilityHidden(true)
    }
}

/// The page could not load. One line and one key.
struct Lost: View {
    let again: () -> Void
    var body: some View {
        VStack(spacing: 28) {
            Mark().opacity(0.35)
            Text("No signal.")
                .font(.custom("DelaGothicOne-Regular", size: 28, relativeTo: .title))
                .foregroundStyle(Color(red: 0.969, green: 0.957, blue: 0.918))
            Key(title: "Again", action: again)
        }
        .padding(32)
    }
}

/// The site's key: a flat ticket-yellow slab with a hard shadow.
struct Key: View {
    let title: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(.headline, design: .rounded).weight(.heavy))
                .foregroundStyle(Color("Night"))
                .padding(.horizontal, 28)
                .frame(minHeight: 50)
                .background(Color.accentColor)
                .background(Color.black.offset(x: 4, y: 4))
        }
        .buttonStyle(.plain)
    }
}
