// One crew, in Swift: its colors, its week, its roster, and everything a member, an officer or the owner can do
// to it, as on the site's /guilds/<name>. What the page hides the server also refuses. There is no crew chat.
import SwiftUI

private struct CrewDetail: Decodable {
    struct Member: Decodable { let card: Card; let role: String; let joinedAt: String; let weekScore: Int }
    struct Stats: Decodable { let allTimeScore: Int; let activeThisWeek: Int; let rank: Int? }
    struct Scoring: Decodable { let gameId: String; let top: Int; let memberCap: Int }
    struct Badge: Decodable, Identifiable { let id: String; let name: String; let description: String; let earned: Bool }
    struct Trophy: Decodable { let kind: String; let event: String?; let title: String?; let rank: Int; let at: String }
    struct Week: Decodable { let weekStart: String; let score: Int; let rank: Int; let challengeMet: Bool }
    struct Progression: Decodable {
        struct Challenge: Decodable { let target: Int; let members: Int; let met: Bool }
        let xp: Int
        let level: Int
        let nextLevelXp: Int
        let streak: Int
        let challenge: Challenge
        let weeks: [Week]
        let podiums: Int
    }
    struct Viewer: Decodable { let role: String?; let pending: String?; let inAnotherGuild: Bool }
    struct Event: Decodable { let type: String; let at: String; let actor: String?; let target: String? }
    struct Asked: Decodable { let card: Card; let at: String }
    let slug: String
    let name: String
    let tag: String?
    let emblem: Crew.Emblem
    let description: String?
    let visibility: String
    let members: Int
    let capacity: Int
    let weekScore: Int
    let status: String
    let foundedAt: String
    let roster: [Member]
    let permissions: [String: Bool]
    let stats: Stats
    let scoring: Scoring
    let badges: [Badge]
    let trophies: [Trophy]
    let progression: Progression
    let viewer: Viewer
    let log: [Event]?
    let requests: [Asked]?
    let invites: [Asked]?

    func may(_ what: CrewRules.May) -> Bool { CrewRules.can(viewer.role, permissions, what) }
}

struct CrewPage: View {
    private enum Ask {
        case leave, disband(alone: Bool), hand(String), remove(String)
    }

    let slug: String
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @StateObject private var doing = Doing()
    @State private var crew: CrewDetail?
    @State private var refusal: Refusal?
    @State private var asking: Ask?
    @State private var editing = false
    @State private var reporting = false
    @State private var owner: String?

    private static let roles = ["owner": "Owner", "officer": "Officer", "member": "Member"]
    private var me: String? { if case .player(let account) = session.who { account.card?.handle ?? "" } else { nil } }
    private var base: String { "/api/v1/guilds/\(slug.escaped)" }

    var body: some View {
        Screen(reload: load) { if session.who != .nobody, let crew { head(crew) } } content: {
            if session.who == .nobody {
                Bare(icon: "banner", title: "Sign in to see this.", key: "Sign in") { router.open("/signin?next=/guilds/\(slug.escaped)") }
            } else if let crew {
                if crew.status == "suspended" { Notice(text: "A moderator suspended this crew. Only its members can see it, and it scores nothing until it is restored.", tone: .bad) }
                week(crew)
                if let requests = crew.requests, !requests.isEmpty { asked(requests) }
                roster(crew)
                if crew.invites != nil { recruiting(crew) }
                progress(crew.progression)
                badges(crew.badges)
                if !crew.trophies.isEmpty { trophies(crew.trophies) }
                if let log = crew.log, !log.isEmpty { Fold(title: "Crew log") { history(log) } }
            } else if let refusal {
                if refusal.status == 404 {
                    VStack(spacing: 8) {
                        Bare(icon: "banner", title: "No crew at this address", key: "See every crew") { router.open("/guilds") }
                        Text("It may have been disbanded.").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
                    }
                    .frame(maxWidth: .infinity)
                } else {
                    Bare(icon: "banner", title: refusal.message, key: "Again") { Task { await load() } }
                }
            } else {
                ForEach(0 ..< 4, id: \.self) { _ in RoundedRectangle(cornerRadius: 18).fill(Look.deck).frame(height: 110) }.accessibilityHidden(true)
            }
        }
        .overlay(alignment: .bottom) { Toast(doing: doing) }
        .confirmationDialog(title, isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible, presenting: asking) { ask in
            switch ask {
            case .leave: Button("Leave crew", role: .destructive) { leave() }
            case .disband: Button("Disband crew", role: .destructive) { disband() }
            case .hand(let name): Button("Hand over the crew") { act("transfer", "POST", "\(base)/transfer", ["handle": .text(name)], "@\(name) owns the crew now.") }
            case .remove(let name): Button("Remove from crew", role: .destructive) { act("kick:\(name)", "DELETE", "\(base)/members/\(name.escaped)", nil, "@\(name) removed.") }
            }
        } message: { ask in
            switch ask {
            case .leave: Text("Your points this week stop counting for it. You can join another crew straight away.")
            case .disband(let alone): Text(alone ? "The crew closes and its tag is freed. This cannot be undone." : "Every member is removed and the tag is freed. This cannot be undone. To leave without closing it, hand the crew to a member first.")
            case .hand: Text("They become the owner. You stay on as an officer, and only they can hand it back.")
            case .remove: Text("They leave the roster and are told. They can ask to join again.")
            }
        }
        .sheet(isPresented: $editing) { if let crew { EditCrew(crew: crew, base: base) { await changed(); doing.said = .init(good: true, text: "Saved.") } } }
        .sheet(isPresented: $reporting) { ReportSheet(type: "guild", target: slug, label: crew?.name ?? "") }
        .task(id: me) {
            if owner != me { (crew, refusal, owner) = (nil, nil, me) }
            if me != nil { await load() }
        }
    }

