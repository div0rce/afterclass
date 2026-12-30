// Friends, in Swift: the same list, words and order as the site's /friends. No chat and nobody is "online
// now": a friend who chose to share shows the game they last played, by day.
import SwiftUI

private struct FriendList: Decodable {
    struct Friend: Decodable {
        struct Played: Decodable { let gameId: String; let at: String }
        let card: Card
        let lastPlayed: Played?
    }
    struct Request: Decodable { let card: Card; let at: String }
    let friends: [Friend]
    let incoming: [Request]
    let outgoing: [Request]
    let blocked: [Card]
}

private struct Found: Decodable {
    struct Player: Decodable { let card: Card; let relation: Relation }
    let players: [Player]
}

struct Friends: View {
    /// What the player is asked to confirm first.
    private enum Ask { case remove, block }
    private struct Invited: Decodable { let status: String? }

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @StateObject private var doing = Doing()
    @State private var list: FriendList?
    @State private var refusal: Refusal?
    @State private var text = ""
    @State private var found: Found?
    @State private var searchFailed: String?
    /// Goes up when something changed how the player stands with someone, so the search is asked again.
    @State private var turn = 0
    /// Friends invited in this visit; the server allows one a friend, a game and a day.
    @State private var nudged: Set<String> = []
    @State private var asking: (Ask, String)?
    @State private var showBlocked = false

