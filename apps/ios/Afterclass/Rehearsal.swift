// Only in a debug build: start the app as a given player on a given screen, so the simulator can be
// photographed (scripts/ios/pictures.sh, docs/IOS.md §4). The two come in on the launch line:
//   simctl launch booted <bundle id> -rehearse-session <cookie> -rehearse-open /shop
// The feed can be given its cards from a file on the Mac instead of the server, to photograph every kind of
// card: `-rehearse-cards <reel.json> -rehearse-card <place in it>`, and `-rehearse-play YES` for the card once played.
// The session "none" is a visitor, and `-rehearse-at shelf` scrolls a long page to its part of that name.
// A second screen, some seconds after the first, and everything that moves slowed down, to film a ride:
//   … -rehearse-open /feed -rehearse-then /room -rehearse-after 8 -rehearse-pace 10
// Or from tab to tab, the way a thumb does it on the bar, three seconds on each and longer where the bus still waits (`Ride.Stop`):
//   … -rehearse-open /feed -rehearse-walk arcade,feed,room,feed -rehearse-after 8
// `-rehearse-deal ask` (or live, lost, elsewhere) puts that screen of a shop's deal up over /you,
// and `-rehearse-part mouth` goes on to a place inside a screen that no address leads to. Fat Sandwich has three
// (`SandwichScreen`): teach (the first play), run (half way) and over (a run that was won).
// Or on the world round a room, under a sky of the caller's own choosing:
//   … -rehearse-world '{"hall":"<id>","sky":{"season":"winter","light":"night"},"back":false}'
// Or with something open in the room (`RoomScreen`): pieces, paint, door, hold (a piece picked up), back (across the street)
//   … -rehearse-open /room -rehearse-room pieces
// While a screen is open this way the app writes to Documents/bar.txt twice a second whether its tab bar is up and whether it
// takes a round to be on: "bar", "bare" or "bare in play". The picture walk holds a game's door and a round to those words.
// The arcade's stage with a note of the caller's own choosing on it, in the shape the server answers in, and no note for `null`:
//   … -rehearse-open /arcade -rehearse-note '{"decisionId":"","card":{"kind":"play_quad"}}'
// The arcade writes who stands on its stage and what they say to Documents/stand.txt ("you play_quad on quad"), and each
// picture of the stage is held to those words.
// `-rehearse-glance YES` draws the room's pictures for the widgets, shows them, and says in Documents/glance.txt what the
// app and its widgets share.
// Nothing here is compiled into a release.
#if DEBUG
import SwiftUI
import UIKit
import WebKit

enum Rehearsal {
    static var at: String? { UserDefaults.standard.string(forKey: "rehearse-at") }
    /// The page is at that part of it. Said in a file of the app's own, so no picture is taken before (Dec 27: the shelf's and
    /// the foot's were both of the top).
    static func reached(_ part: String) {
        try? part.write(to: URL.documentsDirectory.appending(path: "at.txt"), atomically: true, encoding: .utf8)
    }