    private var title: String {
        switch asking {
        case .leave: "Leave this crew?"
        case .disband: "Disband \(crew?.name ?? "")?"
        case .hand(let name): "Hand the crew to @\(name)?"
        case .remove(let name): "Remove @\(name)?"
        case nil: ""
        }
    }

    // MARK: Who they are

    private func head(_ crew: CrewDetail) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            // The banner runs on up behind the clock, and stays there when the page is pulled down.
            Color.clear.frame(height: 150).frame(maxWidth: .infinity)
                .background(alignment: .bottom) {
                    VStack(spacing: 0) {
                        Color(hex: Paint.hex(crew.emblem.bg)).frame(height: 900)
                        CrewBanner(emblem: crew.emblem).frame(height: 270)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 12) {
                CrewMark(emblem: crew.emblem, size: 104)
                    .padding(6)
                    .background(Look.night, in: RoundedRectangle(cornerRadius: 29))
                    .padding(.top, -64)
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(crew.name).font(Look.display(30)).foregroundStyle(Look.paper).lineLimit(2).minimumScaleFactor(0.6).accessibilityAddTraits(.isHeader)
                    if let tag = crew.tag { Tag(text: tag).accessibilityLabel("Crew tag: \(tag)") }
                }
                Text(["\(crew.members.said)/\(crew.capacity.said) members", CrewLooks.doors.first { $0.key == crew.visibility }?.short, "Started \(Days.month(crew.foundedAt))"].compactMap { $0 }.joined(separator: " · "))
                    .font(Look.text(.footnote, .semibold))
                    .foregroundStyle(Look.dim)
                if let about = crew.description { Text(about).font(Look.text(.body, .semibold)).foregroundStyle(Look.paper) }
                actions(crew).padding(.top, 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .background(Look.night)
        }
    }

    private func actions(_ crew: CrewDetail) -> some View {
        HStack(spacing: 10) {
            if let role = crew.viewer.role {
                mark(role == "owner" ? "crown" : role == "officer" ? "shield" : "check", Self.roles[role] ?? "")
            } else if crew.status == "active" {
                door(crew)
            }
            Spacer(minLength: 0)
            Menu {
                if let role = crew.viewer.role {
                    if crew.may(.edit) { Button("Edit crew") { editing = true } }
                    if role == "owner" {
                        Button("Disband crew", role: .destructive) { asking = .disband(alone: crew.members <= 1) }
                    } else {
                        Button("Leave crew", role: .destructive) { asking = .leave }
                    }
                } else {
                    Button("Report crew") { reporting = true }
                }
            } label: { dots }
            .accessibilityLabel("More for \(crew.name)")
        }
        .disabled(doing.busy != nil)
    }

