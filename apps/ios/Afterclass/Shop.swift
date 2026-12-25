// The shop, in Swift: spend tickets on things to wear. The same shelves, words and steps as the site's
// /shop. Every price, count and closing time is what the server sent, and the server checks the price
// again before it takes a ticket (docs/ECONOMY.md).
import SwiftUI

struct ShopItem: Decodable, Identifiable, Hashable {
    let id: String
    let kind: String
    let name: String
    let description: String?
    let rarity: String
    /// Tickets. 0 is free; nil is earned, not sold.
    let price: Int?
    let art: ItemArt
    let gameId: String?
    let creator: String?
    let owned: Bool?
    let left: Int?
    let until: String?
    let earnedBy: String?
    let slot: String?
    let shelves: [String]

    var tint: Color { Color(hex: Art.rarity(rarity).color) }
    var says: String { "\(Art.rarity(rarity).label) \((Art.kinds[kind] ?? "").lowercased())" }
}

struct Wallet: Decodable {
    struct Today: Decodable {
        let earned: Int
        let cap: Int
    }
    struct Way: Decodable, Identifiable {
        let id: String
        let label: String
        let tickets: Int
    }
    let balance: Int
    let today: Today
    let earn: [Way]
}

struct Shop: View {
    private struct Answer: Decodable { let items: [ShopItem] }

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @State private var items: [ShopItem]?
    @State private var wallet: Wallet?
    @State private var refusal: Refusal?
    @State private var shelf = "all"
    @State private var picked: ShopItem?
    /// Where a key inside the sheet leads, once the sheet is down.
    @State private var next: String?

    private let room = Art.room("shop")
    private var player: Account? { if case .player(let account) = session.who { account } else { nil } }

    var body: some View {
        Screen(reload: load) {
            Marquee(room: room) { purse }
        } content: {
            if let items, !items.isEmpty {
                shelves(items)
            } else if items != nil {
                Bare(icon: "ticket", title: "The shelves are empty", key: "Find a game") { router.open("/arcade") }
            } else if let refusal {
                Bare(icon: "ticket", title: refusal.message, key: "Again") { Task { await load() } }
            } else {
                // The shape of a shelf while it is on the way.
                LazyVGrid(columns: Self.pair, spacing: 10) {
                    ForEach(0 ..< 6, id: \.self) { _ in RoundedRectangle(cornerRadius: 16).fill(Look.deck).frame(height: 230) }
                }
                .accessibilityHidden(true)
            }
        }
        .task(id: player?.card?.handle) { await load() }
        .sheet(item: $picked, onDismiss: follow) { item in
            // The shelf's own copy, so what a purchase changed shows at once.
            ItemSheet(item: items?.first { $0.id == item.id } ?? item, player: player, wallet: wallet, changed: load) { path in
                next = path
                picked = nil
            }
        }
    }

    private static let pair = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]

    @ViewBuilder
    private var purse: some View {
        if let balance = wallet?.balance ?? player?.tickets {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 10) {
                    Pixels("ticket", size: 27)
                    Text(balance.said).font(Look.display(32)).monospacedDigit().contentTransition(.numericText())
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Your tickets: \(balance.said)")
                if let today = wallet?.today {
                    Text("\(today.earned) of \(today.cap) earned by playing today").font(Look.text(.subheadline, .heavy))
                }
            }
            .animation(.default, value: balance)
        } else if session.who == .nobody {
            Button("Sign in") { router.open("/signin?next=/shop") }
                .buttonStyle(Pill(face: Color(hex: room.ink), ink: Color(hex: room.color)))
        }
    }

    @ViewBuilder
    private func shelves(_ items: [ShopItem]) -> some View {
        let offered = Art.shelves.filter { option in option.key == "all" || items.contains { $0.shelves.contains(option.key) } }
        // A shelf can empty out while the page is open: fall back to everything.
        let active = offered.contains { $0.key == shelf } ? shelf : "all"
        let featured = items.filter { $0.shelves.contains("featured") }

        if active == "all", !featured.isEmpty {
            Part(title: "In the window") {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 12) {
                        ForEach(featured) { item in
                            Button { picked = item } label: { Feature(item: item) }
                                .buttonStyle(.plain)
                                .containerRelativeFrame(.horizontal) { width, _ in featured.count == 1 ? width - 32 : width - 64 }
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, 16, for: .scrollContent)
                .scrollTargetBehavior(.viewAligned)
                .padding(.horizontal, -16)
            }
        }
        if active == "all", player != nil {
            Part(title: "Streak") { FreezeOffer(bought: load) }
        }
        Part(title: "Shelves") {
            if player != nil {
                Button("Player market") { router.open("/market") }.buttonStyle(Pill.quiet(small: true))
            }
        } content: {
            Choices(options: offered, room: room, value: $shelf)
            if active == "all" {
                // Everything is a lot: it reads by kind.
                ForEach(Art.kindOrder) { kind in
                    let row = items.filter { $0.kind == kind.key }
                    if !row.isEmpty {
                        Text(kind.label).font(Look.text(.headline, .heavy)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                        grid(row)
                    }
                }
            } else {
                grid(items.filter { $0.shelves.contains(active) })
            }
        }
    }

    private func grid(_ row: [ShopItem]) -> some View {
        LazyVGrid(columns: Self.pair, spacing: 10) {
            ForEach(row) { item in
                Button { picked = item } label: { Tile(item: item) }.buttonStyle(.plain)
            }
        }
    }

    private func follow() {
        guard let path = next else { return }
        next = nil
        router.open(path)
    }

    private func load() async {
        do {
            let answer: Answer = try await API.shared.get("/api/v1/shop")
            items = answer.items
            refusal = nil
        } catch let said as Refusal {
            // Shelves already on screen stay.
            refusal = said
        } catch { return }
        guard session.who != .nobody else { return wallet = nil }
        if let now: Wallet = try? await API.shared.get("/api/v1/wallet") { wallet = now }
        await session.refresh()
    }
}

