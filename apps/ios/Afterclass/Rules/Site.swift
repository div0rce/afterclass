// Which addresses are ours, and where a tap may go. Read from the bundle (Config/App.xcconfig), never
// written in code, so the same source builds the live app and a private test build. Only Foundation in
// here: apps/ios/Checks runs these rules on their own, without a phone.
import Foundation

struct Site {
    let root: String
    let gates: [String]

    static let current = Site(
        root: Site.setting("AfterclassRootHost"),
        gates: Site.setting("AfterclassGateHosts").split(separator: " ").map { $0.lowercased() }
    )

    init(root: String, gates: [String]) {
        self.root = root.lowercased()
        self.gates = gates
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

    /// The host whose pixel board an address opens, or nothing. A board stands at /canvas on a game's host. The root
    /// hands its own /canvas to Quad, and Quad's front door is its board (apps/web/src/platform/routes.ts).
    func board(_ url: URL) -> String? {
        guard owns(url), let host = url.host?.lowercased() else { return nil }
        let quad = "quad.\(root)"
        switch MainTab.trimmed(url.path) {
        case "/canvas": return host == root ? quad : host
        case "", "/": return host == quad ? quad : nil
        default: return nil
        }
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
        /// Another site: Safari, mail, phone or messages.
        case leave
        case drop
    }

    /// `here` is the page now showing.
    func move(to url: URL, from here: URL?) -> Move {
        if url.scheme == "about" { return .stay }
        if staysInApp(url) { return .stay }
        // Signing in at a wall may go through sites nobody listed. Until it is back on our page, nothing
        // it opens leaves the app. A release has no wall, so there every other site still leaves.
        if !gates.isEmpty, url.scheme == "https", let here, here.scheme == "https", !owns(here) { return .stay }
        return ["https", "http", "mailto", "tel", "sms"].contains(url.scheme ?? "") ? .leave : .drop
    }

    private static func matches(_ host: String, _ name: String) -> Bool {
        host == name || host.hasSuffix("." + name)
    }

    private static func setting(_ name: String) -> String {
        (Bundle.main.object(forInfoDictionaryKey: name) as? String) ?? ""
    }
}
