// Only in a debug build: start the app as a given player on a given screen, so the simulator can be
// photographed (scripts/ios/pictures.sh, docs/IOS.md §4). The two come in on the launch line:
//   simctl launch booted <bundle id> -rehearse-session <cookie> -rehearse-open /shop
// A second screen, some seconds after the first, and everything that moves slowed down, to film a ride:
//   … -rehearse-open /feed -rehearse-then /room -rehearse-after 8 -rehearse-pace 10
// Or from tab to tab, the way a thumb does it on the bar, three seconds on each:
//   … -rehearse-open /feed -rehearse-walk arcade,feed,room,feed -rehearse-after 8
// `-rehearse-deal ask` (or live, lost, elsewhere) puts that screen of a shop's deal up over /you,
// and `-rehearse-part mouth` goes on to a place inside a screen that no address leads to.
// Nothing here is compiled into a release.
#if DEBUG
import SwiftUI
import WebKit

enum Rehearsal {
    static var deal: DealScreen.Mode? { UserDefaults.standard.string(forKey: "rehearse-deal").flatMap { DealScreen.Mode(rawValue: $0) } }
    private static var open: String? { UserDefaults.standard.string(forKey: "rehearse-open") }
    private static var then: String? { UserDefaults.standard.string(forKey: "rehearse-then") }
    private static var walk: [MainTab] { (UserDefaults.standard.string(forKey: "rehearse-walk") ?? "").split(separator: ",").compactMap { MainTab(rawValue: String($0)) } }
    /// The tabs as they were on the phone of Dec 25: no motion, and the bar asked for again off screen. For the film beside the new one.
    static var still: Bool { UserDefaults.standard.bool(forKey: "rehearse-still") }
    private static var after: Double { UserDefaults.standard.double(forKey: "rehearse-after") }
    /// A place inside the character maker: a group, a part of one, or a step of the photo (`photo`, `fit`, `pick`).
    static var part: String? { UserDefaults.standard.string(forKey: "rehearse-part") }
    private static var session: String? { UserDefaults.standard.string(forKey: "rehearse-session") }

    @MainActor
    static func play(on router: Router) async {
        if let open { router.open(open) }
        guard then != nil || !walk.isEmpty else { return }
        try? await Task.sleep(for: .seconds(after))
        if let then { router.open(then) }
        for tab in walk {
            router.select(tab)
            try? await Task.sleep(for: .seconds(3))
        }
    }

    /// Puts the player's session where a sign-in would have.
    @MainActor
    static func signIn() async {
        guard let session, let cookie = HTTPCookie(properties: [.name: "ac_session", .value: session, .domain: ".\(Site.current.root)", .path: "/", .secure: "TRUE"]) else { return }
        await WKWebsiteDataStore.default().httpCookieStore.setCookie(cookie)
    }
}

/// Holds the app back until the session is in place.
struct Rehearsed<App: View>: View {
    @ViewBuilder let app: () -> App
    @State private var ready = false

    var body: some View {
        if ready { app() } else { Look.night.ignoresSafeArea().task { await Rehearsal.signIn(); ready = true } }
    }
}
#endif
