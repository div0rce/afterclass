// The row of counters across the top of the shop, in Swift: everything that is bought, sold or made stands in it
// (docs/FRONTEND.md §9d-3). The shelves and the locker are drawn in Swift and have it here; the other counters are
// the site's own pages, which draw the same row themselves. Which ones there are is written from the site's list
// (`Rules/Counters.swift`).
import SwiftUI

struct ShopRow: View {
    /// The room the player is in.
    let here: String
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session

    private var open: [ShopCounter] {
        var market = false
        if case .player(let account) = session.who { market = account.market == true }
        return ShopCounter.open(market: market, here: here)
    }

    var body: some View {
        ScrollViewReader { row in
            ScrollView(.horizontal) {
                HStack(spacing: 8) { ForEach(open) { key($0) } }.padding(.horizontal, 12)
            }
            .scrollIndicators(.hidden)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            // The counter they are at is in sight, however narrow the phone, also once a counter that came later
            // (Resale, when the account is known) has pushed it along.
            .onChange(of: open.map(\.id), initial: true) { Task { row.scrollTo(here, anchor: .center) } }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("The shop's counters")
    }

    private func key(_ counter: ShopCounter) -> some View {
        let room = Art.room(counter.room)
        let on = counter.room == here
        return Button { if !on { router.along(to: counter.path) } } label: {
            HStack(spacing: 8) {
                Pixels(room.icon, size: 16).foregroundStyle(Color(hex: on ? room.ink : room.color))
                Text(counter.label).font(Look.text(.subheadline, .heavy)).fixedSize()
            }
            .foregroundStyle(on ? Color(hex: room.ink) : Look.paper)
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .background(on ? Color(hex: room.color) : Look.deck, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
        .id(counter.room)
    }
}

extension Router {
    /// To another counter of the shop, in the place of this one: back still leads out of the shop.
    func along(to path: String) {
        guard let url = URL(string: "https://\(site.root)\(path)") else { return }
        let next = Drawn.has(url.path) ? Page(path: url.path, query: url.query, spot: url.fragment) : Page(path: url.path, query: url.query, web: url)
        trails[tab] = (trails[tab] ?? []).along(to: next)
    }
}
