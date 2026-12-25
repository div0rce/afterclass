// The shell's rules about where a tap goes and which cookie goes with a request, run without a phone (docs/IOS.md §4):
//   swiftc apps/ios/Afterclass/{Site,MainTab,Jar,Figure,MuralArt,Mural,Fire,Streak,Sketch,Reel}.swift apps/ios/Checks/main.swift -o /tmp/shell-checks && /tmp/shell-checks
// Run it from the root of the repository: it reads the character art, the site's pictures and its boards from there.
import CoreGraphics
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

// The site's drawings come out in Swift as they do on the site (docs/IOS.md §1c): each is painted onto a
// square and the average color of 12 by 12 fields of it compared with what native-drawings.test.tsx found.
let sketches: [String: Sketch] = read("apps/ios/Afterclass/Drawings.json")
let grids: [String: String] = read("apps/ios/Checks/drawings.json")
let sample: [String: UInt32] = ["room": 0xFF7A1A, "far": 0xB75A1B, "$tile": 0x19C2A0, "$shop": 0x3F7FD6, "$ink": 0x0B0D1C, "$tile0": 0x7CF29A, "$tile1": 0x3DDC84, "$tile2": 0x1F9D57, "$tile3": 0x2A3070, "$tile4": 0x7CF29A]
func fields(_ sketch: Sketch) -> [Double] {
    let side = 240
    var bytes = [UInt8](repeating: 0, count: side * side * 4)
    bytes.withUnsafeMutableBytes { memory in
        guard let context = CGContext(data: memory.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
        context.setFillColor(CGColor(srgbRed: 1, green: 122.0 / 255, blue: 26.0 / 255, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: side, height: side))
        context.translateBy(x: 0, y: CGFloat(side))
        context.scaleBy(x: CGFloat(side) / CGFloat(sketch.w), y: -CGFloat(side) / CGFloat(sketch.h))
        let painter = Painter(fill: Fill(colors: sample, lettered: false, crisp: false), context: context)
        for part in sketch.parts { painter.paint(part, pose: part.rest) }
    }
    var sums = [Double](repeating: 0, count: 12 * 12 * 3)
    for y in 0 ..< side {
        for x in 0 ..< side {
            for c in 0 ..< 3 { sums[(y / 20 * 12 + x / 20) * 3 + c] += Double(bytes[(y * side + x) * 4 + c]) / 400 }
        }
    }
    return sums
}
check("the app has every drawing the site made", sketches.count > 70 && Set(sketches.keys) == Set(grids.keys))
for (name, grid) in grids.sorted(by: { $0.key < $1.key }) {
    guard let sketch = sketches[name] else { continue }
    let marks = Array(grid.utf8)
    let theirs = stride(from: 0, to: marks.count, by: 2).map { Double(UInt8(String(decoding: marks[$0 ..< $0 + 2], as: UTF8.self), radix: 16)!) }
    let apart = zip(fields(sketch), theirs).map { abs($0 - $1) }
    let (most, mean) = (apart.max() ?? 255, apart.reduce(0, +) / Double(apart.count))
    check("\(name) looks as it does on the site (\(String(format: "%.1f, %.2f", most, mean)))", apart.count == 432 && most < 16 && mean < 1.5)
}
let bob = sketches["won.1"]!.parts.first { $0.loops }!
check("a bob is half way up after half its time", abs(bob.at(900).move.ty + 3) < 0.01)
check("at the top after all of it, and back down after twice that", abs(bob.at(1800).move.ty + 6) < 0.01 && abs(bob.at(3599).move.ty) < 0.01)
let cap = sketches["cover.button"]!.parts.first { $0.length == 140 }!
check("a held move stays, and goes back when told to", cap.at(.infinity).move.ty == 12 && cap.at(0, asked: false).move.ty == 12 && cap.at(140, asked: false).move.ty == 0 && cap.rest.move.ty == 0)
check("a line is whole at rest and drawn on when played", sketches["cover.hitman"]!.parts.contains { $0.rest.drawn == 1 && $0.at(0).drawn == 0 && $0.at(.infinity).drawn == 1 })
check("the pixel about to be placed is not there yet", sketches["cover.quad"]!.parts.contains { $0.rest.alpha == 0 && $0.at(.infinity).alpha == 1 })
let wide = sketches["cover.quad"]!.laid(on: CGSize(width: 300, height: 200))
check("a cover fills its frame and is cut evenly", wide.a == 1 && wide.tx == 0 && wide.ty == -100)
let band = sketches["daily.band"]!.laid(on: CGSize(width: 260, height: 214))
check("the daily band is held by its right end", band.a == 1 && band.tx == -260)


// Quad's mural comes out as the site paints it, pixel for pixel, raids and all (docs/IOS.md §1d).
struct Boards: Decodable {
    struct Art: Decodable {
        let name: String
        let print: UInt32
    }
    struct Board: Decodable {
        let seed: UInt32
        let ms, raids: Int?
        let print: UInt32
    }
    let width, height: Int
    let arts: [Art]
    let flags, finished, moving: [Board]
}
/// FNV-1a over rows of pixels, lowest byte first, as native-mural.test.ts works it out.
func sum(_ rows: [[UInt32]]) -> UInt32 {
    var h: UInt32 = 0x811C9DC5
    for row in rows {
        for n in row { for shift: UInt32 in [0, 8, 16, 24] { h = (h ^ (n >> shift & 0xFF)) &* 0x01000193 } }
    }
    return h
}
let boards: Boards = read("apps/ios/Checks/mural.json")
check("the mural is as large as the site's", boards.width == Mural.width && boards.height == Mural.height)
check("it has the site's art, in the site's order", boards.arts.map(\.name) == MuralArt.all.map(\.name))
let seeds = boards.flags.map(\.seed)
let unlike = zip(boards.arts, MuralArt.all).filter { art, work in
    let pads = seeds.map { work.make(Mural.seeded($0)) }
    return sum(pads.flatMap { [[UInt32($0.w), UInt32($0.h)], $0.px] }) != art.print
}
check("each of its \(boards.arts.count) drawings is the site's", boards.arts.count > 60 && unlike.isEmpty)
for (art, _) in unlike { print("      \(art.name)") }
check("the flags under them too", boards.flags.allSatisfy { sum([MuralArt.flag(64, 41, Mural.seeded($0.seed))]) == $0.print })
check("a finished board is the site's", boards.finished.allSatisfy { sum([Mural(Mural.seeded($0.seed), settled: true).pixels]) == $0.print })
for board in boards.moving {
    let mural = Mural(Mural.seeded(board.seed)), ms = board.ms ?? 0
    for _ in 0 ..< ms / 100 { mural.step(100) }
    check("board \(board.seed) after \(ms / 1000) s, \(board.raids ?? 0) raids in", mural.raids == board.raids && sum([mural.pixels]) == board.print)
}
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


print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
