// First run's rules and its places, held to the site's own answers (docs/IOS.md §1l). start.json is written by
// apps/web/src/platform/native-start.test.tsx.
import Foundation

private struct Answers: Decodable {
    struct Named: Decodable { let name, look: String }
    struct Shape: Decodable { let name: String; let `is`: Bool }
    struct Mail: Decodable { let text: String; let fits: Bool }
    struct Code: Decodable { let text: String; let digits: String? }
    struct Said: Decodable { let status: Int; let says: String }
    struct Half: Decodable { let onboarded, ageLine: Bool; let handle: String; let `is`: Bool }
    struct Steps: Decodable { let onboarded, named, ageLine, phone: Bool; let steps: [String] }
    struct Place: Decodable { let onboarded, phone: Bool; let at: String?; let ageLine, named, phoneVerified, answered: Bool; let step: String }
    struct Opening: Decodable { let beat: Int; let place: String; let into: Int; let pieces: [String] }
    struct You: Decodable { let beat: Int; let sat, happy, party: FirstBook.Act }
    struct Lit: Decodable { let light: String; let look: String?; let pose: Figure.Pose; let print: UInt32 }

    let names: [Named]
    let placeholders: [Shape]
    let emails: [Mail]
    let codes: [Code]
    let requests, entries: [Said]
    let unfinished: [Half]
    let steps: [Steps]
    let places: [Place]
    let opening: [Opening]
    let you: [You]
    let lit: [Lit]
}

private struct Starters: Decodable { let starters: [String] }

/// One number for a lit picture, worked out as native-start.test.tsx does (FNV-1a over its size and its colors).
private func sum(_ picture: Picture) -> UInt32 {
    var sum: UInt32 = 0x811c9dc5
    func take(_ byte: Int) { sum = (sum ^ UInt32(byte)) &* 0x01000193 }
    take(picture.w)
    take(picture.h)
    for cell in picture.cells {
        guard let c = cell else { for _ in 0 ..< 4 { take(0) }; continue }
        for byte in [1, Int(c >> 16 & 255), Int(c >> 8 & 255), Int(c & 255)] { take(byte) }
    }
    return sum
}

