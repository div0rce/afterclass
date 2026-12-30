// A screen that shows one answer from the server to a signed-in player: the way in for a visitor, the wait,
// the refusal, the pull. The screens that only read are built on it. And the iOS share sheet.
import SwiftUI
import UIKit

struct ForPlayer<Answer: Decodable, Aside: View, Content: View>: View {
    /// A key of `Art.rooms`: the marquee, and the icon of every state.
    let room: String
    var title: String?
    /// What the server is asked, and where signing in leads back to.
    let ask: String
    let path: String
    @ViewBuilder let aside: (Answer) -> Aside
    @ViewBuilder let content: (Answer) -> Content

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @State private var answer: Answer?
    @State private var refusal: Refusal?
    @State private var pulled: String?

    private var player: String? { if case .player(let account) = session.who { account.card?.handle ?? "" } else { nil } }
    private var look: Art.Room { Art.room(room) }

    var body: some View {
        Screen(reload: load) {
            Marquee(room: look) { if let answer { aside(answer) } }
        } content: {
            if session.who == .nobody {
                Bare(icon: look.icon, title: "Sign in to see this.", key: "Sign in") { router.open("/signin?next=\(path)") }
            } else if let answer {
                if let pulled { Notice(text: pulled, tone: .bad) }
                content(answer)
            } else if let refusal {
                Bare(icon: look.icon, title: refusal.message, key: "Again") { Task { await load() } }
            } else {
                ForEach(0 ..< 4, id: \.self) { _ in RoundedRectangle(cornerRadius: 18).fill(Look.deck).frame(height: 96) }.accessibilityHidden(true)
            }
        }
        .task(id: player) {
            (answer, refusal, pulled) = (nil, nil, nil)
            if player != nil { await load() }
        }
    }

    private func load() async {
        guard let mine = player else { return await session.refresh() }
        do {
            let said: Answer = try await API.shared.get(ask)
            guard mine == player else { return }
            (answer, refusal, pulled) = (said, nil, nil)
        } catch let said as Refusal {
            guard mine == player else { return }
            // What is up stays up; the pull says why it did not change.
            if answer == nil { refusal = said } else { pulled = said.message }
        } catch {}
    }
}

/// A box on the night that things stand in.
struct Deck: ViewModifier {
    func body(content: Content) -> some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Look.deck, in: RoundedRectangle(cornerRadius: 18))
    }
}

@MainActor
enum Sharing {
    /// The iOS share sheet. `done` runs only when it went somewhere.
    static func sheet(_ items: [Any], done: @escaping @MainActor () async -> Void) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, went, _, _ in
            guard went else { return }
            Task { @MainActor in await done() }
        }
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        guard var top = window?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        top.present(sheet, animated: true)
    }

    /// One more on the day's count for where it was shared from: where, never who (docs/ANALYTICS.md §13).
    static func count(_ surface: String) async {
        let _: Nothing? = try? await API.shared.send("POST", "/api/v1/shares", body: ["surface": surface])
    }
}