// MARK: On the shelf

/// The line under an item's name: what it costs, or why it has no price.
private struct Status: View {
    let item: ShopItem

    var body: some View {
        if item.owned == true {
            HStack(spacing: 6) { Pixels("check", size: 14); Text("Owned") }.foregroundStyle(Look.good)
        } else if let price = item.price {
            if price == 0 { Text("Free").foregroundStyle(Look.ticket) } else { Tickets(amount: price).foregroundStyle(Look.paper) }
            if let note = item.note { Text(note).font(Look.text(.footnote)).foregroundStyle(Look.dim) }
        } else {
            Text("Earned, not sold").foregroundStyle(Look.dim)
        }
    }
}

private extension ShopItem {
    var stock: String? { left.map { $0 == 0 ? "Sold out" : "\($0) left" } }
    var ends: String? { until.flatMap { When.endsIn($0) } }
    var note: String? { stock ?? ends }
}

/// The item's art, lit from behind in its rarity's color.
private struct Stage: View {
    let item: ShopItem

    var body: some View {
        ItemView(art: item.art, cover: item.kind == "banner")
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: item.kind == "banner" ? 8 : 0))
            .background {
                GeometryReader { room in
                    RadialGradient(colors: [item.tint.opacity(0.28), .clear], center: .center, startRadius: 0, endRadius: max(room.size.width, room.size.height) * 0.75)
                        .padding(-40)
                }
            }
    }
}

private struct Tile: View {
    let item: ShopItem

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.clear
                .aspectRatio(1, contentMode: .fit)
                .overlay {
                    GeometryReader { room in
                        let side = room.size.width
                        Stage(item: item)
                            .padding(.horizontal, side * (item.kind == "banner" ? 0.1 : item.kind == "title" ? 0.08 : 0.2))
                            .padding(.vertical, side * (item.kind == "banner" ? 0.27 : item.kind == "title" ? 0.08 : 0.2))
                    }
                }
                .clipped()
            VStack(alignment: .leading, spacing: 3) {
                Text(Art.rarity(item.rarity).label.uppercased()).font(Look.text(.caption2, .heavy)).foregroundStyle(item.tint)
                Text(item.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).multilineTextAlignment(.leading)
                HStack(spacing: 10) { Status(item: item) }.font(Look.text(.subheadline)).frame(minHeight: 24)
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)
            .padding(.bottom, 16)
            Spacer(minLength: 0)
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .background(Look.deck)
        .overlay(alignment: .bottom) { item.tint.frame(height: 5) }
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// A featured item, as wide as the window.
private struct Feature: View {
    let item: ShopItem

    var body: some View {
        HStack(spacing: 12) {
            Stage(item: item).frame(width: 116, height: 132)
            VStack(alignment: .leading, spacing: 6) {
                Text(item.says.uppercased()).font(Look.text(.caption2, .heavy)).foregroundStyle(item.tint)
                Text(item.name).font(Look.display(24)).foregroundStyle(Look.paper).minimumScaleFactor(0.6)
                if let words = item.description { Text(words).font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim).lineLimit(3) }
                HStack(spacing: 10) { Status(item: item) }.font(Look.text())
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .padding(18)
        .frame(maxWidth: .infinity, minHeight: 190, maxHeight: .infinity)
        .background(Look.deck)
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).strokeBorder(item.tint.opacity(0.6), lineWidth: 2))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

// MARK: One item up close

private struct ItemSheet: View {
    private enum Step { case look, confirm, done, short }
    private struct Bought: Decodable { let balance: Int }
    private struct Offer: Encodable { let expectedPrice: Int }
    private struct Wear: Encodable { let itemId: String }

