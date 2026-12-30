// A shop's deal, in Swift (docs/SPONSORS.md §9.1). One key: it asks first, since a use is spent when it starts,
// then the phone is the screen the cashier looks at. The clock runs from what the server says is left, only the
// last phone opened shows the deal, and one that cannot ask whether it still is steps down until it can. The same
// steps as the site's (apps/web/src/platform/shop-deal.tsx); the words and the times are in Rules/Deal.swift.
import SwiftUI
import UIKit

/// The player's deals, and the one that is open.
@MainActor
final class Deals: ObservableObject {
    private struct Answer: Decodable { let coupons: [Deal] }
    private struct Started: Decodable { let coupon: Deal }
    private struct Standing: Decodable {
        let here: Bool
        let activeMs: Double
    }

    /// What there is to use: one that is over leaves the list.
    @Published private(set) var list: [Deal] = []
    @Published var open: Deal?
    @Published private(set) var screen = DealScreen(.ask)
    @Published private(set) var busy = false
    @Published private(set) var note: String?

    /// This phone's name for as long as the app runs.
    private let me = DealScreen.name()
    /// Runs on while the phone sleeps, and no setting moves it.
    private let clock = ContinuousClock()
    private let began = ContinuousClock.now
    private var ends: [Deal.ID: Double] = [:]
    private var closing: [Deal.ID: Task<Void, Never>] = [:]
    private var watch: Task<Void, Never>?
    /// Which press the server is answering: a deal closed and another opened since is not waited for.
    private var press = 0
    /// Goes up when a deal changes here, so a list asked for before that does not undo it.
    private var turn = 0
    /// Goes up when somebody else takes the phone.
    private var player = 0

    private var now: Double { Double((clock.now - began).components.seconds) + Double((clock.now - began).components.attoseconds) / 1e18 }

    /// Milliseconds left on a running deal.
    func left(_ id: Deal.ID) -> Double { max(0, ((ends[id] ?? 0) - now) * 1000) }

    // MARK: The list

    /// True when the server said where every deal stands.
    @discardableResult
    func load() async -> Bool {
        let asked = turn
        guard let answer: Answer = try? await API.shared.get("/api/v1/coupons") else { return false }
        guard asked == turn else { return true }
        let gone = Set(ends.keys).subtracting(answer.coupons.map(\.id))
        gone.forEach(stop)
        list = answer.coupons.filter { $0.state != .over }
        if let up = open, !list.contains(where: { $0.id == up.id }) { open = nil }
        answer.coupons.forEach(run)
        return true
    }

    /// Somebody else is playing, or nobody.
    func clear() {
        turn += 1
        player += 1
        Array(ends.keys).forEach(stop)
        (list, open) = ([], nil)
        shut()
    }

    /// Takes the deal a shop's ticket or its card in the feed offers, so it can be used there and then. Nothing when the player who asked
    /// is gone by the time it comes: it is theirs, not the next one's.
    func take(_ offer: String) async throws -> Deal? {
        let asked = player
        let deal: Deal = try await API.shared.send("POST", "/api/v1/slots/coupon/\(offer.escaped)", body: [String: String]())
        guard asked == player else { return nil }
        if deal.state != .over, !list.contains(where: { $0.id == deal.id }) { list.append(deal) }
        put(deal)
        return deal
    }

    private func put(_ deal: Deal) {
        turn += 1
        if let at = list.firstIndex(where: { $0.id == deal.id }) { list[at] = deal }
        run(deal)
    }

    /// Counts a running deal down, and closes it on time whether its screen is up or not.
    private func run(_ deal: Deal) {
        stop(deal.id)
        // A screen with nothing left to show for it goes down.
        if open?.id == deal.id { open = (screen.mode == .ask ? deal.key != nil : deal.state == .active) ? deal : nil }
        guard deal.state == .active, deal.activeMs > 0 else { return }
        ends[deal.id] = now + deal.activeMs / 1000
        closing[deal.id] = Task { [weak self, clock] in
            try? await clock.sleep(for: .milliseconds(deal.activeMs))
            guard !Task.isCancelled else { return }
            await self?.finish(deal)
        }
    }