    /// The one card asked for, and the one after it.
    static var cards: [ReelCard]? {
        struct Sent: Decodable { let feed: ReelNews; let mix: ReelPage }
        let given = UserDefaults.standard
        guard let path = given.string(forKey: "rehearse-cards"), let at = given.string(forKey: "rehearse-card").flatMap(Int.init),
              let data = FileManager.default.contents(atPath: path), let sent = try? JSONDecoder().decode(Sent.self, from: data)
        else { return nil }
        let all = sent.feed.cards + sent.mix.cards
        return all.indices.contains(at) ? Array(all[at...].prefix(2)) : nil
    }
    static var plays: Bool { UserDefaults.standard.bool(forKey: "rehearse-play") }
    /// The room as the widgets have it (`GlanceStage`).
    static var glance: Bool { UserDefaults.standard.bool(forKey: "rehearse-glance") }
    static var deal: DealScreen.Mode? { UserDefaults.standard.string(forKey: "rehearse-deal").flatMap { DealScreen.Mode(rawValue: $0) } }
    static var open: String? { UserDefaults.standard.string(forKey: "rehearse-open") }
    private static var then: String? { UserDefaults.standard.string(forKey: "rehearse-then") }
    private static var walk: [MainTab] { (UserDefaults.standard.string(forKey: "rehearse-walk") ?? "").split(separator: ",").compactMap { MainTab(rawValue: String($0)) } }
    private static var after: Double { UserDefaults.standard.double(forKey: "rehearse-after") }
    /// A place inside the screen: a group of the character maker, a part of one or a step of its photo (`photo`, `fit`, `pick`),
    /// on Quad's board `load`, `practice`, `cheer`, `pick`, `mix` or `place`, on the arcade `deal`, the shop's deal in the slot, taken,
    /// on the daily `how.1` to `how.3`, the cards it introduces itself with,
    /// in the shop an aisle or something on its tray (`tray`, `sure`, `wear`, `freeze`), and at `/start` a screen of first run.
    static var part: String? { UserDefaults.standard.string(forKey: "rehearse-part") }
    /// What is open in the room, or the piece in hand (`RoomScreen`).
    static var room: String? { UserDefaults.standard.string(forKey: "rehearse-room") }
    /// Read off the launch line as it was typed: UserDefaults takes words in braces for a property list and hands back
    /// no text. A sky that cannot be read stops the app, so the picture is not quietly of the feed (Dec 26).
    static let world: WorldStage.Shot? = {
        let words = ProcessInfo.processInfo.arguments
        guard let at = words.firstIndex(of: "-rehearse-world") else { return nil }
        guard words.indices.contains(at + 1), let shot = try? JSONDecoder().decode(WorldStage.Shot.self, from: Data(words[at + 1].utf8))
        else { fatalError("-rehearse-world: cannot read the hall and the sky") }
        return shot
    }()
    /// What the server would answer a player who asks what is next, for the arcade's stage. Read off the launch line as it
    /// was typed, like the world's sky, and for the same reason: an answer that cannot be read stops the app, so the picture
    /// is not quietly of another note.
    static let note: Note.Answer? = {
        let words = ProcessInfo.processInfo.arguments
        guard let at = words.firstIndex(of: "-rehearse-note") else { return nil }
        guard words.indices.contains(at + 1), let answer = try? JSONDecoder().decode(Note.Answer.self, from: Data(words[at + 1].utf8))
        else { fatalError("-rehearse-note: cannot read the note") }
        return answer
    }()
    /// Who stands on the arcade's stage, what they say there and what stands off it, in a file of the app's own: "you idle on
    /// quad", "you play_game on bracket", "you territory on quad, places off it", "no stage, band off it". No picture can be
    /// held to a character who is or is not in it, so the app says it (`StageStand`).
    @MainActor
    static func stood(_ stand: StageStand, on cover: String?) {
        let who = stand.figure.map { "\($0.rawValue) \(stand.says?.kind.rawValue ?? "idle") on \(cover ?? "a stage with no game yet")" } ?? "no stage"
        let words = who + (stand.off.map { ", \($0.rawValue) off it" } ?? "")
        try? words.write(to: URL.documentsDirectory.appending(path: "stand.txt"), atomically: true, encoding: .utf8)
    }
    private static var session: String? { UserDefaults.standard.string(forKey: "rehearse-session") }

    @MainActor
    static func play(on router: Router) async {
        if let open { router.open(open) }
        // The picture walk asks the app itself whether its bar is up and whether it takes a round to be on: under a
        // game's door the bar is there, and a round in play has the whole glass (docs/FRONTEND.md §9h). No picture
        // can be held to that, so the app says it.
        if open != nil { Task { @MainActor in await sayBar(router) } }
        guard then != nil || !walk.isEmpty else { return }
        try? await Task.sleep(for: .seconds(after))
        if let then { router.open(then) }
        // What each stop came to goes in a file of the app's own, so the walk fails when a tab lost its bar or never had
        // anything to show, no bus came or stayed, or the app locked.
        var seen: [String] = []
        for tab in walk {
            let from = Date()
            router.select(tab)
            var stop = Ride.Stop(tab, rides: router.motion.trip != nil)
            while stop.look(at: Date().timeIntervalSince(from), gone: router.motion.trip == nil || router.motion.leaving, over: router.motion.trip != nil) {
                try? await Task.sleep(for: .milliseconds(50))
            }
            seen.append(stop.said(bar: barShows))
            if seen.count == walk.count { seen += Set(walk).filter { !router.motion.came($0) }.map { "\($0.rawValue) never had anything to show" } }
            try? seen.joined(separator: "\n").write(to: URL.documentsDirectory.appending(path: "walk.txt"), atomically: true, encoding: .utf8)
        }
    }

    @MainActor private static var waits: [String] = []
    /// What a request waited for, and how long, beside the walk's own file: a tab that comes up late, or never, says why.
    @MainActor
    static func waited(for what: String, _ url: URL, since: Date) {
        guard !walk.isEmpty else { return }
        waits.append(String(format: "%.2f s for %@", Date().timeIntervalSince(since), "\(what) \(url.path)"))
        try? waits.joined(separator: "\n").write(to: URL.documentsDirectory.appending(path: "waits.txt"), atomically: true, encoding: .utf8)
    }

