// The shop as a place, worked out (apps/web/src/platform/shopfront.tsx, docs/FRONTEND.md §9d-3): which aisle a
// thing stands in and in what order, what its tag says, how big it is drawn, and where it goes once it is
// bought. Prices, counts and closing times are the server's. Only Foundation in here: apps/ios/Checks holds
// it to the site's own answers, without a phone.
import Foundation

/// What the shelves need to know of a thing.
protocol Stocked: Identifiable where ID == String {
    var id: String { get }
    var kind: String { get }
    var name: String { get }
    var rarity: String { get }
    /// Tickets. 0 is free; nil is earned, not sold.
    var price: Int? { get }
    var owned: Bool? { get }
    var left: Int? { get }
    var until: String? { get }
    var slot: String? { get }
    var shelves: [String] { get }
}

extension Stocked {
    private var isOwned: Bool { owned == true }

    /// The aisle it stands in. What a student made has one of its own, whatever it is.
    var aisle: String { shelves.contains("community") ? "students" : Aisle.of[kind] ?? "finds" }

    /// Two to a board instead of three.
    var isWide: Bool { kind == "banner" || kind == "title" }

    /// Something for a room: it can be tried there before it is bought.
    var isRoomy: Bool { ["furniture", "wall", "floor", "wallpaper"].contains(kind) }

    /// "Epic frame".
    var rank: String { "\(Aisle.ranks[rarity] ?? "Common") \(Aisle.kinds[kind] ?? kind)" }

    /// Can still be bought first; then what is yours, what is gone, and what is only earned.
    fileprivate var place: Int { isOwned ? 1 : price == nil ? 3 : left == 0 ? 2 : 0 }

    /// What hangs under it: its price, or why it has none for this player.
    func tag(_ tickets: Int?) -> PriceTag {
        if isOwned { return PriceTag(text: "Yours", tone: .owned) }
        guard let price else { return PriceTag(text: "Earned", tone: .off) }
        if left == 0 { return PriceTag(text: "Sold out", tone: .off) }
        return PriceTag(text: price == 0 ? "Free" : price.said, tone: tickets.map { price > $0 } == true ? .short : .price)
    }

    /// What is running out, while it can still be had: "3 left", "2 days left".
    func last(_ now: Date) -> String? {
        guard !isOwned, price != nil, left != 0 else { return nil }
        if let left { return "\(left.said) left" }
        return until.flatMap { Store.closing($0, now) }
    }

    /// All of it, for VoiceOver.
    func spoken(_ now: Date) -> String {
        let cost: String
        if isOwned { cost = "yours" } else if let price {
            cost = left == 0 ? "sold out" : price == 0 ? "free" : "\(price.said) \(price == 1 ? "ticket" : "tickets")"
        } else { cost = "earned, not sold" }
        return "\(name), \(rank), \(cost)" + (last(now).map { ", \($0)" } ?? "")
    }

    /// Where it goes once it is theirs.
    var home: Home {
        if slot != nil { return .worn }
        if isRoomy { return .page("/room?try=\(id.escaped)", "Put it in your room") }
        return kind == "emblem" ? .page("/guilds", "Your crew") : .page("/locker", "Your locker")
    }
}

struct PriceTag: Equatable {
    /// `short`: more than they have.
    enum Tone: String { case price, short, owned, off }
    let text: String
    let tone: Tone
}

enum Home: Equatable {
    case worn
    /// The path, and the key that leads there.
    case page(String, String)
}

enum Store {
    /// The freeze's own name on the tray and in the address (`/shop#freezes`).
    static let freeze = "freezes"

    /// Points to a cell of the room, for a piece on a shelf: one size for all, so a bed is bigger than a plant.
    static let pieceCell = 2.0

    /// The cheapest that can be bought stands first. Two alike keep the server's order.
    static func shelved<T: Stocked>(_ items: [T]) -> [T] {
        items.enumerated().sorted { a, b in
            (a.element.place, a.element.price ?? 0, a.offset) < (b.element.place, b.element.price ?? 0, b.offset)
        }.map(\.element)
    }

