// What passing decides on the phone, held to its own rules (docs/PASSING.md §2, §9): what the phone keeps,
// what the screen asks, and who is told what.
import Foundation

func passingChecks() {
    let noon = Date(timeIntervalSince1970: 1_800_000_000)
    func code(_ mark: String) -> String { String(repeating: mark, count: 32) }
    func later(_ minutes: Double) -> Date { noon.addingTimeInterval(minutes * 60) }
    var book = PassingBook(owner: "ada", codes: [.init(code: code("a"), from: noon, until: later(15)), .init(code: code("b"), from: later(15), until: later(30))])
    check("a phone broadcasts the code of the moment", book.code(at: later(14)) == code("a") && book.code(at: later(15)) == code("b"))
    check("and nothing once they have run out", book.code(at: later(30)) == nil)
    book.note(code("c"), at: noon)
    book.note(code("c"), at: later(5))
    check("a code heard twice is kept once, at the first time", book.heard == [.init(code: code("c"), at: noon)])
    book.note(code("a"), at: noon)
    check("its own code is not one it heard", book.heard.count == 1)
    book.note(code("d"), at: later(24 * 60 + 1))
    check("a code older than a day is dropped", book.heard.map(\.code) == [code("d")])
    for n in 0 ..< 250 { book.note(String(format: "%032x", n), at: later(24 * 60 + 2)) }
    check("no more are kept than one report holds", book.heard.count == PassingBook.most)
    check("a code goes over the air and comes back the same", PassingBook.bytes(code("7f").prefix(32).description).flatMap(PassingBook.hex) == String(code("7f").prefix(32)))
    check("what is not a code is not sent", PassingBook.bytes("xyz") == nil && PassingBook.bytes(code("g")) == nil && PassingBook.hex(Data([1, 2])) == nil)
    check("the book is read back as it was saved", (try? JSONDecoder().decode(PassingBook.self, from: JSONEncoder().encode(book))) == book)

    var session = PassingSession()
    check("the same player can resume a saved book", !session.change(to: "ada", owner: "ada"))
    let asked = session
    check("refreshing the account keeps its requests", !session.change(to: "ada", owner: "ada") && session == asked)
    check("signing out drops the book and invalidates requests", session.change(to: nil, owner: "ada") && session != asked)
    check("signing back in cannot revive a late answer", !session.change(to: "ada", owner: nil) && session != asked)
    check("changing player drops the old book too", session.change(to: "ben", owner: "ada"))

    func phone(_ on: Bool, _ bluetooth: PassingPhone.Bluetooth = .on) -> PassingPhone { PassingPhone(on: on, bluetooth: bluetooth) }
    func step(age: Bool = false, minor: Bool = false, server: Bool = true, _ phone: PassingPhone) -> PassingStep { .now(needsAge: age, minor: minor, serverOn: server, phone: phone) }
    check("a player under 18 is never asked", step(age: true, minor: true, server: false, phone(false, .ask)) == .minor)
    check("one who has not said is asked that first", step(age: true, server: false, phone(false, .ask)) == .age)
    check("then for the yes", step(server: false, phone(false, .ask)) == .ask)
    check("a new phone of a player who has it on is asked too", step(phone(false, .ask)) == .ask)
    check("a no to iOS shows the way to iPhone Settings", step(phone(true, .denied)) == .denied && step(phone(false, .denied)) == .denied)
    check("Bluetooth off on the phone is said", step(phone(true, .off)) == .off)
    check("and with nothing in the way it is on", step(phone(true)) == .on)

    func acts(_ player: String?, owner: String? = nil, refused: String? = nil, server: Bool = true, _ phone: PassingPhone, age: TimeInterval? = 60) -> [PassingPlan.Act] {
        PassingPlan.acts(player: player, owner: owner, refused: refused, serverOn: server, phone: phone, codesAge: age)
    }
    check("a player who never met passing costs no request", !PassingPlan.asks(phone: phone(false, .ask), refused: false))
    check("a phone that is on, or owes the server a no, asks", PassingPlan.asks(phone: phone(true), refused: false) && PassingPlan.asks(phone: phone(false, .ask), refused: true))
    check("signed out, the phone goes quiet", acts(nil, owner: "ada", server: false, phone(true)) == [.stop])
    check("turned off in a browser, the phone goes quiet", acts("ada", owner: "ada", server: false, phone(true)) == [.stop])
    check("on, it sends what it heard", acts("ada", owner: "ada", phone(true)) == [.report])
    check("and fetches codes once an hour, or when the app has just started", acts("ada", owner: "ada", phone(true), age: 3600) == [.report, .codes] && acts("ada", owner: "ada", phone(true), age: nil) == [.report, .codes])
    check("what one player's phone heard is never sent as another's", acts("ben", owner: "ada", phone(true)) == [.stop, .codes])
    check("a new phone starts by itself only where iOS has asked already", acts("ada", phone(false)) == [.codes] && acts("ada", phone(false, .ask)) == [])
    check("a no the server missed is told again, and the phone stays quiet", acts("ada", refused: "ada", phone(false)) == [.refuse] && acts("ada", owner: "ada", refused: "ada", phone(true)) == [.stop, .refuse])
    check("one player's no is not another's", acts("ben", refused: "ada", phone(false)) == [.codes])

    // The screen's keys and the round back key, on the narrowest iPhone, a small one, a common one and the widest.
    for glass: CGFloat in [320, 375, 393, 440] {
        let (from, to) = (Lane.margin + Lane.beside, glass - Lane.margin - Lane.beside)
        check("on a \(Int(glass)) point screen the back key never touches a key of the page", from >= Lane.edge + Lane.key + 8 && to - from >= 160)
    }
}
