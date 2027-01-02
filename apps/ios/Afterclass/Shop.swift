// The shop, in Swift: a row of aisles, the aisles side by side to swipe through, and in each one the goods on
// shelves with their price hung under them. A tap brings a thing up on the tray (ShopTray.swift). The same
// place as the site's /shop (docs/FRONTEND.md §9d-3); what stands where is `Rules/Store.swift`. Every price,
// count and closing time is what the server sent (docs/ECONOMY.md).
import SwiftUI

struct ShopItem: Decodable, Stocked {
    let id: String
    let kind: String
    let name: String
    let description: String?
    let rarity: String
    let price: Int?
    let art: ItemArt
    let creator: String?
    let owned: Bool?
    let left: Int?
    let until: String?
    let earnedBy: String?
    /// Where it is worn. Nothing for what is kept, stood in a room, or flown by a crew.
    let slot: String?
    let shelves: [String]
}

struct Wallet: Decodable {
    struct Way: Decodable, Identifiable {
        let id: String
        let label: String
        let tickets: Int
    }
    let balance: Int
    let earn: [Way]
}

/// The streak freeze, as the shop sells it (GET /api/v1/streak).
struct Freeze: Decodable {
    let freezes: Int
    let maxFreezes: Int
    let freezePrice: Int
    var full: Bool { freezes >= maxFreezes }
}

struct Shop: View {
    private struct Answer: Decodable { let items: [ShopItem] }

    /// What the address named: a thing, an aisle, or the freeze for the streak card's way here (`Store.asked`).
    var spot: String?

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var calm
    @State private var items: [ShopItem]?
    @State private var wallet: Wallet?
    @State private var freeze: Freeze?
    @State private var refusal: Refusal?
    /// Read once with every answer, so nothing on a shelf counts down under a thumb.
    @State private var now = Date()
    @State private var aisle: String? = "window"
    @State private var held: Held?
    /// Where a key on the tray leads, once the tray is down.
    @State private var next: String?
    @State private var arrived = false

    private var player: Account? { if case .player(let account) = session.who { account } else { nil } }
    /// Nothing for a visitor, who has none to spend.
    private var tickets: Int? { player.map { wallet?.balance ?? $0.tickets ?? 0 } }

    var body: some View {
        GeometryReader { glass in
            VStack(spacing: 0) {
                top
                ShopRow(here: "shop").padding(.bottom, 8)
                if let items, !items.isEmpty || freeze != nil {
                    let stock = Store.stock(items)
                    Aisles(aisles: stock.map(\.aisle), at: aisle ?? "window", go: go)
                    floor(stock, leaving: Store.leaving(items), under: glass.safeAreaInsets.bottom)
                } else if items != nil {
                    Closed(line: "Being stocked. Come back soon.")
                } else if let refusal {
                    Closed(line: refusal.message.isEmpty ? "The shop didn't open." : refusal.message) { Task { await load() } }
                } else {
                    Closed()
                }
            }
        }
        .background(Look.night.ignoresSafeArea())
        .overlay(alignment: .bottomLeading) { BackKey { dismiss() }.padding(16) }
        .toolbar(.hidden, for: .navigationBar)
        .background(SwipeBack())
        .task(id: player?.card?.handle) {
            // The shelves may have stood before it was known who is looking.
            arrive()
            await load()
        }
        .sheet(item: $held, onDismiss: follow) { held in
            // The shelf's own copy, so what a purchase changed shows at once; the one it opened on if the last one just sold.
            ShopTray(
                item: held.id == Store.freeze ? nil : items?.first { $0.id == held.id } ?? held.item, freeze: freeze, player: player,
                tickets: tickets, earn: wallet?.earn ?? [], now: now, changed: load
            ) { path in
                next = path
                self.held = nil
            }
        }
    }

    // MARK: Over the shelves

