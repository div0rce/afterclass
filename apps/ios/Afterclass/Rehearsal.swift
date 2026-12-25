// Only in a debug build: start the app as a given player on a given screen, so the simulator can be
// photographed (scripts/ios/pictures.sh, docs/IOS.md §4). The two come in on the launch line:
//   simctl launch booted <bundle id> -rehearse-session <cookie> -rehearse-open /shop
// A second screen, some seconds after the first, and everything that moves slowed down, to film a ride:
//   … -rehearse-open /feed -rehearse-then /room -rehearse-after 8 -rehearse-pace 10
// Nothing here is compiled into a release.
#if DEBUG
import SwiftUI
import WebKit

enum Rehearsal {
    private static var open: String? { UserDefaults.standard.string(forKey: "rehearse-open") }
    private static var then: String? { UserDefaults.standard.string(forKey: "rehearse-then") }
    private static var after: Double { UserDefaults.standard.double(forKey: "rehearse-after") }
    private static var session: String? { UserDefaults.standard.string(forKey: "rehearse-session") }

    @MainActor
    static func play(on router: Router) async {
        if let open { router.open(open) }
        guard let then else { return }
        try? await Task.sleep(for: .seconds(after))
        router.open(then)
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