    let item: ShopItem
    let player: Account?
    let wallet: Wallet?
    /// Something changed on the server: ask for the shelves again.
    let changed: () async -> Void
    /// Close, then open this path.
    let leave: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var step = Step.look
    @State private var busy = false
    @State private var error: String?
    @State private var missing = 0
    @State private var after = 0
    @State private var worn = false
    @State private var reporting = false
    @State private var reported = false
    /// One key per purchase, kept across tries: a purchase whose answer was lost is answered again, not charged again.
    @State private var key = ""

    private var price: Int { item.price ?? 0 }
    private var balance: Int { wallet?.balance ?? player?.tickets ?? 0 }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Stage(item: item)
                    .padding(.horizontal, item.kind == "banner" ? 40 : 90)
                    .padding(.vertical, item.kind == "banner" ? 46 : 20)
                    .frame(height: 200)
                    .background(Look.night)
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.says.uppercased()).font(Look.text(.caption, .heavy)).foregroundStyle(item.tint)
                    Text(item.name).font(Look.display(28)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                    if let words = item.description { Text(words).font(Look.text(.body, .semibold)).foregroundStyle(Look.dim) }
                }
                facts
                if let tried {
                    BigCard(card: tried.card, banner: tried.banner, caption: worn ? "You, wearing it" : "How you would look")
                }
                if let error { Notice(text: error, tone: .bad) }
                action.disabled(busy)
                report
            }
            .padding(16)
            .padding(.top, 12)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(Look.deck.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
        .interactiveDismissDisabled(busy)
        .sensoryFeedback(.success, trigger: step) { _, now in now == .done }
    }

    /// The player's own card with this item on. Kinds that are not worn on it show nothing.
    private var tried: (card: Card, banner: ItemArt?)? {
        guard var card = player?.card, item.slot != nil else { return nil }
        switch (item.kind, item.art) {
        case ("frame", _):
            card.frame = item.art
            return (card, nil)
        case ("title", .title(let text, _)):
            card.title = text
            return (card, nil)
        case ("banner", _):
            return (card, item.art)
        default:
            return nil
        }
    }

    @ViewBuilder
    private var facts: some View {
        let said = [
            item.gameId == "quad" ? "For Quad" : nil, item.stock, item.ends,
            item.kind == "emblem" ? "Flown by a crew you lead" : nil, item.kind == "collectible" ? "For keeping, not wearing" : nil,
        ].compactMap { $0 }
        if let maker = item.creator {
            Button("Made by @\(maker)") { leave("/u/\(maker)") }.buttonStyle(Pill.quiet(small: true))
        }
        if !said.isEmpty {
            HStack(spacing: 8) {
                ForEach(said, id: \.self) { fact in
                    Text(fact).font(Look.text(.footnote)).foregroundStyle(Look.paper)
                        .padding(.horizontal, 11).padding(.vertical, 5)
                        .background(Look.deck2, in: Capsule())
                }
            }
        }
    }

