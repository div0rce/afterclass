// You, in Swift: your face, your streak and every room the tab bar has no space for. The same things in the
// same order as the site's /you, without captions. A visitor gets the same doors and a way in.
import SwiftUI

struct Coupon: Decodable, Identifiable {
    let code: String
    let sponsor: String
    let offer: String
    let redeemBy: String
    let redeemedAt: String?
    var id: String { code }
}

struct You: View {
    private struct Coupons: Decodable { let coupons: [Coupon] }

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.scenePhase) private var phase
    @State private var streak: Streak?
    @State private var coupons: [Coupon] = []
    @State private var refusal: Refusal?
    @State private var leaving = false
    @State private var error: String?

    private static let pair = Array(repeating: GridItem(.flexible(), spacing: 8), count: 2)
    private static let three = Array(repeating: GridItem(.flexible(), spacing: 8), count: 3)

    var body: some View {
        Screen(reload: load) {
            Group {
                switch session.who {
                case .player(let account): if let card = account.card { Me(card: card, made: account.characterMade ?? true) }
                case .nobody: visitor
                case .unknown: waiting(72)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
        } content: {
            if case .player = session.who {
                if let streak {
                    StreakCard(streak: streak, reload: load)
                        // It counts its own showing, as on the site.
                        .onAppear { Views.count("card.streak") }
                } else if let refusal {
                    Notice(text: refusal.message, tone: .bad)
                } else {
                    waiting(168)
                }
                if !coupons.isEmpty { codes }
            } else if session.who == .unknown, let refusal {
                Notice(text: refusal.message, tone: .bad)
            }
            doors
            if case .player(let account) = session.who { rows(account) }
            legal
        }
        .task(id: session.who == .nobody) { await load() }
        // Back from another app, maybe past midnight.
        .onChange(of: phase) { _, now in
            if now == .active { Task { await load() } }
        }
    }

    // MARK: Who

    private var visitor: some View {
        HStack(spacing: 16) {
            Pixels("person", size: 42)
                .foregroundStyle(Look.ticket)
                .frame(width: 72, height: 72)
                .background(Look.deck2, in: RoundedRectangle(cornerRadius: 16))
            VStack(alignment: .leading, spacing: 4) {
                Text("Afterclass").font(Look.display(24)).foregroundStyle(Look.paper).lineLimit(1).minimumScaleFactor(0.6)
                    .accessibilityAddTraits(.isHeader)
                Text("One account, every game.").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
            }
            Spacer(minLength: 0)
            Button("Sign in") { router.open("/signin?next=/you") }.buttonStyle(Pill(face: Look.paper, small: true)).fixedSize()
        }
    }

    /// The shape of a part while it is on the way.
    private func waiting(_ height: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 18).fill(Look.deck).frame(height: height).accessibilityHidden(true)
    }

    // MARK: Codes from shops

    private var codes: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Your coupon codes").font(Look.text(.subheadline, .heavy)).foregroundStyle(Look.dim).accessibilityAddTraits(.isHeader)
            ForEach(coupons) { coupon in
                VStack(alignment: .leading, spacing: 4) {
                    Text(coupon.code)
                        .font(.system(.title3, design: .monospaced).weight(.heavy))
                        .foregroundStyle(coupon.redeemedAt == nil ? Look.ticket : Look.dim)
                        .textSelection(.enabled)
                    Text("\(coupon.sponsor): \(coupon.offer)").font(Look.text()).foregroundStyle(Look.paper)
                    Text(coupon.redeemedAt.map { "Used \(When.day($0))" } ?? "Show it by \(When.day(coupon.redeemBy))")
                        .font(Look.text(.footnote)).foregroundStyle(Look.dim)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Look.deck, in: RoundedRectangle(cornerRadius: 18))
    }

    // MARK: Every other room

    private var doors: some View {
        VStack(spacing: 12) {
            LazyVGrid(columns: Self.pair, spacing: 12) {
                ForEach(Door.main) { door in
                    Button { router.open(door.path) } label: { wide(door, tile: Color(hex: Art.room(door.room).color), icon: Color(hex: Art.room(door.room).ink)) }
                        .buttonStyle(Slab(edge: Color(hex: Art.room(door.room).color)))
                }
            }
            LazyVGrid(columns: Self.three, spacing: 12) {
                ForEach(Door.more) { door in
                    let room = Art.room(door.room)
                    Button { router.open(door.path) } label: {
                        VStack(spacing: 8) {
                            tile(room.icon, side: 40, icon: 21, face: Color(hex: room.color), ink: Color(hex: room.ink))
                            Text(door.label).font(Look.text(.footnote, .heavy)).foregroundStyle(Look.paper).lineLimit(1).minimumScaleFactor(0.7)
                        }
                        .padding(.horizontal, 4)
                        .padding(.vertical, 12)
                        .frame(maxWidth: .infinity, minHeight: 88)
                    }
                    .buttonStyle(Slab())
                }
            }
            let last = Art.room(Door.wide.room)
            Button { router.open(Door.wide.path) } label: {
                wide(Door.wide, tile: Color(hex: last.ink), icon: Color(hex: last.color), words: Color(hex: last.ink))
            }
            .buttonStyle(Slab(face: Color(hex: last.color)))
        }
    }

    private func wide(_ door: Door, tile face: Color, icon: Color, words: Color = Look.paper) -> some View {
        HStack(spacing: 12) {
            tile(Art.room(door.room).icon, side: 48, icon: 24, face: face, ink: icon)
            Text(door.label).font(Look.text(.headline, .heavy)).foregroundStyle(words).lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, minHeight: 72)
    }

    private func tile(_ name: String, side: CGFloat, icon: CGFloat, face: Color, ink: Color) -> some View {
        Pixels(name, size: icon)
            .foregroundStyle(ink)
            .frame(width: side, height: side)
            .background(face, in: RoundedRectangle(cornerRadius: 12))
    }

    // MARK: The account

    private func rows(_ account: Account) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            if let role = account.role, role != "participant" {
                Button { router.open("/admin") } label: {
                    HStack(spacing: 12) {
                        Pixels("shield", size: 18)
                        Text(Art.room("admin").label)
                    }
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .contentShape(Rectangle())
                }
            }
            Button { Task { await signOut() } } label: {
                Text("Sign out")
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .disabled(leaving)
            if let error { Notice(text: error, tone: .bad) }
        }
        .font(Look.text())
        .foregroundStyle(Look.paper)
        .buttonStyle(.plain)
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
        .background(Look.deck, in: RoundedRectangle(cornerRadius: 18))
    }

    private var legal: some View {
        HStack(spacing: 24) {
            Button("Ambassadors") { router.open("/ambassadors") }.frame(minHeight: 44)
            Button("Add your campus") { router.open("/schools") }.frame(minHeight: 44)
        }
        .font(Look.text(.footnote))
        .foregroundStyle(Look.dim)
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
    }

    // MARK: Asking

    private func load() async {
        // Nobody is playing: the doors need no answer.
        guard session.who != .nobody else {
            (streak, coupons, refusal) = (nil, [], nil)
            return
        }
        async let who: Void = session.refresh()
        async let shops: Void = readCoupons()
        await readStreak()
        _ = await (who, shops)
    }

    private func readStreak() async {
        do {
            let answer: Streak = try await API.shared.get("/api/v1/streak")
            streak = answer
            refusal = nil
        } catch let said as Refusal {
            // A card already on screen stays; signed out is the header's to say.
            if streak == nil, said.status != 401 { refusal = said }
        } catch {}
    }

    private func readCoupons() async {
        guard let answer: Coupons = try? await API.shared.get("/api/v1/coupons") else { return }
        coupons = answer.coupons
    }

    private func signOut() async {
        leaving = true
        defer { leaving = false }
        do {
            let _: Nothing = try await API.shared.send("POST", "/api/v1/auth/signout")
            error = nil
            await session.refresh()
            router.open("/")
        } catch let said as Refusal {
            error = said.message
        } catch {}
    }
}