    /// Says twice a second, in a file of the app's own, whether the tab bar is on the glass and whether the shell takes
    /// a round to be on: "bar", "bare" or "bare in play". "bar in play" is the fault the lock is there for.
    @MainActor
    private static func sayBar(_ router: Router) async {
        let file = URL.documentsDirectory.appending(path: "bar.txt")
        while !Task.isCancelled {
            try? ((barShows ? "bar" : "bare") + (router.inPlay ? " in play" : "")).write(to: file, atomically: true, encoding: .utf8)
            try? await Task.sleep(for: .milliseconds(500))
        }
    }

    /// Whether the tab bar is on the glass, asked of the bar itself.
    @MainActor
    private static var barShows: Bool {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        func bars(_ view: UIView) -> [UIView] { view is UITabBar ? [view] : view.subviews.flatMap(bars) }
        guard let window else { return false }
        return bars(window).contains { bar in
            !bar.isHidden && bar.alpha > 0.01 && bar.convert(bar.bounds, to: window).minY < window.bounds.height - 1
        }
    }

    /// Puts the player's session where a sign-in would have.
    @MainActor
    static func signIn() async {
        if session == "none" { return await WKWebsiteDataStore.default().removeData(ofTypes: [WKWebsiteDataTypeCookies], modifiedSince: .distantPast) }
        guard let session, let cookie = HTTPCookie(properties: [.name: "ac_session", .value: session, .domain: ".\(Site.current.root)", .path: "/", .secure: "TRUE"]) else { return }
        await WKWebsiteDataStore.default().httpCookieStore.setCookie(cookie)
    }
}

/// Holds the app back until the session is in place.
struct Rehearsed<App: View>: View {
    @ViewBuilder let app: () -> App
    @State private var ready = false

    var body: some View {
        if ready {
            if let shot = Rehearsal.world { WorldStage(shot: shot) } else if Rehearsal.glance { GlanceStage() } else { app() }
        } else {
            Look.night.ignoresSafeArea().task { await Rehearsal.signIn(); ready = true }
        }
    }
}

/// A hall under a given sky, with an empty room in it; or, with no hall named, the halls to pick from.
struct WorldStage: View {
    struct Shot: Decodable {
        let hall: String?
        let sky: Sky
        /// From across the street, the whole hall in view.
        let back: Bool?
    }

    let shot: Shot
    @State private var halls: [Hall] = []

    private struct Answer: Decodable { let halls: [Hall] }

    var body: some View {
        if let id = shot.hall {
            GeometryReader { space in
                if let look = halls.first(where: { $0.id == id })?.look { stage(look, space.size) }
            }
            .ignoresSafeArea()
            .background(Look.night)
            .task { halls = (try? await API.shared.get("/api/v1/room/halls") as Answer)?.halls ?? [] }
        } else {
            ScrollView {
                HallPicker(own: Hall.none, seenBy: "friends", season: shot.sky.season, busy: false) { _ in }.padding(16)
            }
            .background(Look.night)
        }
    }

    private func stage(_ look: HallLook, _ size: CGSize) -> some View {
        let depth = 80, under = 3
        var scale = size.width / 216
        var corner = CGPoint(x: 84 * scale, y: size.height * 0.4)
        if shot.back == true {
            let box = World.bounds(look, depth: depth, under: under)
            scale = min(size.width / (box.x1 - box.x0 + 40), size.height * 0.6 / (box.y1 - box.y0))
            corner = CGPoint(x: size.width / 2 - (box.x0 + box.x1) / 2 * scale, y: size.height * 0.55 - (box.y0 + box.y1) / 2 * scale)
        }
        return ZStack {
            Backdrop(look: look, depth: depth, under: under, sky: shot.sky, corner: corner, scale: scale)
            room(depth, corner, scale)
            Falling(sky: shot.sky)
        }
    }

    /// A floor and two walls, so it shows whether the hall and the room meet.
    private func room(_ depth: Int, _ corner: CGPoint, _ scale: CGFloat) -> some View {
        func side(_ points: [(Double, Double, Double)], _ color: UInt32) -> some View {
            Path { path in
                path.addLines(points.map { x, y, z in CGPoint(x: corner.x + (x - y) * scale, y: corner.y + ((x + y) / 2 - z) * scale) })
                path.closeSubpath()
            }
            .fill(Color(hex: color))
        }
        let long = Double(World.long), deep = Double(depth), high = Double(HallLook.storey)
        return ZStack {
            side([(0, 0, 0), (long, 0, 0), (long, 0, high), (0, 0, high)], 0xD9CDB8)
            side([(0, 0, 0), (0, deep, 0), (0, deep, high), (0, 0, high)], 0xBFB19B)
            side([(0, 0, 0), (long, 0, 0), (long, deep, 0), (0, deep, 0)], 0x9A6B43)
        }
    }
}
#endif