    @ViewBuilder
    private var action: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch step {
            case .done:
                done("\(item.name) is yours.")
                if price > 0 { Text("You have \(after.said) tickets left.").font(Look.text()).foregroundStyle(Look.dim) }
                equip
                Button("Keep shopping") { dismiss() }.buttonStyle(Pill.quiet(wide: true))
            case .confirm:
                sum
                Button(busy ? "Buying…" : price == 0 ? "Confirm" : "Confirm, spend \(price.said)") { Task { await buy() } }.buttonStyle(Pill(wide: true))
                Button("Back") { step = .look }.buttonStyle(Pill.quiet(wide: true))
            case .short:
                Notice(text: "You need \(missing.said) more \(missing == 1 ? "ticket" : "tickets").", tone: .bad)
                if let ways = wallet?.earn, !ways.isEmpty {
                    Text("Ways to earn").font(Look.text(.headline, .heavy)).foregroundStyle(Look.paper)
                    ForEach(ways) { way in
                        HStack {
                            Text(way.label)
                            Spacer()
                            Tickets(amount: way.tickets, sign: true)
                        }
                        .font(Look.text()).foregroundStyle(Look.paper)
                    }
                }
                Button("Find a game") { leave("/arcade") }.buttonStyle(Pill(wide: true))
                Button("Back") { step = .look }.buttonStyle(Pill.quiet(wide: true))
            case .look:
                offer
            }
        }
    }

    @ViewBuilder
    private var offer: some View {
        if item.owned == true {
            done("You own this.")
            equip
            Button("Open your locker") { leave("/locker") }.buttonStyle(Pill.quiet(wide: true))
        } else if item.price == nil {
            Notice(text: "Earned, not sold." + (item.earnedBy.map { " \($0)." } ?? ""))
        } else if item.left == 0 {
            Notice(text: "Sold out.")
        } else if player == nil {
            Text("Sign in to buy this. Tickets come from playing.").font(Look.text()).foregroundStyle(Look.dim)
            Button("Sign in") { leave("/signin?next=/shop") }.buttonStyle(Pill(wide: true))
        } else {
            Button(action: begin) {
                if price == 0 { Text("Get it free") } else {
                    HStack(spacing: 8) {
                        Text("Buy for")
                        Tickets(amount: price, icon: Look.ink)
                    }
                }
            }
            .buttonStyle(Pill(wide: true))
        }
    }

    @ViewBuilder
    private var equip: some View {
        if item.slot != nil {
            if worn { Notice(text: "You are wearing it.", tone: .good) } else {
                Button(busy ? "Putting it on…" : "Wear it now") { Task { await wear() } }.buttonStyle(Pill(wide: true))
            }
        }
    }

    private var sum: some View {
        VStack(spacing: 0) {
            line("Your tickets", balance.said)
            line(item.name, price == 0 ? "Free" : "− \(price.said)")
            line("After", (balance - price).said, last: true)
        }
        .padding(.horizontal, 14)
        .background(Look.night, in: RoundedRectangle(cornerRadius: 14))
    }

    private func line(_ name: String, _ amount: String, last: Bool = false) -> some View {
        HStack {
            Text(name).foregroundStyle(last ? Look.paper : Look.dim)
            Spacer(minLength: 12)
            Text(amount).monospacedDigit().foregroundStyle(Look.paper)
        }
        .font(Look.text(.body, last ? .heavy : .bold))
        .padding(.vertical, 12)
        .overlay(alignment: .bottom) { if !last { Look.line.frame(height: 2) } }
        .accessibilityElement(children: .combine)
    }

    private func done(_ words: String) -> some View {
        HStack(spacing: 10) {
            Pixels("check", size: 22).foregroundStyle(Look.good)
            Text(words).font(Look.display(20)).foregroundStyle(Look.paper)
        }
    }

    /// A student made this one: anyone but its maker can flag it for staff to look at.
    @ViewBuilder
    private var report: some View {
        if let maker = item.creator, let me = player?.card?.handle, me != maker {
            if reported { Notice(text: "Report sent. A moderator will look at \(item.name).", tone: .good) } else {
                Button("Report this item") { reporting = true }
                    .font(Look.text(.footnote)).foregroundStyle(Look.dim).underline()
                    .frame(minHeight: 44)
                    .confirmationDialog("What is wrong with \(item.name)?", isPresented: $reporting, titleVisibility: .visible) {
                        ForEach(Report.item) { reason in
                            Button(reason.label) { Task { await flag(reason.key) } }
                        }
                    }
            }
        }
    }

    // MARK: What the keys do

    private func begin() {
        error = nil
        guard price <= balance else {
            missing = price - balance
            step = .short
            return
        }
        key = UUID().uuidString.lowercased()
        step = .confirm
    }

    private func attempt(_ work: () async throws -> Void) async -> Refusal? {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await work()
            return nil
        } catch let refusal as Refusal {
            return refusal
        } catch {
            return .unread
        }
    }

    private func buy() async {
        let refusal = await attempt {
            let bought: Bought = try await API.shared.send("POST", "/api/v1/shop/\(item.id.escaped)/buy", body: Offer(expectedPrice: price), headers: ["Idempotency-Key": key])
            after = bought.balance
        }
        guard let refusal else {
            step = .done
            return await changed()
        }
        if refusal.details.reason == "insufficient" {
            missing = max(1, (refusal.details.price ?? price) - (refusal.details.balance ?? balance))
            step = .short
        } else {
            error = refusal.message
        }
        // The shelf moved: a price, the last one, or its closing time.
        if refusal.status == 409 || refusal.status == 410 { await changed() }
    }

    private func wear() async {
        guard let slot = item.slot else { return }
        let refusal = await attempt {
            let _: Nothing = try await API.shared.send("PUT", "/api/v1/locker/equipped/\(slot.escaped)", body: Wear(itemId: item.id))
        }
        error = refusal?.message
        guard refusal == nil else { return }
        worn = true
        await changed()
    }

    private func flag(_ reason: String) async {
        let refusal = await attempt { try await Report.send("item", item.id, reason) }
        error = refusal?.message
        reported = refusal == nil
    }
}