/// Your face opens the character maker, your name your profile, and the gear sits beside them.
private struct Me: View {
    let card: Card
    let made: Bool
    @EnvironmentObject private var router: Router

    var body: some View {
        HStack(spacing: 16) {
            Button { router.open("/character") } label: {
                Avatar(card: card, size: 72)
                    .overlay(alignment: made ? .bottomTrailing : .bottom) {
                        // Nobody made this face yet: say so on the key. After that, a pencil is enough.
                        Group {
                            if made {
                                Pixels("pencil", size: 15).padding(6)
                            } else {
                                Text("Make it you").font(Look.text(.caption, .heavy)).fixedSize().padding(.horizontal, 8).padding(.vertical, 4)
                            }
                        }
                        .foregroundStyle(Look.ink)
                        .background(Look.ticket, in: RoundedRectangle(cornerRadius: 14))
                        .padding(3)
                        .background(Look.night, in: RoundedRectangle(cornerRadius: 17))
                        .offset(x: made ? 11 : 0, y: made ? 11 : 15)
                    }
            }
            .accessibilityLabel("Style your character")
            Button { router.open("/u/\(card.handle.escaped)") } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(card.name).font(Look.display(26)).foregroundStyle(Look.paper).lineLimit(1).minimumScaleFactor(0.6)
                    // A player with no display name is already called by their handle: it is not said twice.
                    if card.displayName != nil || card.title != nil {
                        HStack(spacing: 6) {
                            if card.displayName != nil { Text("@\(card.handle)").foregroundStyle(Look.dim) }
                            if let title = card.title { Text(title).foregroundStyle(Look.ticket) }
                        }
                        .font(Look.text(.subheadline, .heavy))
                        .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
                .contentShape(Rectangle())
            }
            .accessibilityLabel("Your profile, @\(card.handle)")
            .accessibilityAddTraits(.isHeader)
            Button { router.open("/settings") } label: {
                Pixels("gear", size: 21)
                    .foregroundStyle(Look.paper)
                    .frame(width: 48, height: 48)
                    .background(Look.deck, in: Circle())
                    .background(Circle().fill(Look.ink).offset(y: 4))
            }
            .accessibilityLabel("Settings")
        }
        .buttonStyle(.plain)
        // The badge hangs under the face.
        .padding(.bottom, 12)
    }
}

