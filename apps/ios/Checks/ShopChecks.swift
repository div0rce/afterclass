// The shop comes out as the site works it out: the aisles, the order on the shelves, the tags and the sizes
// (docs/IOS.md §1a). The two presses that buy are held to their own rules here.
import Foundation

private struct Thing: Decodable, Stocked {
    let id: String
    let kind: String
    let name: String
    let rarity: String
    let price: Int?
    let owned: Bool?
    let left: Int?
    let until: String?
    let slot: String?
    let shelves: [String]
}

private struct Answers: Decodable {
    struct Hung: Decodable {
        let text: String
        let tone: String
    }
    struct One: Decodable {
        let item: Thing
        let rank: String
        let spoken: String
        let player: Hung
        let visitor: Hung
        let path: String?
        let key: String?
    }
    struct Row: Decodable {
        let key: String
        let items: [String]
    }
    struct Closing: Decodable {
        let until: String
        let says: String
    }
    struct Drawing: Decodable {
        let rows: [String]
        let snug: [String]
        let shelf: Double
        let low: Double
        let tray: Double
    }
    struct Asked: Decodable {
        let spot: String
        let aisle: String?
        let item: String?
    }
    struct Standing: Decodable {
        let market: Bool
        let here: String
        let ids: [String]
    }
    struct Status: Decodable {
        let status: Int
        let ends: Bool
    }
    let now: String
    let tickets: Int
    let things: [One]
    let asked: [Asked]
    let counters: [Standing]
    let aisles: [Row]
    let leaving: [String]
    let closing: [Closing]
    let drawings: [Drawing]
    let settled: [Status]
}

private func same(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 0.0001 }

func shopChecks() {
    let site: Answers = read("apps/ios/Checks/shop.json")
    let now = try! Date(site.now, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    let items = site.things.map(\.item)
    check("there is a shop to compare", items.count > 20)

    let aisles = Store.stock(items)
    check("every aisle holds what it holds on the site, in its order", aisles.map(\.aisle.key) == site.aisles.map(\.key) && zip(aisles, site.aisles).allSatisfy { $0.items.map(\.id) == $1.items })
    for one in site.asked {
        check("\"/shop#\(one.spot)\" opens on what it opens on the site", Store.asked(one.spot, items) == one.aisle.map { Store.Asked(aisle: $0, item: one.item) })
    }
    check("no address asks for nothing", Store.asked(nil, items) == nil)
    check("the counters that stand are the site's", site.counters.allSatisfy { ShopCounter.open(market: $0.market, here: $0.here).map(\.id) == $0.ids })
    check("what is leaving stands under the window", Store.leaving(items).map(\.id) == site.leaving)
    for one in site.things {
        func hung(_ tag: PriceTag, _ asked: Answers.Hung) -> Bool { tag.text == asked.text && tag.tone.rawValue == asked.tone }
        let home: Home = if let path = one.path, let key = one.key { .page(path, key) } else { .worn }
        check(
            "\"\(one.item.name)\" is tagged, said and sent home as on the site",
            one.item.rank == one.rank && one.item.spoken(now) == one.spoken && one.item.home == home
                && hung(one.item.tag(site.tickets), one.player) && hung(one.item.tag(nil), one.visitor)
        )
    }
    check("a closing time reads as on the site", site.closing.allSatisfy { Store.closing($0.until, now) == $0.says })
    check("and one that is no time is not shown", Store.closing("soon", now) == nil)
    for (at, drawing) in site.drawings.enumerated() {
        // The site goes by halves, two pixels of the glass to a point.
        check(
            "drawing \(at) stands as big as on the site",
            Store.snug(drawing.rows) == drawing.snug
                && same(Store.cell(drawing.rows, w: 112, h: 100, scale: 2), drawing.shelf)
                && same(Store.cell(drawing.rows, w: 112, h: 72, most: Store.pieceCell / 2, scale: 2), drawing.low)
                && same(Store.cell(drawing.rows, w: 192, h: 128, scale: 2), drawing.tray)
        )
    }
    let fine = Store.cell(site.drawings[4].rows, w: 112, h: 100, scale: 3)
    check("on a sharper glass a fine drawing still goes by whole pixels", same(fine, 2.0 / 3))

    check("three things to a board, or two wide ones", Store.boards([2, 2, 2, 2, 3, 3, 3]) == [[0, 1, 2], [3, 4], [5, 6]])
    check("nothing to shelve is no board", Store.boards([]).isEmpty)

    // Buying.
    check("an answer ends a purchase only when it is clear", site.settled.allSatisfy { Till.settles($0.status) == $0.ends })
    var till = Till()
    check("the first press asks and spends nothing", !till.press(price: 300, tickets: 500) && till.step == .sure && till.key.isEmpty)
    check("the second one names the purchase", till.spend(new: "one") == "one" && till.busy)
    till.refused(0, "No signal")
    check("a lost answer stays on the same step", till.step == .sure && !till.busy && till.error == "No signal")
    check("and is asked for again by the same name", till.spend(new: "two") == "one")
    till.refused(502, "Down")
    check("so is one the server failed on", till.spend(new: "three") == "one")
    till.refused(409, "The price changed.")
    check("a clear no goes back to the price", till.step == .look && till.error == "The price changed." && till.key.isEmpty)
    _ = till.press(price: 300, tickets: 500)
    check("and the next purchase has a name of its own", till.error.isEmpty && till.spend(new: "four") == "four")
    till.bought(balance: 200)
    check("bought: what is left is the server's", till.step == .done && till.left == 200 && !till.busy && till.key.isEmpty)
    var poor = Till()
    check("too few tickets: how many are missing, and nothing is sent", !poor.press(price: 300, tickets: 260) && poor.step == .short && poor.missing == 40)
    poor.back()
    check("back is back to the price", poor.step == .look)
    _ = poor.press(price: 300, tickets: 300)
    _ = poor.spend(new: "five")
    poor.refused(409, "Not enough", reason: "insufficient", price: 300, balance: 120)
    check("the server's own count of what is missing wins", poor.step == .short && poor.missing == 180 && poor.error.isEmpty)
    var gift = Till()
    check("what is free is theirs at the first press", gift.press(price: 0, tickets: 0))
}
