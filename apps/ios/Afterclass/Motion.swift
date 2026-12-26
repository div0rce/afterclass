// How the app moves between its tabs (docs/IOS.md §1d), the same as the site (motion.tsx): a tab comes in
// a few points from the side it sits on, and the way to a player's room and back is a ride on the red
// campus bus. Nothing waits on the ride: the tab it goes to loads underneath. A player who asked iOS
// for less motion gets none of it. A Swift screen opened over a tab keeps iOS's own push and swipe back.
import SwiftUI
import UIKit

@MainActor
final class Motion: ObservableObject {
    /// One ride under way.
    struct Trip: Identifiable {
        let id = UUID()
        let side: Ride.Side
        let sky: Ride.Sky
        let sign: String
        let to: MainTab
        /// The screen the player left, held still until the street has covered it.
        let last: UIView?
    }

    /// One arrival of a tab without a ride.
    struct Step: Equatable {
        var count = 0
        var side = Ride.Side.right
    }

    /// The screen the player left, kept over the tab they went to until that one has drawn itself: a page of the
    /// site is an empty night for a few frames after its tab comes up.
    struct Hold {
        let id = UUID()
        let tab: MainTab
        let last: UIView
        /// The tab has drawn, and slides in over the picture.
        var landing = false
    }

    @Published private(set) var trip: Trip?
    @Published private(set) var hold: Hold?
    /// The bus is driving off, and the tab it went to shows behind it.
    @Published private(set) var leaving = false
    @Published private(set) var steps: [MainTab: Step] = [:]

    /// Slower in a rehearsal only, so a ride can be photographed.
    static var pace: Double {
        #if DEBUG
        return max(1, UserDefaults.standard.double(forKey: "rehearse-pace"))
        #else
        return 1
        #endif
    }

    let art: Ride.Art?
    /// Tabs that have had something to show.
    private var there: Set<MainTab> = []
    private var pulledUp = false
    private var pictures: [String: UIImage] = [:]

    init() {
        art = Bundle.main.url(forResource: "Ride", withExtension: "json").flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Ride.Art.self, from: $0) }
    }

    /// The player changes tab. `campus` is the player's, by slug: with no buses there, or no player, there is no ride.
    func go(from: MainTab, to: MainTab, campus: String?) {
        guard from != to else { return }
        hold = nil
        guard !UIAccessibility.isReduceMotionEnabled else {
            trip = nil
            keep(over: to)
            return
        }
        let side = Ride.side(from: from, to: to)
        guard from == .room || to == .room, let campus = campus.flatMap({ art?.campuses[$0] }) else {
            trip = nil
            steps[to] = Step(count: steps[to]?.count ?? 0, side: side)
            keep(over: to)
            return
        }
        let now = Date()
        let made = Trip(side: side, sky: Ride.sky(at: now, over: campus.place), sign: campus.sign(at: now), to: to, last: Self.glass())
        pulledUp = false
        leaving = false
        trip = made
        after(Ride.pullUp, made) { $0.pulledUp = true; $0.leave() }
        after(Ride.giveUp, made) { $0.leave(anyway: true) }
    }

    private func keep(over tab: MainTab) {
        guard let last = Self.front() else { return }
        let made = Hold(tab: tab, last: last)
        hold = made
        // Whatever the page does, a tap is answered by now.
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(Ride.patience * Self.pace))
            if self?.hold?.id == made.id { self?.drawn(tab) }
        }
    }

    /// The tab that came up has drawn itself: it slides in over the picture, which then goes.
    func drawn(_ tab: MainTab) {
        guard let now = hold, now.tab == tab, !now.landing else { return }
        hold?.landing = true
        if !UIAccessibility.isReduceMotionEnabled { steps[tab]?.count += 1 }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(Ride.step * Self.pace))
            if self?.hold?.id == now.id { self?.hold = nil }
        }
    }

    /// A tab has something to show: its page has loaded, or its Swift front has drawn its first picture.
    func arrived(_ tab: MainTab) {
        there.insert(tab)
        leave()
    }

    private func leave(anyway: Bool = false) {
        guard let trip, !leaving, anyway || (pulledUp && there.contains(trip.to)) else { return }
        leaving = true
        after(Ride.driveOff, trip) { $0.trip = nil; $0.leaving = false }
    }

    /// Later, if this is still the ride under way.
    private func after(_ seconds: Double, _ trip: Trip, _ then: @escaping @MainActor (Motion) -> Void) {
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds * Self.pace))
            guard let self, self.trip?.id == trip.id else { return }
            then(self)
        }
    }

    /// The screen as it is now, before the tab under it changes.
    private static func glass() -> UIView? {
        let windows = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
        return windows.first?.snapshotView(afterScreenUpdates: false)
    }

    /// The tab on screen without the bar under it. The bar is live and see-through, so a picture of it kept
    /// behind itself would light it up for a moment.
    private static func front() -> UIView? {
        let windows = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
        var next = windows.first?.rootViewController.map { [$0] } ?? []
        while !next.isEmpty {
            let one = next.removeFirst()
            if let tabs = one as? UITabBarController { return tabs.selectedViewController?.view.snapshotView(afterScreenUpdates: false) }
            next += one.children
        }
        return nil
    }

    func picture(_ name: String) -> UIImage {
        if let kept = pictures[name] { return kept }
        let read = UIImage(named: name) ?? UIImage()
        pictures[name] = read
        return read
    }

    /// The three pictures the next ride needs, read ahead so the bus is there on the tap.
    func ready(campus: String?) async {
        guard let campus = campus.flatMap({ art?.campuses[$0] }) else { return }
        let sky = Ride.sky(at: Date(), over: campus.place)
        for name in [Ride.street(sky), Ride.bus(sky, .left), Ride.bus(sky, .right)] where pictures[name] == nil {
            if let read = await UIImage(named: name)?.byPreparingForDisplay() { pictures[name] = read }
        }
    }
}

