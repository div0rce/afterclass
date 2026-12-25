// Which addresses are ours. Read from the bundle (Config/App.xcconfig), never written in code,
// so the same source builds the live app and a private test build.
import Foundation

struct Site {
    let root: String
    let gates: [String]

    static let current = Site(
        root: (Bundle.main.object(forInfoDictionaryKey: "AfterclassRootHost") as? String) ?? "",
        gates: ((Bundle.main.object(forInfoDictionaryKey: "AfterclassGateHosts") as? String) ?? "")
            .split(separator: " ").map { $0.lowercased() }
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

    /// A host a page may pass through inside the app: ours, or a configured sign-in wall.
    func staysInApp(_ url: URL) -> Bool {
        if owns(url) { return true }
        guard url.scheme == "https", let host = url.host?.lowercased() else { return false }
        return gates.contains { Site.matches(host, $0) }
    }

    private static func matches(_ host: String, _ name: String) -> Bool {
        host == name || host.hasSuffix("." + name)
    }
}
