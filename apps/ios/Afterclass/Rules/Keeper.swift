// The web view's cookies, known here, so a request does not have to ask WebKit for them first. WebKit keeps them in a
// process of its own and may be slow to answer, or never answer, and a request has no time limit until it is on its way.
// What the server sends is known here at once, whatever WebKit makes of it later: a session that is over never comes back.
// Only Foundation: apps/ios/Checks runs it without a phone.
import Foundation

/// Where the pages' cookies are kept (`WebCookies`).
@MainActor
protocol CookieStore: AnyObject {
    /// A page or the app changed one. It does not say which.
    var changed: () -> Void { get set }
    func read(_ done: @escaping @MainActor @Sendable ([HTTPCookie]) -> Void)
    func write(_ cookie: HTTPCookie, _ done: @escaping @MainActor @Sendable () -> Void)
}

@MainActor
final class Keeper {
    /// Nothing until the store was read, and again from the moment it says that one changed until it was read anew: a
    /// session that may be over is not sent.
    private(set) var known: [HTTPCookie]?
    /// They may be others now.
    var changed: () -> Void = {}

    /// A cookie of the server's on its way into the store, and when it got there.
    private struct Sent {
        let at: Int
        let cookie: HTTPCookie
        var landed: Int?
    }

    private let store: any CookieStore
    private let patience: Double
    private var sent: [Sent] = []
    /// Goes up with everything that happens to the cookies, so what came after what is never a question of clocks.
    private var beat = 0
    /// The newest reading there is an answer to, or the last change after it. An older reading's answer is dropped.
    private var newest = 0
    private var reading: (at: Int, since: Date)?

    /// `patience` is how many seconds anyone here waits for the store.
    init(_ store: any CookieStore, patience: Double = 10) {
        self.store = store
        self.patience = patience
        store.changed = { [weak self] in self?.stir() }
        read()
    }

    /// The cookies to ask the server with, or nothing when the store did not say them in time. Only the first request, and
    /// one right after a change, waits at all. The others have the store read behind them, in case it kept a change to itself.
    func all() async throws -> [HTTPCookie]? {
        read()
        if try await !wait(until: { known != nil }) { reading = nil }
        return known
    }

    /// What the server has just sent: known at once, and on its way into the store for the pages.
    func keep(_ cookies: [HTTPCookie]) {
        for cookie in cookies {
            beat += 1
            let at = beat
            sent.append(Sent(at: at, cookie: cookie))
            known = known.map { Jar.taking(cookie, into: $0) }
            store.write(cookie) { [weak self] in self?.landed(at) }
        }
        if !cookies.isEmpty { changed() }
    }

    /// Something of the server's is not in the store yet.
    var storing: Bool { sent.contains { $0.landed == nil } }

    /// For a page about to load: it is given only what the store has.
    func stored() async { _ = try? await wait { !storing } }

    private func stir() {
        beat += 1
        // A reading under way may have been answered before the change.
        (newest, known, reading) = (beat, nil, nil)
        read()
    }

    private func read() {
        if let reading, Date().timeIntervalSince(reading.since) < patience { return }
        beat += 1
        let at = beat
        reading = (at, Date())
        store.read { [weak self] all in self?.seen(all, at) }
    }

    private func seen(_ all: [HTTPCookie], _ at: Int) {
        if reading?.at == at { reading = nil }
        guard at > newest else { return }
        newest = at
        // What had landed before the store was read is in its answer, or was changed again since. The rest it may not know of.
        sent.removeAll { $0.landed.map { $0 < at } ?? false }
        known = sent.reduce(all) { Jar.taking($1.cookie, into: $0) }
        changed()
    }

    private func landed(_ at: Int) {
        beat += 1
        if let one = sent.firstIndex(where: { $0.at == at }) { sent[one].landed = beat }
    }

    /// False when it did not come in time. The time is counted in waits, so an app that was put away meanwhile is not out of it.
    private func wait(until done: () -> Bool) async throws -> Bool {
        var left = patience
        while !done() {
            guard left > 0 else { return false }
            try await Task.sleep(for: .milliseconds(10))
            left -= 0.01
        }
        return true
    }
}
