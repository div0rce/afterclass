// A player's page, in Swift, as on the site (apps/web/src/platform/profile-page.tsx): their card, what can be done
// here, and what stands under it. You and /u/<name> both draw this, so your own page is the one everybody else
// sees, with your keys on it. What others see is the owner's choice, and the server sends no more than that.
import SwiftUI

struct Profile<Under: View>: View {
    private enum Ask { case remove, block }
    private struct Invited: Decodable { let status: String? }

    private let handle: String
    /// Asked again with the page, for what stands under the card.
    private let also: () async -> Void
    private let under: Under
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @StateObject private var doing = Doing()
    @State private var page: PlayerPage?
    /// The player's own numbers, to stand beside another's.
    @State private var mine: PlayerPage?
    @State private var refusal: Refusal?
    @State private var asking: Ask?
    @State private var reporting = false
    /// What is being edited, on your own page only: it stands on the card until it is saved or dropped.
    @State private var draft: ProfileDraft?

    /// The name as it stands in the address: "@Name" and "name" are one player.
    init(handle: String, also: @escaping () async -> Void = {}, @ViewBuilder under: () -> Under) {
        self.handle = (handle.hasPrefix("@") ? String(handle.dropFirst()) : handle).lowercased()
        self.also = also
        self.under = under()
    }

    private var account: Account? { if case .player(let account) = session.who { account } else { nil } }
    private var me: String? { account.map { $0.card?.handle ?? "" } }

    var body: some View {
        Screen(reload: { await load(); await also() }) { EmptyView() } content: {
            if session.who == .nobody {
                Bare(icon: "person", title: "Sign in to see this.", key: "Sign in") { router.open("/signin?next=/u/\(handle.escaped)") }
            } else if let page {
                let shown = draft?.on(page) ?? page
                let paint = Hue(shown)
                ProfileCard(page: shown, paint: paint, mine: mine, unmade: account?.characterMade == false) {
                    if page.relation == .self { Gear(doing: doing) } else { more(page) }
                } keys: {
                    if page.relation == .self { own(page, paint) } else { theirs(page, paint) }
                } tray: {
                    if let now = draft {
                        EditTray(draft: Binding(get: { draft ?? now }, set: { draft = $0 }), own: Hue(page).own, plus: page.plus == true, doing: doing) {
                            await load()
                            draft = nil
                            await session.refresh()
                        } close: {
                            draft = nil
                        }
                    }
                }
                if page.relation == .self { under }
            } else if let refusal {
                if refusal.status == 404 {
                    Bare(icon: "person", title: "Nobody here goes by @\(handle)", key: "Find players") { router.open("/friends") }
                } else {
                    Bare(icon: "person", title: refusal.message, key: "Again") { Task { await load() } }
                }
            } else {
                RoundedRectangle(cornerRadius: 24).fill(Look.deck).frame(height: 440).accessibilityHidden(true).padding(.top, 8)
            }
        }
        .overlay(alignment: .bottom) { Toast(doing: doing) }
        .confirmationDialog(asking == .remove ? "Remove @\(handle)?" : "Block @\(handle)?", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible, presenting: asking) { ask in
            Button(ask == .remove ? "Remove friend" : "Block", role: .destructive) { go(ask) }
        } message: { ask in
            Text(ask == .remove ? "You both leave each other’s friends list. They are not told." : "Neither of you can find, add or invite the other, and this profile disappears for you. They are not told. Unblock them from Friends.")
        }
        .sheet(isPresented: $reporting) { ReportSheet(type: "player", target: handle, label: "@\(handle)") }
        .task(id: me) {
            (page, mine, refusal, draft) = (nil, nil, nil, nil)
            if me != nil { await load() }
        }
    }

    // MARK: What can be done

    private func room(_ page: PlayerPage) -> some View {
        Button { router.open(page.relation == .self ? "/room" : "/room/\(page.card.handle.escaped)") } label: { HStack(spacing: 8) { Pixels("bed", size: 16); Text("Room") } }
            .buttonStyle(CardKey())
    }

    @ViewBuilder
    private func own(_ page: PlayerPage, _ paint: Hue) -> some View {
        Button { draft = draft == nil ? ProfileDraft(page) : nil } label: { HStack(spacing: 8) { Pixels("pencil", size: 16); Text("Edit profile") } }
            .buttonStyle(CardKey(face: paint.face, ink: paint.ink, wide: true))
            .accessibilityAddTraits(draft == nil ? [] : .isSelected)
        room(page)
    }

    @ViewBuilder
    private func theirs(_ page: PlayerPage, _ paint: Hue) -> some View {
        if page.relation == .friend {
            let game = shared(page)
            Button { challenge(game) } label: { HStack(spacing: 8) { Pixels("pad", size: 16); Text("Challenge") } }
                .buttonStyle(CardKey(face: paint.face, ink: paint.ink, wide: true))
                .disabled(doing.busy != nil)
                .accessibilityLabel("Challenge @\(page.card.handle) to \(game.name)")
        } else {
            FriendKeys(handle: page.card.handle, relation: page.relation, doing: doing, after: load)
            Spacer(minLength: 0)
        }
        room(page)
    }

    private func more(_ page: PlayerPage) -> some View {
        Menu {
            if page.relation == .friend { Button("Remove friend") { asking = .remove } }
            Button("Report") { reporting = true }
            Button("Block", role: .destructive) { asking = .block }
        } label: {
            CornerKey { Image(systemName: "ellipsis").font(.system(.body, weight: .heavy)) }
        }
        .accessibilityLabel("More for @\(page.card.handle)")
    }