    /// The way in, whatever kind of door the crew has.
    @ViewBuilder
    private func door(_ crew: CrewDetail) -> some View {
        if crew.viewer.inAnotherGuild {
            mark("banner", crew.viewer.pending == "invite" ? "Leave your crew to join" : "You are in another crew")
        } else if crew.viewer.pending == "invite" {
            Button("Accept invitation") { act("join", "POST", "\(base)/join", nil, "Welcome to \(crew.name).") }.buttonStyle(Pill())
            Button("Decline") { act("decline", "DELETE", "\(base)/invites", nil, "Invitation declined.") }.buttonStyle(Pill.quiet())
        } else if crew.viewer.pending == "request" {
            Button("Cancel request") { act("unask", "DELETE", "\(base)/requests", nil, "Request cancelled.") }.buttonStyle(Pill.quiet())
        } else if crew.members >= crew.capacity {
            mark("lock", "Full")
        } else if crew.visibility == "public" {
            Button("Join") { act("join", "POST", "\(base)/join", nil, "Welcome to \(crew.name).") }.buttonStyle(Pill())
        } else if crew.visibility == "request" {
            Button("Ask to join") { act("ask", "POST", "\(base)/requests", nil, "Asked. An officer will answer.") }.buttonStyle(Pill())
        } else {
            mark("lock", "Invite only")
        }
    }

    private func mark(_ icon: String, _ word: String) -> some View {
        HStack(spacing: 8) { Pixels(icon, size: 15); Text(word) }
            .font(Look.text(.subheadline, .heavy))
            .foregroundStyle(Look.paper)
            .padding(.horizontal, 14)
            .frame(minHeight: 40)
            .background(Look.deck2, in: Capsule())
    }

    private var dots: some View {
        Image(systemName: "ellipsis")
            .font(.system(.body, weight: .heavy))
            .foregroundStyle(Look.paper)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }

    // MARK: How it is doing

