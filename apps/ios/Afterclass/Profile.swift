// A player's page, in Swift: who they are in every game, as on the site's /u/<name> (docs/PROFILES.md). What
// others see is the owner's choice, and the server sends no more than that. On their own page the owner also
// tries on a color and a cut of the card; keeping one is Afterclass+'s, and the server decides.
import SwiftUI

private struct PlayerPage: Decodable {
    struct Crew: Decodable { let slug: String; let name: String; let role: String }
    struct Term: Decodable { let term: String }
    struct Prestige: Decodable {
        struct Next: Decodable { let name: String; let spent: Int }
        let rank: String?
        let spent: Int?
        let next: Next?
    }
    struct Badges: Decodable {
        struct One: Decodable, Identifiable { let id: String; let name: String }
        let unlocked: Int
        let total: Int
        let points: Int
        let recent: [One]
    }
    struct Calls: Decodable { let correct: Int; let settled: Int }
    struct Game: Decodable {
        struct Stat: Decodable { let label: String; let value: String; let color: String? }
        let gameId: String
        let name: String
        let firstPlayed: String
        let lastPlayed: String?
        let seasons: Int
        let daysPlayed: Int
        let stats: [Stat]
    }
    let card: Card
    let relation: Relation
    let limited: Bool
    let banner: ItemArt?
    let university: String?
    let joinedAt: String?
    let bio: String?
    let guild: Crew?
    let friends: Int?
    let ambassador: Term?
    let plus: Bool?
    let prestige: Prestige?
    let games: [Game]?
    let achievements: Badges?
    let predictions: Calls?
    let instagram: String?
    let look: ProfileLook?
}

/// The color and the cut an owner picked for their page. Nothing picked is the plain look.
struct ProfileLook: Codable, Equatable {
    var color: String?
    var card: String?
}

struct Profile: View {
    private enum Ask { case remove, block }
    private struct Invited: Decodable { let status: String? }

