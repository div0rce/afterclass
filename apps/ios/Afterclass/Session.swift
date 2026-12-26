// Who is playing, for the Swift screens: the same one request the site makes, asked again whenever the
// session changes in either place (docs/IOS.md §1a).
import Combine
import Foundation
import WebKit

/// GET /api/v1/account, the parts a Swift screen shows. A screen that needs more adds the field here.
struct Account: Decodable, Equatable {
    let authenticated: Bool
    let card: Card?
    let tickets: Int?
    let unread: Int?
    var role: String?
    /// False until they make their own character; the site then asks them to.
    var characterMade: Bool?
    let details: Details?

    struct Details: Decodable, Equatable {
        /// "adult", "minor", or nothing while the player has not said.
        let age: String?
    }
    var university: University?

    struct University: Decodable, Equatable {
        let slug: String
        let title: String
    }
}

@MainActor
final class Session: NSObject, ObservableObject, WKHTTPCookieStoreObserver {
    enum Who: Equatable {
        case unknown
        case nobody
        case player(Account)
    }

    @Published private(set) var who: Who = .unknown
    /// The player's campus, by slug.
    var campus: String? {
        if case .player(let account) = who { account.university?.slug } else { nil }
    }
    /// Somebody else, or nobody, is playing now.
    var changed: () -> Void = {}

    private let store = WKWebsiteDataStore.default().httpCookieStore
    private var held: String?
    private var looked = false
    /// Goes up with every sign-in and sign-out: an answer asked for before one is the last player's, and is dropped.
    private var turn = 0

    override init() {
        super.init()
        store.add(self)
        Task { await look() }
    }

    func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
        Task { await look() }
    }

    /// Ask the server again. A failed request keeps what we knew: only a real answer changes who is playing.
    func refresh() async {
        let asked = turn
        guard let account: Account = try? await API.shared.get("/api/v1/account"), asked == turn else { return }
        who = account.authenticated ? .player(account) : .nobody
    }

    private func look() async {
        let now = await store.allCookies().first { $0.name == "ac_session" }?.value
        if looked && now == held { return }
        let first = !looked
        looked = true
        held = now
        turn += 1
        if !first { changed() }
        if now == nil { who = .nobody } else { await refresh() }
    }
}
