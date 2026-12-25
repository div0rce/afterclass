import Messages
import XCTest

/// Two phones and the chat between them.
@MainActor
final class GameTests: XCTestCase {
    private final class Phone {
        let game: Game
        var card: URL?
        var fresh: Bool?

        @MainActor init(_ name: String) {
            let store = UserDefaults(suiteName: "phone-\(name)")!
            store.removePersistentDomain(forName: "phone-\(name)")
            game = Game(ledger: Ledger(store: store))
            game.deliver = { [unowned self] duel, fresh in
                card = duel.link(root: "example.test")
                self.fresh = fresh
            }
        }
    }

    private func duel(_ phone: Phone) -> Duel? { phone.card.flatMap(Duel.init(link:)) }

    func testAGameFromTheFirstThrowToTheRematch() throws {
        let a = Phone("a"), b = Phone("b")
        a.game.open(link: nil, mine: false)
        XCTAssertEqual(a.game.stage, .opening)
        a.game.pick(.rock)
        XCTAssertEqual(a.fresh, true)
        a.game.sent()
        guard case .waiting = a.game.stage else { return XCTFail("\(a.game.stage)") }

        b.game.open(link: a.card, mine: false)
        guard case .answering = b.game.stage else { return XCTFail("\(b.game.stage)") }
        b.game.pick(.paper)
        guard case .reveal(let first) = b.game.stage else { return XCTFail("\(b.game.stage)") }
        XCTAssertEqual(first.wins(b.game.me), 1)
        XCTAssertNil(b.card, "nothing leaves before the next round is led")
        b.game.goOn()
        b.game.pick(.scissors)
        XCTAssertEqual(b.fresh, false, "the same bubble moves on")

        a.game.open(link: b.card, mine: false)
        XCTAssertEqual(a.game.me, .opener)
        a.game.pick(.paper)
        guard case .reveal(let last) = a.game.stage else { return XCTFail("\(a.game.stage)") }
        XCTAssertEqual(last.winner, .guest)
        a.game.goOn()
        a.game.sent()
        XCTAssertEqual(a.game.stage, .over(last))

        b.game.open(link: a.card, mine: false)
        XCTAssertEqual(b.game.stage, .over(last))
        XCTAssertEqual(b.game.me, .guest)
        b.game.start()
        b.game.pick(.rock)
        XCTAssertEqual(b.fresh, true)
        XCTAssertNotEqual(duel(b)?.id, last.id)
    }

    func testAnAnswerCannotBeTakenBack() {
        let a = Phone("a"), b = Phone("b")
        a.game.pick(.rock)
        b.game.open(link: a.card, mine: false)
        b.game.pick(.scissors)
        let shown = b.game.stage
        // Closed without sending, opened again: the round is still lost.
        b.game.open(link: a.card, mine: false)
        XCTAssertEqual(b.game.stage, shown)
        b.game.pick(.paper)
        XCTAssertEqual(b.game.stage, shown)
    }

    func testMyOwnCardIsNotMineToAnswer() {
        let a = Phone("a")
        a.game.pick(.rock)
        a.game.open(link: a.card, mine: true)
        guard case .waiting(let duel) = a.game.stage else { return XCTFail("\(a.game.stage)") }
        a.game.pick(.paper)
        XCTAssertEqual(a.game.stage, .waiting(duel))
    }

    func testATornCardOffersANewGame() {
        let a = Phone("a")
        a.game.open(link: URL(string: "https://example.test/rps?duel=nope"), mine: false)
        XCTAssertEqual(a.game.stage, .unreadable)
        a.game.start()
        XCTAssertEqual(a.game.stage, .opening)
    }

    func testTheLedgerStaysSmall() {
        let store = UserDefaults(suiteName: "phone-ledger")!
        store.removePersistentDomain(forName: "phone-ledger")
        let ledger = Ledger(store: store)
        var last = Duel(id: 0)
        for id in 0 ..< UInt32(500) {
            last = Duel(id: id)
            last.play(.rock)
            XCTAssertEqual(ledger.settle(.paper, in: last), .paper)
        }
        XCTAssertEqual(store.stringArray(forKey: "throws")?.count, 200)
        XCTAssertEqual(ledger.settle(.rock, in: last), .paper)
    }

    func testTheBubble() throws {
        var duel = Duel(id: 9)
        let me = UUID()
        XCTAssertNil(Card.message(for: duel, sender: me, session: MSSession(), root: "example.test"), "an empty game is not a card")
        duel.play(.rock)
        let card = try XCTUnwrap(Card.message(for: duel, sender: me, session: MSSession(), root: "example.test"))
        XCTAssertEqual(card.url.flatMap(Duel.init(link:)), duel)
        let layout = try XCTUnwrap(card.layout as? MSMessageTemplateLayout)
        XCTAssertEqual(layout.caption, "Throw back")
        XCTAssertEqual(layout.image?.size, CardArt.size)
        XCTAssertEqual(layout.image?.scale, 3)
        for word in ["rock", "paper", "scissors"] {
            XCTAssertFalse(try XCTUnwrap(card.accessibilityLabel).lowercased().hasSuffix(word), "the card never says what was thrown")
        }
        for hand in [Throw.paper, .scissors, .rock] { duel.play(hand) }
        XCTAssertEqual(duel.winner, nil)
        for hand in [Throw.rock, .paper] { duel.play(hand) }
        XCTAssertEqual(duel.winner, .guest)
        XCTAssertEqual(Card.caption(for: duel, sender: me), "$\(me.uuidString) won 2–1")
    }
}
