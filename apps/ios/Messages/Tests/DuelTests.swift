import XCTest

final class DuelTests: XCTestCase {
    private func duel(_ throwsMade: [Throw], id: UInt32 = 7) -> Duel {
        var duel = Duel(id: id)
        for hand in throwsMade { XCTAssertTrue(duel.play(hand)) }
        return duel
    }

    func testEveryPairOfHands() {
        let wins: [(Throw, Throw)] = [(.rock, .scissors), (.scissors, .paper), (.paper, .rock)]
        for a in Throw.allCases {
            for b in Throw.allCases {
                XCTAssertEqual(a.beats(b), wins.contains { $0 == (a, b) }, "\(a) on \(b)")
            }
        }
    }

    func testTheLeadChangesHandsEveryRound() {
        XCTAssertEqual((0 ..< 6).map(Duel.side), [.opener, .guest, .guest, .opener, .opener, .guest])
    }

    func testTwoRoundsWinIt() {
        let won = duel([.rock, .scissors, .paper, .scissors])
        XCTAssertEqual(won.wins(.opener), 2)
        XCTAssertEqual(won.winner, .opener)
        XCTAssertEqual(won.round, 2)
        XCTAssertNil(won.next)
        XCTAssertTrue(won.canBeSent)
        var over = won
        XCTAssertFalse(over.play(.rock), "a finished game takes no more throws")
        XCTAssertEqual(over, won)
    }

    func testATieIsPlayedAgain() {
        let tied = duel([.rock, .rock])
        XCTAssertNil(tied.taker(ofRound: 1))
        XCTAssertEqual(tied.wins(.opener) + tied.wins(.guest), 0)
        XCTAssertEqual(tied.round, 2)
        XCTAssertFalse(tied.canBeSent, "a round was answered and nothing leads the next one")
    }

    func testAGameThatNeverSettlesIsADraw() throws {
        let endless = duel(Array(repeating: .rock, count: Duel.mostThrows))
        XCTAssertTrue(endless.isOver)
        XCTAssertNil(endless.winner)
        XCTAssertNil(endless.next)
        XCTAssertTrue(endless.canBeSent)
        XCTAssertEqual(Duel(code: endless.code), endless)
        XCTAssertEqual(Card.caption(for: endless, sender: UUID()), "A draw")
    }

    /// Whoever opens a card is the one who did not send it, for every message of every game.
    func testAMessageAlwaysHandsTheTurnOver() {
        for _ in 0 ..< 300 {
            var game = Duel()
            while game.next != nil {
                game.play(Throw.allCases.randomElement()!)
                guard game.canBeSent, let next = game.next else { continue }
                XCTAssertEqual(next, game.sender.other)
                XCTAssertTrue(game.nextIsAnswer)
            }
        }
    }

    func testALinkCarriesTheWholeGame() throws {
        for _ in 0 ..< 300 {
            var game = Duel()
            while game.next != nil {
                game.play(Throw.allCases.randomElement()!)
                let link = try XCTUnwrap(game.link(root: "example.test"))
                XCTAssertEqual(Duel(link: link), game.canBeSent ? game : nil)
                XCTAssertEqual(link.scheme, "https")
                XCTAssertEqual(link.host, "example.test")
                XCTAssertLessThan(link.absoluteString.count, 5000, "Messages refuses a longer link")
            }
        }
    }

    func testALinkDoesNotSpellOutTheThrow() {
        let endings = Set((0 ..< 40).map { duel([.rock], id: $0 * 7919).code.suffix(2) })
        XCTAssertGreaterThan(endings.count, 20, "the same throw reads differently in every game")
    }

    func testADamagedLinkIsRefused() throws {
        let code = duel([.rock, .paper, .scissors]).code
        for bad in ["", "zz", "0", String(code.dropLast(2)), code + "00", String(repeating: "0", count: 400), "é" + code.dropFirst()] {
            XCTAssertNil(Duel(code: bad), bad)
        }
        // One digit changed anywhere: refused nearly always (the check is 16 bits), and never a crash.
        var read = 0
        for index in code.indices {
            for digit in "0123456789abcdef" where digit != code[index] {
                var edited = code
                edited.replaceSubrange(index ... index, with: String(digit))
                if Duel(code: edited) != nil { read += 1 }
            }
        }
        XCTAssertLessThanOrEqual(read, 1)
        XCTAssertNil(Duel(link: try XCTUnwrap(URL(string: "https://example.test/rps"))))
        XCTAssertNil(Duel(link: try XCTUnwrap(URL(string: "https://example.test/rps?other=\(code)"))))
    }
}
