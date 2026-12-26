// A shop's deal says what the site says, for as long as the site says it, and its shop is drawn from the
// site's own art (docs/IOS.md §1a, docs/SPONSORS.md §9.1).
import Foundation

private struct Told: Decodable {
    struct Case: Decodable {
        let name: String
        let deal: Deal
        let text: String
        let line: String
        let key: String?
        let long: Bool
        /// Each screen's lines, by its mode.
        let said: [String: [String]]
    }
    struct Clock: Decodable {
        let ms: Double
        let says: String
    }
    struct Sign: Decodable {
        let name: String
        let lines: [String]
    }
    struct Times: Decodable {
        let checkMs, lostMs: Double
        let asks, minutes: Int
    }
    let heading: String
    let handle: String
    let left: Double
    let times: Times
    let cases: [Case]
    let clocks: [Clock]
    let signs: [Sign]
    let kinds: [String]
}

func dealChecks() {
    let site: Told = read("apps/ios/Checks/deals.json")
    check("there are deals to compare", site.cases.count > 10)
    check("the list is called what the site calls it", Deal.heading == site.heading)
    check("a screen asks as often as the site's", DealScreen.checkEvery * 1000 == site.times.checkMs && DealScreen.asks == site.times.asks)
    check("it stands as long without an answer", DealScreen.lostAfter * 1000 == site.times.lostMs)
    check("a deal runs as long", Deal.minutes == site.times.minutes)
    for one in site.cases {
        let deal = one.deal
        check("a deal \(one.name) reads as on the site", deal.text == one.text && deal.line == one.line && deal.key == one.key && deal.long == one.long)
        for mode in DealScreen.Mode.allCases {
            check("and says the same when it is \(mode.rawValue)", deal.said(mode, handle: site.handle, left: site.left) == one.said[mode.rawValue])
        }
    }
    for clock in site.clocks { check("\(Int(clock.ms)) ms left is \(clock.says)", Deal.clock(clock.ms) == clock.says) }
    for sign in site.signs { check("the sign of \"\(sign.name)\" breaks where the site's does", ShopScene.sign(sign.name) == sign.lines) }

    // One screen at a time, and none that cannot tell.
    var screen = DealScreen(.ask)
    screen.tick(now: 500)
    screen.answered(here: true, activeMs: 9, now: 500)
    check("nothing is live before it is started", screen.mode == .ask && !screen.watching)
    screen.begin(now: 100)
    screen.tick(now: 129)
    check("one missed answer is not the end of it", screen.mode == .live)
    screen.tick(now: 130)
    check("no answer for half a minute shows no deal", screen.mode == .lost && screen.watching)
    screen.answered(here: true, activeMs: 60_000, now: 140)
    screen.tick(now: 169)
    check("an answer brings it back for as long again", screen.mode == .live)
    screen.answered(here: true, activeMs: 0, now: 169)
    screen.tick(now: 170)
    check("one with nothing left is not an answer", screen.mode == .lost)
    screen.answered(here: false, activeMs: 60_000, now: 171)
    check("another phone's screen takes the deal from a lost one too", screen.mode == .elsewhere && !screen.watching)
    screen.answered(here: true, activeMs: 60_000, now: 172)
    check("and a late answer does not give it back", screen.mode == .elsewhere)
    let names = Set((0 ..< 50).map { _ in DealScreen.name() })
    check("a screen's name is its own, and one the server takes", names.count == 50 && names.allSatisfy { $0.count == 32 && $0.allSatisfy { $0.isASCII && ($0.isNumber || $0.isLetter) } })

    let art: ShopScene = read("apps/ios/Afterclass/ShopScene.json")
    check("there is a front for everything a shop can sell", !site.kinds.isEmpty && site.kinds.allSatisfy { !(art.food[$0] ?? []).isEmpty } && art.food.count == site.kinds.count)
    check("and one for a kind newer than the app", art.outlines("a food of next year").count == art.outlines("shop").count)
    check("every front is painted somewhere in the shop's color", site.kinds.allSatisfy { art.outlines($0).contains { $0.fill == "shop" } })
}
