// Only in a debug build: start the app as a given player on a given screen, so the simulator can be
// photographed (scripts/ios/pictures.sh, docs/IOS.md §4). The two come in on the launch line:
//   simctl launch booted <bundle id> -rehearse-session <cookie> -rehearse-open /shop
// `-rehearse-deal ask` (or live, lost, elsewhere) puts that screen of a shop's deal up over /you,
// and `-rehearse-part mouth` goes on to a place inside a screen that no address leads to.
// Nothing here is compiled into a release.
#if DEBUG
import SwiftUI
import WebKit

enum Rehearsal {
    static var open: String? { UserDefaults.standard.string(forKey: "rehearse-open") }
    static var deal: DealScreen.Mode? { UserDefaults.standard.string(forKey: "rehearse-deal").flatMap { DealScreen.Mode(rawValue: $0) } }
    /// A place inside the character maker: a group, a part of one, or a step of the photo (`photo`, `fit`, `pick`).
    static var part: String? { UserDefaults.standard.string(forKey: "rehearse-part") }
    private static var session: String? { UserDefaults.standard.string(forKey: "rehearse-session") }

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