/// A door: a slab on a hard shadow that goes down when pressed, with its room's color along the foot.
private struct Slab: ButtonStyle {
    var face = Look.deck
    var edge: Color?

    func makeBody(configuration: Configuration) -> some View {
        let down = configuration.isPressed
        configuration.label
            .background(face)
            .overlay(alignment: .bottom) { if let edge { edge.frame(height: 4) } }
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .offset(y: down ? 4 : 0)
            .background { RoundedRectangle(cornerRadius: 16).fill(Look.ink).offset(y: 4) }
            .contentShape(Rectangle())
    }
}

// MARK: The streak

/// The streak's fire: cold logs at 0, and a bigger, hotter flame at each stage the count reaches.
struct FireView: View {
    let days: Int

    var body: some View {
        Image(uiImage: Cast.image(ItemArt.Grid(palette: Fire.palette, rows: Fire.stages[Fire.stage(days)].rows)))
            .interpolation(.none)
            .resizable()
            .aspectRatio(CGFloat(Fire.width) / CGFloat(Fire.height), contentMode: .fit)
            .accessibilityHidden(true)
    }
}

/// The count with its freezes, and today's dailies with the time left. Numbers and things, no sentences:
/// where the streak stands is what VoiceOver says.
struct StreakCard: View {
    let streak: Streak
    let reload: () async -> Void
    @EnvironmentObject private var router: Router

