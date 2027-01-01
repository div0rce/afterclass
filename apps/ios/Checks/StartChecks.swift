// First run's rules and its lounge, held to the site's own answers (docs/IOS.md §1l). start.json is written by
// apps/web/src/platform/native-start.test.tsx.
import Foundation

private struct Answers: Decodable {
    struct Named: Decodable { let name, look: String }
    struct Shape: Decodable { let name: String; let `is`: Bool }
    struct Mail: Decodable { let text: String; let fits: Bool }
    struct Code: Decodable { let text: String; let digits: String? }
    struct Said: Decodable { let status: Int; let says: String }
    struct Half: Decodable { let onboarded: Bool; let handle: String; let `is`: Bool }
    struct Steps: Decodable { let onboarded, named, phone: Bool; let steps: [String] }
    struct Place: Decodable { let phone: Bool; let at: String?; let named, phoneVerified, answered: Bool; let step: String }
    struct Showing: Decodable { let daily: Bool; let beat: Int; let show: String; let into, round, placed: Int; let pieces: [String] }
    struct You: Decodable { let beat: Int; let sat, happy, party: LoungeBook.Act }
    struct Board: Decodable { let picture, placed: Int; let print: UInt32 }
    struct Moment: Decodable { let beat: Int; let print: UInt32 }

    let names: [Named]
    let placeholders: [Shape]
    let emails: [Mail]
    let codes: [Code]
    let requests, entries: [Said]
    let unfinished: [Half]
    let steps: [Steps]
    let places: [Place]
    let shows: [Showing]
    let you: [You]
    let boards: [Board]
    let snow, confetti: [Moment]
}

private struct Starters: Decodable { let starters: [String] }

private extension Picture {
    /// This picture with another laid on it.
    func with(_ other: Picture, x: Int, y: Int) -> Picture {
        var all = cells
        for (i, cell) in other.cells.enumerated() {
            let (across, down) = (x + i % other.w, y + i / other.w)
            if let cell, (0 ..< w).contains(across), (0 ..< h).contains(down) { all[down * w + across] = cell }
        }
        return Picture(w: w, h: h, cells: all)
    }
}

