// Quad's rules in Swift give the site's own answers (docs/IOS.md §1e). The questions and answers are written by
// apps/web/src/platform/native-quad.test.ts; the order of the live line is asked here.
import Foundation

private struct Answers: Decodable {
    struct Countdown: Decodable { let ms: Double; let text: String }
    struct Name: Decodable { let value: Int; let name: String; let rgb: UInt32 }
    struct Hsv: Decodable { let h: Double; let s: Double; let v: Double }
    struct Mixed: Decodable {
        let rgb: UInt32, was: Hsv, mix: Hsv, back: UInt32
        let hue: Double, turned: Hsv, turnedRgb: UInt32
        let x: Double, y: Double, shaded: Hsv, shadedRgb: UInt32
        let at: Double, length: Double, along: Double
    }
    struct Landing: Decodable {
        struct Frame: Decodable {
            struct Drop: Decodable { let grow: Double; let lift: Double }
            struct Ring: Decodable { let out: Double; let thick: Double }
            struct Chip: Decodable { let x: Double; let y: Double; let size: Double; let tone: String }
            let drop: Drop?, flash: Bool, ring: Ring?, chips: [Chip]
        }
        let ms: Double, dropped: Bool, frame: Frame?
    }
    struct Glide: Decodable { let t: Double, eased: Double }
    struct Fit: Decodable { let w: Double, h: Double, cols: Int, rows: Int, pads: Quad.Pads, cell: Double, crisp: Double, closest: Double, left: Double, top: Double }
    struct Spot: Decodable { let w: Double, h: Double, pads: Quad.Pads, middle: Double, top: Double, height: Double, spot: Quad.Spot? }
    struct Asked: Decodable {
        struct Told: Decodable {
            struct Line: Decodable { let name: String; let text: String }
            let title: String, text: String, lines: [Line]
        }
        struct Moment: Decodable {
            struct Banner: Decodable { let id: String, kind: String, running: Bool, title: String, detail: String, countdown: String, zone: Quad.Block? }
            struct Turn: Decodable { let can: Bool, free: Bool, waitMs: Double }
            struct Spot: Decodable { let cell: Quad.Cell?, turn: Turn, burst: Turn, shield: String?, reach: [Quad.Block?] }
            let now: Double, banner: Banner?, refresh: Double?, pips: [Double]?, refill: Double?, battery: String?, cells: [Spot]
        }
        let game: Quad.Game, told: [Told], at: [Moment]
    }
    struct Step: Decodable { let load: String, signedOut: Bool, submitting: Bool, cooldownMs: Double, hasCell: Bool, hasColor: Bool, blocked: Bool, step: String }
    struct Said: Decodable { let cells: Int, game: Quad.Extra?, text: String }
    struct Status: Decodable { let status: Int, text: String, cooling: String, report: String }
    struct Wire: Decodable { let kind: String, text: String }
    struct Board: Decodable { let url: String, host: String? }
    struct Jump: Decodable { let search: String, block: Quad.Block? }
    struct Practice: Decodable {
        struct Lesson: Decodable { let id: String, at: Double }
        struct Press: Decodable { let lesson: Lesson?, now: Double, cell: Quad.Cell, color: Int, burst: Bool, cells: Int?, free: Bool?, earned: Bool?, wait: Double? }
        let presses: [Press], board: [Int]
    }
    struct Cheered: Decodable {
        struct Cheer: Decodable { let id: String, name: String, tickets: Double }
        let items: [Cheers.Notice], mark: Double?, now: Double, due: [Cheer], newest: Double?
    }
    struct Live: Decodable { let live: Quad.Live, now: String, zone: String, text: String? }

    let countdown: [Countdown], names: [Name], mixes: [Mixed], landings: [Landing], glides: [Glide], fits: [Fit], spots: [Spot], games: [Asked], steps: [Step], said: [Said], statuses: [Status], wire: [Wire], boards: [Board], jumps: [Jump], practices: [Practice], lives: [Live], cheers: [Cheered]
    let placed: Quad.Placed, used: Quad.Used, meta: Quad.Meta, history: Quad.Story
}

/// The two sides do their sums in different libraries, so the last digits may differ.
private func near(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 1e-6 }
private func near(_ a: Double?, _ b: Double?) -> Bool { a == nil && b == nil || a.flatMap { a in b.map { near(a, $0) } } ?? false }