    private var top: some View {
        HStack(spacing: 12) {
            Text(Art.room("shop").label.uppercased())
                .font(Look.display(24)).foregroundStyle(Look.paper)
                .lineLimit(1).minimumScaleFactor(0.6)
                .accessibilityLabel(Art.room("shop").label)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            if let tickets {
                HStack(spacing: 8) {
                    Pixels("ticket", size: 18)
                    Text(tickets.said).font(Look.text(.body, .heavy)).monospacedDigit().contentTransition(.numericText())
                }
                .foregroundStyle(Look.ink)
                .padding(.horizontal, 14)
                .frame(minHeight: 40)
                .background(Look.ticket, in: Capsule())
                .fixedSize()
                .animation(.default, value: tickets)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Your tickets: \(tickets.said)")
            } else if session.who == .nobody {
                Button("Sign in") { router.open("/signin?next=/shop") }.buttonStyle(Pill(small: true))
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .frame(minHeight: 52)
    }

    /// The aisles side by side, one to a swipe.
    private func floor(_ stock: [(aisle: Aisle, items: [ShopItem])], leaving: [ShopItem], under: CGFloat) -> some View {
        GeometryReader { room in
            ScrollView(.horizontal) {
                HStack(spacing: 0) {
                    ForEach(stock, id: \.aisle.key) { here in
                        ScrollView(.vertical) {
                            VStack(spacing: 0) {
                                if here.aisle.key == "window" {
                                    ShopWindow(items: here.items, card: player?.card, tickets: tickets, now: now, open: open)
                                    // Nothing to stand on them, no boards.
                                    if !leaving.isEmpty || freeze != nil {
                                        Boards(freeze: freeze, items: leaving, card: player?.card, tickets: tickets, now: now, width: room.size.width, under: under, open: open)
                                    }
                                } else {
                                    Boards(freeze: nil, items: here.items, card: player?.card, tickets: tickets, now: now, width: room.size.width, under: under, open: open)
                                }
                            }
                            .frame(width: room.size.width)
                            .frame(minHeight: room.size.height, alignment: .top)
                        }
                        .scrollIndicators(.hidden)
                        .refreshable { await load() }
                        .overlay(alignment: .bottom) {
                            if here.aisle.key == "students" { more("Draw your own", "/workshop", under) }
                            if here.aisle.key == Store.yours { more("Open your locker", "/locker", under) }
                        }
                        .frame(width: room.size.width, height: room.size.height)
                        .accessibilityHidden(here.aisle.key != aisle)
                        .id(here.aisle.key)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $aisle)
            .scrollIndicators(.hidden)
        }
        .ignoresSafeArea(.container, edges: .bottom)
        .sensoryFeedback(.selection, trigger: aisle)
        // An aisle that emptied while the player was in it.
        .onChange(of: stock.map(\.aisle.key)) { _, keys in
            if let here = aisle, !keys.contains(here) { aisle = "window" }
        }
    }

    /// The key at the foot of an aisle that leads on to another counter.
    private func more(_ words: String, _ path: String, _ under: CGFloat) -> some View {
        Button(words) { router.along(to: path) }.buttonStyle(ShopKey()).padding(.bottom, under + 16)
    }

    // MARK: What a tap does

    /// Only a step to the next aisle is walked: a jump across the store is a cut, not a blur of shelves.
    private func go(_ key: String) {
        let keys = Store.stock(items ?? []).map(\.aisle.key)
        let step = abs((keys.firstIndex(of: key) ?? 0) - (keys.firstIndex(of: aisle ?? "window") ?? 0))
        if step == 1, !calm { withAnimation(.snappy(duration: 0.3)) { aisle = key } } else { aisle = key }
    }

    private func open(_ id: String) { held = Held(id: id, item: items?.first { $0.id == id }) }

    private func follow() {
        guard let path = next else { return }
        next = nil
        router.open(path)
    }

    /// The shelves, the purse and the freeze are asked for together and stand up together: a freeze that came
    /// later would push its neighbours along the shelf.
    private func load() async {
        let visitor = session.who == .nobody
        async let purse: Wallet? = own("/api/v1/wallet")
        async let ice: Freeze? = own("/api/v1/streak")
        do {
            let answer: Answer = try await API.shared.get("/api/v1/shop")
            let (mine, block) = await (purse, ice)
            guard !Task.isCancelled else { return }
            wallet = visitor ? nil : mine ?? wallet
            freeze = visitor ? nil : block ?? freeze
            now = Date()
            items = answer.items
            refusal = nil
        } catch let said as Refusal {
            // Shelves already on screen stay.
            refusal = said
        } catch { return }
        arrive()
        if !visitor { await session.refresh() }
    }

    /// Something of the player's own: nothing for a visitor, or when it did not come.
    private func own<Mine: Decodable>(_ path: String) async -> Mine? {
        guard session.who != .nobody else { return nil }
        return try? await API.shared.get(path)
    }

    /// Once, when the shelves first stand: up comes what the address named.
    private func arrive() {
        guard !arrived, let items else { return }
        if let asked = Store.asked(spot, items), asked.item != Store.freeze || freeze != nil {
            arrived = true
            if let item = asked.item { open(item) }
            if asked.aisle != "window" { turn(to: asked.aisle, after: .milliseconds(100)) }
        }
        #if DEBUG
        guard player != nil else { return }
        arrived = true
        switch Rehearsal.part {
        case nil: break
        case "freeze": open(Store.freeze)
        case "tray", "sure": if let piece = items.first(where: { $0.kind == "furniture" && $0.owned != true && ($0.price ?? 0) > 0 }) { open(piece.id) }
        case "wear": if let banner = items.first(where: { $0.kind == "banner" && $0.owned != true && ($0.price ?? 0) > 0 }) { open(banner.id) }
        case let key?: turn(to: key, after: .seconds(1))
        }
        #endif
    }

    /// A shelf's swipe is only there once the shelves are on the glass.
    private func turn(to key: String, after wait: Duration) {
        Task {
            try? await Task.sleep(for: wait)
            aisle = key
        }
    }
}

/// What is on the tray: the freeze, or a thing as it was when it was tapped.
private struct Held: Identifiable {
    let id: String
    let item: ShopItem?
}

// MARK: The row of aisles

private struct Aisles: View {
    let aisles: [Aisle]
    let at: String
    let go: (String) -> Void

    var body: some View {
        let room = Art.room("shop")
        ScrollViewReader { strip in
            ScrollView(.horizontal) {
                HStack(spacing: 4) {
                    ForEach(aisles) { aisle in
                        let on = aisle.key == at
                        Button { go(aisle.key) } label: {
                            VStack(spacing: 5) {
                                Pixels(aisle.icon, size: 20)
                                Text(aisle.label).font(Look.text(.caption, .heavy)).fixedSize()
                            }
                            .foregroundStyle(on ? Color(hex: room.ink) : Look.dim)
                            .padding(.horizontal, 8)
                            .frame(minWidth: 64, minHeight: 56)
                            .background(on ? Color(hex: room.color) : .clear, in: RoundedRectangle(cornerRadius: 12))
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(on ? .isSelected : [])
                        .id(aisle.key)
                    }
                }
                .padding(.horizontal, 12)
            }
            .scrollIndicators(.hidden)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .padding(.bottom, 8)
            // The lit key is kept in sight, with its neighbour showing beside it.
            .onChange(of: at) { _, now in withAnimation(.snappy(duration: 0.3)) { strip.scrollTo(now, anchor: .center) } }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Aisles")
    }
}

// MARK: The window

/// The awning, and what the shop features on blocks under it.
private struct ShopWindow: View {
    let items: [ShopItem]
    let card: Card?
    let tickets: Int?
    let now: Date
    let open: (String) -> Void

    var body: some View {
        VStack(spacing: 0) {
            Awning()
            // One left over stands in the middle of the front row.
            let odd = items.count % 2
            if odd == 1 { stand(items[0]) }
            ForEach(Array(stride(from: odd, to: items.count, by: 2)), id: \.self) { at in
                HStack(alignment: .top, spacing: 8) {
                    stand(items[at])
                    stand(items[at + 1])
                }
            }
        }
        .padding(.bottom, 16)
        .background(Look.night)
    }

    private func stand(_ item: ShopItem) -> some View {
        Button { open(item.id) } label: {
            VStack(spacing: 0) {
                Lifted { Good(art: item.art, kind: item.kind, card: card, w: 112, h: 112) }
                    .frame(height: 128, alignment: .bottom)
                Price(tag: item.tag(tickets))
                    .frame(width: 120, height: 36)
                    .background(Wood.face)
                    .overlay(alignment: .top) { Wood.board.frame(height: 4).offset(y: -4) }
                    .padding(.top, 4)
                    .background { Wood.shade.offset(x: 4, y: 4) }
                    .padding(.bottom, 12)
                Text(item.name)
                    .font(Look.text(.callout, .heavy)).foregroundStyle(Look.paper)
                    .multilineTextAlignment(.center)
                    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            }
            .padding(.bottom, 12)
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(OffTheShelf())
        .accessibilityLabel(item.spoken(now))
    }
}

/// The striped awning, in the same flat pixels as everything under it.
private struct Awning: View {
    var body: some View {
        Canvas { canvas, size in
            let cell: CGFloat = 4
            // From the middle out, so both ends are cut alike.
            let half = Int((size.width / 2 / (8 * cell)).rounded(.up))
            for stripe in -half ..< half {
                let x = size.width / 2 + CGFloat(stripe) * 8 * cell
                func block(_ left: CGFloat, _ top: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: UInt32) {
                    canvas.fill(Path(CGRect(x: x + left * cell, y: top * cell, width: w * cell, height: h * cell)), with: .color(Color(hex: color)))
                }
                let lit = stripe.isMultiple(of: 2)
                let shade: UInt32 = lit ? 0xC99A00 : 0xB9B8C9
                block(0, 0, 8, 9, lit ? 0xFFD635 : 0xF7F4EA)
                block(0, 9, 8, 2, shade)
                block(1, 11, 6, 1, shade)
                block(2, 12, 4, 1, shade)
            }
        }
        .frame(height: 56)
        .accessibilityHidden(true)
    }
}

// MARK: Shelves

private enum Wood {
    static let board = Look.paper
    static let face = Color(hex: 0xB9B8C9)
    static let shade = Color(hex: 0x05071A)
    static let wall = Look.deck2
    /// A board and the wall over it.
    static let row: CGFloat = 148
}

/// The boards, row after row to the end of the aisle, and the goods standing on them: a short row still has a
/// whole shelf under it.
private struct Boards: View {
    private enum Place {
        case ice(Freeze)
        case thing(ShopItem)
        var span: Int { if case .thing(let item) = self, item.isWide { 3 } else { 2 } }
    }

    let freeze: Freeze?
    let items: [ShopItem]
    let card: Card?
    let tickets: Int?
    let now: Date
    let width: CGFloat
    /// What the tab bar covers.
    let under: CGFloat
    let open: (String) -> Void

    var body: some View {
        let places = (freeze.map { [Place.ice($0)] } ?? []) + items.map(Place.thing)
        let sixth = max(0, width - 24) / 6
        VStack(spacing: 0) {
            ForEach(Array(Store.boards(places.map(\.span)).enumerated()), id: \.offset) { _, row in
                HStack(spacing: 0) {
                    ForEach(row, id: \.self) { at in
                        slot(places[at], wide: sixth * CGFloat(places[at].span))
                    }
                    Spacer(minLength: 0)
                }
                .frame(height: Wood.row)
            }
        }
        .padding(.horizontal, 12)
        // The last board clears the way back.
        .padding(.bottom, 84 + under)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background {
            Canvas { canvas, size in
                func band(_ y: CGFloat, _ h: CGFloat, _ color: Color) { canvas.fill(Path(CGRect(x: 0, y: y, width: size.width, height: h)), with: .color(color)) }
                band(0, size.height, Wood.wall)
                for top in stride(from: 0, to: size.height, by: Wood.row) {
                    band(top + Wood.row - 28, 4, Wood.board)
                    band(top + Wood.row - 24, 12, Wood.face)
                    band(top + Wood.row - 12, 12, Look.deck)
                }
            }
            .accessibilityHidden(true)
        }
    }

    @ViewBuilder
    private func slot(_ place: Place, wide: CGFloat) -> some View {
        switch place {
        case .ice(let freeze):
            let tag = freeze.full
                ? PriceTag(text: "\(freeze.freezes) of \(freeze.maxFreezes)", tone: .owned)
                : PriceTag(text: freeze.freezePrice.said, tone: tickets.map { freeze.freezePrice > $0 } == true ? .short : .price)
            key(Store.freeze, tag, nil, wide: wide) { Pixels("snow", size: 54).foregroundStyle(Ice.color) }
                .accessibilityLabel(freeze.full ? "Streak freeze, you hold \(freeze.freezes), the most" : "Streak freeze, \(freeze.freezePrice.said) tickets, you hold \(freeze.freezes) of \(freeze.maxFreezes)")
        case .thing(let item):
            let last = item.last(now)
            let isPiece = item.kind == "furniture" || item.kind == "wall"
            key(item.id, item.tag(tickets), last, wide: wide) {
                Good(art: item.art, kind: item.kind, card: card, w: min(112, wide - 8), h: last == nil ? 100 : 72, most: isPiece ? Store.pieceCell : .infinity)
            }
            .accessibilityLabel(item.spoken(now))
        }
    }

    private func key<Thing: View>(_ id: String, _ tag: PriceTag, _ last: String?, wide: CGFloat, @ViewBuilder thing: () -> Thing) -> some View {
        Button { open(id) } label: {
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                // What is running out says so over the thing itself.
                if let last { Text(last).font(.system(size: 12, weight: .heavy, design: .rounded)).foregroundStyle(Look.paper).padding(.bottom, 8) }
                Lifted(content: thing)
                Price(tag: tag).frame(height: 28, alignment: .top)
            }
            .frame(width: wide, height: Wood.row)
            .contentShape(Rectangle())
        }
        .buttonStyle(OffTheShelf())
    }
}

enum Ice {
    static let color = Color(hex: 0x51E9F4)
}

/// A ticket hung over the edge of the board: lit when they can pay it, unlit when they can not. It stays the
/// size of its shelf; VoiceOver has the whole of it.
private struct Price: View {
    let tag: PriceTag

    var body: some View {
        Text(tag.text)
            .font(.system(size: 16, weight: .heavy, design: .rounded)).monospacedDigit()
            .foregroundStyle(ink)
            .padding(.horizontal, 12)
            .frame(minWidth: 56, minHeight: 24, maxHeight: 24)
            .background(tag.tone == .price ? Look.ticket : Look.ink, in: RoundedRectangle(cornerRadius: 4))
            .background { RoundedRectangle(cornerRadius: 4).fill(Wood.shade).offset(x: 2, y: 2) }
            .fixedSize()
    }

    private var ink: Color {
        switch tag.tone {
        case .price: Look.ink
        case .short: Look.ticket
        case .owned: Look.good
        case .off: Look.dim
        }
    }
}

// MARK: Picking a thing up

private struct Raised: EnvironmentKey { static let defaultValue = false }
private extension EnvironmentValues {
    var raised: Bool {
        get { self[Raised.self] }
        set { self[Raised.self] = newValue }
    }
}

/// The thing comes up off its board under a finger; its price stays where it hangs.
private struct OffTheShelf: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.environment(\.raised, configuration.isPressed)
    }
}

private struct Lifted<Content: View>: View {
    @ViewBuilder let content: Content
    @Environment(\.raised) private var raised

    var body: some View {
        content
            .offset(y: raised ? -6 : 0)
            .animation(.easeOut(duration: 0.09), value: raised)
    }
}

// MARK: Drawing a thing

/// A thing as it stands: a sprite at whole pixels, a frame round the player's own face, the rest in a box of its kind.
struct Good: View {
    let art: ItemArt
    let kind: String
    let card: Card?
    let w: CGFloat
    let h: CGFloat
    /// The most points to one cell of the room.
    var most = Double.infinity
    @Environment(\.displayScale) private var scale

    var body: some View {
        let side = min(w, h)
        switch art {
        case .pixels(let grid):
            let rows = Trim.snug(grid)
            let cell = Store.cell(grid.rows, w: kind == "banner" ? w * 1.5 : w, h: h, most: most / Double(grid.fine), scale: scale)
            Image(uiImage: Cast.image(rows))
                .interpolation(.none)
                .resizable()
                .frame(width: CGFloat(rows.rows.first?.count ?? 0) * cell, height: CGFloat(rows.rows.count) * cell)
                .accessibilityHidden(true)
        case .title(let text, let color):
            Text(text)
                .font(Look.display(16)).foregroundStyle(color.map { Color(hex: $0) } ?? Look.ticket)
                .multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.7)
                .dynamicTypeSize(.large)
                .padding(.horizontal, 12)
                .frame(minHeight: 40)
                .background(Look.ink, in: UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4))
                .accessibilityHidden(true)
        case .frame where card != nil:
            if let worn { Avatar(card: worn, size: (side * 0.68).rounded()) }
        default:
            ItemView(art: art).frame(width: kind == "banner" ? side * 1.5 : side * 0.82, height: kind == "banner" ? side * 0.75 : side * 0.82)
        }
    }

    private var worn: Card? {
        guard var card else { return nil }
        card.frame = art
        return card
    }
}

/// Drawings without their empty edges, worked out once each.
@MainActor
private enum Trim {
    private static var kept: [ItemArt.Grid: ItemArt.Grid] = [:]

    static func snug(_ grid: ItemArt.Grid) -> ItemArt.Grid {
        if let known = kept[grid] { return known }
        let made = ItemArt.Grid(palette: grid.palette, rows: Store.snug(grid.rows), fine: grid.fine)
        kept[grid] = made
        return made
    }
}

/// The shop's key: a slab in the room's color with a hard edge that goes down when pressed.
struct ShopKey: ButtonStyle {
    var quiet = false
    var wide = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let down: CGFloat = configuration.isPressed ? 4 : 0
        let shape = RoundedRectangle(cornerRadius: 12)
        let face = quiet ? Look.line : Color(hex: Art.room("shop").color)
        configuration.label
            .font(Look.display(16))
            .lineLimit(1).minimumScaleFactor(0.6)
            .foregroundStyle(quiet ? Look.paper : Color(hex: Art.room("shop").ink))
            .padding(.horizontal, 12)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 48)
            .background(face, in: shape)
            .offset(y: down)
            .background { (quiet ? Wood.shade : Color(hex: 0x8C761D)).clipShape(shape).offset(y: 4) }
            .padding(.bottom, 4)
            .opacity(enabled ? 1 : 0.5)
            .contentShape(Rectangle())
    }
}

