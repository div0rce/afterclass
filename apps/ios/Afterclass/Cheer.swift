// The flash when an achievement unlocks, on a screen drawn in Swift (docs/FRONTEND.md §9c-3): the medal bursts up
// through the middle over turning light, with its name and what it paid, and is gone by itself. It never takes a
// tap. A page of the site flashes its own, so an unlock shown here is put down as read and not shown there again.
import SwiftUI
import UIKit

/// One player's. Give it `.id(handle)`, so nothing lined up for one is ever shown to the next.
struct CheersFor: View {
    let handle: String
    let unread: Int
    /// The account has one notice fewer to read.
    let shown: () async -> Void
    @State private var seen: Int?
    @State private var queue: [Cheers.Cheer] = []

    private var mark: String { "cheered:\(handle)" }

    var body: some View {
        ZStack {
            Color.clear // something to stand on: a view with nothing in it may never be told it is up
            if let now = queue.first { Flash(cheer: now).id(now.id) }
        }
        .allowsHitTesting(false)
        .task(id: unread) { await look() }
        .task(id: queue.first?.id) { await show() }
    }

    /// The count of unread notices rose, or this is the first look: read the newest and line up what is new.
    private func look() async {
        guard unread > seen ?? 0 else { return seen = unread }
        let count = unread
        guard let list: Cheers.List = try? await API.shared.get("/api/v1/notifications?limit=10"), !Task.isCancelled else { return }
        seen = count
        let store = UserDefaults.standard
        let last = store.object(forKey: mark) as? Double
        let due = Cheers.due(list.items, mark: last, now: Date().timeIntervalSince1970 * 1000)
        if let newest = Cheers.newest(list.items), newest > last ?? 0 { store.set(newest, forKey: mark) }
        queue += due.filter { !queue.contains($0) }
    }

    private func show() async {
        guard let now = queue.first else { return }
        Native.feel("win")
        AccessibilityNotification.Announcement("Achievement unlocked. \(now.name)").post()
        Task {
            guard let _: Nothing = try? await API.shared.send("POST", "/api/v1/notifications/read", body: ["ids": [now.id]]) else { return }
            await shown()
        }
        try? await Task.sleep(for: .seconds(Cheers.lasts))
        if !Task.isCancelled { queue.removeFirst() }
    }
}

/// The flash itself. `held` stops it at a moment, for a picture.
struct Flash: View {
    let cheer: Cheers.Cheer
    var held: Double?
    @State private var began = Date()
    @Environment(\.accessibilityReduceMotion) private var calm

    var body: some View {
        GeometryReader { glass in
            if calm {
                card(.still, turned: 0, glass.size)
            } else {
                TimelineView(.animation) { time in
                    let at = held ?? min(1, max(0, time.date.timeIntervalSince(began) / Cheers.lasts))
                    card(Cheers.Pose(at: at), turned: 40 * at, glass.size)
                }
            }
        }
        .ignoresSafeArea()
        .accessibilityHidden(true) // it is said aloud instead
    }

    private func card(_ pose: Cheers.Pose, turned: Double, _ glass: CGSize) -> some View {
        let far = max(glass.width, glass.height)
        let type = min(30, max(18, glass.width * 0.058))
        return ZStack {
            Color(hex: 0x0B0E24).opacity((calm ? 0.9 : 0.86) * (1 - pose.glow))
            Look.ticket.opacity(0.55 * pose.glow)
            Rays()
                .fill(Look.ticket.opacity(0.34))
                .frame(width: far * 2.2, height: far * 2.2)
                .rotationEffect(.degrees(turned))
                .mask { RadialGradient(colors: [.black, .clear], center: .center, startRadius: far * 0.24, endRadius: far * 0.68) }
                .frame(width: glass.width, height: glass.height)
            VStack(spacing: 6) {
                let side = min(glass.width * 0.46, 210)
                Pixels("star", size: side)
                    .foregroundStyle(Look.ticket)
                    .shadow(color: Look.ink, radius: 0, y: 6)
                    .scaleEffect(pose.size)
                    .rotationEffect(.degrees(pose.turn))
                    .offset(y: pose.drop * glass.height)
                Group {
                    Text("ACHIEVEMENT UNLOCKED")
                        .font(.system(size: 13, weight: .heavy, design: .rounded))
                        .kerning(2)
                        .foregroundStyle(Look.ticket)
                    if !cheer.name.isEmpty {
                        Text(cheer.name)
                            .font(Look.pixel(type))
                            .lineSpacing(type * 0.35)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: type * 14)
                            .shadow(color: Look.ink, radius: 0, y: 3)
                            .padding(.vertical, 4)
                    }
                    if cheer.tickets > 0 {
                        Tickets(amount: cheer.tickets, sign: true, icon: Look.ink)
                            .font(.system(size: 16, weight: .heavy, design: .rounded))
                            .foregroundStyle(Look.ink)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 4)
                            .background(Look.paper, in: Capsule())
                    }
                }
                .offset(y: 14 * (1 - pose.words))
                .compositingGroup()
                .opacity(pose.words)
            }
            .foregroundStyle(Look.paper)
            .padding(24)
        }
        .frame(width: glass.width, height: glass.height)
        .clipped()
        // Fades as one picture. Piece by piece, the medal's shadow showed through the medal.
        .compositingGroup()
        .opacity(pose.shows)
    }
}

/// Twenty rays, each as wide as the gap after it.
private struct Rays: Shape {
    func path(in rect: CGRect) -> Path {
        let (middle, far) = (CGPoint(x: rect.midX, y: rect.midY), rect.width / 2)
        return Path { path in
            for ray in 0 ..< 20 {
                let from = Double(ray) * 18 - 90
                path.move(to: middle)
                path.addArc(center: middle, radius: far, startAngle: .degrees(from), endAngle: .degrees(from + 9), clockwise: false)
                path.closeSubpath()
            }
        }
    }
}