/// The ride, over everything, the tab bar too. It takes no tap.
struct RideOver: View {
    @ObservedObject var motion: Motion
    @EnvironmentObject private var session: Session

    var body: some View {
        ZStack {
            if let trip = motion.trip, let art = motion.art {
                RideScene(trip: trip, art: art, motion: motion).id(trip.id)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task(id: session.campus) { await motion.ready(campus: session.campus) }
    }
}

private struct RideScene: View {
    let trip: Motion.Trip
    let art: Ride.Art
    @ObservedObject var motion: Motion
    /// Where the street stands, in screens: it comes in from behind the bus and leaves ahead of it.
    @State private var street: CGFloat = -1
    @State private var bus: CGFloat = 0.3

    private var way: CGFloat { trip.side == .right ? 1 : -1 }
    /// Under the drawing, and past its edge as it leaves.
    private var air: Color {
        switch trip.sky {
        case .day: Color(hex: 0x3FA4EE)
        case .dusk: Color(hex: 0x3A3F8F)
        case .night: Color(hex: 0x090D2B)
        }
    }

    var body: some View {
        GeometryReader { glass in
            ZStack {
                if !motion.leaving, let last = trip.last { Still(view: last) }
                ZStack {
                    air
                    // The street is drawn once, for a bus driving right.
                    drawing(Ride.street(trip.sky)).scaleEffect(x: way, y: 1)
                    ZStack {
                        drawing(Ride.bus(trip.sky, trip.side))
                        Lamps(runs: art.lamps(trip.sign, trip.side)).fill(Color(hex: 0xFFC23D))
                    }
                    .frame(width: art.w, height: art.h)
                    .scaleEffect(bus, anchor: UnitPoint(x: far.x / art.w, y: far.y / art.h))
                }
                .frame(width: glass.size.width, height: glass.size.height)
                .clipped()
                .offset(x: street * way * glass.size.width)
            }
            .frame(width: glass.size.width, height: glass.size.height)
        }
        .onAppear {
            withAnimation(curve(0.2, 0.8, 0.2, 1, Ride.pullUp * 0.36)) { street = 0 }
            withAnimation(curve(0.25, 0.6, 0.3, 1, Ride.pullUp)) { bus = 1 }
        }
        .onChange(of: motion.leaving) { _, leaving in
            guard leaving else { return }
            withAnimation(curve(0.6, 0, 0.9, 0.4, Ride.driveOff)) { street = 1.04 }
            withAnimation(curve(0.5, 0, 0.9, 0.5, Ride.driveOff)) { bus = 1.5 }
        }
    }

    private var far: Ride.Point { art.far(trip.side) }

    private func curve(_ a: Double, _ b: Double, _ c: Double, _ d: Double, _ seconds: Double) -> Animation {
        .timingCurve(a, b, c, d, duration: seconds * Motion.pace)
    }

    /// One drawn pixel to one point, so every edge stays sharp. It covers every iPhone.
    private func drawing(_ name: String) -> some View {
        Image(uiImage: motion.picture(name)).interpolation(.none).resizable().frame(width: art.w, height: art.h)
    }
}

/// The sign's lit lamps, in the drawing's own pixels.
private struct Lamps: Shape {
    let runs: [[Ride.Point]]

    func path(in rect: CGRect) -> Path {
        var path = Path()
        for run in runs {
            path.addLines(run.map { CGPoint(x: rect.minX + $0.x, y: rect.minY + $0.y) })
            path.closeSubpath()
        }
        return path
    }
}

/// A picture of the screen that was.
private struct Still: UIViewRepresentable {
    let view: UIView
    func makeUIView(context: Context) -> UIView { view }
    func updateUIView(_ view: UIView, context: Context) {}
}

/// A tab comes up whole and only travels the last few points, from the side it sits on. Until it has drawn
/// itself the screen before it stays, so there is never an empty one between two tabs.
struct TabStep: ViewModifier {
    let tab: MainTab
    @ObservedObject var motion: Motion

    private struct Drift { var x: CGFloat = 0 }

    func body(content: Content) -> some View {
        let step = motion.steps[tab] ?? Motion.Step()
        let start: CGFloat = step.side == .right ? 18 : -18
        ZStack {
            Look.night.ignoresSafeArea()
            if let hold = motion.hold, hold.tab == tab {
                // Over the page while it draws, under it while it slides.
                Still(view: hold.last).id(hold.id).ignoresSafeArea().allowsHitTesting(false).accessibilityHidden(true).zIndex(hold.landing ? 0 : 2)
            }
            content
                .keyframeAnimator(initialValue: Drift(), trigger: step.count) { view, now in
                    view.offset(x: now.x)
                } keyframes: { _ in
                    KeyframeTrack(\.x) {
                        MoveKeyframe(start)
                        CubicKeyframe(0, duration: Ride.step * Motion.pace)
                    }
                }
                .zIndex(1)
        }
    }
}
