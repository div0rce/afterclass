// Written from the site's own list (shop-counters.ts) by apps/web/src/platform/native-shop.test.ts. Do not edit:
// change it there, then run that test with `-u`.

/// A counter of the shop: each has its own address, and all stand in one row (ShopRow.swift).
struct ShopCounter: Identifiable, Equatable {
    enum Switch { case market }

    let id: String
    let room: String
    let label: String
    let path: String
    /// Stands only when the server says it is open.
    var needs: Switch?

    /// From left to right.
    static let all: [ShopCounter] = [
        ShopCounter(id: "shelves", room: "shop", label: "Tickets", path: "/shop"),
        ShopCounter(id: "season", room: "store", label: "Season", path: "/store"),
        ShopCounter(id: "market", room: "market", label: "Resale", path: "/market", needs: .market),
        ShopCounter(id: "workshop", room: "workshop", label: "Workshop", path: "/workshop"),
        ShopCounter(id: "plus", room: "plus", label: "Plus", path: "/plus"),
        ShopCounter(id: "yours", room: "locker", label: "Yours", path: "/locker"),
    ]

    /// The counters that stand. The one the player is at always does, so a closed one can still say it is closed.
    static func open(market: Bool, here: String) -> [ShopCounter] { all.filter { $0.needs == nil || market || $0.room == here } }

    /// Whether a page is one of the counters.
    static func stands(at path: String) -> Bool { all.contains { $0.path == path } }
}
