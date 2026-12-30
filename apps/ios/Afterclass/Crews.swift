// Crews, in Swift: the one you are in, who invited you, and every crew you can find, as on the site's /guilds.
// Also the sheet a crew is started and changed with, and the row it is listed as.
import SwiftUI

/// A crew wherever one is listed (`GuildSummary` in @quad/core).
struct CrewCard: Decodable, Hashable {
    let slug: String
    let name: String
    let tag: String?
    let emblem: Crew.Emblem
    let description: String?
    let visibility: String
    let members: Int
    let capacity: Int
    let weekScore: Int
    /// The player's own part in it, on their own crew only.
    let role: String?

    var path: String { "/guilds/\(slug.escaped)" }
    var door: String { members >= capacity ? "Full" : CrewLooks.doors.first { $0.key == visibility }?.short ?? "" }
}

private struct CrewList: Decodable {
    struct Invite: Decodable { let guild: CrewCard; let from: Card?; let at: String }
    let mine: CrewCard?
    let invites: [Invite]
    let guilds: [CrewCard]
    let createCost: Int
}

struct Crews: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @StateObject private var doing = Doing()
    @State private var list: CrewList?
    @State private var refusal: Refusal?
    @State private var text = ""
    @State private var found: [CrewCard]?
    @State private var searchFailed: String?
    @State private var starting = false
    /// Whose list is up.
    @State private var owner: String?

    private var account: Account? { if case .player(let account) = session.who { account } else { nil } }
    private var me: String? { account.map { $0.card?.handle ?? "" } }
    private var query: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Screen(reload: load) {
            Marquee(room: Art.room("guilds")) {
                if let list, list.mine == nil { Button("Start a crew") { starting = true }.buttonStyle(Pill(face: Look.ink, ink: Look.paper)) }
            }
        } content: {
            if session.who == .nobody {
                Bare(icon: "banner", title: "Sign in to see this.", key: "Sign in") { router.open("/signin?next=/guilds") }
            } else if let list {
                if let mine = list.mine { MyCrew(crew: mine) }
                if !list.invites.isEmpty { invites(list) }
                if list.mine == nil { Looking(doing: doing) }
                everyone(list)
            } else if let refusal {
                Bare(icon: "banner", title: refusal.message, key: "Again") { Task { await load() } }
            } else {
                Rows { ForEach(0 ..< 6, id: \.self) { _ in Look.deck.frame(height: 68) } }.accessibilityHidden(true)
            }
        }
        .overlay(alignment: .bottom) { Toast(doing: doing) }
        .sheet(isPresented: $starting) {
            StartCrew(cost: list?.createCost ?? 0, tickets: account?.tickets ?? 0) { slug in
                await session.refresh()
                router.open("/guilds/\(slug.escaped)")
            }
        }
        // Again each time it is back in front: a crew may have been joined or left on its own page.
        .task(id: me) {
            if owner != me { (list, refusal, owner) = (nil, nil, me) }
            if me != nil { await load() }
        }
        .task(id: query) { await look() }
    }

    // MARK: Invitations

    private func invites(_ list: CrewList) -> some View {
        Part(title: "Invitations (\(list.invites.count))") {
            Rows {
                ForEach(list.invites, id: \.guild.slug) { one in
                    VStack(alignment: .leading, spacing: 12) {
                        Button { router.open(one.guild.path) } label: {
                            CrewLine(crew: one.guild, sub: "\(one.from.map { "@\($0.handle) invited you" } ?? "Invited") \(When.ago(one.at))")
                        }
                        .buttonStyle(.plain)
                        HStack(spacing: 8) {
                            if list.mine == nil {
                                Button("Join") { join(one.guild) }.buttonStyle(Pill(small: true)).accessibilityLabel("Join \(one.guild.name)")
                            } else {
                                Text("Leave your crew to join").font(Look.text(.footnote)).foregroundStyle(Look.dim)
                            }
                            Spacer(minLength: 0)
                            Button("Decline") {
                                Task { if await doing.act("decline:\(one.guild.slug)", "DELETE", "/api/v1/guilds/\(one.guild.slug.escaped)/invites", done: "Invitation declined.") { await load() } }
                            }
                            .buttonStyle(Pill.quiet(small: true))
                            .accessibilityLabel("Decline \(one.guild.name)")
                        }
                        .disabled(doing.busy != nil)
                    }
                    .padding(12)
                    .background(Look.deck2)
                    .overlay(alignment: .leading) { Look.ticket.frame(width: 4) }
                }
            }
        }
    }

    private func join(_ crew: CrewCard) {
        Task {
            guard await doing.act("join:\(crew.slug)", "POST", "/api/v1/guilds/\(crew.slug.escaped)/join") else { return }
            await session.refresh()
            router.open(crew.path)
        }
    }

    // MARK: Finding one

    @ViewBuilder
    private func everyone(_ list: CrewList) -> some View {
        let shown = query.isEmpty ? list.guilds : found
        Part(title: list.mine == nil ? "Find a crew" : "Every crew") {
            HStack(spacing: 10) {
                TextField("", text: $text, prompt: Text("Search crews by name or tag").foregroundColor(Look.dim))
                    .font(Look.text())
                    .foregroundStyle(Look.paper)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .submitLabel(.search)
                    .onChange(of: text) { _, now in if now.count > 32 { text = String(now.prefix(32)) } }
                    .accessibilityLabel("Search crews by name or tag")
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
            if !query.isEmpty, let searchFailed {
                Notice(text: searchFailed, tone: .bad)
            } else if let shown {
                if !shown.isEmpty {
                    Rows { ForEach(shown, id: \.slug) { CrewRow(crew: $0) } }
                } else if !query.isEmpty {
                    Text("No crew matches “\(query)”.").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
                } else if list.mine == nil {
                    Bare(icon: "banner", title: "No crews yet", key: "Start the first one") { starting = true }
                } else {
                    Text("No crews yet").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
                }
            } else {
                Text("Searching…").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
            }
        }
    }

    private func look() async {
        guard me != nil, !query.isEmpty else { return (found, searchFailed) = (nil, nil) }
        // Once the typing stops.
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        do {
            let answer: CrewList = try await API.shared.get("/api/v1/guilds?q=\(query.escaped)")
            guard !Task.isCancelled else { return }
            (found, searchFailed) = (answer.guilds, nil)
        } catch let refusal as Refusal {
            if !Task.isCancelled { searchFailed = refusal.message }
        } catch {}
    }

    private func load() async {
        guard me != nil else { return await session.refresh() }
        do {
            list = try await API.shared.get("/api/v1/guilds")
            refusal = nil
        } catch let said as Refusal {
            if list == nil { refusal = said } else { doing.said = .init(good: false, text: said.message) }
        } catch {}
    }
}