/// One line for a whole list: which question got another answer, if any did.
private func all<Item>(_ what: String, _ items: [Item], _ same: (Item) -> Bool) {
    let wrong = items.firstIndex { !same($0) }
    check(what + (wrong.map { ": not number \($0), \(String(describing: items[$0]).prefix(300))" } ?? " (\(items.count))"), wrong == nil && !items.isEmpty)
}

@MainActor
func quadHistoryChecks() async {
    var requests = 0
    let newest = try? await Quad.Story.recent { cursor in
        let from = Int(cursor ?? "0") ?? 0
        requests += 1
        let end = min(1023, from + 200)
        let entries = (from ..< end).map { Quad.Story.Entry(color: 1, seq: $0 + 1, owner: nil, placedAt: "") }
        return Quad.Story(data: entries, page: .init(nextCursor: end == 1023 ? nil : String(end)))
    }
    check("a busy pixel includes the last page and keeps its newest thousand painters first", requests == 6 && newest?.map(\.seq) == Array((24 ... 1023).reversed()))
}

func quadChecks() {
    let site: Answers = read("apps/ios/Checks/quad.json")
    let same = { (mix: Quad.Mix, hsv: Answers.Hsv) in near(mix.h, hsv.h) && near(mix.s, hsv.s) && near(mix.v, hsv.v) }
    let mix = { (hsv: Answers.Hsv) in Quad.Mix(h: hsv.h, s: hsv.s, v: hsv.v) }

    all("Quad counts down as the site does", site.countdown) { Quad.countdown($0.ms) == $0.text }
    all("a color has the site's name and shade", site.names) { Quad.name($0.value, palette: "default") == $0.name && Quad.rgb($0.value, palette: "default") == $0.rgb }
    all("the mixer mixes the same colors", site.mixes) { q in
        let got = Quad.Mix(q.rgb, was: mix(q.was)), turned = mix(q.mix).turned(to: q.hue), shaded = mix(q.mix).shaded(x: q.x, y: q.y)
        return same(got, q.mix) && got.rgb == q.back && same(turned, q.turned) && turned.rgb == q.turnedRgb && same(shaded, q.shaded) && shaded.rgb == q.shadedRgb && near(Quad.Mix.along(q.at, q.length), q.along)
    }
    all("a pixel lands the same way, frame by frame", site.landings) { q in
        guard let got = Quad.Landing(at: q.ms, dropped: q.dropped) else { return q.frame == nil }
        guard let frame = q.frame, near(got.grow, frame.drop?.grow), near(got.lift, frame.drop?.lift ?? 0), got.flash == frame.flash, near(got.ring?.out, frame.ring?.out), near(got.ring?.thick, frame.ring?.thick), got.chips.count == frame.chips.count else { return false }
        return zip(got.chips, frame.chips).allSatisfy { near($0.x, $1.x) && near($0.y, $1.y) && near($0.size, $1.size) && $0.tone.rawValue == $1.tone }
    }
    all("and the board glides on the site's curve", site.glides) { abs(Quad.eased($0.t) - $0.eased) < 1e-5 }
    all("the board fits a phone the same way", site.fits) { q in
        let cell = Quad.fit(width: q.w - 24, height: q.h - 24, cols: q.cols, rows: q.rows, pads: q.pads), crisp = Quad.crisp(cell, scale: 3)
        return near(cell, q.cell) && near(crisp, q.crisp) && near(Quad.closest(crisp), q.closest) && near(Quad.rest(q.w, Double(q.cols) * crisp, trail: q.pads.right), q.left) && near(Quad.rest(q.h, Double(q.rows) * crisp, lead: q.pads.top, trail: q.pads.bottom), q.top)
    }
    all("a pixel's tag stands in the same place", site.spots) { q in
        Quad.spot(middle: q.middle, top: q.top, height: q.height, stageWidth: q.w, stageHeight: q.h, pads: q.pads) == q.spot
    }
    all("the rules are told in the same words", site.games) { q in
        Quad.told(q.game) == q.told.map { Quad.Told(title: $0.title, text: $0.text, lines: $0.lines.map { .init(name: $0.name, text: $0.text) }) }
    }
    all("the banner says the same", site.games) { q in
        q.at.allSatisfy { at in
            let got = Quad.banner(q.game.events, now: at.now)
            return got?.id == at.banner?.id && got?.kind.rawValue == at.banner?.kind && got?.running == at.banner?.running && got?.title == at.banner?.title && got?.detail == at.banner?.detail && got?.countdown == at.banner?.countdown && got?.zone == at.banner?.zone
        }
    }
    all("the battery shows the same", site.games) { q in
        q.at.allSatisfy { at in
            guard let me = q.game.me else { return at.pips == nil && Quad.refresh(q.game, now: at.now) == at.refresh }
            let pips = Quad.pips(me, now: at.now), want = at.pips ?? []
            return pips.count == want.count && zip(pips, want).allSatisfy { near($0, $1) } && near(Quad.refill(me, now: at.now), at.refill) && Quad.battery(me, now: at.now) == at.battery && Quad.refresh(q.game, now: at.now) == at.refresh
        }
    }
    all("whose turn it is, what is shielded and what a power-up covers", site.games) { q in
        q.at.allSatisfy { at in
            at.cells.allSatisfy { spot in
                let turn = { (burst: Bool, want: Answers.Asked.Moment.Turn) in Quad.turn(q.game, at: spot.cell, now: at.now, burst: burst) == Quad.Turn(can: want.can, free: want.free, wait: want.waitMs) }
                return turn(false, spot.turn) && turn(true, spot.burst) && Quad.shield(q.game.shields, at: spot.cell, now: at.now)?.id == spot.shield && Quad.Power.allCases.map { Quad.reach(q.game, $0, at: spot.cell, width: 40, height: 30) } == spot.reach
            }
        }
    }
    all("the one key walks the same steps", site.steps) { q in
        Quad.step(loaded: q.load == "loading" ? nil : q.load == "ready", signedOut: q.signedOut, placing: q.submitting, wait: q.cooldownMs, hasCell: q.hasCell, hasColor: q.hasColor, blocked: q.blocked).rawValue == q.step
    }
    all("a placement is told in the same words", site.said) { Quad.said(cells: $0.cells, $0.game) == $0.text }
    all("and so is a refusal", site.statuses) { Quad.refused($0.status, cooling: false) == $0.text && Quad.refused($0.status, cooling: true) == $0.cooling && Quad.reported($0.status) == $0.report }
    all("every message from the server is what it is on the site", site.wire) { q in
        let kind = switch Quad.Message(q.text) {
        case .subscribed: "subscribed"
        case .cell(let delta): delta.at == Quad.Cell(x: 3, y: 4) && (delta.color != nil) == q.text.contains("\"color\"") ? "cell" : "wrong"
        case .reread: "reread"
        case .replaced: "replaced"
        case .event: "event"
        case .cancelled: "cancelled"
        case .shield: "shield"
        case .rules: "rules"
        case nil: "none"
        }
        return kind == q.kind
    }

    let ours = Site(root: "afterclass.lol", gates: [])
    all("an address opens the board the site would open", site.boards) { q in URL(string: q.url).map(ours.board) == .some(q.host) }
    check("no other site has a board, nor one without https", ["https://example.com/canvas", "https://notafterclass.lol/canvas", "http://quad.afterclass.lol/canvas"].allSatisfy { ours.board(URL(string: $0)!) == nil })
    let (board, other) = (Page(path: "/canvas", host: "quad.afterclass.lol"), Page(path: "/canvas", host: "elsewhere.afterclass.lol"))
    let signin = Page(path: "/signin", web: URL(string: "https://afterclass.lol/signin")!)
    check("a board already up is gone back to, and another campus's is another", [board, signin].showing(board) == [board] && [board].showing(other) == [board, other])
    check("a board takes the tab bar's place", MainTab.bare(.arcade, top: board, drawn: false, asked: []))
    all("a link points at the same part of the board", site.jumps) { Quad.jump(String($0.search.dropFirst()), width: 40, height: 30) == $0.block }
    all("the plate says the same about who is here", site.lives) { q in
        guard let now = Quad.date(q.now), let zone = TimeZone(identifier: q.zone) else { return false }
        return q.live.short(now: now, zone: zone) == q.text
    }

    all("the same unlocks are cheered, once each", site.cheers) { q in
        let due = Cheers.due(q.items, mark: q.mark, now: q.now)
        return due.map(\.id) == q.due.map(\.id) && due.map(\.name) == q.due.map(\.name) && due.map { Double($0.tickets) } == q.due.map(\.tickets) && Cheers.newest(q.items) == q.newest
    }
    let (start, sat, end) = (Cheers.Pose(at: 0), Cheers.Pose(at: 0.5), Cheers.Pose(at: 1))
    check("the medal comes up from below, sits still and is gone", start.drop > 0.4 && start.size < 0.5 && start.words == 0 && sat == .still && end.shows == 0)

    all("the practice round is played by the same rules", site.practices) { q in
        var round = Quad.Practice()
        return q.presses.allSatisfy { press in
            if let lesson = press.lesson { round.prepare(lesson.id, now: lesson.at) }
            let open = round.turn(at: press.cell, now: press.now, burst: press.burst).can
            let got = round.place(at: press.cell, color: press.color, burst: press.burst, now: press.now)
            if let cells = press.cells { return open && got == .placed(cells: cells, free: press.free == true, earned: press.earned == true) }
            return !open && press.wait.map { got == .refused(wait: $0) } == true
        } && round.board.cells == q.board
    }
    check("each lesson is over when its own thing is done", Quad.Practice.done("place", .placed(cells: 1, free: false, earned: false), burst: false) && !Quad.Practice.done("powerup", .placed(cells: 1, free: false, earned: false), burst: false) && Quad.Practice.done("powerup", .placed(cells: 9, free: false, earned: false), burst: true) && !Quad.Practice.done("event", .placed(cells: 1, free: false, earned: false), burst: false) && Quad.Practice.done("event", .placed(cells: 1, free: true, earned: false), burst: false) && !Quad.Practice.done("place", .refused(wait: 9), burst: false))
    check("and there is one for each of the four", QuadArt.practice.map(\.id) == ["place", "battery", "powerup", "event"])

    // What only the app has: the sounds as waves, the key's words, a color over another.
    let wave = Quad.wave([[100, 0, 0.1], [200, 0.1, 0.1]], after: 0.13, rate: 1000)
    check("a sound waits for its pixel, then fades", wave.count == 330 && wave.prefix(130).allSatisfy { $0 == 0 } && abs(wave[130] - 0.05) < 1e-6 && wave.allSatisfy { abs($0) <= 0.0501 } && abs(wave[229]) < 0.001 && abs(wave[230]) > 0.04)
    let shut = Quad.Shield(id: "s", x: 0, y: 0, w: 2, h: 2, endsAt: 65000)
    check("the key says what it does", Quad.says(.ready) == "Place pixel" && Quad.says(.ready, free: true) == "Place free pixel" && Quad.says(.ready, power: .burst) == "Burst here" && Quad.says(.cell, power: .shield) == "Pick a spot" && Quad.says(.cooldown, wait: 61000) == "Next in 1:01" && Quad.says(.blocked, shield: shut, now: 5000) == "Shielded 1:00" && Quad.says(.blocked, power: .secondWind) == "Battery full")
    check("one color over another", Quad.blend(0xFFFFFF, 0.5, over: 0x000000) == 0x808080 && Quad.blend(0xCC0033, 1, over: 0x141838) == 0xCC0033 && Quad.blend(0xCC0033, 0, over: 0x141838) == 0x141838)

    check("a placement's answer is read whole", site.placed.hits.map(\.seq) == [12, 13] && site.placed.game?.me?.charges == 2 && site.placed.game?.earned == [.burst])
    check("and a power-up's", site.used.shield?.block == Quad.Block(x: 8, y: 8, w: 16, h: 16) && site.used.me?.charges == 3)
    check("the board says its size and the campus's color", site.meta.width == 40 && Quad.rgb(hex: site.meta.accent ?? "") == 0xCC0033)
    check("a pixel says who painted it", site.history.data.map { Quad.painter($0.owner?.handle, me: "nightowl") } == ["You", "Someone"] && Quad.painter("@other", me: nil) == "@other")

    // An app that was not updated meets a server that knows more: the new thing is left out, the board stays.
    let later = """
    {"free":false,"earned":["burst","time_machine",7],"lost":[]}
    """
    check("a power-up this version doesn't know is left out", (try? JSONDecoder().decode(Quad.Extra.self, from: Data(later.utf8)))?.earned == [.burst])

    checkLedger()
}

