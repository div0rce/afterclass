// The locker, in Swift: what you own, what everyone sees you wearing, and where your tickets came from
// and went. The same steps and words as the site's /locker. What is worn is what the server answered.
import SwiftUI

struct LockerItem: Decodable, Ware {
    let id: String
    let kind: String
    let name: String
    let rarity: String
    let art: ItemArt
    let source: String
    let at: String
    /// Where it can be worn. Nothing for what is kept, or flown by a crew.
    let slot: String?
}

struct Locker: View {
    private struct Answer: Decodable {
        let card: Card
        let banner: ItemArt?
        let items: [String: [LockerItem]]
        let equipped: [String: String]
    }
    /// A change the player just made, shown before the server has answered.
    private struct Pending {
        let slot: String
        let item: LockerItem?
    }
    private struct Wear: Encodable { let itemId: String }

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @State private var locker: Answer?
    @State private var pending: Pending?
    @State private var kind = "frame"
    @State private var refusal: Refusal?
    @State private var error: String?
    /// Goes up with every pull and visit, so the ticket history is asked for again too.
    @State private var visit = 0

    private let room = Art.room("locker")
    private static let pair = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]

    var body: some View {
        Screen(reload: load) {
            VStack(spacing: 0) {
                // The marquee runs up to the top of the glass: the row stands on the night in front of it.
                ShopRow(here: "locker")
                    .padding(.bottom, 12)
                    .background(alignment: .bottom) { Look.night.frame(height: 1200) }
                    .zIndex(1)
                Marquee(room: room) { EmptyView() }
            }
        } content: {
            if session.who == .nobody || refusal?.status == 401 {
                Bare(icon: "chest", title: "Sign in to see yours.", key: "Sign in") { router.open("/signin?next=/locker") }
            } else if let locker {
                card(locker)
                owned(locker)
                History(visit: visit)
            } else if let refusal {
                Bare(icon: "chest", title: refusal.message, key: "Again") { Task { await load() } }
            } else {
                // The shape of the card while it is on the way.
                RoundedRectangle(cornerRadius: 18).fill(Look.deck).frame(height: 190).accessibilityHidden(true)
            }
        }
        .task(id: session.who == .nobody) { await load() }
        .sensoryFeedback(.selection, trigger: pending?.slot) { _, now in now != nil }
    }

    // MARK: What everyone sees

    private func card(_ locker: Answer) -> some View {
        let shown = shown(locker)
        let worn = locker.items.values.flatMap { $0 }
            .filter { item in item.slot.map { wornIn($0, locker) == item.id } ?? false }
            .sorted { ($0.kind, $0.name) < ($1.kind, $1.name) }
        return Part(title: "Your card") {
            Button("Style your character") { router.open("/character") }.buttonStyle(Pill.quiet(small: true))
        } content: {
            BigCard(card: shown.card, banner: shown.banner)
            if !worn.isEmpty {
                VStack(spacing: 0) {
                    ForEach(worn) { item in
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(Art.kinds[item.kind] ?? "").font(Look.text(.footnote)).foregroundStyle(Look.dim)
                                Text(item.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                            }
                            .accessibilityElement(children: .combine)
                            Spacer(minLength: 8)
                            Button("Take off") { Task { await toggle(item, on: false) } }
                                .buttonStyle(Pill.quiet(small: true))
                                .accessibilityLabel("Take off \(item.name)")
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                    }
                }
                .background(Look.deck, in: RoundedRectangle(cornerRadius: 18))
            }
        }
    }

    private func wornIn(_ slot: String, _ locker: Answer) -> String? {
        if let pending, pending.slot == slot { return pending.item?.id }
        return locker.equipped[slot]
    }

    /// The card as the server last said it, with the change that is on its way.
    private func shown(_ locker: Answer) -> (card: Card, banner: ItemArt?) {
        var card = locker.card
        var banner = locker.banner
        guard let pending else { return (card, banner) }
        switch pending.slot {
        case "frame":
            card.frame = pending.item?.art
        case "title":
            if case .title(let text, _)? = pending.item?.art { card.title = text } else { card.title = nil }
        case "banner":
            banner = pending.item?.art
        default:
            break
        }
        return (card, banner)
    }

    // MARK: What is yours

    private func owned(_ locker: Answer) -> some View {
        let items = locker.items[kind] ?? []
        return Part(title: "What you own") {
            Choices(options: Art.kindOrder, room: room, value: $kind)
            if let error { Notice(text: error, tone: .bad) }
            if items.isEmpty {
                Bare(icon: "chest", title: "No \(Art.kindOrder.first { $0.key == kind }?.label.lowercased() ?? "items") yet", key: "Go to the shop") { router.along(to: "/shop#\(Aisle.of[kind] ?? "window")") }
                    .padding(.top, -40)
            } else {
                if let words = Art.notWorn[kind] { Text(words).font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim) }
                LazyVGrid(columns: Self.pair, spacing: 10) {
                    ForEach(items) { item in
                        if let slot = item.slot {
                            let on = wornIn(slot, locker) == item.id
                            Button { Task { await toggle(item, on: !on) } } label: { tile(item, on: on) }
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(on ? .isSelected : [])
                        } else {
                            tile(item, on: false)
                        }
                    }
                }
            }
        }
    }

    private func tile(_ item: LockerItem, on: Bool) -> some View {
        Tile(item: item) {
            if on {
                HStack(spacing: 6) {
                    Pixels("check", size: 14)
                    Text("Wearing")
                }
                .foregroundStyle(Look.good)
            } else {
                Text("\(Art.how[item.source] ?? "Yours") · \(When.day(item.at))").foregroundStyle(Look.dim)
            }
        }
    }

    // MARK: The server

    private func load() async {
        guard session.who != .nobody else { return }
        do {
            let answer: Answer = try await API.shared.get("/api/v1/locker")
            locker = answer
            refusal = nil
            visit += 1
        } catch let said as Refusal {
            // A locker already on screen stays, unless it is nobody's now.
            if locker == nil || said.status == 401 { refusal = said }
        } catch {}
    }

    private func toggle(_ item: LockerItem, on: Bool) async {
        guard let slot = item.slot, pending == nil else { return }
        error = nil
        pending = Pending(slot: slot, item: on ? item : nil)
        defer { pending = nil }
        let path = "/api/v1/locker/equipped/\(slot.escaped)"
        do {
            let answer: Answer = try await API.shared.send(on ? "PUT" : "DELETE", path, body: on ? Wear(itemId: item.id) : nil)
            locker = answer
            // Every face of yours in the app is this card.
            await session.refresh()
        } catch let said as Refusal {
            error = said.message
        } catch {}
    }
}