func startChecks(_ art: CharacterArt) {
    let site: Answers = read("apps/ios/Checks/start.json")
    let first = FirstRules(book: read("apps/ios/Afterclass/First.json"))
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
    check("the same accounts have first run ahead of them", site.unfinished.allSatisfy { Setup.unfinished(onboarded: $0.onboarded, handle: $0.handle, ageLine: $0.ageLine) == $0.is })
    check("they are asked the same steps", site.steps.count == 16 && site.steps.allSatisfy {
        Setup.steps(onboarded: $0.onboarded, named: $0.named, ageLine: $0.ageLine, phone: $0.phone).map(\.rawValue) == $0.steps
    })
    check("and come back to the same one", site.places.count > 100 && site.places.allSatisfy {
        let steps = Setup.steps(onboarded: $0.onboarded, named: false, ageLine: false, phone: $0.phone)
        return Setup.step(steps, at: $0.at, ageLine: $0.ageLine, named: $0.named, phoneVerified: $0.phoneVerified, answered: $0.answered).rawValue == $0.step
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

    // The places it happens in.
    let book = first.book
    check("the opening goes through the same places on the same beats", site.opening.count == 80 && site.opening.allSatisfy { one in
        let now = first.opening(one.beat)
        return book.places[now.place].key.rawValue == one.place && now.into == one.into && first.pieces(into: now.into) == one.pieces
    })
    check("the player sits as the site has them sit", site.you.count == 24 && site.you.allSatisfy {
        first.you($0.beat, happy: false, party: false) == $0.sat && first.you($0.beat, happy: true, party: false) == $0.happy && first.you($0.beat, happy: true, party: true) == $0.party
    })
    let lamps = Dictionary(uniqueKeysWithValues: book.lights.map { ($0.key, Relief.Light(lit: Paint.hex($0.lit), body: Paint.hex($0.body), shade: Paint.hex($0.shade), rim: Paint.hex($0.rim))) })
    let off = site.lit.filter { one in
        let flat = one.look.map { Figure(look: $0, art: art)?.picture(.big, one.pose) } ?? book.nobody.first { $0.name == one.pose.rawValue }?.picture
        guard let flat, let lamp = lamps[one.light] else { return true }
        return sum(Relief(flat, lamp).picture) != one.print
    }
    check("\(site.lit.count) people are lit as the site lights them", site.lit.count == 26 && off.isEmpty)
    check("three friends on every beat, all of them drawable", book.friends.count == 3 && book.friends.allSatisfy { Figure(look: $0, art: art) != nil }
        && (book.script + book.party).allSatisfy { $0.acts.count == 3 } && book.bench.count == 3 && book.cushions.count == 3)
    let everybody = (book.script + book.party).flatMap(\.acts) + (0 ..< 24).flatMap { [first.you($0, happy: false, party: false), first.you($0, happy: true, party: false), first.you($0, happy: true, party: true)] }
    check("nobody puts a hand up or gets up: they sit, or play on their phones", everybody.allSatisfy { $0.pose == .sit || $0.pose == .play } && everybody.contains { $0.pose == .play } && everybody.contains(where: \.ha))
    check("every place has a line", book.places.map(\.key) == [.stop, .bus, .room] && book.places.allSatisfy { !$0.line.isEmpty && $0.line.allSatisfy { !$0.isEmpty } })
    let ride: Ride.Art = read("apps/ios/Afterclass/Ride.json")
    check("the bus is going home, in letters its sign has", book.sign.allSatisfy { ride.letters[String($0)] != nil } && !ride.lamps(book.sign, .right).isEmpty)
    check("there is paper all over, and never the same twice running", FirstRules.paper(3).count == 40 && FirstRules.paper(3) != FirstRules.paper(4) && Set(FirstRules.paper(3).map(\.color)).count == 5)

    // What of it each iPhone shows: how wide and how tall the glass is, its clock, and its home bar.
    let phones = [(375.0, 667.0, 20.0, 0.0), (375, 812, 50, 34), (390, 844, 47, 34), (393, 852, 59, 34), (402, 874, 62, 34), (440, 956, 62, 34)]
    let half = FirstRules.drawing.h / 2
    check("the drawing covers the glass over every step's panel", phones.allSatisfy { wide, tall, _, bar in
        [(FirstBook.Place.bus, 290.0), (.bus, 330), (.room, 300), (.room, 340)].allSatisfy { place, panel in
            let seen = tall - panel - bar
            let camera = FirstRules.camera(place, wide: wide, seen: seen)
            return camera.y - half <= 0 && camera.y + half >= seen && FirstRules.drawing.w >= wide
        }
    })
    check("and all of it in the opening", phones.allSatisfy { wide, tall, _, _ in
        let camera = FirstRules.camera(.stop, wide: wide, seen: tall, whole: true)
        return camera.y - half <= 0 && camera.y + half >= tall
    })
    check("everybody's face is under the clock and over the panel, a keyboard up or not", phones.allSatisfy { wide, tall, clock, bar in
        [(290 + bar, false), (336 + 170.0, true)].allSatisfy { panel, typing in
            let seen = tall - panel
            let camera = FirstRules.camera(.bus, wide: wide, seen: seen, typing: typing)
            // The top of a head is 138 over the seat, and a chin 70.
            return book.bench.allSatisfy { camera.y + Double($0[1]) - 138 >= clock - 30 && camera.y + Double($0[1]) - 70 <= seen }
        }
    })
    check("up close the face in the seat is in the middle", phones.allSatisfy { wide, tall, _, _ in
        let camera = FirstRules.camera(.bus, wide: wide, seen: tall - 300, near: true)
        return abs(camera.x + Double(book.seat[0]) * camera.zoom - wide / 2) < 0.001
    })
    check("a phone too narrow for the four of them shows them smaller", FirstRules.unit(across: 320) < 0.85 && FirstRules.unit(across: 375) == 1)
}
