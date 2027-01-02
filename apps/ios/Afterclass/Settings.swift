// Settings, in Swift: your name, who can see you, what we may send you, and where you are signed in. The same
// choices as the site's /settings and the same requests; the server decides each one.
import SwiftUI
import WebKit

/// The player's own account as Settings shows it (GET /api/v1/account).
struct Mine: Decodable, Equatable {
    struct Details: Decodable, Equatable {
        let graduationYear: Int?
        let age: String?
        let instagram: String?
    }
    struct Consents: Decodable, Equatable { var releaseEmail: Bool }
    let card: Card
    let bio: String?
    var details: Details
    var privacy: [String: String]
    var consents: Consents
    var mail: [String: Bool]
    let canStartOver: Bool?
}

struct SettingsScreen: View {
    @StateObject private var doing = Doing()

    var body: some View {
        ForPlayer(room: "settings", ask: "/api/v1/account", path: "/settings") { (_: Mine) in
            EmptyView()
        } content: { mine in
            SettingsList(given: mine, doing: doing)
        }
        .overlay(alignment: .bottom) { Toast(doing: doing) }
    }
}

private struct SettingsList: View {
    private enum Sheet: String, Identifiable { case edit, leave; var id: String { rawValue } }
    private enum Ask { case everywhere, over }
    private struct Offer: Decodable { let years: [Int] }
    private struct Prefs: Decodable { let hidden: Bool; let tailor: Bool }
    private struct Push: Decodable { let on: Bool }