// MARK: Ticket history

private struct Entry: Decodable, Identifiable {
    let id: String
    let amount: Int
    let balance: Int
    let kind: String
    let memo: String?
    let at: String

    /// What it was, in a player's words (`lineTitle` in apps/web/src/platform/wardrobe.tsx says the same).
    var words: String {
        let memo = memo ?? ""
        if kind == "phone.verified" { return "Verified your phone" }
        if kind == "adjustment", memo.isEmpty { return "Adjustment" }
        if let before = Art.ledger[kind] { return "\(before) \(memo)" }
        return memo.isEmpty ? "Tickets" : memo
    }
}

private struct History: View {
    private struct Answer: Decodable {
        struct Page: Decodable { let nextCursor: String? }
        let data: [Entry]
        let page: Page
    }

    let visit: Int
    @EnvironmentObject private var router: Router
    @State private var lines: [Entry]?
    @State private var next: String?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Part(title: "Ticket history") {
            if let lines, lines.isEmpty {
                Bare(icon: "ticket", title: "No tickets yet", key: "Find a game") { router.open("/arcade") }
                    .padding(.top, -40)
            } else if let lines {
                VStack(spacing: 2) { ForEach(lines) { row($0) } }
                    .clipShape(RoundedRectangle(cornerRadius: 18))
            }
            if let error { Notice(text: error, tone: .bad) }
            if next != nil || (lines == nil && error != nil) {
                Button(busy ? "Loading…" : lines == nil ? "Again" : "Load more") { Task { await load(from: next) } }
                    .buttonStyle(Pill.quiet(wide: true))
                    .disabled(busy)
            }
        }
        .task(id: visit) { await load(from: nil) }
    }

    private func row(_ entry: Entry) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.words).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                Text(When.moment(entry.at)).font(Look.text(.footnote)).foregroundStyle(Look.dim)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Tickets(amount: entry.amount, sign: true)
                    .font(Look.text(.body, .heavy))
                    .foregroundStyle(entry.amount > 0 ? Look.good : Look.paper)
                Text("Balance \(entry.balance.said)").font(Look.text(.footnote)).foregroundStyle(Look.dim)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(Look.deck)
        .accessibilityElement(children: .combine)
    }

    /// The newest lines, or the ones before `cursor`.
    private func load(from cursor: String?) async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            let answer: Answer = try await API.shared.get("/api/v1/wallet/history?limit=10" + (cursor.map { "&before=\($0.escaped)" } ?? ""))
            lines = (cursor == nil ? [] : lines ?? []) + answer.data
            next = answer.page.nextCursor
        } catch let said as Refusal {
            error = said.message
        } catch {}
    }
}