    private func stop(_ id: Deal.ID) {
        ends[id] = nil
        closing.removeValue(forKey: id)?.cancel()
    }

    /// Used, for certain. Whether it is good again already, or the offer is over, is the server's to say.
    private func finish(_ deal: Deal) async {
        // `stop` cancels the task kept here, which is this one, and it still has to ask.
        closing[deal.id] = nil
        var used = deal
        (used.state, used.activeMs) = (.used, 0)
        if open?.id == deal.id { open = nil }
        put(used)
        for _ in 0 ..< DealScreen.asks {
            if await load() { return }
            try? await Task.sleep(for: .seconds(DealScreen.checkEvery))
        }
    }

    // MARK: The screen

    /// A deal already running opens where it was left: no question, straight to its screen.
    func show(_ deal: Deal) {
        press += 1
        (busy, note) = (false, nil)
        screen = DealScreen(deal.state == .active ? .elsewhere : .ask)
        open = deal
        if deal.state == .active { start() }
    }

    /// Uses the deal, or brings its running screen to this phone.
    func start() {
        guard let deal = open, !busy else { return }
        press += 1
        let mine = press
        (busy, note) = (true, nil)
        Task {
            defer { if mine == press { busy = false } }
            do {
                let answer: Started = try await API.shared.send("POST", "/api/v1/coupons/\(deal.id.escaped)/activate", body: ["screen": me])
                put(answer.coupon)
                // Closed while it was on its way: it runs, and its key in the list shows it.
                guard mine == press, open?.id == deal.id else { return }
                screen.begin(now: now)
                keep(deal.id)
            } catch let refusal as Refusal {
                if mine == press { note = refusal.message }
            } catch {}
        }
    }

    /// The cover is down.
    func shut() {
        watch?.cancel()
        watch = nil
        UIApplication.shared.isIdleTimerDisabled = false
    }

    /// Back in front, or the signal is: ask now, not in ten seconds.
    func wake() {
        guard let deal = open, screen.watching else { return }
        step { $0.tick(now: now) }
        Task { await ask(deal.id) }
    }

    /// While the deal is up the phone stays awake and keeps asking whether this is still its screen.
    private func keep(_ id: Deal.ID) {
        shut()
        UIApplication.shared.isIdleTimerDisabled = true
        watch = Task { [weak self] in
            var last = self?.now ?? 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled, let self, open?.id == id, screen.watching else { break }
                step { $0.tick(now: self.now) }
                guard now - last >= DealScreen.checkEvery else { continue }
                last = now
                // Not waited for: a request that hangs must not hold back the half minute.
                Task { await self.ask(id) }
            }
            if !Task.isCancelled { self?.shut() }
        }
    }

    private func ask(_ id: Deal.ID) async {
        guard let answer: Standing = try? await API.shared.get("/api/v1/coupons/\(id.escaped)/screen?screen=\(me)"), open?.id == id else { return }
        step { $0.answered(here: answer.here, activeMs: answer.activeMs, now: now) }
    }

    /// Only a change is drawn.
    private func step(_ change: (inout DealScreen) -> Void) {
        var next = screen
        change(&next)
        if next != screen { screen = next }
    }

    #if DEBUG
    /// A screen of the first deal in that state, for its picture (Rehearsal.swift). Nothing is asked and nothing is used.
    func rehearse(_ mode: DealScreen.Mode) {
        guard let deal = list.first(where: { $0.state == (mode == .ask ? .ready : .active) }) else { return }
        screen = DealScreen(mode)
        open = deal
    }
    #endif
}