    private func week(_ crew: CrewDetail) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) {
                figure("This week", crew.weekScore.said, lit: true)
                figure("Rank this week", crew.stats.rank.map { "#\($0)" } ?? "–")
                figure("Scored this week", crew.stats.activeThisWeek.said, of: "of \(crew.members.said)")
                figure("All time", crew.stats.allTimeScore.said)
            }
            Text("The top \(crew.scoring.top) scorers in \(Games.names[crew.scoring.gameId] ?? "the current game") count, up to \(crew.scoring.memberCap.said) points each.")
                .font(Look.text(.footnote, .semibold))
                .foregroundStyle(Look.dim)
        }
    }

    private func figure(_ name: String, _ value: String, of: String? = nil, lit: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(value).font(Look.display(26)).foregroundStyle(lit ? Look.ticket : Look.paper).lineLimit(1).minimumScaleFactor(0.5)
                if let of { Text(of).font(Look.text(.footnote, .heavy)).foregroundStyle(Look.dim) }
            }
            Text(name).font(Look.text(.caption, .heavy)).foregroundStyle(Look.dim).lineLimit(1).minimumScaleFactor(0.7)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Look.deck, in: RoundedRectangle(cornerRadius: 16))
        .accessibilityElement(children: .combine)
    }

    private func progress(_ now: CrewDetail.Progression) -> some View {
        let floor = CrewRules.xp(level: now.level)
        let part = min(1, max(0, Double(now.xp - floor) / Double(max(1, now.nextLevelXp - floor))))
        return Part(title: "Level \(now.level)") {
            Text("\(now.xp.said) / \(now.nextLevelXp.said) xp").font(Look.text(.footnote)).foregroundStyle(Look.dim).monospacedDigit()
        } content: {
            GeometryReader { room in
                ZStack(alignment: .leading) {
                    Capsule().fill(Look.deck2)
                    Capsule().fill(Look.ticket).frame(width: max(12, room.size.width * part))
                }
            }
            .frame(height: 12)
            .accessibilityElement()
            .accessibilityLabel("Progress to level \(now.level + 1)")
            .accessibilityValue("\(Int(part * 100)) percent")
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                figure(now.challenge.met ? "Challenge met" : "Scorers needed", min(now.challenge.members, now.challenge.target).said, of: "of \(now.challenge.target.said)", lit: now.challenge.met)
                figure(now.streak == 1 ? "Week in a row" : "Weeks in a row", now.streak.said)
                figure("Weekly podiums", now.podiums.said)
            }
            if !now.weeks.isEmpty {
                Fold(title: "Past weeks (\(now.weeks.count))") {
                    Rows {
                        ForEach(now.weeks, id: \.weekStart) { one in
                            place(one.rank, CrewRules.week(one.weekStart), one.challengeMet ? "Challenge met" : "Challenge missed") {
                                Text(one.score.said).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).monospacedDigit()
                            }
                        }
                    }
                }
            }
        }
    }

    private func place<End: View>(_ rank: Int, _ title: String, _ sub: String, @ViewBuilder end: () -> End) -> some View {
        HStack(spacing: 12) {
            Text("#\(rank)").font(Look.display(18)).foregroundStyle(rank <= 3 ? Look.ticket : Look.dim).frame(minWidth: 40, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                Text(sub).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            end()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(Look.deck)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    // MARK: Who is in it

    private func asked(_ requests: [CrewDetail.Asked]) -> some View {
        Part(title: "Asking to join (\(requests.count))") {
            Rows {
                ForEach(requests, id: \.card.handle) { one in
                    let name = one.card.handle
                    PlayerRow(card: one.card, sub: "Asked \(When.ago(one.at))", lit: true) {
                        Button("Accept") { act("let:\(name)", "POST", "\(base)/requests/\(name.escaped)/accept", nil, "@\(name) is in.") }
                            .buttonStyle(Pill(small: true))
                            .accessibilityLabel("Accept @\(name)")
                        Button("Decline") { act("refuse:\(name)", "DELETE", "\(base)/requests/\(name.escaped)", nil, nil) }
                            .buttonStyle(Pill.quiet(small: true))
                            .accessibilityLabel("Decline @\(name)")
                    }
                }
            }
            .disabled(doing.busy != nil)
        }
    }

    private func roster(_ crew: CrewDetail) -> some View {
        let cutoff = CrewRules.cutoff(crew.roster.map(\.weekScore), top: crew.scoring.top)
        let boss = crew.viewer.role == "owner"
        return Part(title: "Roster (\(crew.roster.count))") {
            Rows {
                ForEach(crew.roster, id: \.card.handle) { one in
                    let name = one.card.handle
                    let own = name == me
                    let counts = one.weekScore > 0 && one.weekScore >= cutoff
                    let out = !own && one.role != "owner" && crew.may(.kick) && (boss || one.role == "member")
                    PlayerRow(card: one.card, sub: one.role == "member" ? "Joined \(When.ago(one.joinedAt))" : Self.roles[one.role], lit: own) {
                        Text(min(one.weekScore, crew.scoring.memberCap).said)
                            .font(Look.text(.body, .heavy))
                            .foregroundStyle(counts ? Look.paper : Look.dim)
                            .monospacedDigit()
                            .accessibilityLabel(counts || one.weekScore == 0 ? "\(one.weekScore.said) points for the crew this week" : "Outside the crew’s top \(crew.scoring.top) this week")
                        if boss && !own || out {
                            Menu {
                                if boss {
                                    Button(one.role == "officer" ? "Make a member again" : "Make an officer") {
                                        act("role:\(name)", "PUT", "\(base)/members/\(name.escaped)/role", ["role": one.role == "officer" ? "member" : "officer"], one.role == "officer" ? "@\(name) is a member again." : "@\(name) is an officer.")
                                    }
                                    Button("Hand over the crew") { asking = .hand(name) }
                                }
                                if out { Button("Remove from crew", role: .destructive) { asking = .remove(name) } }
                            } label: { dots }
                            .accessibilityLabel("More for @\(name)")
                            .disabled(doing.busy != nil)
                        }
                    }
                }
            }
        }
    }

    /// Asking people in: friends, players looking for a crew, and whoever has not answered yet.
    private func recruiting(_ crew: CrewDetail) -> some View {
        let taken = Set(crew.roster.map(\.card.handle) + (crew.invites ?? []).map(\.card.handle))
        return VStack(alignment: .leading, spacing: 4) {
            Fold(title: "Invite a friend") {
                Asking(path: "/api/v1/friends", taken: taken, busy: doing.busy != nil, none: "Every friend is in or invited.", key: ("Find more friends", "/friends")) { invite($0) }
            }
            if crew.members < crew.capacity {
                Fold(title: "Looking for a crew") {
                    Asking(path: "\(base)/recruits", taken: taken, busy: doing.busy != nil, none: "Nobody at your school is looking for a crew right now.") { invite($0) }
                }
            }
            if let sent = crew.invites, !sent.isEmpty {
                Fold(title: "Invited, not answered (\(sent.count))") {
                    Rows {
                        ForEach(sent, id: \.card.handle) { one in
                            PlayerRow(card: one.card, sub: "Invited \(When.ago(one.at))") {
                                Button("Take back") { act("uninvite:\(one.card.handle)", "DELETE", "\(base)/invites/\(one.card.handle.escaped)", nil, "Invitation taken back.") }
                                    .buttonStyle(Pill.quiet(small: true))
                                    .disabled(doing.busy != nil)
                            }
                        }
                    }
                }
            }
        }
    }

    private func invite(_ name: String) { act("invite:\(name)", "POST", "\(base)/invites", ["handle": .text(name)], "Invited @\(name).") }

    // MARK: What it has won

    private func badges(_ all: [CrewDetail.Badge]) -> some View {
        Part(title: "Badges") {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8, alignment: .top), GridItem(.flexible(), alignment: .top)], spacing: 8) {
                ForEach(all) { badge in
                    VStack(alignment: .leading, spacing: 6) {
                        Pixels(badge.earned ? "star" : "lock", size: 30).foregroundStyle(badge.earned ? Look.ticket : Look.line)
                        Text(badge.name).font(Look.text(.body, .heavy)).foregroundStyle(badge.earned ? Look.paper : Look.dim)
                        Text(badge.description).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                    }
                    .padding(14)
                    .frame(maxWidth: .infinity, minHeight: 124, alignment: .topLeading)
                    .background(Look.deck, in: RoundedRectangle(cornerRadius: 16))
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(badge.earned ? "Earned" : "Not earned yet")
                }
            }
        }
    }

    private func trophies(_ all: [CrewDetail.Trophy]) -> some View {
        Part(title: "Trophies") {
            Rows {
                ForEach(Array(all.enumerated()), id: \.offset) { _, one in
                    if let event = one.event {
                        Button { router.open("/events/\(event.escaped)") } label: {
                            place(one.rank, one.title ?? "", "\(Daily.label(String(one.at.prefix(10)))), \(one.at.prefix(4))") { Pixels("flag", size: 18).foregroundStyle(Look.dim) }
                        }
                        .buttonStyle(.plain)
                    } else {
                        place(one.rank, CrewRules.week(one.at), "Crew board") { EmptyView() }
                    }
                }
            }
        }
    }

    private func history(_ log: [CrewDetail.Event]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(log.enumerated()), id: \.offset) { _, one in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(CrewRules.log(one.type, actor: one.actor, target: one.target)).font(Look.text(.subheadline)).foregroundStyle(Look.paper)
                    Spacer(minLength: 0)
                    Text(When.ago(one.at)).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim).fixedSize()
                }
                .accessibilityElement(children: .combine)
            }
        }
        .modifier(Deck())
    }

    // MARK: Asking the server

    private func act(_ key: String, _ method: String, _ path: String, _ body: [String: Json]?, _ done: String?) {
        Task { if await doing.act(key, method, path, body: body.map { Json.box($0) }, done: done) { await changed() } }
    }

    private func leave() {
        Task {
            guard await doing.act("leave", "POST", "/api/v1/guilds/leave") else { return }
            await session.refresh()
            dismiss()
        }
    }

    private func disband() {
        Task {
            guard await doing.act("disband", "DELETE", base) else { return }
            await session.refresh()
            dismiss()
        }
    }

    /// Joining and leaving change the tag next to the player's name too.
    private func changed() async {
        await load()
        await session.refresh()
    }

    private func load() async {
        guard me != nil else { return await session.refresh() }
        do {
            crew = try await API.shared.get(base)
            refusal = nil
        } catch let said as Refusal {
            // One that is gone is gone, whatever was up.
            if said.status == 404 { crew = nil }
            if crew == nil { refusal = said } else { doing.said = .init(good: false, text: said.message) }
        } catch {}
    }
}

