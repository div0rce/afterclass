// First run (docs/IOS.md §1l): one flow, left to right, from the first open into the app. You see what Afterclass
// is on the way home from class, sign in to the seat that is kept for you on the bus, say who you are and get to your
// room. No game is explained here: each does that itself the first time it is opened. The same screens and words as
// the site's (apps/web/src/platform/start.tsx, first.tsx). Everything happens in one scene (FirstScene.swift)
// that stays up the whole way; the steps slide by under it. What each step does is in StartSteps.swift and what it asks
// the server in StartFlow.swift.
import SwiftUI
import UIKit

struct Start: View {
    /// Every screen, left to right. Which way a change slides comes from here.
    enum Screen: Int, CaseIterable {
        case wait, welcome, email, code, line, name, year, look, phone, room, done
    }

    @ObservedObject private var session: Session
    @StateObject private var flow: Flow
    @Environment(\.accessibilityReduceMotion) private var calm
    /// The screen that is drawn. It follows `flow.screen` a moment behind, once it is known which way to go.
    @State private var shown = Screen.wait
    @State private var onward = true
    /// How tall the step is that is drawn, so the panel grows to it instead of jumping, and which step that was.
    @State private var tall: CGFloat = 0
    @State private var fitted = Screen.wait
    /// How tall the phone is, whatever is up over it.
    @State private var glass: CGFloat = 0
    /// What the scene keeps time by. Held, not watched: a beat redraws nothing else.
    @State private var tempo = Tempo()
    /// A keyboard is up, and there is half a screen left: the field, what it says back, the key and, over them, the
    /// face being named.
    @State private var typing = false
    /// What the home bar has at its foot.
    @State private var foot: CGFloat = 0
    /// How much of the glass the keyboard has. Room is made for it here and not by SwiftUI, so that the panel, the
    /// scene and who is in it all move by one clock.
    @State private var keyboard: CGFloat = 0
    /// A field has been touched, or the step that is up takes the keyboard by itself, and it is not there yet. Room is
    /// made for it at once, as much as the last one took: a slow phone says how tall it is well after it has started.
    @State private var coming = false
    /// The panel has arrived where there is room for it.
    @State private var risen = false
    /// What the phone last said of its keyboard, whatever was done about it.
    @State private var heard: CGFloat = 0
    /// The spring iOS moves its keyboard by.
    private static let ride = Animation.spring(response: 0.344, dampingFraction: 1)

    init(router: Router) {
        session = router.session
        _flow = StateObject(wrappedValue: Flow(router: router))
    }

