// The cookies the app's requests go out with: never waited for longer than they must be, and never an old session's
// (docs/IOS.md §1a). Dec 26: the arcade and the room never came up once the app had been on the feed for a while.
import Foundation

private let address = URL(string: "https://live.example/api/v1/room")!
private func session(_ value: String, over: Bool = false, domain: String = ".live.example") -> HTTPCookie {
    HTTPCookie(properties: [.name: "ac_session", .value: value, .domain: domain, .path: "/", .secure: "TRUE", .expires: Date(timeIntervalSinceNow: over ? -60 : 3600)])!
}

/// The web view's cookies, told when it is let.
@MainActor
private final class Pages: CookieStore {
    var changed: () -> Void = {}
    var inside: [HTTPCookie]
    /// Nothing is answered while it is.
    var asleep = false
    private(set) var reads = 0
    private var late: [() -> Void] = []

    init(_ inside: [HTTPCookie]) { self.inside = inside }

    func read(_ done: @escaping @MainActor @Sendable ([HTTPCookie]) -> Void) {
        reads += 1
        // What it has now, however late it says so.
        let all = inside
        answer { done(all) }
    }

    func write(_ cookie: HTTPCookie, _ done: @escaping @MainActor @Sendable () -> Void) {
        answer {
            self.inside = Jar.taking(cookie, into: self.inside)
            done()
        }
    }

    /// Everything it was asked meanwhile, in order.
    func wake() {
        asleep = false
        while !late.isEmpty { late.removeFirst()() }
    }

    /// A page changes it. It says so, or keeps it to itself.
    func page(_ all: [HTTPCookie], says: Bool = true) {
        inside = all
        if says { changed() }
    }

    private func answer(_ done: @escaping () -> Void) { if asleep { late.append(done) } else { done() } }
}

@MainActor
func keeperChecks() async {
    @Sendable func header(_ keeper: Keeper) async -> String? { ((try? await keeper.all()) ?? nil).flatMap { Jar.header($0, for: address) } }
    func open(_ value: String?, asleep: Bool = false, patience: Double = 0.2) -> (Pages, Keeper) {
        let store = Pages(value.map { [session($0)] } ?? [])
        store.asleep = asleep
        return (store, Keeper(store, patience: patience))
    }
    func seconds(_ work: () async -> Void) async -> Double {
        let from = Date()
        await work()
        return Date().timeIntervalSince(from)
    }

    // Waiting.
    do {
        let (store, keeper) = open("ada", patience: 5)
        store.asleep = true
        var sent: [String?] = []
        let took = await seconds { for _ in 0 ..< 5 { sent.append(await header(keeper)) } }
        check("a request does not wait for a web view that has stopped answering", took < 1 && sent == Array(repeating: "ac_session=ada", count: 5))
        check("which is asked once meanwhile, not for every request", store.reads == 2)
    }
    do {
        let (store, keeper) = open("ada", asleep: true)
        var sent: String? = ""
        let took = await seconds { sent = await header(keeper) }
        check("the first request waits for the cookies, and not for ever", sent == nil && keeper.known == nil && took >= 0.2 && took < 2)
        async let next = header(keeper)
        await Task.yield()
        store.wake()
        let now = await next
        check("and the next one asks again and has them", now == "ac_session=ada" && store.reads == 2)
    }
    do {
        let (_, keeper) = open("ada", asleep: true, patience: 5)
        let request = Task { try await keeper.all() }
        await Task.yield()
        request.cancel()
        let took = await seconds { if case .success = await request.result { failed += 1 } }
        check("a request nobody wants any more stops waiting", took < 1)
    }
    do {
        let (_, keeper) = open(nil)
        let all = (try? await keeper.all()) ?? nil
        check("a visitor has no cookies, which is an answer", all?.isEmpty == true)
    }

    // Whose session.
    do {
        let (store, keeper) = open("ada")
        store.asleep = true
        store.page([session("bob")])
        check("after a page changed the cookies the old session is not sent", keeper.known == nil)
        async let next = header(keeper)
        await Task.yield()
        store.wake()
        let now = await next
        check("but the new one, once it is read", now == "ac_session=bob")
        store.page([], says: false)
        _ = await header(keeper)
        let after = await header(keeper)
        check("a change the web view keeps to itself is found all the same", after == nil && keeper.known?.isEmpty == true)
    }
    do {
        let (store, keeper) = open("ada")
        store.asleep = true
        _ = await header(keeper) // a reading under way, with the old session in it
        store.page([session("bob")])
        store.wake()
        check("an answer from before a change is dropped", keeper.known?.map(\.value) == ["bob"])
    }
    do {
        let (store, keeper) = open(nil)
        store.asleep = true
        _ = await header(keeper) // a reading under way, from before the sign-in
        var told: [String]?
        keeper.changed = { told = keeper.known?.map(\.value) }
        keeper.keep([session("ada")])
        check("signed in, the app knows before the answer is handed on", told == ["ada"])
        let sent = await header(keeper)
        check("and the next request is the new player's, though the web view has not stored it", sent == "ac_session=ada" && keeper.storing)
        let took = await seconds { await keeper.stored() }
        check("a page about to load waits for that, and not for ever", took >= 0.2 && took < 2)
        store.wake()
        check("the older reading does not sign them out again", keeper.known?.map(\.value) == ["ada"] && !keeper.storing)
        let ready = await seconds { await keeper.stored() }
        check("and a page waits no more", ready < 0.1)
        store.changed() // the web view says so late
        let late = await header(keeper)
        check("nor does the web view's late word of it", late == "ac_session=ada")
        store.page([])
        let out = await header(keeper)
        check("signed out on a page after that, they are out", out == nil && keeper.known?.isEmpty == true)
    }
    do {
        let (store, keeper) = open("ada")
        store.asleep = true
        _ = await header(keeper) // a reading under way, still with the session
        // As the server clears it: for every host and for this one alone.
        keeper.keep([session("", over: true), session("", over: true, domain: "live.example")])
        let sent = await header(keeper)
        check("signed out, the next request carries no session, though the web view still has it", sent == nil && keeper.known?.isEmpty == true && store.inside.count == 1)
        store.wake()
        check("and the older reading does not bring it back", keeper.known?.isEmpty == true && store.inside.isEmpty)
        keeper.keep([session("bob")])
        keeper.keep([session("", over: true)])
        keeper.keep([session("eve")])
        check("the last word is the server's last", keeper.known?.map(\.value) == ["eve"] && store.inside.map(\.value) == ["eve"])
    }

    let other = HTTPCookie(properties: [.name: "ac_visit", .value: "1", .domain: ".live.example", .path: "/"])!
    check("a new cookie takes the place of its old self alone", Jar.taking(session("bob"), into: [session("ada"), other, session("own", domain: "live.example")]).map(\.value).sorted() == ["1", "bob", "own"])
}