    let given: Mine
    @ObservedObject var doing: Doing
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.scenePhase) private var phase
    /// What was picked, shown before the server has answered; a refusal puts the old one back.
    @State private var mine: Mine
    @State private var years: [Int] = []
    @State private var prefs: Prefs?
    @State private var push = false
    @State private var passing = false
    @State private var allowed: String?
    @State private var reminding = false
    @State private var sheet: Sheet?
    @State private var asking: Ask?

    init(given: Mine, doing: Doing) {
        self.given = given
        self.doing = doing
        _mine = State(initialValue: given)
    }

    var body: some View {
        Group {
            if mine.canStartOver == true {
                Part(title: "Test site") {
                    Button("Start over") { asking = .over }.buttonStyle(Pill(wide: true))
                }
            }
            Part(title: "Profile") { Lines { profile } }
            Part(title: "Privacy") { privacy }
            // On only from its own screen (PassingRoom.swift); here to be turned off.
            if passing { Part(title: "Passing") { Lines { walked } } }
            Part(title: "What we send you") { Lines { messages } }
            Texts(doing: doing)
            if let prefs { Part(title: "Feed") { Lines { feed(prefs) } } }
            // The site ends every page with these (socials.tsx). A screen in Swift has no footer, so they stand here.
            Part(title: "About") {
                Lines { ForEach(Legal.all) { page in row(page.name, icon: nil) { router.open(page.path) } } }
            }
            Part(title: "Signed-in devices") {
                Lines { row("Sign out everywhere", icon: nil) { asking = .everywhere } }
            }
            Part(title: "Account") {
                Lines { row("Delete account", color: Look.bad, icon: nil) { sheet = .leave } }
            }
        }
        .disabled(doing.busy != nil)
        .onChange(of: given) { _, now in mine = now }
        .task { await load() }
        // Maybe back from iPhone Settings.
        .onChange(of: phase) { _, now in if now == .active { Task { await look() } } }
        .sheet(item: $sheet) { which in
            switch which {
            case .edit: EditProfile(mine: mine, doing: doing) { await fresh() }
            case .leave: LeaveSheet(handle: mine.card.handle) { await gone(to: "/") }
            }
        }
        .confirmationDialog(asking == .over ? "Wipe your account here?" : "Sign out everywhere?", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible, presenting: asking) { ask in
            Button(ask == .over ? "Wipe it" : "Sign out everywhere", role: .destructive) { go(ask) }
        } message: { ask in
            Text(ask == .over ? "The app opens as a new player." : "Every phone and laptop, this one too.")
        }
    }

    // MARK: Who you are

    @ViewBuilder
    private var profile: some View {
        Button { sheet = .edit } label: {
            HStack(spacing: 12) {
                Avatar(card: mine.card, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(mine.card.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).lineLimit(1)
                    Text("@\(mine.card.handle)").font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim).lineLimit(1)
                }
                Spacer(minLength: 8)
                Pixels("pencil", size: 18).foregroundStyle(Look.ticket)
            }
            .settingsRow()
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Edit profile")
        // A year picked in an earlier term stays in the list after the list has moved on.
        let offered = Set(years + [mine.details.graduationYear].compactMap { $0 }).sorted().map { (key: String($0), label: String($0), detail: "") }
        pick("Graduation year", mine.details.graduationYear.map(String.init), offered) { key in
            guard let year = Int(key) else { return }
            save("year", ["graduationYear": .number(year)], "Saved.")
        }
        // Only somebody who said they are under 18 has an answer to change: everybody else is past the 18 and over line.
        if mine.details.age == "minor" { pick("Age", mine.details.age, Self.ages) { save("age", ["adult": .flag($0 == "adult")], "Saved.") } }
    }

    private static let ages = [
        (key: "adult", label: "18 or older", detail: "You can add your Instagram."),
        (key: "minor", label: "Under 18", detail: "You are still counted and ranked. No feed card names you."),
    ]

    // MARK: Who can see you

    private struct Rule: Identifiable {
        let id: String
        let title: String
        let options: [(key: String, label: String, detail: String)]
    }

    private static let rules = [
        Rule(id: "profileVisibility", title: "Your profile", options: [
            ("public", "Everyone at your university", "Your stats, achievements and crew are visible."),
            ("friends", "Friends only", "Everyone else sees just your name and character."),
            ("private", "Only you", "Even friends see just your name and character."),
        ]),
        Rule(id: "friendRequestPolicy", title: "Friend requests", options: [
            ("everyone", "Anyone at your university", "You still choose which requests to accept."),
            ("nobody", "Nobody", "You can still send requests yourself."),
        ]),
        Rule(id: "activityVisibility", title: "What you have been up to", options: [
            ("friends", "Friends", "Friends see which game you last played, and on which day."),
            ("nobody", "Nobody", "Nothing about when or what you play shows on anyone’s friends list."),
        ]),
    ]

    private var privacy: some View {
        VStack(alignment: .leading, spacing: 10) {
            Lines {
                ForEach(Self.rules) { rule in
                    pick(rule.title, mine.privacy[rule.id], rule.options) { key in
                        mine.privacy[rule.id] = key
                        save(rule.id, ["privacy": .box([rule.id: .text(key)])], "Saved.")
                    }
                }
            }
            Text("Your email address and phone number are never shown to other players, whatever you choose here.")
                .font(Look.text(.footnote, .semibold))
                .foregroundStyle(Look.dim)
        }
    }

    private var walked: some View {
        flip("Passing", "Players you walk past see your name and character a few hours later.", passing) { on in
            guard !on else { return }
            passing = false
            Task {
                do {
                    try await PassingLine.shared.turnOff(mine.card.handle)
                    doing.said = .init(good: true, text: "Passing is off.")
                } catch let said as Refusal {
                    doing.said = .init(good: false, text: PassingRoom.stopped(said))
                } catch {}
            }
        }
    }

    // MARK: What we send

    private static let mails = [
        (key: "rivalEmail", label: "Email me when someone passes me or paints over my pixels", detail: "One email a day at most, only on a day it happened.", on: "Rival emails are on.", off: "No more rival emails."),
        (key: "rivalInbox", label: "Show the same in my notifications", detail: "", on: "Rival notifications are on.", off: "No more rival notifications."),
        (key: "weeklyEmail", label: "Email me the weekly campus standing", detail: "Sent after a week you played.", on: "The weekly email is on.", off: "No more weekly emails."),
        (key: "offers", label: "Tell me when my Afterclass+ is ending or I left a checkout", detail: "One notification and one email a month at most. Card problems are always emailed.", on: "Membership and checkout messages are on.", off: "No more membership and checkout messages."),
    ]

    @ViewBuilder
    private var messages: some View {
        if let allowed {
            flip("Remind me when the daily game opens", allowed == "off" ? Remind.blocked : "On this phone, one a day at most.", reminding) { remind($0) }
                .disabled(allowed == "off")
        }
        // On in a browser: it can be stopped from here, and only a browser can start it.
        if push {
            flip("Tell me when my daily score settles", "In your browsers. Off stops it on every device.", push) { _ in
                Task { if await doing.act("push", "DELETE", "/api/v1/push", done: "Off on every device.") { push = false } }
            }
        }
        flip("Tell me when a new game comes out", "One notification and one email per new game. Sign-in codes are sent either way.", mine.consents.releaseEmail) { on in
            mine.consents.releaseEmail = on
            save("release", ["consents": ["releaseEmail": .flag(on)]], on ? "You will hear when a game comes out." : "No more new-game alerts.")
        }
        ForEach(Self.mails, id: \.key) { one in
            flip(one.label, one.detail, mine.mail[one.key] ?? false) { on in
                mine.mail[one.key] = on
                save(one.key, ["mail": .box([one.key: .flag(on)])], on ? one.on : one.off)
            }
        }
    }

    // MARK: The feed

    @ViewBuilder
    private func feed(_ now: Prefs) -> some View {
        flip("Hide me from the feed", "You are still counted and ranked on boards.", now.hidden) { on in
            feed(["hidden": .flag(on)], on ? "No feed card names you now." : "Feed cards can name you again.")
        }
        flip("Tailor my feed to what I play", "Off, it follows what the whole campus plays.", now.tailor) { on in
            feed(["tailor": .flag(on)], on ? "Your feed learns from what you play." : "Your feed uses the campus only.")
        }
        row("Reset my feed", icon: nil) {
            Task { await doing.act("feed", "POST", "/api/v1/feed/reset", body: [String: String](), done: "Your feed is reset.") }
        }
    }

    private func feed(_ change: Json, _ done: String) {
        Task { await doing.act("feed", "PUT", "/api/v1/feed/me", body: change) { (answer: Prefs) in prefs = answer; return done } }
    }

    // MARK: Lines

    private func row(_ title: String, color: Color = Look.paper, icon: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(title).font(Look.text(.body, .heavy)).foregroundStyle(color)
                Spacer(minLength: 8)
                if let icon { Pixels(icon, size: 18).foregroundStyle(Look.dim) }
            }
            .settingsRow()
        }
        .buttonStyle(.plain)
    }

    private func flip(_ title: String, _ detail: String, _ on: Bool, _ set: @escaping (Bool) -> Void) -> some View {
        Flip(title: title, detail: detail, on: on, set: set)
    }

    /// One choice out of a few, in the phone's own menu, with what the picked one means under it.
    private func pick(_ title: String, _ value: String?, _ options: [(key: String, label: String, detail: String)], _ set: @escaping (String) -> Void) -> some View {
        let now = options.first { $0.key == value }
        return Menu {
            Picker(title, selection: Binding(get: { value ?? "" }, set: { if $0 != value { set($0) } })) {
                ForEach(options, id: \.key) { Text($0.label).tag($0.key) }
            }
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(title).foregroundStyle(Look.paper)
                    Spacer(minLength: 8)
                    Text(now?.label ?? "Pick").foregroundStyle(Look.ticket).multilineTextAlignment(.trailing)
                    Image(systemName: "chevron.up.chevron.down").font(.system(.caption, weight: .heavy)).foregroundStyle(Look.dim)
                }
                .font(Look.text(.body, .heavy))
                if let detail = now?.detail, !detail.isEmpty {
                    Text(detail).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim).multilineTextAlignment(.leading)
                }
            }
            .settingsRow()
        }
        .accessibilityLabel(title)
        .accessibilityValue(now?.label ?? "")
    }

    // MARK: Asking

    private func load() async {
        await look()
        async let offer: Offer? = try? await API.shared.get("/api/v1/account/onboarding")
        async let feed: Prefs? = try? await API.shared.get("/api/v1/feed/me")
        async let browsers: Push? = try? await API.shared.get("/api/v1/push")
        async let walks: PassingState? = try? await PassingLine.shared.state()
        years = await offer?.years ?? []
        prefs = await feed
        push = await browsers?.on ?? false
        passing = await walks?.on ?? false
    }

    private func look() async {
        allowed = await Native.permission()
        reminding = allowed == "on" && Native.reminding
    }

    private func remind(_ on: Bool) {
        reminding = on
        Task {
            if on {
                Native.reminding = await Native.ask() == "on"
            } else {
                Native.reminding = false
                _ = await Native.remind(at: nil, title: "", body: "", path: "/")
            }
            await look()
        }
    }

    private func save(_ key: String, _ change: Json, _ done: String) {
        Task {
            await doing.act(key, "PATCH", "/api/v1/account", body: change, done: done)
            await fresh()
        }
    }

    /// The account as the server has it now, whatever was asked for; the name may be on every other screen.
    private func fresh() async {
        if let now: Mine = try? await API.shared.get("/api/v1/account") { mine = now }
        await session.refresh()
    }

    private func go(_ ask: Ask) {
        Task {
            switch ask {
            case .everywhere:
                if await doing.act("out", "POST", "/api/v1/auth/signout-all") { await gone(to: "/") }
            case .over:
                if await doing.act("over", "DELETE", "/api/v1/account", body: Json.box(["confirm": .text(mine.card.handle)])) {
                    // What the pages kept for the last player goes with them: the tour seen, drafts. The way out does not wait for it.
                    Task { await WKWebsiteDataStore.default().removeData(ofTypes: [WKWebsiteDataTypeLocalStorage, WKWebsiteDataTypeSessionStorage], modifiedSince: .distantPast) }
                    await gone(to: "/start")
                }
            }
        }
    }

    private func gone(to path: String) async {
        await session.refresh()
        router.open(path)
    }
}