/// Something kept shut until it is asked for. What is in it is made, and asked of the server, when it opens.
struct Fold<Content: View>: View {
    let title: String
    @ViewBuilder let content: () -> Content
    @State private var open = false

    var body: some View {
        DisclosureGroup(isExpanded: $open) {
            if open { content().padding(.top, 12) }
        } label: {
            Text(title).font(Look.text()).foregroundStyle(Look.paper).frame(minHeight: 44)
        }
        .tint(Look.dim)
    }
}

/// Players who can be asked in: friends, or those looking for a crew. The two lists differ only in what they say.
private struct Asking: View {
    private struct One: Decodable { let card: Card; let sharedDays: Int?; let sharedGames: Int? }
    private struct People: Decodable { let friends: [One]?; let recruits: [One]? }

    let path: String
    let taken: Set<String>
    let busy: Bool
    let none: String
    var key: (label: String, path: String)?
    let invite: (String) -> Void
    @EnvironmentObject private var router: Router
    @State private var people: [One]?
    @State private var refused: String?

    var body: some View {
        let open = (people ?? []).filter { !taken.contains($0.card.handle) }
        VStack(alignment: .leading, spacing: 12) {
            if let refused {
                Notice(text: refused, tone: .bad)
            } else if people == nil {
                Look.deck.frame(height: 64).clipShape(RoundedRectangle(cornerRadius: 18)).accessibilityLabel("Loading")
            } else if open.isEmpty {
                Text(none).font(Look.text(.subheadline)).foregroundStyle(Look.dim)
                if let key { Button(key.label) { router.open(key.path) }.buttonStyle(Pill.quiet(small: true)) }
            } else {
                Rows {
                    ForEach(open, id: \.card.handle) { one in
                        PlayerRow(card: one.card, sub: one.sharedDays.map { CrewRules.overlap(days: $0, games: one.sharedGames ?? 0) }) {
                            Button("Invite") { invite(one.card.handle) }.buttonStyle(Pill(small: true)).disabled(busy).accessibilityLabel("Invite @\(one.card.handle)")
                        }
                    }
                }
            }
        }
        .task {
            do {
                let answer: People = try await API.shared.get(path)
                people = answer.friends ?? answer.recruits ?? []
            } catch let said as Refusal {
                refused = said.message
            } catch {}
        }
    }
}

