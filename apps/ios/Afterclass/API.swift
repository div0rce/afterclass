// A Swift screen's line to the server: the same addresses, session and answers as the site
// (docs/API.md). The server decides everything; a screen only shows what came back. The session is the
// web view's own cookie (`Keeper`), kept nowhere else.
import Foundation

/// Why there is no answer, in words fit to show a player.
struct Refusal: Error, Equatable {
    /// 0: the server was not reached.
    let status: Int
    let message: String
    /// What a screen may act on, when the server said more (docs/API.md): why, and the amounts it is about.
    var details = Details()
    /// The server's own name for it, such as `COOLDOWN_ACTIVE`.
    var code: String?

    struct Details: Decodable, Equatable {
        var reason: String?
        var price: Int?
        var balance: Int?
        var retryAfterMs: Double?

        init() {}
        private enum Part: CodingKey { case reason, price, balance, retryAfterMs }
        /// Read one by one: a detail of another shape is left out, and the message still arrives.
        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Part.self)
            reason = try? box.decode(String.self, forKey: .reason)
            price = try? box.decode(Int.self, forKey: .price)
            balance = try? box.decode(Int.self, forKey: .balance)
            retryAfterMs = try? box.decode(Double.self, forKey: .retryAfterMs)
        }
    }

    static let unreached = Refusal(status: 0, message: "Can't reach Afterclass. Check your connection.")
    static let unread = Refusal(status: 0, message: "Something went wrong. Try again.")

    /// The site's own words for a refusal that came without any (apps/web/src/platform/api.ts).
    static func said(_ status: Int, _ message: String?, _ details: Details? = nil) -> Refusal {
        let fallback = [401: "Sign in to do that.", 403: "You can't do that.", 404: "We couldn't find that.", 429: "Too many tries. Give it a moment."]
        return Refusal(status: status, message: message ?? fallback[status] ?? unread.message, details: details ?? Details())
    }
}

/// For a request whose answer has nothing to read.
struct Nothing: Decodable {}

@MainActor
final class API {
    static let shared = API(site: .current)

    private let site: Site
    private let host: String
    private let line: URLSession
    private let wire: URLSession

    /// `host` is a game's own host, for what the server answers there and not on the root.
    init(site: Site, host: String? = nil) {
        self.site = site
        self.host = host ?? site.root
        // Nothing of an answer is kept on disk, and URLSession's own cookies are off: the web view's are the only ones.
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 20
        line = URLSession(configuration: config, delegate: Straight(), delegateQueue: nil)
        // A quiet board is no lost line: whoever holds one asks for a sign of life itself (`QuadLive`).
        config.timeoutIntervalForRequest = 3600
        wire = URLSession(configuration: config, delegate: Straight(), delegateQueue: nil)
    }

    func get<Answer: Decodable>(_ path: String) async throws -> Answer {
        try await ask("GET", path, body: nil, headers: [:])
    }

    /// Anything that changes something. `headers` is for an `Idempotency-Key`.
    @discardableResult
    func send<Answer: Decodable>(_ method: String, _ path: String, body: (any Encodable)? = nil, headers: [String: String] = [:]) async throws -> Answer {
        try await ask(method, path, body: body.map { try JSONEncoder().encode($0) }, headers: headers)
    }

    /// A live line to the same host as the same player, not open until it is resumed. The server takes one only from
    /// its own pages, so it says which site it is.
    func socket(_ path: String) async throws -> URLSessionWebSocketTask {
        guard let url = URL(string: "https://\(host)\(path)"), site.owns(url), let live = URL(string: "wss://\(host)\(path)") else { throw Refusal.unread }
        var request = URLRequest(url: live)
        request.setValue("https://\(host)", forHTTPHeaderField: "Origin")
        request.setValue(Native.agent, forHTTPHeaderField: "User-Agent")
        // By the https form of the address: the session is a cookie for https only.
        request.setValue(try await cookies(for: url), forHTTPHeaderField: "Cookie")
        return wire.webSocketTask(with: request)
    }

    private func ask<Answer: Decodable>(_ method: String, _ path: String, body: Data?, headers: [String: String]) async throws -> Answer {
        guard let url = URL(string: "https://\(host)\(path)"), site.owns(url) else { throw Refusal.unread }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(Native.agent, forHTTPHeaderField: "User-Agent")
        headers.forEach { request.setValue($1, forHTTPHeaderField: $0) }
        request.setValue(try await cookies(for: url), forHTTPHeaderField: "Cookie")

        let data: Data, response: HTTPURLResponse
        do {
            #if DEBUG
            let since = Date()
            defer { Rehearsal.waited(for: "answer", url, since: since) }
            #endif
            let got = try await line.data(for: request)
            guard let http = got.1 as? HTTPURLResponse else { throw Refusal.unread }
            (data, response) = (got.0, http)
        } catch let refusal as Refusal {
            throw refusal
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw Refusal.unreached
        }
        keep(response, from: url)
        guard (200 ..< 300).contains(response.statusCode) else {
            let failure = try? JSONDecoder().decode(Failure.self, from: data)
            var refusal = Refusal.said(response.statusCode, failure?.error.message, failure?.error.details)
            refusal.code = failure?.error.code
            throw refusal
        }
        if let nothing = Nothing() as? Answer { return nothing }
        // A picture of ours: asked for as `Data`, it is handed over as it came.
        if let file = data as? Answer { return file }
        do {
            return try JSONDecoder().decode(Answer.self, from: data)
        } catch {
            throw Refusal.unread
        }
    }

    /// The player's cookies for this address. WebKit not saying them in time is the same as no connection.
    private func cookies(for url: URL) async throws -> String? {
        #if DEBUG
        let since = Date()
        defer { Rehearsal.waited(for: "cookies", url, since: since) }
        #endif
        guard let all = try await Keeper.shared.all() else { throw Refusal.unreached }
        return Jar.header(all, for: url)
    }

    /// A session the server began, renewed or ended goes into the web view too, so the pages know. The answer it came with
    /// does not wait for that.
    private func keep(_ response: HTTPURLResponse, from url: URL) {
        let fields = response.allHeaderFields.reduce(into: [String: String]()) { all, field in
            if let name = field.key as? String, let value = field.value as? String { all[name] = value }
        }
        Keeper.shared.keep(HTTPCookie.cookies(withResponseHeaderFields: fields, for: url))
    }

    private struct Failure: Decodable {
        struct Said: Decodable {
            let code: String?
            let message: String?
            let details: Refusal.Details?
        }
        let error: Said
    }
}

/// The API never sends a request elsewhere, so a redirect is a wall in front of the site: it is not
/// followed, and the cookies never travel to another host.
private final class Straight: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
