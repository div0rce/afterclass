// Only in a debug build: start the app as a given player on a given screen, so the simulator can be
// photographed (scripts/ios/pictures.sh, docs/IOS.md §4). The two come in on the launch line:
//   simctl launch booted <bundle id> -rehearse-session <cookie> -rehearse-open /shop
// The session "none" is a visitor, and `-rehearse-at shelf` scrolls a long page to its part of that name.
// Nothing here is compiled into a release.
#if DEBUG
import SwiftUI
import WebKit

enum Rehearsal {
    static var open: String? { UserDefaults.standard.string(forKey: "rehearse-open") }
    static var at: String? { UserDefaults.standard.string(forKey: "rehearse-at") }
    private static var session: String? { UserDefaults.standard.string(forKey: "rehearse-session") }

    /// Puts the player's session where a sign-in would have.
    @MainActor
    static func signIn() async {
        if session == "none" { return await WKWebsiteDataStore.default().removeData(ofTypes: [WKWebsiteDataTypeCookies], modifiedSince: .distantPast) }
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