/// The pages the site keeps in its footer and the Terms (docs/WAYS_IN.md): in the app this is their way in.
struct Legal: Identifiable {
    let name: String
    let path: String
    var id: String { path }

    static let all = [
        Legal(name: "Terms", path: "/terms"),
        Legal(name: "Privacy policy", path: "/privacy"),
        Legal(name: "Content policy", path: "/policy"),
        Legal(name: "Sponsor us", path: "/partners"),
    ]
}

extension View {
    /// One line of a list of settings, a finger tall at least.
    func settingsRow() -> some View {
        frame(maxWidth: .infinity, minHeight: 28, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 12).contentShape(Rectangle())
    }
}

/// Lines in one box, a hair of night between them.
struct Lines<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(spacing: 2) { Group { content }.background(Look.deck) }
            .clipShape(RoundedRectangle(cornerRadius: 18))
    }
}

/// The iPhone's own switch, with a line under its name when there is something to say.
struct Flip: View {
    let title: String
    var detail = ""
    let on: Bool
    let set: (Bool) -> Void

    var body: some View {
        Toggle(isOn: Binding(get: { on }, set: set)) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                if !detail.isEmpty { Text(detail).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim) }
            }
        }
        .tint(Look.good)
        .settingsRow()
    }
}

/// A line to type in, with its name over it.
struct Line: View {
    let title: String
    var hint = ""
    @Binding var text: String
    let limit: Int
    var tall = false
    var name = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(Look.text(.subheadline, .heavy)).foregroundStyle(Look.dim)
            TextField("", text: $text, axis: tall ? .vertical : .horizontal)
                .lineLimit(tall ? 2 ... 5 : 1 ... 1)
                .font(Look.text(.body, .heavy))
                .foregroundStyle(Look.paper)
                .tint(Look.ticket)
                .textInputAutocapitalization(name ? .never : .sentences)
                .autocorrectionDisabled(name)
                .padding(14)
                .background(Look.night, in: RoundedRectangle(cornerRadius: 14))
                .onChange(of: text) { _, now in if now.count > limit { text = String(now.prefix(limit)) } }
                .accessibilityLabel(title)
            if !hint.isEmpty { Text(hint).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim) }
        }
    }
}

