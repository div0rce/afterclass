// Who is playing, for the Swift screens: the same one request the site makes, asked again whenever the
// session changes in either place (docs/IOS.md §1a).
import Combine
import Foundation

/// GET /api/v1/account, the parts a Swift screen shows. A screen that needs more adds the field here.
struct Account: Decodable, Equatable {
    let authenticated: Bool
    let card: Card?
    let tickets: Int?
    let unread: Int?
    /// There only while players can sell to each other: one of the shop's counters (`ShopCounter`).
    var market: Bool?
    var role: String?
    /// False until they make their own character; the site then asks them to.
    var characterMade: Bool?
    /// False while first run is still ahead of them.
    var onboarded: Bool?
    var phoneVerified: Bool?
    var details: Details?
    var consents: Consents?

    struct Details: Decodable, Equatable {
        let graduationYear: Int?
        /// "adult" or "minor", or nothing while it is not answered.
        let age: String?
        /// They have gone past the line that Afterclass is 18 and over.
        var ageLine: Bool?
    }

    struct Consents: Decodable, Equatable { let releaseEmail: Bool }

    /// They said they are under 18. Never asked is not an answer.
    var minor: Bool { details?.age == "minor" }
    /// Through first run, with a name of their own.
    var finished: Bool { !Setup.unfinished(onboarded: onboarded ?? true, handle: card?.handle ?? "", ageLine: details?.ageLine ?? true) }

    var university: University?

    struct University: Decodable, Equatable {
        let slug: String
        let title: String
    }
}

@MainActor
final class Session: ObservableObject {
    enum Who: Equatable {
        case unknown
        case nobody
        case player(Account)
    }

    @Published private(set) var who: Who = .unknown { didSet { settled() } }
    /// Nobody knows who is playing, and the server could not be asked.
    @Published private(set) var unreached = false { didSet { settled() } }
    /// Somebody has been through first run on this phone. Kept between openings, so the tabs are up at once.
    private(set) var finished = UserDefaults.standard.bool(forKey: Session.mark)
    /// The player's campus, by slug.
    var campus: String? {
        if case .player(let account) = who { account.university?.slug } else { nil }
    }
    /// Somebody else, or nobody, is playing now.
    var changed: () -> Void = {}
    /// An answer is in, or there was none: what the app opens on may be another thing now (`door`).
    var settled: () -> Void = {}

    private static let mark = "ac.start.finished"
    /// A site behind a sign-in wall that has not let the app through yet.
    private var walled = !Site.current.gates.isEmpty
    private let cookies = Keeper.shared
    private var held: String?
    private var looked = false
    /// Goes up with every sign-in and sign-out: an answer asked for before one is the last player's, and is dropped.
    private var turn = 0

    init() {
        cookies.changed = { [weak self] in self?.look() }
        look()
        // Never told who holds the phone, the app is as good as out of reach, and says so instead of waiting on.
        Task { if (try? await cookies.all()) == nil { unreached = who == .unknown } }
    }

    /// Ask the server again. A failed request keeps what we knew: only a real answer changes who is playing.
    func refresh() async {
        let asked = turn
        guard let account: Account = try? await API.shared.get("/api/v1/account") else {
            if asked == turn { unreached = who == .unknown }
            return
        }
        walled = false
        guard asked == turn else { return }
        PassingLine.shared.signedIn(as: account.authenticated ? account.card?.handle : nil)
        who = account.authenticated ? .player(account) : .nobody
        unreached = false
        if account.authenticated, account.finished { remember(true) }
    }

    /// One of our own pages is up, so whatever wall stood in front of the site is behind us.
    func arrived() {
        if walled { Task { await refresh() } }
    }

    /// What the app opens on for whoever is playing (`Setup.door`).
    var door: Setup.Door {
        let someone: Setup.Who = switch who {
        case .unknown: .unknown
        case .nobody: .nobody
        case .player(let account): .player(finished: account.finished)
        }
        return Setup.door(someone, finished: finished, walled: walled, unreached: unreached)
    }

    /// The server has just ended this player's first run: known here without asking it again.
    func finish() {
        guard case .player(var account) = who else { return }
        account.onboarded = true
        who = .player(account)
        remember(true)
    }

    /// First run is asked for by name (an account wiped on a test site ends there): it opens at its beginning.
    func forget() { remember(false) }

    private func remember(_ now: Bool) {
        guard finished != now else { return }
        finished = now
        UserDefaults.standard.set(now, forKey: Self.mark)
    }

    /// Whose session it is, as soon as the cookies are known: before the answer that changed it is handed on.
    private func look() {
        guard let all = cookies.known else { return }
        Glances.take(all)
        let now = all.first { $0.name == "ac_session" }?.value
        if looked && now == held { return }
        let first = !looked
        looked = true
        held = now
        turn += 1
        // Stop before the tabs go away, even on a cold start with a saved book and no session.
        if !first || now == nil { PassingLine.shared.signedIn(as: nil) }
        if !first { changed() }
        if now == nil && !walled { who = .nobody } else { Task { await refresh() } }
    }
}