/// The player's deals on You. Nothing at all when they hold none.
struct DealList: View {
    @ObservedObject var deals: Deals

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(Deal.heading).font(Look.text(.subheadline, .heavy)).foregroundStyle(Look.dim).accessibilityAddTraits(.isHeader)
            ForEach(deals.list) { deal in
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(deal.sponsor).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                        Text(deal.text).font(Look.text(.subheadline)).foregroundStyle(Look.paper)
                        Text(deal.line).font(Look.text(.footnote)).foregroundStyle(Look.dim)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
                    if let key = deal.key {
                        Button(key) { deals.show(deal) }
                            .buttonStyle(Pill(small: true))
                            .fixedSize()
                            .accessibilityHint(deal.sponsor)
                    }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Look.deck, in: RoundedRectangle(cornerRadius: 18))
    }
}

/// The whole phone, turned to the cashier: the shop's own front in its own color, the deal under it on paper, and
/// a clock running down. The rays turn and the clock runs the whole time, so a picture of it gives itself away.
struct DealCover: View {
    let deal: Deal
    let handle: String
    @ObservedObject var deals: Deals
    @Environment(\.scenePhase) private var phase

    private static let paper: UInt32 = 0xFFF6D6
    private var mode: DealScreen.Mode { deals.screen.mode }
    private var shop: UInt32 { Paint.hex(deal.look.color) }