/// A sheet to type in: a title, its lines, one key.
struct Typing<Content: View>: View {
    let title: String
    let busy: Bool
    let error: String?
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(title).font(Look.display(26)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                content
                if let error { Notice(text: error, tone: .bad) }
            }
            .padding(20)
            .padding(.top, 12)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Look.deck.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
        .interactiveDismissDisabled(busy)
    }
}

private struct EditProfile: View {
    let mine: Mine
    @ObservedObject var doing: Doing
    let saved: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var handle: String
    @State private var displayName: String
    @State private var bio: String
    @State private var instagram: String
    @State private var busy = false
    @State private var error: String?

    init(mine: Mine, doing: Doing, saved: @escaping () async -> Void) {
        self.mine = mine
        self.doing = doing
        self.saved = saved
        _handle = State(initialValue: mine.card.handle)
        _displayName = State(initialValue: mine.card.displayName ?? "")
        _bio = State(initialValue: mine.bio ?? "")
        _instagram = State(initialValue: mine.details.instagram ?? "")
    }

    var body: some View {
        Typing(title: "Edit profile", busy: busy, error: error) {
            Line(title: "Username", hint: "3 to 24 letters, numbers, underscores or hyphens. Your profile link changes with it.", text: $handle, limit: 24, name: true)
            Line(title: "Display name (optional)", text: $displayName, limit: 40)
            Line(title: "Bio (optional)", hint: "\(160 - bio.count) characters left.", text: $bio, limit: 160, tall: true)
            if mine.details.age == "adult" {
                Line(title: "Instagram (optional)", hint: "Only signed-in students see it, on your profile.", text: $instagram, limit: 31, name: true)
            }
            Button(busy ? "Saving…" : "Save profile") { Task { await save() } }
                .buttonStyle(Pill(wide: true))
                .disabled(busy || Typed.plain(handle).isEmpty)
        }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        // Only what changed: a name kept as it is can't be refused as taken.
        var change: [String: Json] = ["displayName": .text(displayName), "bio": .text(bio)]
        let name = Typed.plain(handle)
        if name != mine.card.handle { change["handle"] = .text(name) }
        let gram = Typed.plain(instagram)
        if mine.details.age == "adult", gram.lowercased() != (mine.details.instagram ?? "") { change["instagram"] = Json(gram.isEmpty ? nil : gram) }
        do {
            let _: Nothing = try await API.shared.send("PATCH", "/api/v1/account", body: Json.box(change))
            await saved()
            doing.said = .init(good: true, text: "Saved.")
            dismiss()
        } catch let said as Refusal {
            error = said.status == 409 && change["handle"] != nil ? "@\(name) is taken. Try another." : said.message
        } catch {}
    }
}

