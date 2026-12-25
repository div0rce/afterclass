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
let test = Site(root: "test.example", gates: gates, key: WallKey(id: "id", secret: "secret"))
let keyless = Site(root: "test.example", gates: gates)
let wall = at("https://team.cloudflareaccess.com/cdn-cgi/access/login/quad.test.example?kid=1&redirect_url=%2Fplay%3Fa%3D1")
let no: (String) -> Bool = { _ in false }
let yes: (String) -> Bool = { _ in true }

// The live app: our hosts stay, everything else leaves.
check("our own page stays", live.move(to: at("https://quad.live.example/x"), from: live.start, held: yes, mayPass: false) == .stay)
check("another site leaves", live.move(to: at("https://github.com/login"), from: live.start, held: yes, mayPass: false) == .leave)
check("a look-alike host leaves", live.move(to: at("https://notlive.example"), from: live.start, held: yes, mayPass: false) == .leave)
check("a strange scheme goes nowhere", live.move(to: at("other://x"), from: live.start, held: yes, mayPass: false) == .drop)

// With a key the wall is never shown.
check("the first page is opened with the key", test.move(to: test.start, from: nil, held: no, mayPass: true) == .pass(host: "test.example", then: test.start))
check("a host already let through just opens", test.move(to: test.start, from: nil, held: yes, mayPass: true) == .stay)
check("a wall that shows up is opened with the key", test.move(to: wall, from: test.start, held: yes, mayPass: true) == .pass(host: "quad.test.example", then: at("https://quad.test.example/play?a=1")))
check("a refused key shows the wall in the app", test.move(to: wall, from: test.start, held: no, mayPass: false) == .stay)

// The key goes to our own hosts only.
check("a wall in front of someone else gets no key", test.behindWall(at("https://team.cloudflareaccess.com/cdn-cgi/access/login/evil.example")) == nil)
check("a page that only looks like a wall gets no key", test.behindWall(at("https://evil.example/cdn-cgi/access/login/test.example")) == nil)
check("a wall cannot name another place to go", test.behindWall(at("https://team.cloudflareaccess.com/cdn-cgi/access/login/test.example?redirect_url=%2F%2Fevil.example")) == at("https://test.example/"))
check("half a key is no key", WallKey(id: "id", secret: "") == nil && WallKey(id: "", secret: "s") == nil)
check("the key is sent over https", WallKey(id: "id", secret: "s")!.request(for: "test.example").url == at("https://test.example/"))

// Without a key, nothing in signing in leaves the app.
let dash = at("https://dash.cloudflare.com/login")
let hub = at("https://github.com/login/oauth/authorize?x=1")
check("the wall itself stays", keyless.move(to: wall, from: keyless.start, held: no, mayPass: false) == .stay)
check("GitHub from the wall stays in the app", keyless.move(to: hub, from: dash, held: no, mayPass: false) == .stay)
check("and so does the way back", keyless.move(to: at("https://github.com/sessions/two-factor"), from: hub, held: no, mayPass: false) == .stay)
check("a link on our own page still leaves", keyless.move(to: hub, from: keyless.start, held: no, mayPass: false) == .leave)

// The pass is read from the wall's answer.
let answer = HTTPURLResponse(url: test.start, statusCode: 200, httpVersion: nil, headerFields: ["Set-Cookie": "CF_Authorization=abc.def; Path=/; Secure; HttpOnly"])!
check("the pass is found", WallKey.pass(in: answer, from: test.start)?.value == "abc.def")
let none = HTTPURLResponse(url: test.start, statusCode: 200, httpVersion: nil, headerFields: ["Set-Cookie": "other=1; Path=/"])!
check("another cookie is not a pass", WallKey.pass(in: none, from: test.start) == nil)

print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