    var body: some View {
        GeometryReader { room in
            ScrollView {
                VStack(spacing: 0) {
                    switch mode {
                    case .ask, .live:
                        scene
                        VStack(spacing: 12) {
                            offer
                            if mode == .ask { ask } else { live }
                        }
                        .padding(20)
                    case .lost:
                        alone { lost }
                    case .elsewhere:
                        // On its way to this phone: nothing is said about another until the server has.
                        alone { if deals.busy { coming } else { elsewhere } }
                    }
                }
                .foregroundStyle(Look.ink)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: room.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollClipDisabled()
        }
        .background(Color(hex: Self.paper).ignoresSafeArea())
        // Dark numbers on the phone's own clock, over a light screen.
        .preferredColorScheme(.light)
        .sensoryFeedback(.success, trigger: mode == .live) { _, now in now }
        .onChange(of: phase) { _, now in
            if now == .active { deals.wake() }
        }
        .onChange(of: mode) { _, now in
            if now == .lost { AccessibilityNotification.Announcement(Deal.lost).post() }
        }
        .onDisappear { if deals.open == nil { deals.shut() } }
    }

    // MARK: Parts

    private var scene: some View {
        ShopFront(look: deal.look, name: deal.sponsor)
            .modifier(Bob())
            .frame(maxWidth: 380, minHeight: 160, maxHeight: .infinity, alignment: .bottom)
            .padding(.horizontal, 28)
            .padding(.top, 20)
            .frame(maxWidth: .infinity)
            .background { Rays(color: Color(hex: Paint.mix(Self.paper, shop, 0.55))) }
            .background(alignment: .bottom) { Color(hex: Paint.mix(Self.paper, shop, 0.28)).frame(height: 1600) }
            .clipShape(OpenTop())
            .overlay(alignment: .bottom) { Look.ink.frame(height: 4) }
            .accessibilityHidden(true)
    }

    @ViewBuilder
    private var offer: some View {
        title(deal.offer, size: deal.long ? 30 : 52)
        if let minimum = deal.minimum {
            Text(minimum)
                .font(Look.display(28))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .foregroundStyle(Color(hex: Self.paper))
                .padding(.horizontal, 14)
                .padding(.vertical, 4)
                .background(Look.ink, in: RoundedRectangle(cornerRadius: 10))
        }
        Text(deal.place).font(Look.text(.title3, .heavy))
    }

    @ViewBuilder
    private var ask: some View {
        Text(deal.how).font(Look.text())
        refused
        go(Deal.activate)
        away(Deal.later)
    }

    @ViewBuilder
    private var live: some View {
        Text("@\(handle)").font(Look.text(.body, .heavy)).lineLimit(1).minimumScaleFactor(0.6)
        TimelineView(.periodic(from: .now, by: 0.25)) { _ in
            let left = deals.left(deal.id)
            Text(Deal.clock(left))
                .font(Look.display(32))
                .monospacedDigit()
                .frame(maxWidth: .infinity, minHeight: 64)
                .background(alignment: .leading) {
                    Stripes().scaleEffect(x: min(1, left / Double(Deal.minutes * 60_000)), anchor: .leading)
                }
                .background(Color.white)
                .clipShape(RoundedRectangle(cornerRadius: 14))
                .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Look.ink, lineWidth: 4) }
        }
        away(Deal.close)
    }

    @ViewBuilder
    private var lost: some View {
        title(Deal.lost, size: 30)
        Text(Deal.back).font(Look.text(.title3, .heavy))
        away(Deal.close)
    }

    @ViewBuilder
    private var coming: some View {
        ProgressView().tint(Look.ink)
        away(Deal.close)
    }

    @ViewBuilder
    private var elsewhere: some View {
        title(Deal.elsewhere, size: 30)
        refused
        go(Deal.take)
        away(Deal.close)
    }

    /// A screen with no shop on it, in the middle of the phone.
    private func alone<Lines: View>(@ViewBuilder _ lines: () -> Lines) -> some View {
        VStack(spacing: 12) {
            Spacer(minLength: 0)
            lines()
            Spacer(minLength: 0)
        }
        .padding(20)
    }

    private func title(_ text: String, size: CGFloat) -> some View {
        Text(text.uppercased())
            .font(Look.display(size))
            .minimumScaleFactor(0.5)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(text)
            .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder
    private var refused: some View {
        if let note = deals.note { Notice(text: note, tone: .bad) }
    }

    private func go(_ words: String) -> some View {
        Button(words) { deals.start() }
            .buttonStyle(Pill(face: Look.ink, ink: Color(hex: Self.paper), wide: true))
            .disabled(deals.busy)
    }

    private func away(_ words: String) -> some View {
        Button { deals.open = nil } label: {
            Text(words).font(Look.text(.body, .heavy)).frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Twelve rays that turn once in 24 seconds. They stand still for a player who asked for less motion.
private struct Rays: View {
    let color: Color
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        TimelineView(.animation(paused: still)) { time in
            Wedges()
                .fill(color)
                .rotationEffect(.degrees(still ? 0 : time.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 24) * 15))
        }
    }

    /// Far past the edges of any phone, whatever way they are turned.
    private struct Wedges: Shape {
        func path(in rect: CGRect) -> Path {
            var path = Path()
            let middle = CGPoint(x: rect.midX, y: rect.midY)
            func out(_ degrees: Double) -> CGPoint {
                CGPoint(x: middle.x + 1600 * cos(degrees * .pi / 180), y: middle.y + 1600 * sin(degrees * .pi / 180))
            }
            for ray in 0 ..< 12 {
                path.move(to: middle)
                path.addLine(to: out(Double(ray) * 30))
                path.addLine(to: out(Double(ray) * 30 + 15))
                path.closeSubpath()
            }
            return path
        }
    }
}

/// The shop moves a little the whole time, unless the player asked for less motion.
private struct Bob: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var still

    func body(content: Content) -> some View {
        TimelineView(.animation(paused: still)) { time in
            let turn = time.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 2.8) / 2.8
            content.offset(y: still ? 0 : 3 * cos(turn * 2 * .pi) - 3)
        }
    }
}

/// The tape the clock runs down on.
private struct Stripes: View {
    var body: some View {
        Canvas { drawing, size in
            drawing.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Look.ticket))
            var tape = Path()
            for x in stride(from: -size.height, to: size.width, by: 40) {
                tape.move(to: CGPoint(x: x, y: size.height))
                tape.addLine(to: CGPoint(x: x + size.height, y: 0))
                tape.addLine(to: CGPoint(x: x + size.height + 20, y: 0))
                tape.addLine(to: CGPoint(x: x + 20, y: size.height))
                tape.closeSubpath()
            }
            drawing.fill(tape, with: .color(Color(hex: 0xFFC21A)))
        }
    }
}
