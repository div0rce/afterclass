// The sign-in wall in front of a private test site (docs/IOS.md §1): the app shows it its own key once
// for each of our hosts and gives the web view the pass it gets back, so the player never meets the
// wall. A release has no key and none of this runs.
import Foundation
import WebKit

@MainActor
final class Wall {
    private let key: WallKey
    private let store: WKHTTPCookieStore
    private var since: [String: Date] = [:]
    private var tried: [String: Date] = [:]
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        return URLSession(configuration: config)
    }()

    init(key: WallKey, store: WKHTTPCookieStore) {
        self.key = key
        self.store = store
    }

    /// The wall let this host through lately. A pass lasts a day; ours is renewed well before that.
    func holds(_ host: String) -> Bool {
        since[host].map { Date().timeIntervalSince($0) < 12 * 3600 } ?? false
    }

    /// Not again right after a try: a refused key must show the wall, not go round.
    func mayTry(_ host: String?) -> Bool {
        guard let host, let last = tried[host] else { return true }
        return Date().timeIntervalSince(last) > 10
    }

    func pass(_ host: String) async {
        tried[host] = Date()
        since[host] = nil
        let request = key.request(for: host)
        guard let url = request.url,
              let (_, response) = try? await session.data(for: request, delegate: Stay()),
              let answer = response as? HTTPURLResponse,
              let cookie = WallKey.pass(in: answer, from: url) else { return }
        await store.setCookie(cookie)
        since[host] = Date()
    }

    /// The app is back in front: renew quietly whatever has aged.
    func renew() async {
        for (host, date) in since where Date().timeIntervalSince(date) > 3600 { await pass(host) }
    }
}

/// Never follows a redirect, so the key is only ever sent to the host it was meant for.
private final class Stay: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
        nil
    }
}