    var body: some View {
        GeometryReader { space in
            let safe = space.safeAreaInsets
            let up = typing || coming
            let room = self.room(glass: space.size.height + safe.top + safe.bottom, foot: safe.bottom)
            let under = max(0, room - safe.bottom)
            let seen = space.size.height + safe.top - under
            let fit = Fit(wide: space.size.width, small: glass > 0 && glass <= 700, typing: up)
            let whole = shown == .welcome
            ZStack(alignment: .bottom) {
                // The opening has all of the glass, and the key lies on it.
                scene(fit, clock: safe.top, seen: whole ? space.size.height + safe.top + safe.bottom : seen - min(tall, max(0, seen - 96)) - 4)
                panel(fit, most: seen - 96, whole: whole).padding(.bottom, under)
                    // The panel's own cream goes on behind the keyboard: iOS rounds its corners, and its first one ever
                    // comes with a tip that is not as tall. It stands on the foot of the glass, not of the safe area, so
                    // it is that much taller, or the scene shows in a strip between it and the panel.
                    .background(alignment: .bottom) { Hue.night.opacity(whole ? 0 : 1).frame(height: under + safe.bottom).ignoresSafeArea(edges: .bottom) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .onChange(of: safe.bottom, initial: true) { _, now in foot = now }
            // With a keyboard up it would be drawn across their faces.
            .overlay(alignment: .top) { if let along = flow.along { Along(at: along.at, of: along.of, shows: !up && flow.screen != .name, calm: calm) } }
            .accessibilityHidden(shown == .look)
            // A finger drawn down puts the keyboard away.
            .simultaneousGesture(DragGesture(minimumDistance: 24).onChanged { if up, $0.translation.height > 36 { settle() } })
        }
        .ignoresSafeArea(.keyboard)
        .background { Color(hex: 0x1B2350).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { glass = $0 }.ignoresSafeArea() }
        .overlay { maker }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .onChange(of: flow.screen, initial: true) { _, next in turn(to: next) }
        .onChange(of: session.who, initial: true) { flow.met() }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
            guard let screen = note.object as? UIScreen, let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
            made(room: max(0, screen.bounds.height - frame.minY))
        }
        .task(id: coming) { await giveUp() }
        .task(id: flow.stuck) { await flow.unstick() }
        .task { await flow.arrive() }
    }

    /// The code and the phone's number are typed on the lower keyboard.
    private var digits: Bool { flow.screen == .code || flow.screen == .phone }

    /// A field is about to take the keyboard. The panel sets off first and iOS's keyboard with it, not the panel after
    /// it. The first keyboard since the app was opened waits until the panel is up: iOS holds everything still while it
    /// fetches that one, and the field would stand under it.
    private func ask() async {
        guard !typing, !KeyRoom.missing else { return }
        let first = !KeyRoom.met
        // A step that takes the keyboard by itself has room for it from the start, and is only still sliding in.
        if coming {
            if first { try? await Task.sleep(for: .milliseconds(300)) }
            return
        }
        guard first else { return withAnimation(calm ? nil : Self.ride) { coming = true } }
        // Up when it has arrived, not after so much time: a slow phone can stop halfway there. The waits are short, so
        // that none of them passes while it does, and few, so that the field is never kept waiting for good. Then one
        // more, for the frame it arrives on to reach the glass.
        risen = false
        withAnimation(calm ? nil : Self.ride) { coming = true } completion: { risen = true }
        for _ in 0 ..< 20 where !risen { try? await Task.sleep(for: .milliseconds(40)) }
        try? await Task.sleep(for: .milliseconds(40))
    }

    /// The field let go of it, and the panel goes down with it. Not when the next step's field is about to have it.
    private func leave() {
        guard !coming else { return }
        withAnimation(calm ? nil : Self.ride) { (typing, keyboard) = (false, 0) }
    }

    /// How much there is room for: what the keyboard that is up takes, or the one on its way will.
    private func room(glass: CGFloat, foot: CGFloat) -> CGFloat {
        guard coming, !typing else { return keyboard }
        return KeyRoom.expected(KeyRoom.last(digits: digits), digits: digits, glass: glass, foot: foot)
    }

    /// The keyboard is on its way to standing this tall.
    private func made(room taken: CGFloat) {
        heard = taken
        // The bar that stands in for a keyboard while a real one is plugged in is no reason to change the scene.
        let up = KeyRoom.whole(taken)
        // Asked before this one is remembered: it is what the panel stands clear of now.
        let clear = KeyRoom.clear(of: taken, made: room(glass: glass, foot: foot))
        if up { KeyRoom.came(taken, digits: digits) } else { KeyRoom.went() }
        // Between two fields it can be sent away and called back in one breath.
        if coming, taken == 0 { return }
        withAnimation(calm ? nil : Self.ride) { (typing, keyboard, coming) = (up, up ? clear : taken, false) }
    }

    /// A keyboard that room was made for and that never came: there is a real one plugged in. A second and a half is
    /// long for a keyboard and short for a step standing too high. It is counted in short waits, because none of them
    /// passes while the phone stands still to fetch the keyboard.
    private func giveUp() async {
        for _ in 0 ..< 15 {
            guard coming, (try? await Task.sleep(for: .milliseconds(100))) != nil else { return }
        }
        guard coming else { return }
        let up = KeyRoom.whole(heard)
        KeyRoom.missing = !up
        let clear = KeyRoom.clear(of: heard, made: room(glass: glass, foot: foot))
        withAnimation(calm ? nil : Self.ride) { (typing, keyboard, coming) = (up, up ? clear : heard, false) }
    }

    /// Puts the keyboard away, whichever field it is up for.
    private func settle() {
        withAnimation(calm ? nil : Self.ride) { (typing, keyboard, coming) = (false, 0, false) }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }

    // MARK: Going on and back

    private func turn(to next: Screen) {
        guard next != shown else { return }
        // The code's field takes the keyboard by itself: there is nothing else to do there.
        let keys = next == .code && !KeyRoom.missing
        // Out of waiting there is nothing to slide away from.
        if shown == .wait || calm {
            shown = next
            expect(keys)
        } else {
            onward = next.rawValue > shown.rawValue
            // What is leaving has to hear which way before it goes.
            Task {
                withAnimation(Self.ride) { expect(keys) }
                withAnimation(.timingCurve(0.2, 0.9, 0.25, 1, duration: 0.28)) { shown = flow.screen }
            }
        }
        AccessibilityNotification.ScreenChanged().post()
    }

    /// Whether the step takes the keyboard by itself. Digits take less room than the letters that may still be up, so it
    /// is made anew.
    private func expect(_ keys: Bool) {
        if keys { typing = false }
        coming = keys
    }

    private var slide: AnyTransition {
        .asymmetric(
            insertion: .move(edge: onward ? .trailing : .leading),
            removal: .move(edge: onward ? .leading : .trailing).combined(with: .opacity).animation(.easeIn(duration: 0.17))
        )
    }

    // MARK: The scene

    private func scene(_ fit: Fit, clock: CGFloat, seen: CGFloat) -> some View {
        FirstScene(tempo: tempo, place: flow.place, seat: flow.seat, pieces: flow.inside, near: flow.screen == .name, typing: fit.typing, cheer: flow.cheer, party: flow.screen == .done, seen: seen, wide: fit.wide, clock: clock)
            .ignoresSafeArea()
            .contentShape(Rectangle())
            // The way on, for whoever goes for the seat itself; and a tap beside a field puts the keyboard away.
            .onTapGesture {
                guard flow.screen == .welcome else { return settle() }
                Native.feel("tap")
                flow.sit()
            }
    }

    // MARK: The panel

    private func panel(_ fit: Fit, most: CGFloat, whole: Bool) -> some View {
        ScrollView {
            ZStack(alignment: .top) {
                let screen = shown
                step(screen, fit)
                    .padding(.top, fit.typing ? 12 : fit.small ? 14 : 20)
                    .padding(.horizontal, 20)
                    .padding(.bottom, fit.typing ? 8 : 16)
                    .frame(maxWidth: 480, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { measured(screen, $0) }
                    .frame(maxWidth: .infinity)
                    .id(screen)
                    .transition(slide)
            }
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollDisabled(tall <= most)
        .scrollBounceBehavior(.basedOnSize)
        .frame(height: min(tall, max(0, most)))
        .background(Hue.night.opacity(whole ? 0 : 1).ignoresSafeArea(edges: .bottom))
        .padding(.top, 4)
        .background(Look.ink.opacity(whole ? 0 : 1))
        // The sticker lies on the floor of the scene, just over the panel's edge.
        .overlay(alignment: .top) {
            if let tag = flow.tag {
                let low = fit.small && flow.screen == .year
                // Its foot is what is placed: it grows upward, and never over the title.
                Sticker(name: tag, wide: fit.wide, small: low, calm: calm).fixedSize().frame(height: 0, alignment: .bottom).offset(y: low ? -4 : -12)
            }
        }
    }

    private func measured(_ screen: Screen, _ now: CGFloat) {
        guard screen == shown, now != tall else { return }
        // The first step there is stands where it belongs from the start: nobody saw what was there before it.
        withAnimation(calm || fitted == .wait ? nil : Self.ride) { tall = now }
        fitted = screen
    }

    private func step(_ screen: Screen, _ fit: Fit) -> some View {
        let keyboard = Keyboard(ask: ask, leave: leave)
        return VStack(alignment: .leading, spacing: fit.typing ? 8 : fit.small ? 10 : 14) {
            // The sticker on the person says what is being picked, once there is no room for both.
            if let title = flow.title(screen), !(fit.typing && screen == .name) {
                Text(title)
                    .font(Look.display(min(29.6, max(21.6, fit.wide * 0.066))))
                    .foregroundStyle(Look.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            switch screen {
            case .wait:
                Bones(calm: calm)
                if let problem = flow.problem { Notice(text: problem, tone: .bad, cream: true).id(problem) }
            case .welcome: WelcomeStep(flow: flow)
            case .email: EmailStep(flow: flow, keyboard: keyboard)
            case .code: CodeStep(flow: flow, keyboard: keyboard)
            case .line: LineStep(flow: flow)
            case .name: NameStep(flow: flow, fit: fit, keyboard: keyboard)
            case .year: YearStep(flow: flow)
            // The maker is over all of it.
            case .look: Color.clear.frame(height: 220)
            case .phone: PhoneStep(flow: flow, keyboard: keyboard)
            case .room: RoomStep(flow: flow, fit: fit)
            case .done: DoneStep(flow: flow)
            }
        }
    }

    // MARK: The character maker

    /// The maker fills the glass. Skip keeps the character their name gave them.
    @ViewBuilder
    private var maker: some View {
        if shown == .look, let card = flow.account?.card, let look = card.look {
            Maker(handle: card.handle, saved: look, made: flow.account?.characterMade ?? false, title: "Make it you", onDone: { flow.next() }) {
                Button("Skip") { flow.next() }.buttonStyle(Knob(word: true))
            }
            .transition(slide)
        }
    }
}

extension Start {
    /// The bus's own colors: its cream paint, ink, and the red it is known by (`.st-panel` in start.css).
    enum Hue {
        static let night = Color(hex: 0xF4F1E8)
        static let deck = Color(hex: 0xFFFFFF)
        static let deck2 = Color(hex: 0xE6DFCD)
        static let dim = Color(hex: 0x565A75)
        static let red = Color(hex: 0xD8203A)
        static let edge = Color(hex: 0x8C1024)
        static let good = Color(hex: 0x0F7A44)
        static let bad = Color(hex: 0xB3122B)
    }
}

extension Start {
    /// What the steps are laid out by: how wide the phone is, whether there is little to see of it, and whether half
    /// of that is under a keyboard.
    struct Fit {
        let wide: CGFloat
        let small: Bool
        let typing: Bool
    }
}

extension Start {
    /// What a field says to the frame, so that room for a keyboard is made and given back with it and not once iOS has
    /// got round to saying so.
    struct Keyboard {
        /// The field is about to take it. Comes back when it may.
        let ask: @MainActor () async -> Void
        /// The field let go of it.
        let leave: @MainActor () -> Void
    }
}

// MARK: - Pieces of the frame

private extension Start {
    /// How far along: one segment to a screen, the one you are on blinking.
    struct Along: View {
        let at: Int
        let of: Int
        /// It is still said when it is not drawn.
        let shows: Bool
        let calm: Bool

        var body: some View {
            HStack(spacing: 4) {
                ForEach(0 ..< of, id: \.self) { i in
                    if i == at, !calm {
                        TimelineView(.periodic(from: .now, by: 0.55)) { tick in
                            segment(lit: true).opacity(Int(tick.date.timeIntervalSinceReferenceDate / 0.55) % 2 == 0 ? 1 : 0.55)
                        }
                    } else {
                        segment(lit: i <= at)
                    }
                }
            }
            .opacity(shows ? 1 : 0)
            // Gone at once, before what hangs on the wall rides up through where it was, and back once that is down again.
            .animation(shows && !calm ? .linear(duration: 0.2).delay(0.15) : nil, value: shows)
            .padding(.top, 10)
            .padding(.horizontal, 12)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Step \(at + 1) of \(of)")
        }

        private func segment(lit: Bool) -> some View {
            Rectangle().fill(lit ? Hue.red : Hue.night)
                .overlay(Rectangle().strokeBorder(Look.ink, lineWidth: 2))
                .frame(height: 8)
        }
    }

    /// The name on a sticker by the seat. The longer it is the smaller it is set, and smaller again where the camera is
    /// so far back that it would be over their faces.
    struct Sticker: View {
        let name: String
        let wide: CGFloat
        let small: Bool
        let calm: Bool
        @State private var stuck = false

        var body: some View {
            Text("@\(name)")
                .font(.custom("DelaGothicOne-Regular", fixedSize: min(small ? 13.6 : 20.8, max(11.2, (small ? 0.8 : 1.18) * wide / CGFloat(max(name.count, 12))))))
                .foregroundStyle(Look.ink)
                .multilineTextAlignment(.center)
                .padding(.horizontal, small ? 10 : 14)
                .padding(.top, small ? 3 : 7)
                .padding(.bottom, small ? 5 : 9)
                .background(Hue.night, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Look.ink, lineWidth: 3))
                .rotationEffect(.degrees(-2))
                .scaleEffect(calm || stuck ? 1 : 0.6)
                .padding(.horizontal, 12)
                .accessibilityHidden(true)
                .onAppear { withAnimation(.timingCurve(0.2, 1.5, 0.4, 1, duration: 0.18)) { stuck = true } }
        }
    }

    /// The panel before anybody knows who is here: the shapes of a heading, a field and a key.
    struct Bones: View {
        let calm: Bool

        var body: some View {
            TimelineView(.periodic(from: .now, by: 0.55)) { tick in
                VStack(alignment: .leading, spacing: 14) {
                    RoundedRectangle(cornerRadius: 10).fill(Hue.deck).frame(width: 220, height: 32)
                    RoundedRectangle(cornerRadius: 16).fill(Hue.deck).frame(height: 56)
                    RoundedRectangle(cornerRadius: 16).fill(Hue.deck2).frame(height: 56)
                }
                .opacity(calm || Int(tick.date.timeIntervalSinceReferenceDate / 0.55) % 2 == 0 ? 1 : 0.55)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Loading")
        }
    }
}
