// The shell's rules about where a tap goes and which cookie goes with a request, run without a phone (docs/IOS.md §4):
//   swiftc -O apps/ios/Afterclass/Rules/*.swift apps/ios/Checks/*.swift -o /tmp/shell-checks && /tmp/shell-checks
// Run it from the root of the repository: it reads the art, the site's pictures and its boards from there.
import Foundation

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
check("but a page over it goes back to it", MainTab.move(to: "/arcade", from: .arcade, over: true, drawn: drawn) == .tab(.arcade))
check("and to nothing else", MainTab.move(to: "/events", from: .arcade, over: true, drawn: drawn) == .here)
check("a page further in opens where it was tapped", MainTab.move(to: "/room/visit", from: .feed, drawn: drawn) == .here)
check("a look-alike path is no tab", MainTab.move(to: "/roommates", from: .feed, drawn: drawn) == .here)
check("a path drawn in Swift opens in Swift", MainTab.move(to: "/notifications", from: .room, drawn: drawn) == .screen)
// As `Drawn.has` asks it: the player's own room is a tab, anybody else's is a screen over the tab that is up.
let rooms: (String) -> Bool = { Room.visited($0) != nil }
check("a player's room opens in Swift from any tab", MainTab.allCases.allSatisfy { MainTab.move(to: "/room/sam", from: $0, drawn: rooms) == .screen })
check("with a slash at the end too, as one screen", MainTab.move(to: "/room/sam/", from: .feed, drawn: rooms) == .screen && Room.visited(MainTab.trimmed("/room/sam/")) == "sam")
check("the room itself is still its tab", MainTab.move(to: "/room", from: .feed, drawn: rooms) == .tab(.room) && MainTab.move(to: "/room/", from: .room, drawn: rooms) == .here)
let you = Page(path: "/you"), shop = Page(path: "/shop")
func site(_ path: String) -> Page { Page(path: path, web: URL(string: "https://example.test\(path)")) }
check("a Swift screen opens over what is up", [you, site("/events")].showing(shop) == [you, site("/events"), shop])
check("signing in from a screen leads back to it, with no sign-in left behind it", [you, site("/signin")].showing(you) == [you])
check("and so when it leads to another screen", [you, site("/signin/confirm"), site("/start")].showing(shop) == [you, shop])
check("backing out of signing in leads to the screen it was opened from", [you, shop, site("/signin")].backedOut == [you, shop])
check("over a tab's own front that leaves the front", [site("/signin"), site("/signin/confirm")].backedOut == [])
check("with no sign-in on top there is nothing to back out of", [you, site("/events")].backedOut == nil && [Page]().backedOut == nil)
check("a page that only looks like sign-in stays", [site("/signing")].showing(shop) == [site("/signing"), shop])
check("the same screen asked for something else shows that", [you, shop].showing(Page(path: "/you", query: "a=1")) == [Page(path: "/you", query: "a=1")])
check("along the shop's counters the next stands where the last one did", [you, shop].along(to: site("/store")) == [you, site("/store")] && [you, site("/store"), site("/market")].along(to: shop) == [you, shop])
check("and over nothing but a tab's front it still opens", [Page]().along(to: shop) == [shop] && [you].along(to: shop) == [you, shop])
check("from a counter that is a page to one in Swift the page is not left behind", [you, site("/store")].showing(shop) == [you, shop] && [you, site("/store")].showing(you) == [you])
check("signing in and first run bring their own way back", ["/signin", "/signin/confirm", "/start", "/start/"].allSatisfy(Page.passes) && !["/", "/signing", "/feed", "/quad/start"].contains(where: Page.passes))
check("a player's page has their name", Named.end(of: "/u/ada", under: "/u") == "ada")
check("the list of players, or anything deeper, is none", Named.end(of: "/u", under: "/u") == nil && Named.end(of: "/u/", under: "/u") == nil && Named.end(of: "/u/ada/x", under: "/u") == nil && Named.end(of: "/user/ada", under: "/u") == nil)
// The tab bar steps aside for what is on top of a tab, whichever tab is up.
let event = site("/events")
func bare(_ tab: MainTab, _ top: Page?, drawn: Bool = false, asked: Set<String>) -> Bool { MainTab.bare(tab, top: top, drawn: drawn, asked: asked, fills: { $0 == "/shop" || $0 == "/room" }) }
check("a front page that fills the glass has no bar", bare(.room, nil, asked: [Page.mark(nil)]))
check("one that does not has it", !bare(.feed, nil, asked: []))
check("a page over it is asked instead", !bare(.room, event, asked: [Page.mark(nil)]))
check("and gets what it asked for", bare(.feed, event, asked: [Page.mark(event.web)]))
check("a page put away leaves the front page as it was", !bare(.feed, nil, asked: [Page.mark(event.web)]))
check("a Swift screen that fills the glass has none", bare(.feed, shop, asked: []))
check("another one has it, over a page that did not want it", !bare(.room, you, asked: [Page.mark(nil)]))
check("and one that wants it only while it is played", bare(.feed, you, asked: ["/you"]))
check("a front page in Swift answers for itself", bare(.room, nil, drawn: true, asked: []) && !bare(.feed, nil, drawn: true, asked: [Page.mark(nil)]))
check("the front door is no tab", MainTab.standing(at: "/") == nil)

