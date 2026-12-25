// Which addresses are ours, and where a tap may go. Read from the bundle (Config/App.xcconfig), never
// written in code, so the same source builds the live app and a private test build. Only Foundation in
// here: apps/ios/Checks runs these rules on their own, without a phone.
import Foundation

struct Site {
    let root: String
    let gates: [String]
    /// The app's own key to the sign-in wall in front of a private test site. Nil in a release.
    let key: WallKey?

    static let current = Site(
        root: Site.setting("AfterclassRootHost"),
        gates: Site.setting("AfterclassGateHosts").split(separator: " ").map { $0.lowercased() },
        key: WallKey(id: Site.setting("AfterclassGateId"), secret: Site.setting("AfterclassGateSecret"))
    )

    init(root: String, gates: [String], key: WallKey? = nil) {
        self.root = root.lowercased()
        self.gates = gates
        self.key = key
    }

    /// Where the app opens. Tagged like the Home Screen app, so a visit from the app is counted as one.
    var start: URL {
        URL(string: "https://\(root)/?utm_source=app&utm_medium=ios")!
    }

    /// The platform root or a host one or more names below it, over https only.
    func owns(_ url: URL) -> Bool {
        guard url.scheme == "https", let host = url.host?.lowercased(), !root.isEmpty else { return false }
        return Site.matches(host, root)
    }

    /// A host a page may pass through inside the app: ours, or a configured sign-in wall.
    func staysInApp(_ url: URL) -> Bool {
        if owns(url) { return true }
        guard url.scheme == "https", let host = url.host?.lowercased() else { return false }
        return gates.contains { Site.matches(host, $0) }
    }

    /// What to do with a page the top frame wants to open.
    enum Move: Equatable {
        case stay
        /// Show the wall our key for this host, then open the address.
        case pass(host: String, then: URL)
        /// Another site: Safari, mail, phone or messages.
        case leave
        case drop
    }

    /// `here` is the page now showing. `held` says whether the wall already let a host through, and
    /// `mayPass` is false for a form being sent or right after a try, so a refused key shows the wall
    /// instead of asking for ever.
    func move(to url: URL, from here: URL?, held: (String) -> Bool, mayPass: Bool) -> Move {
        if url.scheme == "about" { return .stay }
        if key != nil, mayPass {
            if owns(url), let host = url.host?.lowercased(), !held(host) { return .pass(host: host, then: url) }
            if let wanted = behindWall(url), let host = wanted.host { return .pass(host: host, then: wanted) }
        }
        if staysInApp(url) { return .stay }
        // Signing in at a wall may go through sites nobody listed. Until it is back on our page, nothing
        // it opens leaves the app. A release has no wall, so there every other site still leaves.
        if !gates.isEmpty, url.scheme == "https", let here, here.scheme == "https", !owns(here) { return .stay }
        return ["https", "http", "mailto", "tel", "sms"].contains(url.scheme ?? "") ? .leave : .drop
    }

    /// The page of ours that a wall's sign-in address is standing in front of, or nil. Only ever one of
    /// our own hosts, whatever the address says: the key is sent there.
    func behindWall(_ url: URL) -> URL? {
        let login = "/cdn-cgi/access/login/"
        guard !owns(url), staysInApp(url), url.path.hasPrefix(login) else { return nil }
        let host = url.path.dropFirst(login.count).split(separator: "/").first.map { $0.lowercased() } ?? ""
        let asked = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "redirect_url" }?.value ?? "/"
        let path = asked.hasPrefix("/") && !asked.hasPrefix("//") ? asked : "/"
        guard let page = URL(string: "https://\(host)\(path)"), owns(page) else { return nil }
        return page
    }

    private static func matches(_ host: String, _ name: String) -> Bool {
        host == name || host.hasSuffix("." + name)
    }

    private static func setting(_ name: String) -> String {
        (Bundle.main.object(forInfoDictionaryKey: name) as? String) ?? ""
    }
}

/// A Cloudflare Access service token. It opens the test site's wall and nothing else.
struct WallKey {
    let id: String
    let secret: String

    init?(id: String, secret: String) {
        guard !id.isEmpty, !secret.isEmpty else { return nil }
        self.id = id
        self.secret = secret
    }

    /// The one request that carries the key: to a host of ours, over https.
    func request(for host: String) -> URLRequest {
        var request = URLRequest(url: URL(string: "https://\(host)/")!, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 10)
        request.setValue(id, forHTTPHeaderField: "CF-Access-Client-Id")
        request.setValue(secret, forHTTPHeaderField: "CF-Access-Client-Secret")
        return request
    }

    /// The pass the wall answers with, if it did.
    static func pass(in response: HTTPURLResponse, from url: URL) -> HTTPCookie? {
        var fields: [String: String] = [:]
        for (name, value) in response.allHeaderFields {
            if let name = name as? String, let value = value as? String { fields[name] = value }
        }
        return HTTPCookie.cookies(withResponseHeaderFields: fields, for: url).first { $0.name == "CF_Authorization" && !$0.value.isEmpty }
    }
}
