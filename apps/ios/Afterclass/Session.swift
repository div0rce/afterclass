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
    /// Past setup: they picked a name and said what the site needs to know.
    var onboarded: Bool?
    var details: Details?

    struct Details: Decodable, Equatable {
        /// "adult", "minor", or nothing while the player has not said.
        var age: String?
    }

    /// They said they are under 18. Never asked is not an answer.
    var minor: Bool { details?.age == "minor" }
    /// Setup is behind them and the name is their own, not the one an account begins with.
    var settled: Bool {
        guard onboarded == true, let handle = card?.handle else { return false }
        return handle.range(of: "^user_[0-9a-f]{6,10}$", options: .regularExpression) == nil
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
    /// Somebody may be playing, and the server could not be asked who: no signal, or a wall in front of the site.
    @Published private(set) var missed = false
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
        let account: Account? = try? await API.shared.get("/api/v1/account")
        guard asked == turn else { return }
        guard let account else { return missed = who == .unknown }
        missed = false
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
