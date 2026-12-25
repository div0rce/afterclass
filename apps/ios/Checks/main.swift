// The shell's rules about where a tap goes and which cookie goes with a request, run without a phone (docs/IOS.md §4):
//   swiftc apps/ios/Afterclass/{Site,MainTab,Jar}.swift apps/ios/Checks/main.swift -o /tmp/shell-checks && /tmp/shell-checks
import Foundation

var failed = 0
func check(_ what: String, _ ok: Bool) {
    print(ok ? "ok    \(what)" : "FAIL  \(what)")
    if !ok { failed += 1 }
}
func at(_ address: String) -> URL { URL(string: address)! }

let live = Site(root: "live.example", gates: [])
let gates = ["cloudflareaccess.com", "cloudflare.com"]
let test = Site(root: "test.example", gates: gates)
let wall = at("https://team.cloudflareaccess.com/cdn-cgi/access/login/quad.test.example?kid=1&redirect_url=%2Fplay%3Fa%3D1")

// The live app: our hosts stay, everything else leaves.
check("our own page stays", live.move(to: at("https://quad.live.example/x"), from: live.start) == .stay)
check("another site leaves", live.move(to: at("https://github.com/login"), from: live.start) == .leave)
check("a look-alike host leaves", live.move(to: at("https://notlive.example"), from: live.start) == .leave)
check("a strange scheme goes nowhere", live.move(to: at("other://x"), from: live.start) == .drop)

// Behind a sign-in wall, nothing in signing in leaves the app.
let dash = at("https://dash.cloudflare.com/login")
let hub = at("https://github.com/login/oauth/authorize?x=1")
check("the wall itself stays", test.move(to: wall, from: test.start) == .stay)
check("GitHub from the wall stays in the app", test.move(to: hub, from: dash) == .stay)
check("and so does the way back", test.move(to: at("https://github.com/sessions/two-factor"), from: hub) == .stay)
// What threw a player into Safari on Dec 25: GitHub hands the sign-in back through a host nobody had listed.
check("GitHub handing the sign-in back stays in the app", test.move(to: at("https://oidc.iam.cfapi.net/api/v1/sso/callback?code=1"), from: hub) == .stay)
check("a link on our own page still leaves", test.move(to: hub, from: test.start) == .leave)

// The tab bar: another tab's front page brings that tab forward, a Swift screen opens, all else stays.
let drawn: (String) -> Bool = { $0 == "/notifications" }
check("a link to the room from the feed is the room's tab", MainTab.move(to: "/room", from: .feed, drawn: drawn) == .tab(.room))
check("with a slash at the end too", MainTab.move(to: "/arcade/", from: .feed, drawn: drawn) == .tab(.arcade))
check("a tab's own front page stays on it", MainTab.move(to: "/feed", from: .feed, drawn: drawn) == .here)
check("a page further in opens where it was tapped", MainTab.move(to: "/room/visit", from: .feed, drawn: drawn) == .here)
check("a look-alike path is no tab", MainTab.move(to: "/roommates", from: .feed, drawn: drawn) == .here)
check("a path drawn in Swift opens in Swift", MainTab.move(to: "/notifications", from: .room, drawn: drawn) == .screen)
check("the front door is no tab", MainTab.standing(at: "/") == nil)

// Which cookie goes with a request: the session everywhere under the root, nothing to anyone else.
func cookie(_ name: String, _ domain: String, path: String = "/", ends: Date? = nil) -> HTTPCookie {
    var fields: [HTTPCookiePropertyKey: Any] = [.name: name, .value: "v", .domain: domain, .path: path, .secure: "TRUE"]
    if let ends { fields[.expires] = ends }
    return HTTPCookie(properties: fields)!
}
let account = at("https://live.example/api/v1/account")
func sent(_ cookie: HTTPCookie, to url: URL = account) -> Bool { !Jar.cookies([cookie], for: url).isEmpty }
check("the session goes to the root", sent(cookie("ac_session", ".live.example")))
check("and to a game's host", sent(cookie("ac_session", ".live.example"), to: at("https://quad.live.example/api/v1/account")))
check("not to a look-alike host", !sent(cookie("ac_session", ".live.example"), to: at("https://notlive.example/")))
check("a cookie of one host stays with it", !sent(cookie("own", "quad.live.example")))
check("not over plain http", !sent(cookie("ac_session", ".live.example"), to: at("http://live.example/")))
check("a cookie of one path stays with it", !sent(cookie("ac_verify", "live.example", path: "/api/v1/auth/verify")))
check("and is sent there", sent(cookie("ac_verify", "live.example", path: "/api/v1/auth/verify"), to: at("https://live.example/api/v1/auth/verify/code")))
check("an ended cookie is not sent", Jar.cookies([cookie("ac_session", ".live.example", ends: Date(timeIntervalSinceNow: 60))], for: account, now: Date(timeIntervalSinceNow: 120)).isEmpty)
check("nothing to send is no header", Jar.header([], for: account) == nil)

print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