// MARK: Not open yet

/// The store with nothing on its shelves: while it opens, when it did not, or when there is nothing to sell.
private struct Closed: View {
    var line: String?
    var again: (() -> Void)?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                ForEach(0 ..< 5, id: \.self) { _ in
                    VStack(spacing: 6) {
                        RoundedRectangle(cornerRadius: 4).fill(Look.deck2).frame(width: 20, height: 20)
                        RoundedRectangle(cornerRadius: 4).fill(Look.deck2).frame(width: 40, height: 12)
                    }
                    .frame(maxWidth: .infinity, minHeight: 56)
                }
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
            .accessibilityHidden(true)
            Awning()
            if let line {
                VStack(spacing: 16) {
                    Text(line).font(Look.text(.body, .heavy)).foregroundStyle(Look.ink).multilineTextAlignment(.center)
                    if let again { Button("Try again", action: again).buttonStyle(ShopKey(wide: true)) }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 24)
                .frame(maxWidth: 320)
                .background(Look.paper, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Look.ink, lineWidth: 4))
                .background { RoundedRectangle(cornerRadius: 12).fill(Wood.shade).offset(x: 8, y: 8) }
                .padding(.horizontal, 24)
                .padding(.top, 48)
            } else {
                ProgressView().opacity(0).accessibilityLabel("Opening the shop")
            }
            Spacer(minLength: 0)
        }
    }
}

/// Telling the moderators about something a player made (docs/API.md, reports).
enum Report {
    private struct Command: Encodable {
        let targetType: String
        let target: String
        let reason: String
        let note: String?
    }

    static let item: [Art.Named] = Art.reasons.filter { $0.key != "name" }

    @MainActor
    static func send(_ type: String, _ target: String, _ reason: String, note: String = "") async throws {
        let _: Nothing = try await API.shared.send("POST", "/api/v1/reports/content", body: Command(targetType: type, target: target, reason: reason, note: note.isEmpty ? nil : note))
    }
}