// MARK: Drawing a crew

/// The banner's pattern in the emblem's two colors, as `guildBanner` in social.tsx.
struct CrewBanner: View {
    let emblem: Crew.Emblem

    var body: some View {
        let (bg, fg) = (Paint.hex(emblem.bg), Paint.hex(emblem.fg))
        PatternView(name: emblem.pattern ?? "solid", colors: [bg, Paint.mix(bg, fg, 0.26), fg])
    }
}

/// The player's own crew, as big as it deserves.
private struct MyCrew: View {
    let crew: CrewCard
    @EnvironmentObject private var router: Router

    var body: some View {
        Button { router.open(crew.path) } label: {
            VStack(alignment: .leading, spacing: 0) {
                CrewBanner(emblem: crew.emblem).frame(height: 104).clipped()
                HStack(alignment: .top, spacing: 14) {
                    CrewMark(emblem: crew.emblem, size: 76)
                        .padding(4)
                        .background(Look.deck, in: RoundedRectangle(cornerRadius: 21))
                        .padding(.top, -34)
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 8) {
                            Text(crew.name).font(Look.display(20)).foregroundStyle(Look.paper).lineLimit(2).minimumScaleFactor(0.7)
                            if let tag = crew.tag { Tag(text: tag) }
                        }
                        Text("\(crew.members.said)/\(crew.capacity.said) members").font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                    }
                    Spacer(minLength: 0)
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(crew.weekScore.said).font(Look.display(24)).foregroundStyle(Look.ticket).lineLimit(1)
                        Text("this week").font(Look.text(.caption)).foregroundStyle(Look.dim)
                    }
                    .fixedSize()
                }
                .padding(14)
            }
            .multilineTextAlignment(.leading)
            .background(Look.deck)
            .clipShape(RoundedRectangle(cornerRadius: 22))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Your crew, \(crew.name): \(crew.members.said) of \(crew.capacity.said) members, \(crew.weekScore.said) this week")
    }
}

/// A crew's emblem, name and one line under it.
private struct CrewLine: View {
    let crew: CrewCard
    let sub: String

    var body: some View {
        HStack(spacing: 12) {
            CrewMark(emblem: crew.emblem, size: 48)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(crew.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).lineLimit(1)
                    if let tag = crew.tag { Tag(text: tag) }
                }
                Text(sub).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim).lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .multilineTextAlignment(.leading)
        .contentShape(Rectangle())
    }
}

private struct CrewRow: View {
    let crew: CrewCard
    /// Why it is suggested.
    var note: String?
    @EnvironmentObject private var router: Router