    private static let ice = Color(hex: 0x51E9F4)
    /// A fifth of the ice over the deck.
    private static let frost = Color(hex: 0x284B76)

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 16) {
                fire
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(streak.current.said).font(Look.display(44)).foregroundStyle(Look.paper).monospacedDigit()
                        Text(streak.current == 1 ? "day" : "days").font(Look.text(.body, .heavy)).foregroundStyle(Look.dim)
                    }
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(streak.current) day streak. \(streak.standing)")
                    .accessibilityAddTraits(.isHeader)
                    HStack(spacing: 4) {
                        Pixels("trophy", size: 15)
                        Text(streak.best.said).font(Look.text(.subheadline, .heavy)).monospacedDigit()
                    }
                    .foregroundStyle(Look.dim)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Best streak \(streak.best.said)")
                }
                Spacer(minLength: 0)
                freezes
            }
            if streak.comebackDue {
                Notice(text: "Welcome back. Your first play today pays \(streak.comebackTickets.said) tickets.", tone: .good)
            }
            HStack(alignment: .top, spacing: 16) {
                bar
                clock
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Look.deck)
        .overlay(alignment: .bottom) { Look.ticket.frame(height: 4) }
        .clipShape(RoundedRectangle(cornerRadius: 18))
        // The next day's dailies replace the ones that ran out.
        .task(id: streak.endsAt) {
            guard let ends = streak.ends else { return }
            let left = ends.timeIntervalSinceNow
            guard left > 0 else { return }
            guard (try? await Task.sleep(for: .seconds(left + 1))) != nil else { return }
            await reload()
        }
    }

    /// The logs stand on the tile's floor, and from two weeks the flame burns out over its top edge.
    private var fire: some View {
        RoundedRectangle(cornerRadius: 16)
            .fill(Look.deck2)
            .frame(width: 72, height: 72)
            .background(RoundedRectangle(cornerRadius: 16).fill(Look.night).offset(x: 4, y: 4))
            .overlay(alignment: .bottom) { FireView(days: streak.current).frame(width: 70, height: 80) }
            .overlay(alignment: .bottomTrailing) {
                if streak.playedToday {
                    Pixels("check", size: 15)
                        .foregroundStyle(Look.ink)
                        .frame(width: 20, height: 20)
                        .background(Look.good, in: Circle())
                        .padding(4)
                        .background(Look.deck, in: Circle())
                        .offset(x: 8, y: 8)
                }
            }
            .accessibilityHidden(true)
    }

    /// Every place a freeze can sit, stacked no taller than the fire. The whole stack is one key to the freeze in the shop.
    private var freezes: some View {
        Button { router.open("/shop#freezes") } label: {
            VStack(spacing: 8) {
                ForEach(Array(streak.ice.enumerated()), id: \.offset) { _, ice in
                    Block(ice: ice, color: Self.ice, frost: Self.frost)
                }
            }
            .frame(minHeight: 72)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(streak.iceLine)
    }

    /// Today's dailies as one bar cut where each one pays.
    private var bar: some View {
        HStack(alignment: .top, spacing: 4) {
            ForEach(streak.stops) { stop in
                let color = stop.daily.done ? Look.good : Look.ticket
                VStack(alignment: .leading, spacing: 8) {
                    GeometryReader { room in
                        color.frame(width: room.size.width * stop.fill)
                    }
                    .frame(height: 12)
                    .background(Look.night)
                    .clipShape(RoundedRectangle(cornerRadius: 4))
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) { prize(stop.daily) }
                        VStack(alignment: .leading, spacing: 4) { prize(stop.daily) }
                    }
                    .font(Look.text(.subheadline, .heavy))
                    .foregroundStyle(stop.daily.done ? Look.good : Look.dim)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(stop.daily.label): \(stop.daily.progress) of \(stop.daily.goal), \(stop.daily.tickets.said) tickets\(stop.daily.done ? " paid" : "")")
            }
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private func prize(_ daily: Streak.Daily) -> some View {
        HStack(spacing: 4) {
            Text("\(min(daily.progress, daily.goal).said)/\(daily.goal.said)").monospacedDigit()
            if daily.done { Pixels("check", size: 15) }
        }
        .fixedSize()
        Tickets(amount: daily.tickets, sign: true)
    }

    private var clock: some View {
        TimelineView(.periodic(from: .now, by: 1)) { tick in
            let left = Streak.left(until: streak.ends ?? tick.date, now: tick.date)
            HStack(spacing: 4) {
                Pixels("clock", size: 15)
                Text(left.short).font(Look.text(.subheadline, .heavy)).monospacedDigit()
            }
            .fixedSize()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Today ends in \(left.hours) hours \(left.minutes) minutes")
        }
        .foregroundStyle(streak.playedToday ? Look.dim : Look.ticket)
    }

    /// One freeze: solid when held, a dashed hole when not, and blinking when the next play will spend it,
    /// because it goes without asking.
    private struct Block: View {
        let ice: Streak.Ice
        let color: Color
        let frost: Color
        @Environment(\.accessibilityReduceMotion) private var still

        var body: some View {
            if ice == .due, !still {
                TimelineView(.periodic(from: .now, by: 0.5)) { tick in
                    block(lit: Int(tick.date.timeIntervalSinceReferenceDate * 2) % 2 == 0)
                }
            } else {
                block(lit: ice == .due)
            }
        }

        private func block(lit: Bool) -> some View {
            let shape = RoundedRectangle(cornerRadius: 8)
            let held = ice != .empty
            return Pixels("snow", size: 18)
                .foregroundStyle(lit ? Look.ink : held ? color : Look.line)
                .frame(width: 56)
                .frame(minHeight: 32, maxHeight: .infinity)
                .background(lit ? color : held ? frost : .clear, in: shape)
                .overlay(shape.strokeBorder(held ? color : Look.line, style: StrokeStyle(lineWidth: 2, dash: held ? [] : [4, 3])))
                .background { if held { shape.fill(Look.night).offset(x: 4, y: 4) } }
        }
    }
}
