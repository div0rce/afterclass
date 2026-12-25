// The shell's rules about where a tap goes, run without a phone (docs/IOS.md §4):
//   swiftc apps/ios/Afterclass/Site.swift apps/ios/Checks/main.swift -o /tmp/shell-checks && /tmp/shell-checks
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

print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
