// The one session, shared: a page and a Swift screen are the same player because both use the web
// view's own cookies. This is the browser's rule for which cookie goes with which request, written out
// because iOS does not apply it for us here. Only Foundation: apps/ios/Checks runs it without a phone.
import Foundation

enum Jar {
    /// The cookies a browser would send with a request to `url`.
    static func cookies(_ all: [HTTPCookie], for url: URL, now: Date = Date()) -> [HTTPCookie] {
        guard let host = url.host?.lowercased() else { return [] }
        let path = url.path.isEmpty ? "/" : url.path
        return all.filter { cookie in
            if let until = cookie.expiresDate, until <= now { return false }
            if cookie.isSecure && url.scheme != "https" { return false }
            return hosts(cookie.domain.lowercased(), hold: host) && paths(cookie.path, hold: path)
        }
    }

    static func header(_ all: [HTTPCookie], for url: URL, now: Date = Date()) -> String? {
        let sent = cookies(all, for: url, now: now)
        return sent.isEmpty ? nil : sent.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
    }

    /// The cookies once the server has sent another one: it takes the place of the one with its name, host and path, and
    /// one that is over only takes that away.
    static func taking(_ cookie: HTTPCookie, into all: [HTTPCookie], now: Date = Date()) -> [HTTPCookie] {
        let others = all.filter { $0.name != cookie.name || $0.domain.lowercased() != cookie.domain.lowercased() || $0.path != cookie.path }
        return cookie.expiresDate.map { $0 <= now } ?? false ? others : others + [cookie]
    }

    /// A leading dot means "and every host below"; without one the cookie is that host's alone.
    private static func hosts(_ domain: String, hold host: String) -> Bool {
        guard domain.hasPrefix(".") else { return host == domain }
        return host == domain.dropFirst() || host.hasSuffix(domain)
    }

    private static func paths(_ cookie: String, hold path: String) -> Bool {
        path == cookie || path.hasPrefix(cookie.hasSuffix("/") ? cookie : cookie + "/")
    }
}