func startChecks(_ art: CharacterArt) {
    let site: Answers = read("apps/ios/Checks/start.json")
    let lounge = LoungeRules(book: read("apps/ios/Afterclass/Lounge.json"))
    let people: Starters = read("apps/ios/Afterclass/Maker.json")

    check("a name has the face the site gives it", site.names.count > 10 && site.names.allSatisfy { art.called($0.name, from: people.starters) == $0.look })
    let typed = "mousetrap"
    let faces = (1 ... typed.count).map { art.called(String(typed.prefix($0)), from: people.starters) }
    check("and every letter typed is somebody else", zip(faces, faces.dropFirst()).allSatisfy { $0 != $1 })
    check("the name an account is made with is not one anybody picked", site.placeholders.allSatisfy { Setup.placeholder($0.name) == $0.is })
    check("an address is judged as the site judges it", site.emails.allSatisfy { Setup.fits(email: $0.text) == $0.fits })
    check("a code is read however it is typed", site.codes.allSatisfy { Setup.code($0.text) == $0.digits })
    check("a refused address is told the same", site.requests.allSatisfy { Setup.requested($0.status) == $0.says })
    check("and so is a refused code", site.entries.allSatisfy { Setup.entered($0.status) == $0.says })
    check("the same accounts have first run ahead of them", site.unfinished.allSatisfy { Setup.unfinished(onboarded: $0.onboarded, handle: $0.handle) == $0.is })
    check("they are asked the same steps", site.steps.count == 8 && site.steps.allSatisfy {
        Setup.steps(onboarded: $0.onboarded, named: $0.named, phone: $0.phone).map(\.rawValue) == $0.steps
    })
    check("and come back to the same one", site.places.count > 100 && site.places.allSatisfy {
        let steps = Setup.steps(onboarded: false, named: $0.named, phone: $0.phone)
        return Setup.step(steps, at: $0.at, named: $0.named, phoneVerified: $0.phoneVerified, answered: $0.answered).rawValue == $0.step
    })
    check("a name is three letters or more, and plain ones", Setup.fits(name: "x-ray_9") && !Setup.fits(name: "ab") && !Setup.fits(name: "a b c") && !Setup.fits(name: "ünï") && !Setup.fits(name: String(repeating: "a", count: 25)))

    let now = Date()
    check("a code is waited for as long as it can work", Setup.pending(since: now.addingTimeInterval(-60), now: now) && !Setup.pending(since: now.addingTimeInterval(-Setup.codeLasts), now: now) && !Setup.pending(since: nil, now: now))

    check("a page on its way to first run or sign-in is led to the Swift ones, and a link from a mail is not", Setup.leads(to: Setup.path) && Setup.leads(to: "/signin") && !Setup.leads(to: "/signin/confirm") && !Setup.leads(to: "/feed") && !Setup.leads(to: "/"))

    // What the app opens on.
    func door(_ who: Setup.Who, finished: Bool = false, walled: Bool = false, unreached: Bool = false) -> Setup.Door {
        Setup.door(who, finished: finished, walled: walled, unreached: unreached)
    }
    check("the first open is first run", door(.nobody) == .start)
    check("so is an account that quit halfway", door(.player(finished: false)) == .start && door(.player(finished: false), finished: true) == .start)
    check("a player goes to the tabs", door(.player(finished: true)) == .app)
    check("one who has been here before does not wait to hear who they are", door(.unknown, finished: true) == .app && door(.unknown, finished: true, unreached: true) == .app)
    check("a phone that was signed out opens first run at the way in", door(.nobody, finished: true) == .start)
    check("nobody is guessed at", door(.unknown) == .wait && door(.unknown, unreached: true) == .lost)
    check("a sign-in wall can be passed first", door(.nobody, walled: true) == .app && door(.unknown, walled: true, unreached: true) == .app)
    check("an address asked for meanwhile is opened after", Setup.after("/daily") == "/daily" && Setup.after("https://quad.school.edu/") == "https://quad.school.edu/")
    check("sign-in and first run hand on what they were to lead to", Setup.after("/signin?next=/u/a%20b") == "/u/a b" && Setup.after("/signin?next=https%3A%2F%2Fquad.school.edu%2Fcanvas") == "https://quad.school.edu/canvas")
    check("and by themselves lead nowhere, like the front door", Setup.after("/start") == nil && Setup.after("/signin") == nil && Setup.after("/") == nil)

    // Room for a keyboard that is not up yet.
    check("a keyboard is made room for as the last one stood", KeyRoom.expected(301, glass: 874, foot: 34) == 301 && KeyRoom.expected(260, glass: 667, foot: 0) == 260)
    check("or as iOS's own does, when there was none, or none that can be here", KeyRoom.expected(nil, glass: 874, foot: 34) == 336 && KeyRoom.expected(nil, glass: 956, foot: 34) == 346 && KeyRoom.expected(55, glass: 667, foot: 0) == 260 && KeyRoom.expected(700, glass: 874, foot: 34) == 336)
    check("digits have a lower one", KeyRoom.expected(nil, digits: true, glass: 874, foot: 34) == 303 && KeyRoom.expected(291, digits: true, glass: 874, foot: 34) == 291)
    for kind in ["keys.room", "keys.room.digits"] { UserDefaults.standard.removeObject(forKey: kind) }
    KeyRoom.missing = true
    KeyRoom.came(301, digits: true)
    check("what one took is kept for its own kind, and says that there is one", KeyRoom.last(digits: true) == 301 && KeyRoom.last(digits: false) == nil && KeyRoom.met && !KeyRoom.missing)
    KeyRoom.went()
    // As an iPhone 17 brings it: 302 first, and 328 once the row of suggestions is there. The first guess is 336.
    var stands = KeyRoom.expected(nil, glass: 874, foot: 34)
    for room in [302.0, 328] { stands = KeyRoom.clear(of: room, made: stands) }
    check("the panel stands still while the first keyboard grows", stands == 336 && KeyRoom.clear(of: 302, made: 328) == 328)
    check("and follows one that is another keyboard, up or down", KeyRoom.clear(of: 346, made: 328) == 346 && KeyRoom.clear(of: 216, made: 336) == 216 && KeyRoom.clear(of: 328, made: 0) == 328)
    let opened = Date()
    KeyRoom.came(302, digits: false, at: opened)
    KeyRoom.came(328, digits: false, at: opened + 1)
    KeyRoom.went(at: opened + 9)
    KeyRoom.came(302, digits: false, at: opened + 20)
    check("its height before that row is not what the next one is guessed by", KeyRoom.last(digits: false) == 328)
    KeyRoom.went(at: opened + 21)
    check("nor is one that was gone again at once", KeyRoom.last(digits: false) == 328)
    KeyRoom.came(302, digits: false, at: opened + 30)
    KeyRoom.went(at: opened + 40)
    check("but one that stood without it is", KeyRoom.last(digits: false) == 302)
    for kind in ["keys.room", "keys.room.digits"] { UserDefaults.standard.removeObject(forKey: kind) }
    check("the bar that stands in for one is not one", !KeyRoom.whole(0) && !KeyRoom.whole(69) && KeyRoom.whole(216))

    // The lounge.
    let book = lounge.book
    check("the screen flips through the same shows on the same beats", site.shows.count == 280 && site.shows.allSatisfy { one in
        let shows = book.shows.map(\.key).filter { one.daily || $0 != "daily" }
        let now = LoungeRules.showing(one.beat, of: shows.count)
        return shows[now.show] == one.show && now.into == one.into && now.round == one.round
            && lounge.placed(now.round % book.boards.count, into: now.into) == one.placed && lounge.pieces(into: now.into) == one.pieces
    })
    check("a turn of the dial is a beat of snow, and the first look is not", !LoungeRules.snowing(LoungeRules.still, into: 0) && LoungeRules.snowing(LoungeRules.still + LoungeRules.showBeats, into: 0) && !LoungeRules.snowing(20, into: 1))
    check("the player sits as the site has them sit", site.you.count == 24 && site.you.allSatisfy {
        lounge.you($0.beat, happy: false, party: false) == $0.sat && lounge.you($0.beat, happy: true, party: false) == $0.happy && lounge.you($0.beat, happy: true, party: true) == $0.party
    })
    let off = site.boards.filter { sum(lounge.board($0.picture, placed: $0.placed)) != $0.print }
    check("\(site.boards.count) boards come out as the site draws them", site.boards.count == 12 && off.isEmpty)
    check("and so does the snow", site.snow.count == 3 && site.snow.allSatisfy { sum(LoungeRules.snow($0.beat)) == $0.print })
    check("and so does the paper", site.confetti.allSatisfy { one in
        let bare = Picture(w: 200, h: 284, cells: Array(repeating: nil, count: 200 * 284))
        let full = LoungeRules.confetti(one.beat).reduce(bare) { $0.with(Picture(w: $1.w, h: $1.h, cells: Array(repeating: $1.color, count: $1.w * $1.h)), x: $1.x + 100, y: $1.y + 130) }
        return sum(full) == one.print
    })
    let needed = ["room", "lights.even", "lights.odd", "arrow", "nobody", "sign.even", "sign.odd", "daily", "score", "dorm"] + book.pieces.map(\.key)
    check("every drawing is there and whole", needed.allSatisfy { name in
        guard let picture = book.drawing(name)?.picture else { return false }
        return picture.w > 0 && picture.cells.count == picture.w * picture.h && picture.cells.contains { $0 != nil }
    })
    check("the room is as wide as any iPhone", (book.drawing("room")?.picture.w ?? 0) * 3 >= 440 && Double(book.drawing("room")?.picture.w ?? 0) * 2 >= 393)
    check("three friends on every beat, all of them drawable", book.friends.count == 3 && book.friends.allSatisfy { Figure(look: $0, art: art) != nil }
        && (book.script + book.party).allSatisfy { $0.acts.count == 3 })
    let everybody = (book.script + book.party).flatMap(\.acts) + (0 ..< 24).flatMap { [lounge.you($0, happy: false, party: false), lounge.you($0, happy: true, party: false), lounge.you($0, happy: true, party: true)] }
    check("nobody puts a hand up or gets up: they sit, or play on their phones", everybody.allSatisfy { $0.pose == .sit || $0.pose == .play } && everybody.contains { $0.pose == .play } && everybody.contains(where: \.ha))
    check("every show has its word and a line of two rows", book.shows.map(\.key) == ["sign", "quad", "daily", "room"] && book.shows.allSatisfy { !$0.label.isEmpty && $0.line.count == 2 })
    check("what is up on the wall is clear of the line of steps, or is not shown", [2.5, 8.0 / 3, 3].allSatisfy { cell in
        [LoungeRules.Hung.name, .lights].allSatisfy { hung in
            let whole = Double(hung.rawValue - LoungeRules.sunk) * cell
            return LoungeRules.shows(hung, cell: cell, height: whole + 28) && !LoungeRules.shows(hung, cell: cell, height: whole + 20)
        }
    } && LoungeRules.foot - (book.drawing("lights.even")?.y ?? 0) == LoungeRules.Hung.lights.rawValue && book.drawing("lights.odd")?.y == book.drawing("lights.even")?.y)
    check("the couch goes down by what the name over it is short of, and no further", [2.5, 8.0 / 3, 3].allSatisfy { cell in
        let (whole, most) = (Double(LoungeRules.Hung.name.rawValue) * cell + LoungeRules.steps, Double(LoungeRules.sunk) * cell)
        return [(whole + 40, 0), (whole, 0), (whole - 10, 10), (whole - most, most), (0, most)].allSatisfy { abs(LoungeRules.lowered(cell: cell, height: $0) - $1) < 0.001 }
    })
    // What is under the clock and over the opening's panel, on each iPhone there is: the panel is 260 with the home bar,
    // and 210 on the one without.
    check("the name is up on the first screen of every iPhone", [(375.0, 667.0, 20.0, 2.0, 210.0), (375, 812, 50, 3, 260), (390, 844, 47, 3, 260), (393, 852, 59, 3, 260), (402, 874, 62, 3, 260), (440, 956, 62, 3, 260)].allSatisfy { wide, tall, clock, scale, panel in
        LoungeRules.shows(.name, cell: LoungeRules.cell(across: wide, scale: scale), height: tall - clock - panel)
    })
    // As much of the scene as there is over the tallest step's panel ("Pick your class"), the SE's last.
    check("the TV is clear of the line of steps too, with whole pixels to a cell", [(3.0, 3.0, 363.0), (3, 3, 450), (8.0 / 3, 3, 341), (2.5, 2, 280)].allSatisfy { cell, scale, height in
        let far = LoungeRules.far(cell: cell, scale: scale, height: height)
        let pixels = cell * scale * far
        return abs(pixels - pixels.rounded()) < 0.001 && far <= 1 && Double(LoungeRules.tv) * cell * far + LoungeRules.line <= height
            && (far == 1 || Double(LoungeRules.tv) * (pixels + 1) / scale + LoungeRules.line > height)
    } && LoungeRules.far(cell: 3, scale: 3, height: 100) == 2.0 / 3)
    check("a cell is whole pixels on every iPhone", [(320.0, 2.0), (375, 2), (375, 3), (390, 3), (402, 3), (440, 3)].allSatisfy { width, scale in
        let pixels = LoungeRules.cell(across: width, scale: scale) * scale
        return abs(pixels - pixels.rounded()) < 0.001
    })
}
