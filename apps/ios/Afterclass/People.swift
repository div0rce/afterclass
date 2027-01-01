// What the screens about other players share (apps/web/src/platform/social.tsx): a player on a row, doing
// something about them and saying what came of it.
import SwiftUI

/// Something done on the server, one at a time: which key is busy, and what to tell the player about it.
@MainActor
final class Doing: ObservableObject {
    struct Said: Equatable {
        let good: Bool
        let text: String
        let id = UUID()
    }

    @Published private(set) var busy: String?
    @Published var said: Said?

    /// `done` is the good news, worked out from the answer. True when it worked.
    @discardableResult
    func act<Answer: Decodable>(_ key: String, _ method: String, _ path: String, body: (any Encodable)? = nil, done: (Answer) -> String?) async -> Bool {
        guard busy == nil else { return false }
        busy = key
        defer { busy = nil }
        do {
            let answer: Answer = try await API.shared.send(method, path, body: body)
            said = done(answer).map { Said(good: true, text: $0) }
            return true
        } catch let refusal as Refusal {
            said = Said(good: false, text: refusal.message)
        } catch {}
        return false
    }

    @discardableResult
    func act(_ key: String, _ method: String, _ path: String, body: (any Encodable)? = nil, done: String? = nil) async -> Bool {
        await act(key, method, path, body: body) { (_: Nothing) in done }
    }
}

/// What just happened, floating over the way back so it shows wherever on the screen the player is.
struct Toast: View {
    @ObservedObject var doing: Doing

    var body: some View {
        ZStack {
            if let said = doing.said {
                Notice(text: said.text, tone: said.good ? .good : .bad)
                    .shadow(color: .black.opacity(0.5), radius: 12, y: 6)
                    .id(said.id)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .task {
                        try? await Task.sleep(for: .seconds(said.good ? 4.5 : 7))
                        if !Task.isCancelled, doing.said == said { doing.said = nil }
                    }
            }
        }
        .animation(.easeOut(duration: 0.18), value: doing.said)
        .padding(.horizontal, 16)
        .padding(.bottom, 84)
        .sensoryFeedback(trigger: doing.said) { _, now in now.map { $0.good ? .success : .error } }
    }
}

/// A crew's tag, or a word that says how things stand.
struct Tag: View {
    let text: String

    var body: some View {
        Text(text)
            .font(Look.text(.caption2, .heavy))
            .foregroundStyle(Look.paper)
            .lineLimit(1)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Look.line, in: RoundedRectangle(cornerRadius: 6))
    }
}

/// A player on a list, with whatever can be done about them at its end. A tap on them opens their page.
struct PlayerRow<End: View>: View {
    let card: Card
    /// A second line. Their own title when there is none.
    var sub: String?
    var opens = true
    var lit = false
    @ViewBuilder let end: End
    @EnvironmentObject private var router: Router

    var body: some View {
        HStack(spacing: 10) {
            Button { router.open("/u/\(card.handle.escaped)") } label: { who }
                .buttonStyle(.plain)
                .disabled(!opens)
            HStack(spacing: 6) { end }.fixedSize()
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(lit ? Look.deck2 : Look.deck)
        .overlay(alignment: .leading) { if lit { Look.ticket.frame(width: 4) } }
    }

    private var who: some View {
        HStack(spacing: 12) {
            Avatar(card: card, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                // The crew tag goes under a name it would cut short.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) { named }
                    VStack(alignment: .leading, spacing: 2) { named }
                }
                if !second.isEmpty { Text(second).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim).lineLimit(2) }
            }
            Spacer(minLength: 0)
        }
        .multilineTextAlignment(.leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var named: some View {
        Text(card.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).lineLimit(1)
        if let tag = card.guildTag { Tag(text: tag).accessibilityLabel("Crew tag: \(tag)") }
    }

    private var second: String {
        [card.displayName == nil ? nil : "@\(card.handle)", sub ?? card.title].compactMap { $0 }.joined(separator: " · ")
    }
}

/// Rows that belong together, on one sheet.
struct Rows<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(spacing: 2) { content }.clipShape(RoundedRectangle(cornerRadius: 18))
    }
}

/// How two players stand.
enum Relation: String, Decodable { case none, outgoing, incoming, friend, `self` }

/// The keys that move a friendship forward from wherever it stands. Friends get none here.
struct FriendKeys: View {
    private struct Asked: Decodable { let status: String }

    let handle: String
    let relation: Relation
    @ObservedObject var doing: Doing
    let after: () async -> Void

    var body: some View {
        Group {
            switch relation {
            case .none:
                Button { go { await doing.act("add:\(handle)", "POST", "/api/v1/friends/requests", body: ["handle": handle]) { (answer: Asked) in answer.status == "friends" ? "You and @\(handle) are friends." : "Request sent to @\(handle)." } } } label: { Text("Add") }
                    .buttonStyle(Pill(small: true))
                    .accessibilityLabel("Add @\(handle) as a friend")
            case .outgoing:
                Button("Cancel") { go { await doing.act("cancel:\(handle)", "DELETE", "/api/v1/friends/requests/\(handle.escaped)", done: "Request cancelled.") } }
                    .buttonStyle(Pill.quiet(small: true))
                    .accessibilityLabel("Cancel your request to @\(handle)")
            case .incoming:
                Button("Accept") { go { await doing.act("accept:\(handle)", "POST", "/api/v1/friends/requests/\(handle.escaped)/accept", done: "You and @\(handle) are friends.") } }
                    .buttonStyle(Pill(small: true))
                    .accessibilityLabel("Accept @\(handle) as a friend")
                Button("Decline") { go { await doing.act("decline:\(handle)", "DELETE", "/api/v1/friends/requests/\(handle.escaped)") } }
                    .buttonStyle(Pill.quiet(small: true))
                    .accessibilityLabel("Decline the request from @\(handle)")
            case .friend: Tag(text: "Friends")
            case .self: Tag(text: "You")
            }
        }
        .disabled(doing.busy != nil)
    }

    private func go(_ work: @escaping () async -> Bool) {
        Task { if await work() { await after() } }
    }
}
