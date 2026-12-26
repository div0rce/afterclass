// The tray a thing in the shop comes up on: what it looks like on you or on its shelf, its price, and the keys
// that buy it (apps/web/src/platform/shop-tray.tsx, docs/FRONTEND.md §9d-3). Buying takes two presses. The app
// sends the price the player was shown, and the server charges its own or refuses when the two differ.
import SwiftUI

struct ShopTray: View {
    /// Nothing when the freeze is on it.
    let item: ShopItem?
    let freeze: Freeze?
    let player: Account?
    /// Nothing for a visitor.
    let tickets: Int?
    let earn: [Wallet.Way]
    let now: Date
    /// Something changed on the server: ask for the shelves again.
    let changed: () async -> Void
    /// Put the tray away, then open this path.
    let leave: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var height: CGFloat = 420
    /// What the home bar takes under the tray, which its height does not count.
    @State private var under: CGFloat = 0
    @State private var busy = false

    var body: some View {
        ScrollView {
            Group {
                if let item {
                    Offer(item: item, player: player, tickets: tickets, earn: earn, now: now, busy: $busy, changed: changed, leave: leave)
                } else if let freeze {
                    IceOffer(freeze: freeze, tickets: tickets, earn: earn, busy: $busy, changed: changed, leave: leave)
                }
            }
            .padding(.bottom, max(4, 20 - under))
            .background {
                // The tray is as tall as what is on it.
                GeometryReader { size in
                    Color.clear
                        .onAppear { height = size.size.height }
                        .onChange(of: size.size.height) { _, now in height = now }
                }
            }
        }
        .background {
            GeometryReader { glass in
                Color.clear
                    .onAppear { under = glass.safeAreaInsets.bottom }
                    .onChange(of: glass.safeAreaInsets.bottom) { _, now in under = now }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollIndicators(.hidden)
        .overlay(alignment: .top) {
            Capsule().fill(Look.paper).frame(width: 40, height: 4)
                .padding(2).background(Look.ink, in: Capsule())
                .padding(.top, 6)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .overlay(alignment: .topTrailing) {
            Button { dismiss() } label: {
                Pixels("cross", size: 16).foregroundStyle(Look.paper)
                    .frame(width: 44, height: 44)
                    .background(Look.ink, in: RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(.plain)
            .padding(8)
            .accessibilityLabel("Close")
        }
        .presentationDetents([.height(height)])
        .presentationDragIndicator(.hidden)
        .presentationCornerRadius(24)
        .presentationBackground(Look.deck)
        .interactiveDismissDisabled(busy)
    }
}

// MARK: A thing from the shelves

private struct Offer: View {
    private struct Bought: Decodable { let balance: Int }
    private struct Wear: Encodable { let itemId: String }

    let item: ShopItem
    let player: Account?
    let tickets: Int?
    let earn: [Wallet.Way]
    let now: Date
    @Binding var busy: Bool
    let changed: () async -> Void
    let leave: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var till = Till()
    @State private var putting = false
    @State private var worn = false
    @State private var error = ""
    @State private var reporting = false
    @State private var reported = false

    private var price: Int { item.price ?? 0 }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            OnShow(item: item, card: player?.card)
            VStack(alignment: .leading, spacing: 16) {
                Says(name: item.name, line: item.description) {
                    Text(item.rank).foregroundStyle(Color(hex: Art.rarity(item.rarity).color))
                    if let left = item.left, left > 0 { Text("\(left.said) left") }
                    if let until = item.until, let ends = Store.closing(until, now) { Text(ends) }
                    if let maker = item.creator {
                        Button("by @\(maker)") { leave("/u/\(maker.escaped)") }.buttonStyle(.plain).foregroundStyle(Look.paper)
                    }
                }
                let wrong = error.isEmpty ? till.error : error
                if !wrong.isEmpty { Word(text: wrong, tone: .bad).id(wrong) }
                keys
                report
            }
            .padding(.horizontal, 16)
        }
        .modifier(Felt(till: till))
        .onChange(of: till.busy || putting) { _, now in busy = now }
        #if DEBUG
        .onAppear { if Rehearsal.part == "sure" { _ = till.press(price: price, tickets: tickets ?? 0) } }
        #endif
    }

    @ViewBuilder
    private var keys: some View {
        if till.step == .done || item.owned == true {
            Word(text: worn ? "You are wearing it." : till.step == .done ? "It's yours. \(till.left.said) tickets left." : "Yours.", tone: .good).id(worn)
            HStack(spacing: 12) {
                Button("Done") { dismiss() }.buttonStyle(ShopKey(quiet: !worn, wide: true))
                if !worn {
                    switch item.home {
                    case .worn:
                        Button(putting ? "Putting it on…" : "Wear it") { Task { await wear() } }.buttonStyle(ShopKey(wide: true)).disabled(putting)
                    case .page(let path, let label):
                        Button(label) { leave(path) }.buttonStyle(ShopKey(wide: true)).layoutPriority(1)
                    }
                }
            }
        } else if item.price == nil {
            Word(text: "Earned, not sold." + (item.earnedBy.map { " \($0)." } ?? ""))
        } else if item.left == 0 {
            Word(text: "Sold out.")
        } else {
            if player != nil, item.isRoomy, till.step == .look {
                Button("Try it in your room") { leave("/room?try=\(item.id.escaped)") }.buttonStyle(ShopKey(quiet: true, wide: true))
            }
            Counter(till: $till, price: price, tickets: tickets, earn: earn, changed: changed, leave: leave) { key in
                let bought: Bought = try await API.shared.send("POST", "/api/v1/shop/\(item.id.escaped)/buy", body: Offered(expectedPrice: price), headers: ["Idempotency-Key": key])
                return bought.balance
            }
        }
    }

    /// A student made this one: anyone but its maker can flag it for staff to look at.
    @ViewBuilder
    private var report: some View {
        if let maker = item.creator, let me = player?.card?.handle, me != maker {
            if reported { Word(text: "Report sent. A moderator will look at \(item.name).", tone: .good) } else {
                Button { reporting = true } label: {
                    Text("Report this item").underline().font(Look.text(.footnote)).foregroundStyle(Look.dim)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .confirmationDialog("What is wrong with \(item.name)?", isPresented: $reporting, titleVisibility: .visible) {
                    ForEach(Report.item) { reason in
                        Button(reason.label) { Task { await flag(reason.key) } }
                    }
                }
            }
        }
    }

    private func wear() async {
        guard let slot = item.slot else { return }
        putting = true
        error = ""
        defer { putting = false }
        do {
            let _: Nothing = try await API.shared.send("PUT", "/api/v1/locker/equipped/\(slot.escaped)", body: Wear(itemId: item.id))
            worn = true
        } catch let said as Refusal {
            error = said.message
            return
        } catch { return }
        await changed()
    }

    private func flag(_ reason: String) async {
        error = ""
        do {
            try await Report.send("item", item.id, reason)
            reported = true
        } catch let said as Refusal { error = said.message } catch {}
    }
}

/// The price the player was shown, sent with every purchase.
private struct Offered: Encodable { let expectedPrice: Int }

// MARK: The streak freeze

private struct IceOffer: View {
    private struct Bought: Decodable { let balance: Int }

    let freeze: Freeze
    let tickets: Int?
    let earn: [Wallet.Way]
    @Binding var busy: Bool
    let changed: () async -> Void
    let leave: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var till = Till()

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Stood { Pixels("snow", size: 108).foregroundStyle(Ice.color) }
            VStack(alignment: .leading, spacing: 16) {
                Says(name: "Streak freeze", line: "Covers one missed day, by itself.") { Text("You hold \(freeze.freezes) of \(freeze.maxFreezes)") }
                if !till.error.isEmpty { Word(text: till.error, tone: .bad).id(till.error) }
                if till.step == .done || freeze.full {
                    Word(text: till.step == .done ? "It's yours. \(till.left.said) tickets left." : "You hold \(freeze.maxFreezes), the most.", tone: .good)
                    Button("Done") { dismiss() }.buttonStyle(ShopKey(wide: true))
                } else {
                    Counter(till: $till, price: freeze.freezePrice, tickets: tickets, earn: earn, changed: changed, leave: leave) { key in
                        let bought: Bought = try await API.shared.send("POST", "/api/v1/streak/freezes", body: Offered(expectedPrice: freeze.freezePrice), headers: ["Idempotency-Key": key])
                        return bought.balance
                    }
                }
            }
            .padding(.horizontal, 16)
        }
        .modifier(Felt(till: till))
        .onChange(of: till.busy) { _, now in busy = now }
    }
}

// MARK: Buying

/// The price and one key; then the key that spends. The second is never where the first was, so a quick double
/// tap lands on Back.
private struct Counter: View {
    @Binding var till: Till
    let price: Int
    let tickets: Int?
    let earn: [Wallet.Way]
    let changed: () async -> Void
    let leave: (String) -> Void
    /// Asks the server for it under this key, and answers with what is left.
    let buy: (String) async throws -> Int

    var body: some View {
        if let tickets {
            switch till.step {
            case .sure:
                Word(text: "You have \(tickets.said). After, \((tickets - price).said).")
                HStack(spacing: 12) {
                    Button(till.busy ? "Buying…" : "Spend \(price.said)") { Task { await spend() } }.buttonStyle(ShopKey(wide: true))
                    Button("Back") { till.back() }.buttonStyle(ShopKey(quiet: true, wide: true))
                }
                .disabled(till.busy)
            case .short:
                short
            case .look, .done:
                HStack(spacing: 12) {
                    bill
                    Button(till.busy ? "Buying…" : price == 0 ? "Get it" : "Buy") {
                        if till.press(price: price, tickets: tickets) { Task { await spend() } }
                    }
                    .buttonStyle(ShopKey(wide: true))
                    .disabled(till.busy)
                }
            }
        } else {
            HStack(spacing: 12) {
                bill
                Button("Sign in") { leave("/signin?next=/shop") }.buttonStyle(ShopKey(wide: true))
            }
        }
    }

    private var bill: some View {
        HStack(spacing: 8) {
            if price == 0 { Text("Free").font(Look.text(.body, .heavy)) } else {
                Pixels("ticket", size: 24).foregroundStyle(Look.ticket)
                Text(price.said).font(Look.display(24)).lineLimit(1).minimumScaleFactor(0.6)
            }
        }
        .foregroundStyle(Look.paper)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(price == 0 ? "Free" : "\(price.said) \(price == 1 ? "ticket" : "tickets")")
    }

    /// Not enough: how many are missing, what pays the most, and the way to it.
    @ViewBuilder
    private var short: some View {
        Word(text: "You need \(till.missing.said) more \(till.missing == 1 ? "ticket" : "tickets").")
        if !earn.isEmpty {
            VStack(spacing: 0) {
                ForEach(earn.sorted { $0.tickets > $1.tickets }.prefix(3)) { way in
                    HStack(spacing: 16) {
                        Text(way.label)
                        Spacer(minLength: 0)
                        Tickets(amount: way.tickets, sign: true)
                    }
                    .font(Look.text()).foregroundStyle(Look.paper)
                    .frame(minHeight: 44)
                    .overlay(alignment: .bottom) { Look.line.frame(height: 2) }
                    .accessibilityElement(children: .combine)
                }
            }
        }
        Text("Tickets come from playing. Tickets are not sold on their own.")
            .font(Look.text(.body, .medium)).foregroundStyle(Look.paper)
            .fixedSize(horizontal: false, vertical: true)
        HStack(spacing: 12) {
            Button("Back") { till.back() }.buttonStyle(ShopKey(quiet: true, wide: true))
            Button("Find a game") { leave("/arcade") }.buttonStyle(ShopKey(wide: true))
        }
    }

    private func spend() async {
        // Two taps in one breath are one purchase.
        guard !till.busy else { return }
        let key = till.spend(new: UUID().uuidString.lowercased())
        do {
            till.bought(balance: try await buy(key))
        } catch let said as Refusal {
            till.refused(said.status, said.message, reason: said.details.reason, price: said.details.price, balance: said.details.balance)
            // The shelf may have moved: a price, the last one, or its closing time.
            guard Till.settles(said.status) else { return }
        } catch { return till.dropped() }
        await changed()
    }
}

/// A purchase is felt: won, short, or refused.
private struct Felt: ViewModifier {
    let till: Till

    func body(content: Content) -> some View {
        content
            .sensoryFeedback(.success, trigger: till.step) { _, now in now == .done }
            .sensoryFeedback(.warning, trigger: till.step) { _, now in now == .short }
            .sensoryFeedback(.error, trigger: till.error) { _, now in !now.isEmpty }
    }
}

// MARK: What is on it

/// The top of the tray is the piece of shelf the thing was taken from.
private struct Stood<Thing: View>: View {
    @ViewBuilder let thing: Thing

    var body: some View {
        VStack(spacing: 0) {
            thing.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            Look.paper.frame(height: 4)
            Color(hex: 0xB9B8C9).frame(height: 12)
        }
        .frame(height: 188)
        .background(Look.deck2)
    }
}

/// Up close: on you when it is worn, in front of the banner, over your name; on its shelf when it is not.
private struct OnShow: View {
    let item: ShopItem
    let card: Card?

    var body: some View {
        if let card, ["frame", "title", "banner"].contains(item.kind) { mirror(card) } else {
            Stood { Good(art: item.art, kind: item.kind, card: card, w: 192, h: 128) }
        }
    }

    private func mirror(_ card: Card) -> some View {
        var on = card
        var color = Look.ticket
        if item.kind == "frame" { on.frame = item.art }
        if case .title(let text, let own) = item.art {
            on.title = text
            if let own { color = Color(hex: own) }
        }
        return VStack(spacing: 0) {
            Color.clear
                .overlay { if item.kind == "banner" { ItemView(art: item.art, cover: true) } }
                .clipped()
                .overlay(alignment: .bottom) { Avatar(card: on, size: 112).padding(.bottom, 12) }
                .frame(height: 148)
            HStack(spacing: 12) {
                Text(on.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                if let title = on.title { Text(title).font(Look.display(16)).foregroundStyle(color) }
            }
            .lineLimit(1).minimumScaleFactor(0.5)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: 40, maxHeight: 40)
            .background(Look.ink)
        }
        .background(Look.deck2)
        .accessibilityElement(children: .combine)
    }
}

/// Its name, what it is in a word, and what there is to know about it.
private struct Says<Facts: View>: View {
    let name: String
    let line: String?
    @ViewBuilder let facts: Facts

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(name).font(Look.display(24)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { facts.fixedSize() }
                VStack(alignment: .leading, spacing: 4) { facts }
            }
            .font(Look.text()).foregroundStyle(Look.dim)
            if let line { Text(line).font(Look.text(.body, .medium)).foregroundStyle(Look.paper) }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// What just happened, or what stands in the way. Read out when it appears.
private struct Word: View {
    enum Tone { case plain, good, bad }
    let text: String
    var tone = Tone.plain

    var body: some View {
        HStack(spacing: 8) {
            if tone == .good { Pixels("check", size: 18).foregroundStyle(Look.good) }
            Text(text).foregroundStyle(tone == .bad ? Look.bad : Look.paper)
        }
        .font(Look.text(.body, .heavy))
        .fixedSize(horizontal: false, vertical: true)
        .onAppear { AccessibilityNotification.Announcement(text).post() }
    }
}