/// Deleting the account (docs/PRIVACY.md §6): the username typed out, since it cannot be undone.
private struct LeaveSheet: View {
    let handle: String
    let gone: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var router: Router
    @State private var typed = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Typing(title: "Delete account", busy: busy, error: error) {
            Text("Deletes your email, username, room, friends, daily games and settings, and ends Afterclass+. Pixels you placed and your ticket history stay, with no name on them.")
                .font(Look.text(.body, .semibold))
                .foregroundStyle(Look.paper)
            Button("What stays and why") { dismiss(); router.open("/privacy") }
                .buttonStyle(.plain)
                .font(Look.text(.subheadline, .heavy))
                .foregroundStyle(Look.ticket)
                .frame(minHeight: 44)
            Line(title: "Type your username, \(handle), to delete it for good", text: $typed, limit: 30, name: true)
            Button(busy ? "Deleting…" : "Delete my account") { Task { await leave() } }
                .buttonStyle(Pill(face: Look.bad, wide: true))
                .disabled(busy || !Typed.same(typed, handle))
        }
    }

    private func leave() async {
        busy = true
        defer { busy = false }
        do {
            let _: Nothing = try await API.shared.send("DELETE", "/api/v1/account", body: Json.box(["confirm": .text(typed)]))
            dismiss()
            await gone()
        } catch let said as Refusal {
            error = said.message
        } catch {}
    }
}