    var body: some View {
        Button { router.open(crew.path) } label: {
            HStack(spacing: 10) {
                CrewLine(crew: crew, sub: note ?? "\(crew.members.said)/\(crew.capacity.said) members · \(crew.door)")
                VStack(alignment: .trailing, spacing: 0) {
                    Text(crew.weekScore.said).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).monospacedDigit()
                    Text("this week").font(Look.text(.caption2)).foregroundStyle(Look.dim)
                }
                .fixedSize()
            }
            .padding(.leading, 16)
            .padding(.trailing, 14)
            .padding(.vertical, 10)
            .background(Look.deck)
            .overlay(alignment: .leading) { Color(hex: Paint.hex(crew.emblem.bg)).frame(width: 5) }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Being found

/// "Looking for a crew": off until the player turns it on (docs/PAIRING.md).
private struct Looking: View {
    private struct Seeking: Decodable {
        struct One: Decodable { let guild: CrewCard; let sharedDays: Int; let sharedGames: Int }
        let on: Bool
        let guilds: [One]?
    }

    @ObservedObject var doing: Doing
    @State private var now: Seeking?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Lines {
                Flip(title: "Let crews find me", detail: "Crews with an open seat can invite you. Off any time.", on: now?.on ?? false) { on in
                    Task { if await doing.act("looking", "PUT", "/api/v1/pairing/guild", body: Json.box(["on": .flag(on)])) { await load() } }
                }
                .disabled(now == nil || doing.busy != nil)
            }
            if now?.on == true, let open = now?.guilds, !open.isEmpty {
                Rows { ForEach(open, id: \.guild.slug) { CrewRow(crew: $0.guild, note: CrewRules.overlap(days: $0.sharedDays, games: $0.sharedGames)) } }
            }
        }
        .task { await load() }
    }

    private func load() async { if let answer: Seeking = try? await API.shared.get("/api/v1/pairing/guild") { now = answer } }
}

// MARK: Starting one, and changing it

/// What a crew is started or changed with.
struct CrewDraft: Equatable {
    var name = ""
    var tag = ""
    var about = ""
    var door = CrewLooks.doors[0].key
    var emblem = Crew.Emblem(shape: CrewLooks.first.shape, fg: CrewLooks.first.fg, bg: CrewLooks.first.bg, pattern: CrewLooks.first.pattern)

    init() {}

    init(name: String, tag: String?, about: String?, door: String, emblem: Crew.Emblem) {
        (self.name, self.tag, self.about, self.door, self.emblem) = (name, tag ?? "", about ?? "", door, emblem)
    }

    var said: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    var story: String { about.trimmingCharacters(in: .whitespacesAndNewlines) }
    var ready: Bool { said.count >= 3 && tag.count >= 2 }
}

extension Crew.Emblem {
    /// For the server: the shop's picture is its own to look up.
    var sent: Json {
        var box: [String: Json] = ["shape": .text(shape), "fg": .text(fg), "bg": .text(bg), "pattern": .text(pattern ?? "solid")]
        if let itemId { box["itemId"] = .text(itemId) }
        return .box(box)
    }
}

/// The emblem on its banner, and everything it can be. It can be loud, never offensive: the parts are fixed.
struct EmblemDesk: View {
    private struct Owned: Decodable { let items: [String: [LockerItem]] }

