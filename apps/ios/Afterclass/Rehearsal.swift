// Only in a debug build: start the app as a given player on a given screen, so the simulator can be
// photographed (scripts/ios/pictures.sh, docs/IOS.md §4). The two come in on the launch line:
//   simctl launch booted <bundle id> -rehearse-session <cookie> -rehearse-open /shop
// The feed can be given its cards from a file on the Mac instead of the server, to photograph every kind of
// card: `-rehearse-cards <reel.json> -rehearse-card <place in it>`, and `-rehearse-play YES` for the card once played.
// Nothing here is compiled into a release.
#if DEBUG
import SwiftUI
import WebKit

enum Rehearsal {
    static var open: String? { UserDefaults.standard.string(forKey: "rehearse-open") }
    private static var session: String? { UserDefaults.standard.string(forKey: "rehearse-session") }

    /// The one card asked for, and the one after it.
    static var cards: [ReelCard]? {
        struct Sent: Decodable { let feed: ReelNews; let mix: ReelPage }
        let given = UserDefaults.standard
        guard let path = given.string(forKey: "rehearse-cards"), let at = given.string(forKey: "rehearse-card").flatMap(Int.init),
              let data = FileManager.default.contents(atPath: path), let sent = try? JSONDecoder().decode(Sent.self, from: data)
        else { return nil }
        let all = sent.feed.cards + sent.mix.cards
        return all.indices.contains(at) ? Array(all[at...].prefix(2)) : nil
    }
    static var plays: Bool { UserDefaults.standard.bool(forKey: "rehearse-play") }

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
