// The shell's rules about where a tap goes and which cookie goes with a request, run without a phone (docs/IOS.md §4):
//   swiftc apps/ios/Afterclass/{Site,MainTab,Jar,Figure,Fire,Streak,Ride}.swift apps/ios/Checks/main.swift -o /tmp/shell-checks && /tmp/shell-checks
// Run it from the root of the repository: it reads the character art and the site's pictures from there.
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

// A player's character comes out as the site draws it, cell for cell (docs/IOS.md §1b).
struct Pictures: Decodable {
    struct Person: Decodable {
        let look: String
        let icon, big, room: UInt32
    }
    let pictures: [Person]
}
func read<T: Decodable>(_ path: String) -> T {
    do { return try JSONDecoder().decode(T.self, from: Data(contentsOf: URL(fileURLWithPath: path))) } catch {
        print("FAIL  \(path) can't be read: \(error)")
        exit(1)
    }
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
}
check("\(site.pictures.count) characters come out as the site draws them", site.pictures.count > 1000 && off.isEmpty)
for person in off.prefix(5) { print("      \(person.look)") }
let someone = site.pictures[0].look
check("a look of another length is not one", Figure(look: someone + "0", art: art) == nil)
check("nor one with a pick there is no art for", Figure(look: "1" + String(repeating: "Z", count: someone.count - 1), art: art) == nil)
check("nor another version's", Figure(look: "2" + someone.dropFirst(), art: art) == nil)
check("the stand-in for an unknown look is a character", Figure(look: art.fallback, art: art) != nil)

// The streak card comes out as the site works it out: the fire, the ice, the bar and the clock (docs/IOS.md §1a).
struct Card: Decodable {
    struct Case: Decodable {
        let name: String
        let answer: Streak
        let stage: Int
        let ice: [String]
        let iceLine: String
        let fills: [Double]
        let daily: [String]
    }
    let cases: [Case]
}
let card: Card = read("apps/ios/Checks/streak.json")
check("there are streaks to compare", card.cases.count > 10)
for one in card.cases {
    let s = one.answer
    let stops = s.stops
    check(
        "a streak \(one.name) is the site's",
        Fire.stage(s.current) == one.stage
            && s.ice.map(\.rawValue) == one.ice
            && s.iceLine == one.iceLine
            && stops.map(\.daily.id) == one.daily
            && stops.count == one.fills.count
            && zip(stops, one.fills).allSatisfy { abs($0.fill - $1) < 0.0001 }
    )
}
check("every stage of the fire is whole", Fire.stages.count == 7 && Fire.stages.allSatisfy { $0.rows.count == Fire.height && $0.rows.allSatisfy { $0.count == Fire.width } })
check("a streak below zero is cold logs, not a crash", Fire.stage(-1) == 0)
let noon = Date(timeIntervalSince1970: 1_800_000_000)
check("the clock counts whole minutes", Streak.left(until: noon.addingTimeInterval(4 * 3600 + 5 * 60 + 59), now: noon) == Streak.Left(hours: 4, minutes: 5))
check("and stops at nothing", Streak.left(until: noon, now: noon.addingTimeInterval(90)) == Streak.Left(hours: 0, minutes: 0))
check("the clock reads as on the site", Streak.Left(hours: 4, minutes: 5).short == "4h 05m")
check("the end of the day is read as the server sends it", card.cases[0].answer.ends != nil)

// The bus to the room is the site's: its way, its sky, its route and every lamp of its sign (docs/IOS.md §1c).
struct Rides: Decodable {
    struct Moment: Decodable {
        let at: Double
        let campus: String
        let zone: String?
        let sky: Ride.Sky
        let sign: String
    }
    struct Sign: Decodable {
        let sign: String
        let side: Ride.Side
        /// Each lit run's four corners, x then y.
        let runs: [[Double]]
    }
    struct Far: Decodable {
        let side: Ride.Side
        let x, y: Double
    }
    let moments: [Moment]
    let signs: [Sign]
    let far: [Far]
    let pullUp, driveOff, giveUp: Double
}
let bus: Ride.Art = read("apps/ios/Afterclass/Ride.json")
let rides: Rides = read("apps/ios/Checks/ride.json")
func near(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 0.06 }
func same(_ lit: [Ride.Point], _ run: [Double]) -> Bool {
    let flat = lit.flatMap { [$0.x, $0.y] }
    return flat.count == run.count && zip(flat, run).allSatisfy { near($0, $1) }
}
let wrong = rides.moments.filter { one in
    guard let campus = bus.campuses[one.campus] else { return true }
    let now = Date(timeIntervalSince1970: one.at)
    return Ride.sky(at: now, in: campus.clock) != one.sky || campus.sign(at: now, zone: one.zone) != one.sign
}
check("the sky and the route are the site's at \(rides.moments.count) moments of a year", rides.moments.count > 100 && wrong.isEmpty)
for one in rides.signs {
    let lit = bus.lamps(one.sign, one.side)
    check("\(one.sign) on a bus driving \(one.side.rawValue) is lit as on the site", !lit.isEmpty && lit.count == one.runs.count && zip(lit, one.runs).allSatisfy { same($0, $1) })
}
for one in rides.far {
    let far = bus.far(one.side)
    check("a bus driving \(one.side.rawValue) comes out of the end of the road", near(far.x, one.x) && near(far.y, one.y))
}
check("the bus takes as long as on the site", Ride.pullUp == rides.pullUp && Ride.driveOff == rides.driveOff && Ride.giveUp == rides.giveUp)
check("the bus to the room drives right, and back left", Ride.side(from: .feed, to: .room) == .right && Ride.side(from: .arcade, to: .room) == .right && Ride.side(from: .room, to: .feed) == .left)
for sky in [Ride.Sky.day, .dusk, .night] {
    for name in [Ride.street(sky), Ride.bus(sky, .left), Ride.bus(sky, .right)] {
        check("\(name) is in the app", FileManager.default.fileExists(atPath: "apps/ios/Afterclass/Ride/\(name).png"))
    }
}

print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