/// Every change has a number. However they arrive, the board ends up as the server has it.
private func checkLedger() {
    func snapshot(_ seq: Int, _ cells: [(Int, Int, Int)]) -> Quad.Snapshot {
        let painted = cells.map { "{\"x\":\($0.0),\"y\":\($0.1),\"color\":\($0.2)}" }.joined(separator: ",")
        return try! JSONDecoder().decode(Quad.Snapshot.self, from: Data("{\"width\":4,\"height\":3,\"seq\":\(seq),\"cells\":[\(painted)]}".utf8))
    }
    func delta(_ seq: Int, _ x: Int, _ y: Int, _ color: Int?) -> Quad.Delta { Quad.Delta(at: Quad.Cell(x: x, y: y), color: color, seq: seq) }

    var board = Quad.Ledger(width: 4, height: 3)
    check("what arrives before the board waits for it", board.take(delta(7, 1, 1, 9)) == .kept && board.take(delta(6, 1, 1, 8)) == .kept && board.color(at: Quad.Cell(x: 1, y: 1)) == nil)
    check("and goes on in the server's order, not in the order it came", board.load(snapshot(5, [(0, 0, 3)])) && board.seq == 7 && board.color(at: Quad.Cell(x: 1, y: 1)) == 9 && board.color(at: Quad.Cell(x: 0, y: 0)) == 3)
    check("the same change twice paints once", board.take(delta(7, 2, 2, 1)) == .known && board.color(at: Quad.Cell(x: 2, y: 2)) == nil)
    check("the next one is painted", board.take(delta(8, 2, 2, 1)) == .painted && board.color(at: Quad.Cell(x: 2, y: 2)) == 1)
    check("one taken back leaves the cell empty", board.take(delta(9, 2, 2, nil)) == .painted && board.color(at: Quad.Cell(x: 2, y: 2)) == nil)
    check("one that went missing has the board read again", board.take(delta(11, 0, 1, 4)) == .behind && !board.fresh && board.color(at: Quad.Cell(x: 0, y: 1)) == nil)
    check("a read that is too old asks for another", !board.load(snapshot(9, [])) && !board.fresh)
    check("and the next one brings both", board.load(snapshot(10, [(3, 0, 6)])) && board.seq == 11 && board.color(at: Quad.Cell(x: 0, y: 1)) == 4 && board.color(at: Quad.Cell(x: 3, y: 0)) == 6)
    check("a cell off the board is never painted", board.take(delta(12, 9, 9, 4)) == .behind && board.color(at: Quad.Cell(x: 9, y: 9)) == nil && board.load(snapshot(12, [(9, 9, 4)])))

    // Two hundred boards by chance: shuffled, doubled and dropped messages, with a read whenever one is missing.
    var seed: UInt64 = 1225
    func roll(_ n: Int) -> Int {
        seed = seed &* 6364136223846793005 &+ 1442695040888963407
        return Int(seed >> 33) % n
    }
    var right = 0
    for _ in 0 ..< 200 {
        var truth: [Int: Int] = [:]
        let changes = (1 ... 60).map { seq in delta(seq, roll(4), roll(3), roll(5) == 0 ? nil : roll(30)) }
        var line = changes.filter { _ in roll(12) > 0 } + changes.filter { _ in roll(10) == 0 }
        for i in line.indices { line.swapAt(i, min(line.count - 1, i + roll(4))) }
        func server(_ upTo: Int) -> Quad.Snapshot {
            truth = [:]
            for change in changes where change.seq <= upTo { truth[change.at.y * 4 + change.at.x] = change.color }
            return snapshot(upTo, truth.map { ($0.key % 4, $0.key / 4, $0.value) })
        }
        var live = Quad.Ledger(width: 4, height: 3)
        _ = live.load(server(0))
        for (i, change) in line.enumerated() where live.take(change) == .behind {
            // The server is at least as far as the newest thing it has sent.
            _ = live.load(server(line[...i].map(\.seq).max() ?? 0))
        }
        live.stale()
        _ = live.load(server(60))
        if live.seq == 60, live.fresh, (0 ..< 12).allSatisfy({ live.color(at: Quad.Cell(x: $0 % 4, y: $0 / 4)) == truth[$0] }) { right += 1 }
    }
    check("two hundred boards end up as the server has them (\(right))", right == 200)
    check("a lost connection is tried again later and later, half a minute at most", Quad.patience(after: 0, chance: 1) == 1 && Quad.patience(after: 3, chance: 0.5) == 4 && Quad.patience(after: 40, chance: 1) == 30)
}
