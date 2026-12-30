// Passing's screen, in Swift (docs/PASSING.md §9): the hallway with who you passed in it, the one key that
// turns it on, and off again in one tap. Only this phone can hear others, so this is where it is asked.
import SwiftUI
import UIKit

private struct PassedAnswer: Decodable {
    struct Entry: Decodable {
        let player: Card
        /// On how many days in all.
        let days: Int
    }
    let passed: [Entry]
}

struct PassingRoom: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @ObservedObject private var passing = Passing.shared
    @Environment(\.scenePhase) private var phase
    @State private var state: PassingState?
    @State private var passed: [PassedAnswer.Entry] = []
    @State private var refusal: Refusal?
    @State private var problem: String?
    @State private var busy = false

    private let room = Art.room("passing")

    private var player: Account? { if case .player(let account) = session.who { account } else { nil } }
    private var signedOut: Bool { session.who == .nobody || refusal?.status == 401 }
    private var step: PassingStep? {
        state.map { .now(needsAge: $0.needs == "age", minor: player?.details?.age == "minor", serverOn: $0.on, phone: passing.phone) }
    }

    var body: some View {
        Screen(reload: reload) {
            PassingHall(looks: looks)
                .accessibilityElement()
                .accessibilityLabel("Passing")
                .accessibilityAddTraits(.isHeader)
        } content: {
            if signedOut {
                Say(line: "Sign in to pass players.")
                Button("Sign in") { router.open("/signin?next=/passing") }.buttonStyle(Pill(wide: true)).besideBack()
            } else if let step {
                if !passed.isEmpty { count }
                words(step)
                if let problem { Notice(text: problem, tone: .bad) }
                key(step)
                if !passed.isEmpty { people }
                if state?.on == true {
                    Button(busy ? "Turning off…" : "Turn off passing") { Task { await turn(on: false) } }
                        .buttonStyle(Pill.quiet(wide: true)).besideBack()
                        .disabled(busy)
                }
            } else if let refusal {
                Say(line: refusal.message)
                Button("Again") { Task { await load() } }.buttonStyle(Pill(wide: true)).besideBack()
            } else {
                // The shape of the line and its key while they are on the way.
                VStack(spacing: 24) {
                    RoundedRectangle(cornerRadius: 12).fill(Look.deck).frame(height: 56)
                    Capsule().fill(Look.deck).frame(height: 48)
                }
                .accessibilityHidden(true)
            }
        }
        .task(id: session.who == .nobody) { await load() }
        .onChange(of: phase) { _, now in
            // Back from iPhone Settings, where Bluetooth may have been switched.
            if now == .active { passing.refresh() }
        }
        .sensoryFeedback(.success, trigger: step) { before, now in before == .ask && now == .on }
    }

    /// Before the first pass the picture says what one is: you and somebody else. After that, only people you passed.
    private var looks: [String?] {
        guard let mine = player?.card?.look else { return [] }
        if passed.isEmpty { return step == .ask ? [mine, Cast.art.fallback] : [mine] }
        return [mine] + passed.map(\.player.look)
    }

    private var count: some View {
        HStack(spacing: 16) {
            Text(passed.count.said).font(Look.display(64)).foregroundStyle(Color(hex: room.color))
            Text("passed you since yesterday").font(Look.text(.title2, .heavy)).foregroundStyle(Look.paper)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func words(_ step: PassingStep) -> some View {
        switch step {
        case .minor: Say(line: "Passing is for players 18 and over.")
        case .age: Say(line: "Are you 18 or older?", small: "Passing is only for players who are.")
        case .ask: Say(line: "Walk past a player and you both get a pass.", small: "It uses Bluetooth, even in your pocket. They see your name and character a few hours later, never where.")
        case .denied: Say(line: "Bluetooth is off for Afterclass.")
        case .off: Say(line: "Bluetooth is off on this phone.", small: "Turn it on to pass players.")
        case .on: if passed.isEmpty { Say(line: "Nobody yet.", small: "Passes turn up a few hours after they happen.") }
        }
    }

    @ViewBuilder
    private func key(_ step: PassingStep) -> some View {
        switch step {
        case .ask:
            Button(busy ? "Turning on…" : "Turn it on") { Task { await turn(on: true) } }
                .buttonStyle(Pill(wide: true)).besideBack()
                .disabled(busy)
        case .age:
            Button("Say in Settings") { router.open("/settings") }.buttonStyle(Pill(wide: true)).besideBack()
        case .denied:
            Button("Open iPhone Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
            .buttonStyle(Pill(wide: true)).besideBack()
        case .minor, .off, .on:
            EmptyView()
        }
    }

    private var people: some View {
        VStack(spacing: 2) {
            ForEach(passed, id: \.player.handle) { entry in
                Button { router.open("/u/\(entry.player.handle.escaped)") } label: {
                    HStack(spacing: 14) {
                        Avatar(card: entry.player, size: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(entry.player.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                            if entry.days > 1 {
                                Text("Passed on \(entry.days) days").font(Look.text(.footnote)).foregroundStyle(Look.dim)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Look.deck)
                    .contentShape(Rectangle())
                    .accessibilityElement(children: .combine)
                }
                .buttonStyle(.plain)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 18))
    }

    // MARK: The server

    /// The pull: what this phone heard goes up first, then the list comes down.
    private func reload() async {
        await PassingLine.shared.carry()
        await load()
    }

    private func load() async {
        passing.refresh()
        // Their age answer may have changed on the Settings page a moment ago.
        await session.refresh()
        do {
            let now = try await PassingLine.shared.state()
            let answer: PassedAnswer = try await API.shared.get("/api/v1/passing/passed")
            (state, passed, refusal) = (now, answer.passed, nil)
        } catch let said as Refusal {
            // What is on screen stays: only an empty screen gives way to the reason.
            if state == nil || said.status == 401 { refusal = said }
        } catch {}
    }

    /// Turned off and the server did not answer: the phone is quiet already, and the server hears of it the next time the app reaches it.
    static func stopped(_ said: Refusal) -> String {
        said.status != 0 ? said.message : "This phone has stopped. The rest turns off when you're back online."
    }

    private func turn(on: Bool) async {
        guard !busy, let handle = player?.card?.handle else { return }
        busy = true
        defer { busy = false }
        problem = nil
        do {
            if on { try await PassingLine.shared.turnOn(handle) } else { try await PassingLine.shared.turnOff(handle) }
        } catch let said as Refusal {
            problem = on ? said.message : Self.stopped(said)
        } catch {}
        await load()
    }
}

/// One line, and at most one smaller one under it.
private struct Say: View {
    let line: String
    var small: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(line).font(Look.text(.title2, .heavy)).foregroundStyle(Look.paper)
            if let small { Text(small).font(Look.text(.body, .semibold)).foregroundStyle(Look.dim) }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }
}

/// The hallway between classes with people in it, on one grid: a cell of a person is a cell of the wall
/// (`Corridor.swift`, written from the site's own drawing). The wall runs on up behind the clock.
private struct PassingHall: View {
    let looks: [String?]

    var body: some View {
        Canvas { context, size in
            let cell = size.width / Corridor.width
            func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: Color) {
                // Hard edges, so no line shows between two blocks that touch.
                context.fill(Path(CGRect(x: x * cell, y: y * cell, width: w * cell, height: h * cell)), with: .color(color), style: FillStyle(antialiased: false))
            }
            for b in Corridor.blocks { block(b.x, b.y, b.w, b.h, Color(hex: b.color).opacity(b.opacity)) }
            // The ones at the back first, so a crowd stands behind whoever is in front.
            for (look, spot) in zip(looks, Corridor.spots).sorted(by: { $0.1.feet < $1.1.feet }) {
                block(spot.x - 10, spot.feet - 1, 20, 2, Look.ink.opacity(0.3))
                block(spot.x - 8, spot.feet + 1, 18, 1, Look.ink.opacity(0.3))
                let person = Image(uiImage: Cast.image(Cast.person(look), .big, key: Cast.key(look, [:]))).interpolation(.none)
                context.draw(person, in: CGRect(x: (spot.x - 20) * cell, y: (spot.feet - 54) * cell, width: 40 * cell, height: 54 * cell))
            }
        }
        .aspectRatio(Corridor.width / Corridor.height, contentMode: .fit)
        .background(alignment: .bottom) { Color(hex: Corridor.wall).frame(height: 1200).offset(y: -40) }
    }
}
