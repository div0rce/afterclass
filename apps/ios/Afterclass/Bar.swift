// The keys at the top of a tab's front page: your tickets, your streak, the bell and you, in the order of the
// site's own top bar (`BarEnd` in apps/web/src/platform/shell.tsx). A visitor gets the way in. Every front drawn
// in Swift stands this at its top right, clear of the clock and the island, and draws no bar of its own.
import SwiftUI

struct BarEnd: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.scenePhase) private var phase
    /// Kept while the app is open, so the fire is up at once on the next tab.
    @State private var streak = BarEnd.known
    private static var known: (handle: String, streak: Streak)?

    private var handle: String? {
        if case .player(let account) = session.who { return account.card?.handle }
        return nil
    }

    var body: some View {
        HStack(spacing: 8) {
            switch session.who {
            case .unknown: EmptyView()
            case .nobody: visitor
            case .player(let account): player(account)
            }
        }
        .font(Look.text(.subheadline, .heavy))
        .buttonStyle(Down())
        // One row at any text size: past this it would run off the glass.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        // On its way up, and after whatever stood over it: a play or a purchase changes what these say.
        .task(id: handle) { await load() }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await load() } }
        }
    }

    @ViewBuilder
    private var visitor: some View {
        Button { router.open("/signin") } label: {
            Text("Sign in").padding(.horizontal, 16).frame(height: 40).foregroundStyle(Look.ink).background(Look.paper, in: Capsule())
        }
        Button { router.open("/you") } label: { square { Pixels("person", size: 20) } }
            .accessibilityLabel("You")
    }

    @ViewBuilder
    private func player(_ account: Account) -> some View {
        if let tickets = account.tickets {
            Button { router.open("/shop") } label: {
                Tickets(amount: tickets, icon: Look.ink)
                    .padding(.horizontal, 12)
                    .frame(height: 40)
                    .foregroundStyle(Look.ink)
                    .background(Look.ticket, in: Capsule())
            }
            .accessibilityLabel("\(tickets.said) tickets. Open the shop")
        }
        // Its place is kept while it is asked for, so the tickets beside it stay where they are.
        let run = streak.flatMap { $0.handle == handle ? $0.streak : nil }
        Button { router.open("/you") } label: {
            HStack(spacing: 5) {
                ZStack { if let run { FireView(days: run.current) } }.frame(width: 21, height: 24)
                Text((run?.current ?? 0).said).monospacedDigit().foregroundStyle(Look.paper).opacity(run == nil ? 0 : 1)
            }
            .padding(.leading, 8)
            .padding(.trailing, 11)
            .frame(height: 40)
            .background(Look.deck, in: RoundedRectangle(cornerRadius: 12))
        }
        .accessibilityLabel(run.map { "\($0.current) day streak\($0.playedToday ? "" : ", play today to keep it")" } ?? "Your streak")
        let unread = account.unread ?? 0
        Button { router.open("/notifications") } label: {
            square { Pixels("bell", size: 20) }
                .overlay(alignment: .topTrailing) {
                    if unread > 0 { Color(hex: 0xFF4D8F).frame(width: 9, height: 9).padding(2).background(Look.deck).padding(5) }
                }
        }
        .accessibilityLabel(unread > 0 ? "Notifications, \(unread) new" : "Notifications")
        if let card = account.card {
            Button { router.open("/you") } label: { Avatar(card: card, size: 40) }
                .accessibilityLabel("You, @\(card.handle)")
        }
    }

    private func square(@ViewBuilder _ icon: () -> some View) -> some View {
        icon()
            .foregroundStyle(Look.paper)
            .frame(width: 40, height: 40)
            .background(Look.deck, in: RoundedRectangle(cornerRadius: 12))
    }

    private func load() async {
        guard session.who != .unknown else { return }
        await session.refresh()
        guard let handle, let answer: Streak = try? await API.shared.get("/api/v1/streak"), handle == self.handle else { return }
        Self.known = (handle, answer)
        streak = Self.known
    }
}

/// A small key over a picture: it gives under the finger.
private struct Down: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.92 : 1)
            // Forty points to look at, forty-four to hit.
            .padding(2)
            .contentShape(Rectangle())
            .padding(-2)
    }
}
