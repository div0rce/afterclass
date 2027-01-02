// A widget's line to the server: the app's own reads, as the same player (docs/IOS.md §6). It changes nothing, follows
// no redirect, and keeps no cookie it is sent. iOS gives a widget a few seconds, so an answer that is slow is no answer.
import Foundation

enum Ask {
    enum Answer: Equatable {
        case got(Data)
        /// Nobody is signed in, or not any more.
        case nobody
        /// No connection, or the server is not itself. What was known stands, and the widget does not mention it.
        case away
    }

    static let root = ((Bundle.main.object(forInfoDictionaryKey: "AfterclassRootHost") as? String) ?? "").lowercased()
    static var quad: String { "quad.\(root)" }

    private static let line: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 15
        return URLSession(configuration: config, delegate: Still(), delegateQueue: nil)
    }()

    static func get(_ path: String, host: String = root) async -> Answer {
        guard !root.isEmpty, let url = URL(string: "https://\(host)\(path)") else { return .away }
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let version = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0"
        request.setValue("AfterclassApp/\(version)", forHTTPHeaderField: "User-Agent")
        request.setValue(Jar.header(Shelf.crumbs().compactMap(\.cookie), for: url), forHTTPHeaderField: "Cookie")
        guard let (data, response) = try? await line.data(for: request), let status = (response as? HTTPURLResponse)?.statusCode else { return .away }
        return answer(status, data)
    }

    static func answer(_ status: Int, _ data: Data) -> Answer {
        switch status {
        case 200 ..< 300: .got(data)
        case 401: .nobody
        default: .away
        }
    }

    /// The answer as `Kept` wants it: read anew, or the last good one from the shelf. A new one is kept for next time.
    static func get<Body: Decodable>(_ path: String, host: String = root, as name: String) async -> Kept<Body> {
        take(await get(path, host: host), as: name)
    }

    static func take<Body: Decodable>(_ answer: Answer, as name: String) -> Kept<Body> {
        switch answer {
        case .got(let data):
            // An answer this version can't read is kept for nobody.
            guard let body = try? JSONDecoder().decode(Body.self, from: data) else { return kept(name) }
            Shelf.keep(data, name)
            return Kept(body: body, fresh: true)
        case .nobody:
            Shelf.drop(name)
            return Kept(body: nil, fresh: true)
        case .away:
            return kept(name)
        }
    }

    static func kept<Body: Decodable>(_ name: String) -> Kept<Body> {
        Kept(body: Shelf.read(name).flatMap { try? JSONDecoder().decode(Body.self, from: $0) }, fresh: false)
    }

    struct Kept<Body> {
        let body: Body?
        /// The server said so just now.
        let fresh: Bool
    }

    /// After no answer: again in a quarter of an hour or so.
    static func again(_ now: Date) -> Date { now + 900 + .random(in: 0 ... 300) }
}

private final class Still: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