    // MARK: Asking

    /// The game two friends are most likely to meet in: the first both have played, otherwise the one that is on.
    private func shared(_ page: PlayerPage) -> (id: String, name: String) {
        let both = page.games?.first { game in mine?.games?.contains { $0.gameId == game.gameId } == true }
        return both.map { ($0.gameId, $0.name) } ?? (Games.current, Games.names[Games.current] ?? "")
    }

    private func go(_ ask: Ask) {
        Task {
            switch ask {
            case .remove:
                if await doing.act("remove", "DELETE", "/api/v1/friends/\(handle.escaped)", done: "@\(handle) removed.") { await load() }
            case .block:
                if await doing.act("block", "PUT", "/api/v1/blocks/\(handle.escaped)") { router.open("/friends") }
            }
        }
    }

    private func challenge(_ game: (id: String, name: String)) {
        Task {
            await doing.act("nudge", "POST", "/api/v1/friends/\(handle.escaped)/invite", body: ["gameId": game.id]) { (answer: Invited) in
                answer.status == "already" ? "You already challenged @\(handle) to \(game.name) today." : "Challenged @\(handle) to \(game.name)."
            }
        }
    }

    private func load() async {
        guard let me else { return await session.refresh() }
        do {
            let answer: PlayerPage = try await API.shared.get("/api/v1/players/\(handle.escaped)")
            guard me == self.me else { return }
            (page, refusal) = (answer, nil)
        } catch let said as Refusal {
            guard me == self.me else { return }
            // Gone or closed to this player: what was up may not stay up.
            if page == nil || said.status == 404 { (page, refusal) = (nil, said) } else { doing.said = .init(good: false, text: said.message) }
            return
        } catch { return }
        // Only for the line under a number, so a failure says nothing.
        if me != handle, !me.isEmpty, let own: PlayerPage = try? await API.shared.get("/api/v1/players/\(me.escaped)"), me == self.me { mine = own }
    }
}

extension Profile where Under == EmptyView {
    init(handle: String) { self.init(handle: handle) { EmptyView() } }
}

/// A round key on the picture's corner.
private struct CornerKey<Icon: View>: View {
    @ViewBuilder let icon: Icon

    var body: some View {
        icon.foregroundStyle(Look.paper).frame(width: 44, height: 44).background(Look.ink, in: Circle()).contentShape(Circle())
    }
}

/// Everything about the account, behind one gear: nothing here is seen by anybody else.
private struct Gear: View {
    @ObservedObject var doing: Doing
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session

    private var staff: Bool { if case .player(let account) = session.who, let role = account.role { role != "participant" } else { false } }

    var body: some View {
        Menu {
            Button("Settings") { router.open("/settings") }
            if staff { Button(Art.room("admin").label) { router.open("/admin") } }
            Button("Sign out") { leave() }
        } label: {
            CornerKey { Pixels("gear", size: 20) }
        }
        .disabled(doing.busy != nil)
        .accessibilityLabel("Your account")
    }

    private func leave() {
        // Nobody is playing then, so first run comes up, on signing in.
        Task { if await doing.act("leave", "POST", "/api/v1/auth/signout") { await session.refresh() } }
    }
}

/// Tell the moderators about a player or a crew: what is wrong, and anything they should know.
struct ReportSheet: View {
    let type: String
    let target: String
    let label: String
    @Environment(\.dismiss) private var dismiss
    @State private var reason = "abuse"
    @State private var note = ""
    @State private var busy = false
    @State private var sent = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(sent ? "Report sent" : "Report \(label)").font(Look.display(26)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                if sent {
                    Text("A moderator will look at \(label). They are not told who reported them.").font(Look.text(.body, .semibold)).foregroundStyle(Look.dim)
                    Button("Done") { dismiss() }.buttonStyle(Pill(wide: true))
                } else {
                    VStack(spacing: 2) {
                        ForEach(Art.reasons) { one in
                            let on = one.key == reason
                            Button { reason = one.key } label: {
                                HStack {
                                    Text(one.label).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                                    Spacer(minLength: 8)
                                    if on { Pixels("check", size: 16).foregroundStyle(Look.ticket) }
                                }
                                .padding(.horizontal, 14)
                                .frame(minHeight: 50)
                                .background(on ? Look.deck2 : Look.night)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                    TextField("", text: $note, prompt: Text("Anything a moderator should know").foregroundColor(Look.dim), axis: .vertical)
                        .lineLimit(3 ... 6)
                        .font(Look.text(.body, .semibold))
                        .foregroundStyle(Look.paper)
                        .padding(14)
                        .background(Look.night, in: RoundedRectangle(cornerRadius: 14))
                        .onChange(of: note) { _, now in if now.count > 500 { note = String(now.prefix(500)) } }
                        .accessibilityLabel("Anything a moderator should know (optional)")
                    if let error { Notice(text: error, tone: .bad) }
                    Button(busy ? "Sending…" : "Send report") { Task { await send() } }.buttonStyle(Pill(wide: true)).disabled(busy)
                }
            }
            .padding(20)
            .padding(.top, 12)
        }
        .background(Look.deck.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
        .interactiveDismissDisabled(busy)
    }

    private func send() async {
        busy = true
        defer { busy = false }
        do {
            try await Report.send(type, target, reason, note: note.trimmingCharacters(in: .whitespacesAndNewlines))
            (sent, error) = (true, nil)
        } catch let refusal as Refusal {
            error = refusal.message
        } catch {}
    }
}