    private let handle: String
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.openURL) private var openURL
    @StateObject private var doing = Doing()
    @State private var page: PlayerPage?
    /// The player's own numbers, to stand beside another's.
    @State private var mine: PlayerPage?
    @State private var refusal: Refusal?
    @State private var asking: Ask?
    @State private var reporting = false
    /// A look being tried on: it paints the page until it is kept or dropped.
    @State private var trying: ProfileLook?

    /// The name as it stands in the address: "@Name" and "name" are one player.
    init(handle: String) {
        self.handle = (handle.hasPrefix("@") ? String(handle.dropFirst()) : handle).lowercased()
    }

    private var me: String? { if case .player(let account) = session.who { account.card?.handle ?? "" } else { nil } }

    var body: some View {
        Screen(reload: load) { EmptyView() } content: {
            if session.who == .nobody {
                Bare(icon: "person", title: "Sign in to see this.", key: "Sign in") { router.open("/signin?next=/u/\(handle.escaped)") }
            } else if let page {
                let look = trying ?? page.look
                let paint = Hue(page, look)
                VStack(alignment: .leading, spacing: 18) {
                    Crest(page: page, cut: look?.card, paint: paint)
                    if page.relation == .self { own(page, paint) } else { theirs(page) }
                    if !page.limited { about(page) }
                }
                if page.limited {
                    VStack(spacing: 14) {
                        Pixels("lock", size: 56).foregroundStyle(Look.dim)
                        Text("The rest is private").font(Look.display(22)).foregroundStyle(Look.paper)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 28)
                } else {
                    numbers(page, paint)
                    games(page)
                }
            } else if let refusal {
                if refusal.status == 404 {
                    Bare(icon: "person", title: "Nobody here goes by @\(handle)", key: "Find players") { router.open("/friends") }
                } else {
                    Bare(icon: "person", title: refusal.message, key: "Again") { Task { await load() } }
                }
            } else {
                RoundedRectangle(cornerRadius: 24).fill(Look.deck).frame(height: 260).accessibilityHidden(true)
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
            (page, mine, refusal, trying) = (nil, nil, nil, nil)
            if me != nil { await load() }
        }
    }

    // MARK: What can be done

    @ViewBuilder
    private func own(_ page: PlayerPage, _ paint: Hue) -> some View {
        if let look = trying {
            LookTray(look: Binding(get: { look }, set: { trying = $0 }), own: paint.own, plus: page.plus == true, doing: doing) {
                await load()
                trying = nil
            } close: {
                trying = nil
            }
        } else {
            HStack(spacing: 10) {
                Button("Style") { trying = page.look ?? ProfileLook() }.buttonStyle(Pill(face: paint.face, ink: paint.ink, wide: true))
                Button("Locker") { router.open("/locker") }.buttonStyle(Pill.quiet(wide: true))
                Button { router.open("/settings") } label: { Pixels("pencil", size: 16) }.buttonStyle(Pill.quiet()).accessibilityLabel("Edit profile")
            }
        }
    }

    private func theirs(_ page: PlayerPage) -> some View {
        HStack(spacing: 10) {
            if page.relation == .friend {
                Button("Invite to \(Games.names[Games.current] ?? "")") { nudge() }.buttonStyle(Pill()).disabled(doing.busy != nil)
            } else {
                FriendKeys(handle: page.card.handle, relation: page.relation, doing: doing, after: load)
            }
            Button { router.open("/room/\(page.card.handle.escaped)") } label: {
                HStack(spacing: 8) { Pixels("bed", size: 16); Text("Room") }
            }
            .buttonStyle(Pill.quiet(small: page.relation != .friend))
            Spacer(minLength: 0)
            Menu {
                if page.relation == .friend { Button("Remove friend") { asking = .remove } }
                Button("Report") { reporting = true }
                Button("Block", role: .destructive) { asking = .block }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(.body, weight: .heavy))
                    .foregroundStyle(Look.paper)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("More for @\(page.card.handle)")
        }
    }

    // MARK: Who they are

    private func about(_ page: PlayerPage) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let bio = page.bio { Text(bio).font(Look.text(.body, .semibold)).foregroundStyle(Look.paper) }
            Group {
                if let campus = page.university { Text(campus) }
                if let joined = page.joinedAt { Text("Here since \(Days.month(joined))") }
                if let crew = page.guild {
                    Button("\(crew.role.prefix(1).uppercased() + crew.role.dropFirst()) of \(crew.name)") { router.open("/guilds/\(crew.slug.escaped)") }
                        .buttonStyle(.plain)
                        .foregroundStyle(Look.paper)
                }
                if let name = page.instagram, let url = URL(string: "https://www.instagram.com/\(name.escaped)/") {
                    Button("Instagram @\(name)") { openURL(url) }.buttonStyle(.plain).foregroundStyle(Look.paper)
                }
            }
            .font(Look.text(.subheadline))
            .foregroundStyle(Look.dim)
        }
    }

    // MARK: What they have

    @ViewBuilder
    private func numbers(_ page: PlayerPage, _ paint: Hue) -> some View {
        let own = page.relation == .self
        let calls = own ? page.predictions : nil
        VStack(alignment: .leading, spacing: 10) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                if let friends = page.friends { figure(friends == 1 ? "Friend" : "Friends", friends.said, nil, paint, to: own ? "/friends" : nil) }
                if let held = page.achievements {
                    figure("Badges", held.unlocked.said, "of \(held.total)", paint, to: own ? "/achievements" : nil)
                    figure("Points", held.points.said, nil, paint)
                }
                if let prestige = page.prestige, let spent = prestige.spent {
                    figure(prestige.next.map { "To \($0.name)" } ?? "Tickets spent", spent.said, prestige.next.map { "of \($0.spent.said)" }, paint, locked: true)
                }
                if let calls { figure("RPS calls", calls.correct.said, "of \(calls.settled)", paint, locked: true) }
            }
            if let recent = page.achievements?.recent, !recent.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(recent) { badge in
                            HStack(spacing: 6) {
                                Pixels("star", size: 14).foregroundStyle(Look.ticket)
                                Text(badge.name)
                            }
                            .font(Look.text(.footnote, .heavy))
                            .foregroundStyle(Look.paper)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(Look.deck, in: Capsule())
                        }
                    }
                    .padding(.horizontal, 16)
                }
                .padding(.horizontal, -16)
                .accessibilityLabel("Newest badges")
            }
        }
    }

    /// One figure and its name. A locked one is sent to its owner only, and says so.
    @ViewBuilder
    private func figure(_ name: String, _ value: String, _ of: String?, _ paint: Hue, to path: String? = nil, locked: Bool = false) -> some View {
        let tile = VStack(alignment: .leading, spacing: 4) {
            Text(value).font(Look.display(24)).foregroundStyle(Look.paper).lineLimit(1).minimumScaleFactor(0.5)
            if let of { Text(of).font(Look.text(.caption, .heavy)).foregroundStyle(Look.dim).lineLimit(1) }
            HStack(spacing: 4) {
                if locked { Pixels("lock", size: 11) }
                Text(name).lineLimit(1).minimumScaleFactor(0.7)
            }
            .font(Look.text(.caption, .heavy))
            .foregroundStyle(Look.dim)
        }
        .padding(12)
        .frame(maxWidth: .infinity, minHeight: 88, alignment: .topLeading)
        .background(Look.deck)
        .overlay(alignment: .bottom) { if !locked { paint.face.frame(height: 4) } }
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay { if locked { RoundedRectangle(cornerRadius: 16).strokeBorder(Look.line, lineWidth: 2) } }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name): \(value) \(of ?? "")\(locked ? ". Only you see this." : "")")
        if let path { Button { router.open(path) } label: { tile }.buttonStyle(.plain) } else { tile }
    }

    @ViewBuilder
    private func games(_ page: PlayerPage) -> some View {
        let own = page.relation == .self
        let played = page.games ?? []
        if !played.isEmpty {
            Part(title: "Games") {
                VStack(spacing: 12) {
                    ForEach(played, id: \.gameId) { game in
                        GameCard(game: game, mine: own ? nil : mine?.games?.first { $0.gameId == game.gameId })
                    }
                }
            }
        } else if own {
            Bare(icon: "pad", title: "No games played yet", key: "Pick a game") { router.open("/arcade") }
        } else {
            VStack(spacing: 14) {
                Pixels("pad", size: 56).foregroundStyle(Look.dim)
                Text("Has not played yet").font(Look.display(22)).foregroundStyle(Look.paper)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 28)
        }
    }

    // MARK: Asking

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

    private func nudge() {
        let game = Games.names[Games.current] ?? ""
        Task {
            await doing.act("nudge", "POST", "/api/v1/friends/\(handle.escaped)/invite", body: ["gameId": Games.current]) { (answer: Invited) in
                answer.status == "already" ? "You already invited @\(handle) to \(game) today." : "Invited @\(handle) to \(game)."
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

/// The page's colors: the look's when one is picked, else the banner's or the character's own.
private struct Hue {
    let own: UInt32
    let color: UInt32

    @MainActor
    init(_ page: PlayerPage, _ look: ProfileLook?) {
        if case .pattern(_, let colors)? = page.banner, let first = colors.first { own = first } else { own = Cast.person(page.card.look).tile }
        color = look?.color.flatMap { key in Looks.colors.first { $0.key == key }?.color } ?? own
    }

    var face: Color { Color(hex: color) }
    var ink: Color { Paint.light(color) > 150.0 / 255 ? Look.ink : Look.paper }
}

/// The card at the top of the page, in the cut its owner picked.
private struct Crest: View {
    private static let seam: CGFloat = 120

    let page: PlayerPage
    let cut: String?
    let paint: Hue
    @EnvironmentObject private var router: Router

    private var round: CGFloat { cut == "photo" ? 8 : 24 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            banner.frame(maxWidth: .infinity).frame(height: Self.seam).clipped()
            VStack(alignment: .leading, spacing: 10) {
                face.padding(.top, -48)
                HStack(spacing: 8) {
                    Text(page.card.name).font(Look.display(26)).foregroundStyle(Look.paper).lineLimit(2).minimumScaleFactor(0.6).accessibilityAddTraits(.isHeader)
                    if let tag = page.card.guildTag { Tag(text: tag).accessibilityLabel("Crew tag: \(tag)") }
                }
                if page.card.displayName != nil { Text("@\(page.card.handle)").font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim) }
                if let title = page.card.title { Text(title).font(Look.display(16)).foregroundStyle(Look.ticket) }
                marks
            }
            .padding(16)
        }
        .background(Look.deck)
        .clipShape(Stub(bite: cut == "ticket" ? Self.seam : nil, round: round), style: FillStyle(eoFill: true))
        .overlay { trim.allowsHitTesting(false).accessibilityHidden(true) }
        .padding(.top, 8)
    }

    @ViewBuilder
    private var banner: some View {
        if let art = page.banner {
            Color.clear.overlay { ItemView(art: art, cover: true) }
        } else {
            // No banner yet: their own color with their face writ large, so the page still belongs to them.
            paint.face.overlay(alignment: .trailing) { Face(look: page.card.look, size: 220).opacity(0.35).offset(x: 24, y: 40) }
        }
    }

    @ViewBuilder
    private var face: some View {
        let picture = Avatar(card: page.card, size: 96)
            .background(RoundedRectangle(cornerRadius: 96 * Face.round + 5).fill(Look.deck).padding(-5))
        if page.relation == .self {
            Button { router.open("/character") } label: {
                picture.overlay(alignment: .bottomTrailing) {
                    Pixels("pencil", size: 16).foregroundStyle(paint.ink).padding(7).background(paint.face, in: Circle()).overlay(Circle().strokeBorder(Look.deck, lineWidth: 3)).offset(x: 8, y: 8)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Style your character")
        } else {
            picture
        }
    }

    private var marks: some View {
        HStack(spacing: 8) {
            if page.relation == .friend { mark("check", "Friends") }
            if page.ambassador != nil { Button { router.open("/ambassadors") } label: { mark("crown", "Ambassador") }.buttonStyle(.plain) }
            if page.plus == true { Button { router.open("/plus") } label: { mark("plus", "Plus") }.buttonStyle(.plain) }
            if let rank = page.prestige?.rank { mark("trophy", rank) }
        }
    }

    private func mark(_ icon: String, _ word: String) -> some View {
        HStack(spacing: 6) { Pixels(icon, size: 13); Text(word).lineLimit(1) }
            .font(Look.text(.footnote, .heavy))
            .foregroundStyle(Look.paper)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(Look.deck2, in: Capsule())
    }

    /// What a cut draws over the card: a perforation, four photo corners, or a row of bulbs.
    @ViewBuilder
    private var trim: some View {
        switch cut {
        case "ticket":
            Canvas { canvas, size in
                for x in stride(from: CGFloat(24), to: size.width - 20, by: 10) {
                    canvas.fill(Path(ellipseIn: CGRect(x: x, y: Self.seam - 2, width: 4, height: 4)), with: .color(Look.night))
                }
            }
        case "photo":
            ZStack {
                Canvas { canvas, size in
                    let side: CGFloat = 26
                    for (x, y) in [(0, 0), (1, 0), (0, 1), (1, 1)] as [(CGFloat, CGFloat)] {
                        let at = CGPoint(x: x * size.width, y: y * size.height)
                        var corner = Path()
                        corner.addLines([at, CGPoint(x: at.x + (x == 0 ? side : -side), y: at.y), CGPoint(x: at.x, y: at.y + (y == 0 ? side : -side))])
                        corner.closeSubpath()
                        canvas.fill(corner, with: .color(Look.ink))
                    }
                }
                .padding(8)
                RoundedRectangle(cornerRadius: round).strokeBorder(Look.paper, lineWidth: 8)
            }
        case "marquee":
            ZStack {
                RoundedRectangle(cornerRadius: round).strokeBorder(paint.face, lineWidth: 4)
                Canvas { canvas, size in
                    for y in [CGFloat(14), Self.seam - 10] {
                        for x in stride(from: CGFloat(20), to: size.width - 12, by: 22) {
                            canvas.fill(Path(ellipseIn: CGRect(x: x - 2, y: y - 2, width: 8, height: 8)), with: .color(Look.ink))
                            canvas.fill(Path(ellipseIn: CGRect(x: x - 4, y: y - 4, width: 8, height: 8)), with: .color(Look.paper))
                        }
                    }
                }
            }
        default:
            EmptyView()
        }
    }

    /// The card's edge, with a bite out of each side when it is a ticket.
    private struct Stub: Shape {
        let bite: CGFloat?
        let round: CGFloat

        func path(in box: CGRect) -> Path {
            var path = Path(roundedRect: box, cornerRadius: round)
            if let bite {
                for x in [box.minX, box.maxX] { path.addEllipse(in: CGRect(x: x - 12, y: box.minY + bite - 12, width: 24, height: 24)) }
            }
            return path
        }
    }
}

/// One game somebody has played: its color, its icon, its numbers, and the reader's own under them.
private struct GameCard: View {
    let game: PlayerPage.Game
    let mine: PlayerPage.Game?

    private var facts: String {
        let now = Date()
        return [
            "Since \(Days.label(game.firstPlayed, now: now))",
            "\(game.daysPlayed.said) \(game.daysPlayed == 1 ? "day" : "days") played",
            game.seasons > 1 ? "\(game.seasons) seasons" : nil,
            game.lastPlayed.map { "Last played \(Days.label($0, now: now))" },
        ].compactMap { $0 }.joined(separator: " · ")
    }

    var body: some View {
        let color = Looks.games[game.gameId] ?? 0xF7F4EA
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Pixels(Art.rooms[game.gameId]?.icon ?? "pad", size: 26)
                    .foregroundStyle(Paint.light(color) > 150.0 / 255 ? Look.ink : Look.paper)
                    .frame(width: 52, height: 52)
                    .background(Color(hex: color), in: RoundedRectangle(cornerRadius: 14))
                VStack(alignment: .leading, spacing: 3) {
                    Text(game.name).font(Look.display(19)).foregroundStyle(Look.paper)
                    Text(facts).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                }
            }
            if !game.stats.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12, alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)], alignment: .leading, spacing: 14) {
                    ForEach(game.stats, id: \.label) { stat in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(stat.label).font(Look.text(.footnote, .heavy)).foregroundStyle(Look.dim)
                            value(stat, side: 16).font(Look.display(19)).foregroundStyle(Look.paper)
                            if let yours = mine?.stats.first(where: { $0.label == stat.label }) {
                                HStack(spacing: 4) { Text("You:"); value(yours, side: 10) }.font(Look.text(.caption, .heavy)).foregroundStyle(Look.dim)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
        .modifier(Deck())
        .overlay(alignment: .leading) { Color(hex: color).frame(width: 4).padding(.vertical, 18) }
    }

    private func value(_ stat: PlayerPage.Game.Stat, side: CGFloat) -> some View {
        HStack(spacing: 6) {
            if let color = stat.color { RoundedRectangle(cornerRadius: 3).fill(Color(hex: Paint.hex(color))).frame(width: side, height: side) }
            Text(stat.value).lineLimit(1).minimumScaleFactor(0.6)
        }
    }
}

/// The colors and cuts, picked on the real page. A subscriber keeps one; anyone else is shown the way to
/// Afterclass+, whose page has the price.
private struct LookTray: View {
    /// What is not picked is sent as null, which takes it off.
    private struct Kept: Encodable {
        struct Picks: Encodable {
            let color: String?
            let card: String?
            enum Keys: String, CodingKey { case color, card }
            func encode(to encoder: Encoder) throws {
                var box = encoder.container(keyedBy: Keys.self)
                try box.encode(color, forKey: .color)
                try box.encode(card, forKey: .card)
            }
        }
        let look: Picks
    }

    @Binding var look: ProfileLook
    let own: UInt32
    let plus: Bool
    @ObservedObject var doing: Doing
    let kept: () async -> Void
    let close: () -> Void
    @EnvironmentObject private var router: Router

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    swatch(nil, own, "Your own color")
                    ForEach(Looks.colors, id: \.key) { swatch($0.key, $0.color, $0.name) }
                }
                .padding(4)
            }
            HStack(spacing: 8) {
                cut(nil, "Plain")
                ForEach(Looks.cards, id: \.key) { cut($0.key, $0.name) }
            }
            HStack(spacing: 10) {
                if plus {
                    Button(doing.busy == "look" ? "Saving…" : "Save") { save() }.buttonStyle(Pill(wide: true))
                } else {
                    Button("Keep it with Afterclass+") { router.open("/plus") }.buttonStyle(Pill(wide: true))
                }
                Button(plus ? "Cancel" : "Close", action: close).buttonStyle(Pill.quiet())
            }
        }
        .modifier(Deck())
        // What is kept is what is on screen: nothing moves while a save is on its way.
        .disabled(doing.busy != nil)
        .sensoryFeedback(.selection, trigger: look)
    }

    private func swatch(_ key: String?, _ color: UInt32, _ name: String) -> some View {
        let on = look.color == key
        return Button { look.color = key } label: {
            Circle()
                .fill(Color(hex: color))
                .overlay { if key == nil { Pixels("person", size: 18).foregroundStyle(Paint.light(color) > 150.0 / 255 ? Look.ink : Look.paper) } }
                .frame(width: 44, height: 44)
                .overlay(Circle().strokeBorder(on ? Look.paper : Look.deck2, lineWidth: 4))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func cut(_ key: String?, _ name: String) -> some View {
        let on = look.card == key
        return Button { look.card = key } label: {
            Text(name)
                .font(Look.text(.footnote, .heavy))
                .foregroundStyle(on ? Look.ink : Look.paper)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .padding(.horizontal, 6)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(on ? Look.paper : Look.deck2, in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func save() {
        Task {
            if await doing.act("look", "PATCH", "/api/v1/account", body: Kept(look: .init(color: look.color, card: look.card))) { await kept() }
        }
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