/// Telling the moderators about something a player made (docs/API.md, reports).
enum Report {
    private struct Command: Encodable {
        let targetType: String
        let target: String
        let reason: String
    }

    static let item: [Art.Named] = Art.reasons.filter { $0.key != "name" }

    @MainActor
    static func send(_ type: String, _ target: String, _ reason: String) async throws {
        let _: Nothing = try await API.shared.send("POST", "/api/v1/reports/content", body: Command(targetType: type, target: target, reason: reason))
    }
}

// MARK: The freeze counter

struct FreezeOffer: View {
    private struct Streak: Decodable {
        let freezes: Int
        let maxFreezes: Int
        let freezePrice: Int
    }
    private struct Bought: Decodable {
        let freezes: Int
        let balance: Int
    }
    private struct Offer: Encodable { let expectedPrice: Int }

    let bought: () async -> Void
    @State private var streak: Streak?
    @State private var confirming = false
    @State private var busy = false
    @State private var said: Notice?
    @State private var key = ""

    private static let ice = Color(hex: 0x51E9F4)

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let streak {
                HStack(alignment: .top, spacing: 16) {
                    Pixels("snow", size: 45)
                        .foregroundStyle(Self.ice)
                        .frame(width: 72, height: 72)
                        .background(Self.ice.opacity(0.14), in: RoundedRectangle(cornerRadius: 16))
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Streak freeze").font(Look.text(.headline, .heavy)).foregroundStyle(Look.paper)
                        Text("Covers one missed day, used automatically on your next play. Hold up to \(streak.maxFreezes).")
                            .font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim)
                        HStack(spacing: 8) {
                            ForEach(0 ..< streak.maxFreezes, id: \.self) { place in
                                let held = place < streak.freezes
                                Pixels("snow", size: 16)
                                    .foregroundStyle(held ? Self.ice : Look.line)
                                    .frame(width: 32, height: 32)
                                    .background(held ? Self.ice.opacity(0.2) : .clear, in: RoundedRectangle(cornerRadius: 8))
                                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(held ? Self.ice : Look.line, style: StrokeStyle(lineWidth: 2, dash: held ? [] : [4, 3])))
                            }
                        }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("\(streak.freezes) of \(streak.maxFreezes) freezes held")
                    }
                }
                keys(streak)
                if let said { said }
            } else {
                Color.clear.frame(height: 130).accessibilityHidden(true)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Look.deck)
        .overlay(alignment: .bottom) { Self.ice.frame(height: 5) }
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .task { await load() }
    }

    @ViewBuilder
    private func keys(_ streak: Streak) -> some View {
        if streak.freezes >= streak.maxFreezes {
            Text("You hold \(streak.maxFreezes), the most.").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
        } else if confirming {
            HStack(spacing: 10) {
                Button(busy ? "Buying…" : "Confirm, spend \(streak.freezePrice.said)") { Task { await buy(streak) } }.buttonStyle(Pill(small: true))
                Button("Back") { confirming = false }.buttonStyle(Pill.quiet(small: true))
            }
            .disabled(busy)
        } else {
            Button {
                key = UUID().uuidString.lowercased()
                said = nil
                confirming = true
            } label: {
                HStack(spacing: 8) {
                    Text("Buy for")
                    Tickets(amount: streak.freezePrice, icon: Look.ink)
                }
            }
            .buttonStyle(Pill(small: true))
        }
    }

    private func load() async {
        if let now: Streak = try? await API.shared.get("/api/v1/streak") { streak = now }
    }

    private func buy(_ streak: Streak) async {
        busy = true
        defer { busy = false }
        do {
            let answer: Bought = try await API.shared.send("POST", "/api/v1/streak/freezes", body: Offer(expectedPrice: streak.freezePrice), headers: ["Idempotency-Key": key])
            said = Notice(text: "Bought. You hold \(answer.freezes) of \(streak.maxFreezes), and have \(answer.balance.said) tickets left.", tone: .good)
            confirming = false
        } catch let refusal as Refusal {
            said = Notice(text: refusal.message, tone: .bad)
            // No answer, or a server error, may still have charged: the same key asks about this purchase again.
            if (400 ..< 500).contains(refusal.status) { confirming = false }
        } catch { return }
        await load()
        await bought()
    }
}