    @Binding var emblem: Crew.Emblem
    let level: Int
    /// Only the owner's own shop emblems can be flown.
    let owner: Bool
    @State private var owned: [LockerItem] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            CrewBanner(emblem: emblem)
                .frame(height: 150)
                .overlay { CrewMark(emblem: emblem, size: 92).shadow(color: .black.opacity(0.35), radius: 0, x: 0, y: 5) }
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .accessibilityHidden(true)
            strip("Emblem") {
                ForEach(CrewLooks.shapes, id: \.self) { shape in
                    pick(shape, emblem.itemId == nil && emblem.shape == shape) {
                        (emblem.shape, emblem.itemId, emblem.art) = (shape, nil, nil)
                    } face: { Look.night.overlay { Pixels(shape, size: 26).foregroundStyle(Look.paper) } }
                }
                ForEach(owned) { item in
                    pick("\(item.name), from your locker", emblem.itemId == item.id) {
                        (emblem.itemId, emblem.art) = (item.id, item.art)
                    } face: { Look.night.overlay { ItemView(art: item.art).padding(8) } }
                }
            }
            colors("Emblem color", emblem.fg, not: emblem.bg) { emblem.fg = $0 }
            colors("Banner color", emblem.bg, not: emblem.fg) { emblem.bg = $0 }
            strip("Banner pattern") {
                ForEach(CrewLooks.patterns, id: \.self) { pattern in
                    var one = emblem
                    let _ = one.pattern = pattern
                    pick(pattern, (emblem.pattern ?? "solid") == pattern) { emblem.pattern = pattern } face: { CrewBanner(emblem: one) }
                }
            }
        }
        .sensoryFeedback(.selection, trigger: emblem)
        .task { if owner, let mine: Owned = try? await API.shared.get("/api/v1/locker") { owned = mine.items["emblem"] ?? [] } }
    }

    private func strip<Picks: View>(_ name: String, @ViewBuilder _ picks: () -> Picks) -> some View {
        ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 8) { picks() }.padding(.horizontal, 20) }
            .padding(.horizontal, -20)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(name)
    }

    private func pick<Sample: View>(_ name: String, _ on: Bool, _ choose: @escaping () -> Void, @ViewBuilder face: () -> Sample) -> some View {
        Button(action: choose) {
            face()
                .frame(width: 52, height: 52)
                .clipShape(RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(on ? Look.paper : Look.line, lineWidth: on ? 4 : 2))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    /// The two colors must differ, or the emblem would vanish into its banner. A locked one says the level it needs.
    private func colors(_ title: String, _ value: String, not other: String, _ set: @escaping (String) -> Void) -> some View {
        strip(title) {
            ForEach(CrewLooks.colors, id: \.key) { one in
                let locked = one.level > level && one.key != value
                let ink = Paint.light(Paint.hex(one.key)) > 150.0 / 255 ? Look.ink : Look.paper
                pick(locked ? "\(one.name), unlocks at crew level \(one.level)" : one.name, value == one.key) { set(one.key) } face: {
                    Color(hex: Paint.hex(one.key)).overlay {
                        if locked {
                            VStack(spacing: 2) { Pixels("lock", size: 14); Text("L\(one.level)").font(Look.text(.caption2, .heavy)) }.foregroundStyle(ink)
                        }
                    }
                }
                .disabled(locked || one.key == other)
                .opacity(one.key == other ? 0.3 : 1)
            }
        }
    }
}

/// The words of a crew, under its emblem. `full` is the owner's: without it, only what an officer may change.
struct CrewFields: View {
    @Binding var draft: CrewDraft
    let full: Bool

    var body: some View {
        if full {
            Line(title: "Name", text: $draft.name, limit: 32)
            Line(title: "Tag", hint: "2 to 5 letters or numbers, next to every member’s name.", text: Binding(get: { draft.tag }, set: { draft.tag = CrewRules.tag($0) }), limit: 5, name: true)
        }
        Line(title: "What you are about (optional)", text: $draft.about, limit: 200, tall: true)
        if full {
            VStack(alignment: .leading, spacing: 8) {
                Text("Who can join").font(Look.text(.subheadline, .heavy)).foregroundStyle(Look.dim)
                VStack(spacing: 2) {
                    ForEach(CrewLooks.doors, id: \.key) { door in
                        let on = draft.door == door.key
                        Button { draft.door = door.key } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(door.label).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                                    Text(door.detail).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                                }
                                Spacer(minLength: 8)
                                if on { Pixels("check", size: 16).foregroundStyle(Look.ticket) }
                            }
                            .multilineTextAlignment(.leading)
                            .settingsRow()
                            .background(on ? Look.deck2 : Look.night)
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 16))
            }
        }
    }
}

private struct StartCrew: View {
    private struct Made: Decodable { let slug: String }

    let cost: Int
    let tickets: Int
    let started: (String) async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var draft = CrewDraft()
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Typing(title: "Start a crew", busy: busy, error: error) {
            EmblemDesk(emblem: $draft.emblem, level: 1, owner: true)
            CrewFields(draft: $draft, full: true)
            if cost > 0 {
                HStack(spacing: 8) {
                    Tickets(amount: cost).foregroundStyle(Look.paper)
                    if tickets < cost { Text("You have \(tickets.said): \((cost - tickets).said) short. Play to earn more.").foregroundStyle(Look.dim) }
                }
                .font(Look.text(.subheadline))
            }
            Button(busy ? "Starting…" : "Start the crew") { Task { await start() } }
                .buttonStyle(Pill(wide: true))
                .disabled(busy || tickets < cost || !draft.ready)
        }
    }

    private func start() async {
        busy = true
        defer { busy = false }
        var command: [String: Json] = ["name": .text(draft.said), "tag": .text(draft.tag), "visibility": .text(draft.door), "emblem": draft.emblem.sent]
        if !draft.story.isEmpty { command["description"] = .text(draft.story) }
        do {
            let made: Made = try await API.shared.send("POST", "/api/v1/guilds", body: Json.box(command))
            dismiss()
            await started(made.slug)
        } catch let said as Refusal {
            error = said.message
        } catch {}
    }
}