    /// The aisles with something on their shelves. The window is always there and keeps the order the shop dressed it in.
    static func stock<T: Stocked>(_ items: [T]) -> [(aisle: Aisle, items: [T])] {
        Aisle.all.compactMap { aisle in
            if aisle.key == "window" { return (aisle, items.filter { $0.shelves.contains("featured") }) }
            // What they own already, as the server sent it.
            let here = aisle.key == yours ? items.filter { $0.owned == true } : shelved(items.filter { $0.aisle == aisle.key })
            return here.isEmpty ? nil : (aisle, here)
        }
    }

    /// The last aisle.
    static let yours = "yours"

    struct Asked: Equatable {
        let aisle: String
        /// What goes on the tray: a thing by its id, or the freeze.
        var item: String?
    }

    /// What the address asks for (`/shop#<this>`): a thing by its id, with the aisle it stands in, or an aisle by its
    /// key. Nothing for what is not sold.
    static func asked<T: Stocked>(_ spot: String?, _ items: [T]) -> Asked? {
        guard let name = spot?.removingPercentEncoding else { return nil }
        if name == freeze { return Asked(aisle: "window", item: freeze) }
        if let item = items.first(where: { $0.id == name }) { return Asked(aisle: item.aisle, item: item.id) }
        return stock(items).first { $0.aisle.key == name }.map { Asked(aisle: $0.aisle.key) }
    }

    /// On the shelf under the window: what runs out or leaves and can still be had. The window's own are not said twice.
    static func leaving<T: Stocked>(_ items: [T]) -> [T] {
        shelved(items.filter { $0.place == 0 && ($0.left != nil || $0.until != nil) && !$0.shelves.contains("featured") })
    }

    /// "2 days left", from the closing time the server sent.
    static func closing(_ until: String, _ now: Date) -> String? {
        guard let end = try? Date(until, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) else { return nil }
        let left = end.timeIntervalSince(now)
        let days = Int((left / 86_400).rounded(.down))
        if days >= 1 { return "\(days) \(days == 1 ? "day" : "days") left" }
        let hours = max(1, Int((left / 3_600).rounded(.up)))
        return "\(hours) \(hours == 1 ? "hour" : "hours") left"
    }

    /// The boards: places taken from the left, a new board when the next thing does not fit. Six to a board.
    static func boards(_ spans: [Int]) -> [[Int]] {
        var boards: [[Int]] = []
        var room = 0
        for (at, span) in spans.enumerated() {
            if span > room {
                boards.append([])
                room = 6
            }
            boards[boards.count - 1].append(at)
            room -= span
        }
        return boards
    }

    /// Points to one cell of a drawing in a box: the same whole number for every cell, so nothing is blurred or
    /// uneven. A drawing finer than the box goes by whole pixels of the glass, `scale` to a point.
    static func cell(_ rows: [String], w: Double, h: Double, most: Double = .infinity, scale: Double) -> Double {
        let cell = min(w / Double(max(1, rows.first?.count ?? 1)), h / Double(max(1, rows.count)))
        let fine = (cell * scale).rounded(.down) / scale
        return min(most, cell >= 1 ? cell.rounded(.down) : fine > 0 ? fine : cell)
    }

    /// A drawing without the empty rows and columns round it, so that what stands on a shelf touches it.
    static func snug(_ rows: [String]) -> [String] {
        let marks = rows.map(Array.init)
        guard let top = marks.firstIndex(where: { $0.contains { $0 != "." } }), let foot = marks.lastIndex(where: { $0.contains { $0 != "." } }) else { return rows }
        let tall = marks[top ... foot]
        let from = tall.compactMap { $0.firstIndex { $0 != "." } }.min() ?? 0
        let to = tall.compactMap { $0.lastIndex { $0 != "." } }.max() ?? 0
        return tall.map { String($0.dropFirst(from).prefix(to - from + 1)) }
    }
}