check("the character maker has none, though the page under it does", MainTab.bare(.feed, top: Page(path: "/character"), drawn: false, asked: []))
check("nor does a room, the player's own or anybody's from a link, whatever is under it", MainTab.bare(.room, top: nil, drawn: true, asked: []) && MainTab.allCases.allSatisfy { MainTab.bare($0, top: Page(path: "/room/sam"), drawn: $0 == .room, asked: []) })
check("from the room back to the feed or the arcade the bar is there again", [MainTab.feed, .arcade].allSatisfy { !MainTab.bare($0, top: nil, drawn: false, asked: []) })
check("and over a room it is there for a screen that has it", !MainTab.bare(.room, top: Page(path: "/shop"), drawn: true, asked: []))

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

// A player's character comes out as the site draws it, cell for cell (docs/IOS.md §1b).
struct Pictures: Decodable {
    struct Person: Decodable {
        let look: String
        let icon, big, room: UInt32
        /// Sitting, playing, laughing and cheering.
        let poses: [UInt32]
    }
    let pictures: [Person]
}
/// FNV-1a over a picture's size and cells, as native-character.test.ts works it out.
func sum(_ picture: Picture) -> UInt32 {
    var h: UInt32 = 0x811C9DC5
    func take(_ byte: UInt32) { h = (h ^ byte) &* 0x01000193 }
    take(UInt32(picture.w))
    take(UInt32(picture.h))
    for cell in picture.cells {
        let n = cell ?? 0
        for byte in [cell == nil ? 0 : 1, n >> 16, n >> 8 & 0xFF, n & 0xFF] { take(byte) }
    }
    return h
}
let art: CharacterArt = read("apps/ios/Afterclass/Character.json")
let site: Pictures = read("apps/ios/Checks/characters.json")
let off = site.pictures.filter { person in
    guard let who = Figure(look: person.look, art: art) else { return true }
    return sum(who.picture(.icon)) != person.icon || sum(who.picture(.big)) != person.big || sum(who.picture(.room)) != person.room
        || [Figure.Pose.sit, .play, .laugh, .cheer].map { sum(who.picture(.big, $0)) } != person.poses
}
check("\(site.pictures.count) characters come out as the site draws them", site.pictures.count > 1000 && off.isEmpty)
for person in off.prefix(5) { print("      \(person.look)") }
let someone = site.pictures[0].look
check("a look of another length is not one", Figure(look: someone + "0", art: art) == nil)
check("nor one with a pick there is no art for", Figure(look: "1" + String(repeating: "Z", count: someone.count - 1), art: art) == nil)
check("nor another version's", Figure(look: "2" + someone.dropFirst(), art: art) == nil)
check("the stand-in for an unknown look is a character", Figure(look: art.fallback, art: art) != nil)

streakChecks()
dealChecks()
showingChecks()
drawingChecks()
muralChecks()
arcadeChecks()
reelChecks()
dailyChecks()
howChecks()
sandwichChecks()
daysChecks()
jsonChecks()
crewChecks()
shopChecks()
makerChecks(art)
photoChecks()
startChecks(art)
passingChecks()
rideChecks()
quadChecks()
await quadHistoryChecks()
worldChecks()
await roomChecks()
await keeperChecks()
buzzChecks()
await inTurnChecks()
inPlayChecks()
glanceChecks()

print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