/// Changing a crew. Only what changed is sent: an officer who may edit the look must not send the owner's fields.
private struct EditCrew: View {
    private static let officers: [(what: CrewRules.May, label: String)] = [
        (.invite, "Invite players"), (.approve, "Approve requests to join"), (.kick, "Remove members"), (.edit, "Change the description and the emblem"),
    ]

    let crew: CrewDetail
    let base: String
    let saved: () async -> Void
    private let before: CrewDraft
    @Environment(\.dismiss) private var dismiss
    @State private var draft: CrewDraft
    @State private var permissions: [String: Bool]
    @State private var busy = false
    @State private var error: String?

    init(crew: CrewDetail, base: String, saved: @escaping () async -> Void) {
        self.crew = crew
        self.base = base
        self.saved = saved
        before = CrewDraft(name: crew.name, tag: crew.tag, about: crew.description, door: crew.visibility, emblem: crew.emblem)
        _draft = State(initialValue: before)
        _permissions = State(initialValue: crew.permissions)
    }

    private var full: Bool { crew.viewer.role == "owner" }

    var body: some View {
        Typing(title: "Edit crew", busy: busy, error: error) {
            EmblemDesk(emblem: $draft.emblem, level: crew.progression.level, owner: full)
            CrewFields(draft: $draft, full: full)
            if full {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Officers may").font(Look.text(.subheadline, .heavy)).foregroundStyle(Look.dim)
                    VStack(spacing: 2) {
                        ForEach(Self.officers, id: \.label) { one in
                            Flip(title: one.label, on: permissions[one.what.rawValue] ?? false) { permissions[one.what.rawValue] = $0 }.background(Look.night)
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                }
            }
            Button(busy ? "Saving…" : "Save") { Task { await save() } }
                .buttonStyle(Pill(wide: true))
                .disabled(busy || full && !draft.ready)
        }
    }

    private func save() async {
        var change: [String: Json] = [:]
        if full {
            if draft.said != before.name { change["name"] = .text(draft.said) }
            if draft.tag != before.tag { change["tag"] = .text(draft.tag) }
            if draft.door != before.door { change["visibility"] = .text(draft.door) }
            if permissions != crew.permissions { change["permissions"] = .box(permissions.mapValues { .flag($0) }) }
        }
        if draft.story != before.about { change["description"] = .text(draft.story) }
        if draft.emblem != before.emblem { change["emblem"] = draft.emblem.sent }
        guard !change.isEmpty else { return dismiss() }
        busy = true
        defer { busy = false }
        do {
            let _: Nothing = try await API.shared.send("PATCH", base, body: Json.box(change))
            await saved()
            dismiss()
        } catch let said as Refusal {
            error = said.message
        } catch {}
    }
}
