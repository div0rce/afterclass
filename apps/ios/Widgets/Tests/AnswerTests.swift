// What a widget makes of an answer, or of none (docs/IOS.md §6).
import WidgetKit
import XCTest

final class AnswerTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_798_909_200)

    private func streak() throws -> Streak {
        let ends = Date.ISO8601FormatStyle(includingFractionalSeconds: true).format(now + 6 * 3600)
        return try JSONDecoder().decode(Streak.self, from: Data("""
        {"current":4,"best":9,"freezes":0,"maxFreezes":2,"playedToday":false,"freezesNeeded":0,"comebackDue":false,"comebackTickets":0,"endsAt":"\(ends)","dailies":[],"standing":""}
        """.utf8))
    }

    func testAnAnswerIsGoodNobodyOrNone() {
        XCTAssertEqual(Ask.answer(200, Data("a".utf8)), .got(Data("a".utf8)))
        XCTAssertEqual(Ask.answer(401, Data()), .nobody)
        for status in [302, 403, 404, 429, 500, 503] { XCTAssertEqual(Ask.answer(status, Data()), .away, "\(status) is not a sign-out") }
    }

    func testAnAnswerNobodyCanReadIsNoAnswer() {
        let found: Ask.Kept<Streak> = Ask.take(.got(Data("<html>".utf8)), as: "test.json")
        XCTAssertNil(found.body)
        XCTAssertFalse(found.fresh, "so it is asked again soon")
    }

    func testSignedOutSaysSoAndStopsAsking() {
        let timeline = StreakProvider.timeline(Ask.Kept(body: nil, fresh: true), now: now, chance: 0)
        XCTAssertEqual(timeline.entries.map(\.face), [.nobody])
        XCTAssertEqual(timeline.policy, .never)
    }

    func testNoSignalKeepsWhatWasKnownAndAsksAgainSoon() throws {
        let timeline = StreakProvider.timeline(Ask.Kept(body: try streak(), fresh: false), now: now, chance: 0)
        XCTAssertEqual(timeline.entries.first?.face, .flame(Glance.Flame(days: 4, done: false)))
        XCTAssertEqual(timeline.entries.count, 3, "today, its last hours, tomorrow")
        XCTAssertNotEqual(timeline.policy, .after(Glance.nextFlame(try streak(), now: now, chance: 0)))
    }

    func testAGoodAnswerIsAskedAgainInItsOwnTime() throws {
        let timeline = StreakProvider.timeline(Ask.Kept(body: try streak(), fresh: true), now: now, chance: 0)
        XCTAssertEqual(timeline.policy, .after(now + 2 * 3600))
    }

    func testTheBoardIsThereForSomebodyWhoIsNotPlaying() {
        let entries = QuadProvider.entries(nil, nil, at: now, now: now)
        XCTAssertEqual(entries.count, 1)
        XCTAssertNil(entries[0].battery)
    }
}
