// A slot's line on a ticket (docs/SPONSORS.md): a yellow end that says whose words it is, a perforation, and
// the line on paper with one key. It is its own thing on any page, so it is never taken for the game around
// it, and a sponsor's always says "Sponsored" (ADR-0015 rule 6). The site's is sponsor-line.tsx.
import SwiftUI

struct SlotTicket: View {
    let line: SlotLine
    /// The page's, not the ticket's: a deal turned to a cashier stays up when the slot gets another line.
    let deals: Deals
    let visit: (SlotLine) -> Void
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session

    private static let end: CGFloat = 28

    var body: some View {
        VStack(spacing: 0) {
            Text(line.tag)
                .font(Look.text(.caption2, .heavy))
                .textCase(.uppercase)
                .kerning(0.7)
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(height: Self.end)
                .padding(.horizontal, 20)
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    if let image = line.image { picture(image) }
                    words.frame(maxWidth: .infinity, alignment: .leading)
                    Button(line.key) { visit(line) }
                        .buttonStyle(Inked())
                        .accessibilityLabel(line.kind == .sponsor ? "Visit \(line.sponsor ?? ""), opens their site" : line.key)
                }
                if let offer = line.coupon { CouponOffer(id: line.id, sponsor: line.sponsor ?? "", offer: offer, deals: deals).id(line.claim(by: player)) }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
        }
        .foregroundStyle(Look.ink)
        .background {
            let whole = Stub(end: Self.end), face = Stub(end: Self.end, inset: 3)
            whole.fill(Look.deck2).offset(x: 5, y: 5)
            whole.fill(Look.ink)
            face.fill(Look.paper)
            face.fill(Look.ticket).mask(alignment: .top) { Rectangle().frame(height: Self.end) }
            Perforation().stroke(Look.ink, style: StrokeStyle(lineWidth: 2, dash: [5, 5])).padding(.horizontal, 12).padding(.top, Self.end)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(line.kind == .sponsor ? "Sponsored: presented by \(line.sponsor ?? "")" : line.tag)
    }

    private var player: String? {
        if case .player(let account) = session.who { return account.card?.handle }
        return nil
    }

    @ViewBuilder
    private var words: some View {
        if line.kind == .sponsor {
            VStack(alignment: .leading, spacing: 2) {
                Text("Presented by ") + Text(line.sponsor ?? "").fontWeight(.heavy)
                Text(line.text).opacity(0.8)
            }
            .font(Look.text(.subheadline, .semibold))
        } else {
            Text(line.text).font(Look.text(.subheadline, .bold))
        }
    }

    /// A file on Afterclass itself, so no third party sees who looked. Nothing at all if it cannot be had.
    private func picture(_ path: String) -> some View {
        AsyncImage(url: URL(string: path, relativeTo: URL(string: "https://\(router.site.root)"))) { image in
            image.resizable().scaledToFill()
        } placeholder: {
            Color.clear
        }
        .frame(width: 28, height: 28)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityHidden(true)
    }
}

/// A shop's deal on its ticket: taken on a tap, kept under You, and used from here or there (docs/SPONSORS.md §9.1).
private struct CouponOffer: View {
    let id: String
    let sponsor: String
    let offer: String
    @ObservedObject var deals: Deals
    @State private var got: Deal?
    @State private var said: String?
    @State private var busy = false

    /// Where the deal stands now. One that is over has left the list.
    private var deal: Deal? {
        guard var mine = got else { return nil }
        if let now = deals.list.first(where: { $0.id == mine.id }) { return now }
        mine.state = .over
        return mine
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Perforation().stroke(Look.ink, style: StrokeStyle(lineWidth: 2, dash: [5, 5])).frame(height: 2)
            Text("Offer: ").fontWeight(.heavy) + Text(offer)
            if let deal {
                if let key = deal.key {
                    Button(key) { deals.show(deal) }.buttonStyle(Inked()).accessibilityHint(sponsor)
                }
                Text("\(deal.line) It is also under You.").font(Look.text(.footnote, .semibold))
            } else {
                Button("Get this deal") { Task { await claim() } }.buttonStyle(Inked()).disabled(busy)
            }
            if let said { Text(said).font(Look.text(.footnote, .semibold)) }
        }
        .font(Look.text(.subheadline, .semibold))
        // Back on this tab: it may have been used from You since.
        .onAppear { if got != nil { Task { await deals.load() } } }
        #if DEBUG
        .task { if Rehearsal.part == "deal" { await claim() } }
        #endif
    }

    private func claim() async {
        Native.feel("tap")
        busy = true
        defer { busy = false }
        do {
            guard let mine = try await deals.take(id) else { return }
            (got, said) = (mine, nil)
            Native.feel("win")
        } catch let refusal as Refusal {
            let why = refusal.status == 401 ? "Sign in to get this deal." : refusal.message
            said = why
            AccessibilityNotification.Announcement(why).post()
        } catch {}
    }
}

/// A ticket with a bite out of each side of its perforation.
private struct Stub: Shape {
    let end: CGFloat
    var inset: CGFloat = 0

    func path(in rect: CGRect) -> Path {
        let bite = 8 + inset
        var bites = Path()
        for x in [rect.minX, rect.maxX] { bites.addEllipse(in: CGRect(x: x - bite, y: rect.minY + end - bite, width: bite * 2, height: bite * 2)) }
        return Path(roundedRect: rect.insetBy(dx: inset, dy: inset), cornerRadius: 14 - inset).subtracting(bites)
    }
}

/// A line along the top.
private struct Perforation: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        }
    }
}

/// Ink on the paper, and it goes down like every other key.
private struct Inked: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let down = configuration.isPressed
        configuration.label
            .font(Look.text(.subheadline, .heavy))
            .foregroundStyle(Look.paper)
            .lineLimit(1)
            .padding(.horizontal, 14)
            .frame(minHeight: 41)
            .background(Look.ink, in: RoundedRectangle(cornerRadius: 10))
            .offset(y: down ? 3 : 0)
            .background(RoundedRectangle(cornerRadius: 10).fill(Look.ink.opacity(0.35)).offset(y: 3))
            .padding(.bottom, 3)
            .opacity(enabled ? 1 : 0.6)
            .contentShape(Rectangle())
            .fixedSize()
    }
}