    private var account: Account? { if case .player(let account) = session.who { account } else { nil } }
    private var query: String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.hasPrefix("@") ? String(trimmed.dropFirst()) : trimmed
    }

    var body: some View {
        Screen(reload: load) { Marquee(room: Art.room("friends")) { EmptyView() } } content: {
            if session.who == .nobody {
                Bare(icon: "heart", title: "Sign in to see your friends.", key: "Sign in") { router.open("/signin?next=/friends") }
            } else if let list {
                search
                people(list)
            } else if let refusal {
                Bare(icon: "heart", title: refusal.message, key: "Again") { Task { await load() } }
            } else {
                Rows { ForEach(0 ..< 6, id: \.self) { _ in Look.deck.frame(height: 64) } }.accessibilityHidden(true)
            }
        }
        .overlay(alignment: .bottom) { Toast(doing: doing) }
        .confirmationDialog(asking.map { $0.0 == .remove ? "Remove @\($0.1)?" : "Block @\($0.1)?" } ?? "", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible, presenting: asking) { ask in
            Button(ask.0 == .remove ? "Remove friend" : "Block", role: .destructive) { confirm(ask) }
        } message: { ask in
            Text(ask.0 == .remove ? "You both leave each other’s friends list. They are not told." : "You stop being friends, and neither of you can find, add or invite the other. They are not told. You can unblock them here later.")
        }
        .task(id: account?.card?.handle) {
            (list, refusal, found, nudged) = (nil, nil, nil, [])
            if account != nil { await load() }
        }
        .task(id: "\(query) \(turn)") { await look() }
    }

    // MARK: Finding somebody

    @ViewBuilder
    private var search: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                TextField("", text: $text, prompt: Text("Find a player by username").foregroundColor(Look.dim))
                    .font(Look.text())
                    .foregroundStyle(Look.paper)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .submitLabel(.search)
                    .onChange(of: text) { _, now in if now.count > 25 { text = String(now.prefix(25)) } }
                    .accessibilityLabel("Find a player by username")
                if !text.isEmpty {
                    Button { text = "" } label: { Pixels("cross", size: 14).foregroundStyle(Look.dim).frame(width: 44, height: 44).contentShape(Rectangle()) }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Clear")
                }
            }
            .padding(.leading, 16)
            .padding(.trailing, text.isEmpty ? 16 : 2)
            .frame(minHeight: 52)
            .background(Look.deck, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Look.line, lineWidth: 2))
            if query.count >= 2 {
                if let searchFailed {
                    hint(searchFailed)
                } else if let found {
                    if found.players.isEmpty {
                        hint("Nobody at \(account?.university?.title ?? "your campus") has a username starting with “\(query)”.")
                    } else {
                        Rows {
                            ForEach(found.players, id: \.card.handle) { one in
                                PlayerRow(card: one.card) { FriendKeys(handle: one.card.handle, relation: one.relation, doing: doing, after: changed) }
                            }
                        }
                    }
                } else {
                    hint("Searching…")
                }
            }
        }
    }

    private func hint(_ words: String) -> some View { Text(words).font(Look.text(.subheadline)).foregroundStyle(Look.dim) }

    private func look() async {
        guard account != nil, query.count >= 2 else { return (found, searchFailed) = (nil, nil) }
        // Once the typing stops.
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        do {
            let answer: Found = try await API.shared.get("/api/v1/players?q=\(query.escaped)")
            guard !Task.isCancelled else { return }
            (found, searchFailed) = (answer, nil)
        } catch let refusal as Refusal {
            if !Task.isCancelled { searchFailed = refusal.message }
        } catch {}
    }

    // MARK: Everybody

    @ViewBuilder
    private func people(_ list: FriendList) -> some View {
        if !list.incoming.isEmpty {
            Part(title: "Wants to be friends (\(list.incoming.count))") {
                Rows {
                    ForEach(list.incoming, id: \.card.handle) { one in
                        PlayerRow(card: one.card, sub: "Asked \(When.ago(one.at))", lit: true) { FriendKeys(handle: one.card.handle, relation: .incoming, doing: doing, after: changed) }
                    }
                }
            }
        }
        if list.friends.isEmpty {
            Bare(icon: "heart", title: "Nobody here yet", key: "Get your invite link") { router.open("/invite") }
        } else {
            Part(title: "Your friends (\(list.friends.count))") {
                Rows { ForEach(list.friends, id: \.card.handle) { friend($0) } }
            }
        }
        if !list.outgoing.isEmpty {
            Part(title: "Waiting on them (\(list.outgoing.count))") {
                Rows {
                    ForEach(list.outgoing, id: \.card.handle) { one in
                        PlayerRow(card: one.card, sub: "Asked \(When.ago(one.at))") { FriendKeys(handle: one.card.handle, relation: .outgoing, doing: doing, after: changed) }
                    }
                }
            }
        }
        if !list.blocked.isEmpty {
            DisclosureGroup(isExpanded: $showBlocked) {
                Rows {
                    ForEach(list.blocked, id: \.handle) { card in
                        PlayerRow(card: card, opens: false) {
                            Button("Unblock") { act("unblock:\(card.handle)", "DELETE", "/api/v1/blocks/\(card.handle.escaped)", "@\(card.handle) unblocked.") }
                                .buttonStyle(Pill.quiet(small: true))
                                .disabled(doing.busy != nil)
                        }
                    }
                }
                .padding(.top, 12)
            } label: {
                Text("Blocked (\(list.blocked.count))").font(Look.text()).foregroundStyle(Look.dim).frame(minHeight: 44)
            }
            .tint(Look.dim)
        }
    }

    private func friend(_ one: FriendList.Friend) -> some View {
        let handle = one.card.handle
        let when = one.lastPlayed.map { Days.label($0.at, now: Date()) }
        let playing = one.lastPlayed?.gameId == Games.current && when == "today"
        let sent = nudged.contains(handle)
        let game = Games.names[Games.current] ?? ""
        let sub = one.lastPlayed.flatMap { Games.names[$0.gameId] }.map { "Played \($0) \(when ?? "")" }
        return PlayerRow(card: one.card, sub: sub) {
            if !playing {
                Button(sent ? "Invited" : "Invite") { nudge(handle, game) }
                    .buttonStyle(Pill.quiet(small: true))
                    .disabled(doing.busy != nil || sent)
                    .accessibilityLabel(sent ? "Invited @\(handle) to \(game)" : "Invite @\(handle) to \(game)")
            }
            Menu {
                Button("See profile") { router.open("/u/\(handle.escaped)") }
                Button("Visit room") { router.open("/room/\(handle.escaped)") }
                Button("Remove friend") { asking = (.remove, handle) }
                Button("Block", role: .destructive) { asking = (.block, handle) }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(.body, weight: .heavy))
                    .foregroundStyle(Look.paper)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("More for @\(handle)")
        }
    }

    // MARK: Doing something about them

    private func act(_ key: String, _ method: String, _ path: String, _ done: String) {
        Task { if await doing.act(key, method, path, done: done) { await changed() } }
    }

    private func confirm(_ ask: (Ask, String)) {
        let (what, handle) = ask
        switch what {
        case .remove: act("remove:\(handle)", "DELETE", "/api/v1/friends/\(handle.escaped)", "@\(handle) removed.")
        case .block: act("block:\(handle)", "PUT", "/api/v1/blocks/\(handle.escaped)", "@\(handle) blocked.")
        }
    }

    private func nudge(_ handle: String, _ game: String) {
        Task {
            let went = await doing.act("nudge:\(handle)", "POST", "/api/v1/friends/\(handle.escaped)/invite", body: ["gameId": Games.current]) { (answer: Invited) in
                answer.status == "already" ? "You already invited @\(handle) to \(game) today." : "Invited @\(handle) to \(game)."
            }
            if went { nudged.insert(handle) }
        }
    }

    private func changed() async {
        turn += 1
        await load()
    }

    private func load() async {
        guard account != nil else { return await session.refresh() }
        do {
            list = try await API.shared.get("/api/v1/friends")
            refusal = nil
        } catch let said as Refusal {
            // A list already on screen stays; the pull says why it did not move.
            if list == nil { refusal = said } else { doing.said = .init(good: false, text: said.message) }
        } catch {}
    }
}
