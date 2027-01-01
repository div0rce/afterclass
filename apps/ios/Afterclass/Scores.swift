// Scores, in Swift: every board the server lists, one at a time, as on the site's /scores. Ranks, ties and
// who may appear are the server's.
import SwiftUI

struct Crew: Decodable, Hashable {
    struct Emblem: Decodable, Hashable {
        var shape: String
        var fg: String
        var bg: String
        var pattern: String?
        /// One bought in the shop, in place of the shape.
        var itemId: String?
        var art: ItemArt?
    }
    let slug: String
    let name: String
    let tag: String?
    let emblem: Emblem
    let members: Int
    let capacity: Int
}

struct CrewMark: View {
    let emblem: Crew.Emblem
    let size: CGFloat

    var body: some View {
        ZStack {
            Color(hex: Paint.hex(emblem.bg))
            if let art = emblem.art { ItemView(art: art) } else { Pixels(emblem.shape, size: size * 0.62).foregroundStyle(Color(hex: Paint.hex(emblem.fg))) }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.22))
        .accessibilityHidden(true)
    }
}

private struct Board: Decodable, Hashable {
    struct Game: Decodable, Hashable { let name: String }
    let id: String
    let name: String
    let unit: String
    let kind: String
    let game: Game?
    let periods: [String]
    let scopes: [String]
    let `public`: Bool
}

private struct Boards: Decodable { let boards: [Board] }

private struct Ranking: Decodable {
    struct Row: Decodable, Hashable {
        let rank: Int
        let score: Int
        let card: Card?
        let guild: Crew?

        /// Who it is, whatever they scored.
        var key: String { card.map { "u/\($0.handle)" } ?? "guilds/\(guild?.slug ?? "")" }
        var name: String { card?.name ?? guild?.name ?? "" }
        var path: String { card.map { "/u/\($0.handle.escaped)" } ?? "/guilds/\((guild?.slug ?? "").escaped)" }
    }
    let rows: [Row]
    let you: Row?
    let nextCursor: String?
    let total: Int
}

struct Scores: View {
    private enum Words {
        static let scopes = ["university": "Everyone", "friends": "Friends", "guild": "My crew"]
        static let periods = ["week": "This week", "season": "This season", "all": "All time"]
        static let nobody = ["week": "Nobody has scored this week yet", "season": "Nobody has scored this season yet", "all": "Nobody has scored yet"]
        /// The key under an empty board: straight to the thing that puts a player on it.
        static let first: [String: (label: String, path: String)] = [
            "points": (label: "See what unlocks", path: "/achievements"),
            "invites": (label: "Invite a friend", path: "/invite"),
            "guilds": (label: "Find a crew", path: "/guilds"),
            "bus.best": (label: "Play Last Bus", path: "/bus"),
            "exam.best": (label: "Play Eyes Down", path: "/exam"),
            "sandwich.best": (label: "Play Fat Sandwich", path: "/sandwich"),
        ]
        /// How to get on each board. One not listed says "Play".
        static let how = [
            "quad.placed": "Place a pixel",
            "quad.standing": "Place a pixel and keep it standing",
            "bus.best": "Catch the last bus",
            "points": "Unlock an achievement",
            "invites": "Invite a friend",
            "exam.best": "Cheat your way to a 4.00",
            "sandwich.best": "Out-stack a cook",
            "guilds": "Play with your crew",
        ]
    }

    /// What the link that opened it asked for: `board`, `scope`, `period`.
    private let wanted: [String: String]
    private let room = Art.room("scores")
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @State private var boards: [Board]?
    @State private var boardID = ""
    @State private var scopeKey = ""
    @State private var periodKey = ""
    @State private var campusKey = ""
    @State private var ranking: Ranking?
    @State private var rows: [Ranking.Row] = []
    @State private var next: String?
    @State private var refusal: Refusal?
    @State private var busy = false
    @State private var moreFailed: String?

    init(query: String?) {
        let items = URLComponents(string: "?\(query ?? "")")?.queryItems ?? []
        wanted = Dictionary(items.compactMap { item in item.value.map { (item.name, $0) } }, uniquingKeysWith: { first, _ in first })
        _boardID = State(initialValue: wanted["board"] ?? "")
        _scopeKey = State(initialValue: wanted["scope"] ?? "")
        _periodKey = State(initialValue: wanted["period"] ?? "")
        _campusKey = State(initialValue: wanted["university"] ?? "")
    }

    private var board: Board? { boards?.first { $0.id == boardID } ?? boards?.first }
    private var scope: String { board.flatMap { $0.scopes.contains(scopeKey) ? scopeKey : $0.scopes.first } ?? "university" }
    private var period: String { board.flatMap { $0.periods.contains(periodKey) ? periodKey : $0.periods.first } ?? "all" }
    private var visitor: Bool { session.who == .nobody }
    /// A visitor has no campus of their own. With one there is nothing to ask.
    private var campus: String? { Games.campuses.first { $0.slug == campusKey }?.slug ?? (Games.campuses.count == 1 ? Games.campuses[0].slug : nil) }
    private var needsAccount: Bool { visitor && !(board?.public == true && scope == "university") }

    /// What to ask the server, or nothing when there is nothing to ask yet.
    private var address: String? {
        guard let board, session.who != .unknown, !needsAccount else { return nil }
        let base = "/api/v1/scores?board=\(board.id.escaped)&scope=\(scope)&period=\(period)"
        return visitor ? campus.map { "\(base)&university=\($0.escaped)" } : base
    }

    /// The same ranking for the same player: signing in or out asks again.
    private var asked: String {
        guard let address else { return "" }
        if case .player(let account) = session.who { return "\(account.card?.handle ?? "") \(address)" }
        return address
    }

    var body: some View {
        Screen(reload: reload) { Marquee(room: room) { EmptyView() } } content: {
            if let board {
                controls(board)
                Part(title: board.game.map { "\($0.name): \(board.name.lowercased())" } ?? board.name) { standing(board) }
            } else if boards != nil {
                Bare(icon: "trophy", title: "No boards yet", key: "Go play") { router.open("/arcade") }
            } else if let refusal {
                Bare(icon: "trophy", title: refusal.message, key: "Again") { Task { await list() } }
            } else {
                waiting
            }
        }
        .task { if boards == nil { await list() } }
        .task(id: asked) {
            (ranking, rows, next, moreFailed) = (nil, [], nil, nil)
            await rank()
        }
    }

    private var waiting: some View {
        Rows { ForEach(0 ..< 6, id: \.self) { _ in Look.deck.frame(height: 64) } }.accessibilityHidden(true)
    }

    // MARK: Which board

    private func controls(_ board: Board) -> some View {
        VStack(spacing: 8) {
            Choices(options: (boards ?? []).map { Art.Named(key: $0.id, label: $0.name) }, room: room, value: Binding(get: { board.id }, set: { boardID = $0 }))
            if board.scopes.count > 1 {
                Choices(options: board.scopes.map { Art.Named(key: $0, label: Words.scopes[$0] ?? $0) }, room: room, value: Binding(get: { scope }, set: { scopeKey = $0 }))
            }
            if board.periods.count > 1 {
                Choices(options: board.periods.map { Art.Named(key: $0, label: Words.periods[$0] ?? $0) }, room: room, value: Binding(get: { period }, set: { periodKey = $0 }))
            }
            if visitor, Games.campuses.count > 1 {
                Choices(options: Games.campuses.map { Art.Named(key: $0.slug, label: $0.title) }, room: room, value: Binding(get: { campus ?? "" }, set: { campusKey = $0 }))
            }
        }
    }

    // MARK: Who is where

    @ViewBuilder
    private func standing(_ board: Board) -> some View {
        let how = Words.how[board.id] ?? "Play"
        if needsAccount {
            Bare(icon: "person", title: "Sign in to see this board", key: "Sign in") { router.open("/signin?next=/scores") }
        } else if visitor, campus == nil {
            Text("Pick a university").font(Look.text()).foregroundStyle(Look.dim)
        } else if let refusal, ranking == nil {
            if scope == "guild", refusal.status == 404 {
                Bare(icon: "banner", title: "You are not in a crew yet", key: "Find a crew") { router.open("/guilds") }
            } else {
                Bare(icon: "trophy", title: refusal.message, key: "Again") { Task { await rank() } }
            }
        } else if let ranking {
            if rows.isEmpty {
                if scope != "friends" {
                    VStack(spacing: 14) {
                        Pixels("trophy", size: 72).foregroundStyle(Look.dim)
                        Text(Words.nobody[period] ?? "").font(Look.display(22)).foregroundStyle(Look.paper)
                        let first = Words.first[board.id] ?? ("Open the arcade", "/arcade")
                        Button(first.label) { router.open(first.path) }.buttonStyle(Pill())
                    }
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 40)
                }
            } else {
                Podium(rows: Array(rows.prefix(3)), unit: board.unit, room: room, you: ranking.you?.key)
                if rows.count > 3 {
                    Rows { ForEach(rows.dropFirst(3), id: \.key) { row($0, board.unit, lit: $0.key == ranking.you?.key) } }
                }
            }
            if scope == "friends", ranking.total <= 1 {
                Bare(icon: "heart", title: "Add friends to see how you compare", key: "Find friends") { router.open("/friends") }
            }
            if let moreFailed { Notice(text: moreFailed, tone: .bad) }
            if next != nil {
                Button(busy ? "Loading…" : "Load more") { Task { await more() } }
                    .buttonStyle(Pill.quiet(wide: true))
                    .disabled(busy)
            }
            if let you = ranking.you, !rows.contains(where: { $0.key == you.key }) {
                Rows { row(you, board.unit, lit: true) }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(board.kind == "guilds" ? "Your crew" : "Your rank")
            } else if ranking.you == nil, !visitor, !rows.isEmpty, board.kind == "players" {
                Text("You are not on this board yet. \(how) to get on it.").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
            }
        } else {
            waiting
        }
    }

    private func row(_ row: Ranking.Row, _ unit: String, lit: Bool) -> some View {
        Button { router.open(row.path) } label: {
            HStack(spacing: 12) {
                Text("\(row.rank)").font(Look.display(18)).foregroundStyle(lit ? Look.ticket : Look.dim).frame(minWidth: 30)
                if let card = row.card { Avatar(card: card, size: 40) } else if let crew = row.guild { CrewMark(emblem: crew.emblem, size: 40) }
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(row.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                        if let tag = row.card?.guildTag ?? row.guild?.tag { Tag(text: tag) }
                    }
                    if let under = row.card?.title ?? row.guild.map({ "\($0.members.said) of \($0.capacity.said) members" }) {
                        Text(under).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                    }
                }
                .lineLimit(1)
                Spacer(minLength: 4)
                Text(row.score.said(in: unit)).font(Look.display(17)).monospacedDigit().foregroundStyle(Look.paper).fixedSize()
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(lit ? Look.deck2 : Look.deck)
            .overlay(alignment: .leading) { if lit { Look.ticket.frame(width: 4) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("Rank \(row.rank), \(row.name), \(row.score.said(in: unit)) \(unit)")
    }

    // MARK: Asking

    private func reload() async {
        await list()
        await rank()
    }

    private func list() async {
        do {
            let answer: Boards = try await API.shared.get("/api/v1/scores/boards")
            (boards, refusal) = (answer.boards, nil)
        } catch let said as Refusal {
            if boards == nil { refusal = said }
        } catch {}
    }

    private func rank() async {
        guard let address else { return }
        let mine = asked
        do {
            let answer: Ranking = try await API.shared.get(address)
            guard mine == asked, !Task.isCancelled else { return }
            (ranking, rows, next, refusal, moreFailed) = (answer, answer.rows, answer.nextCursor, nil, nil)
        } catch let said as Refusal {
            if mine == asked, !Task.isCancelled { refusal = said }
        } catch {}
    }

    private func more() async {
        guard let address, let from = next, !busy else { return }
        let mine = asked
        busy = true
        defer { busy = false }
        do {
            let answer: Ranking = try await API.shared.get("\(address)&cursor=\(from.escaped)")
            // Another board was picked, or a pull began it again, while this page was on its way.
            guard mine == asked, next == from else { return }
            let known = Set(rows.map(\.key))
            rows += answer.rows.filter { !known.contains($0.key) }
            (next, moreFailed) = (answer.nextCursor, nil)
        } catch let said as Refusal {
            if mine == asked { moreFailed = said.message }
        } catch {}
    }
}

/// The top three: first in the middle and tallest, in the room's color.
private struct Podium: View {
    let rows: [Ranking.Row]
    let unit: String
    let room: Art.Room
    let you: String?
    @EnvironmentObject private var router: Router

    var body: some View {
        HStack(alignment: .bottom, spacing: 6) {
            ForEach([1, 0, 2], id: \.self) { place in
                if place < rows.count { step(rows[place], place) } else { Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
            }
        }
    }

    private func step(_ row: Ranking.Row, _ place: Int) -> some View {
        let first = place == 0
        let ink = first ? Color(hex: room.ink) : Look.paper
        return Button { router.open(row.path) } label: {
            VStack(spacing: 8) {
                Text("\(row.rank)").font(Look.display(26))
                if let card = row.card { Avatar(card: card, size: 56) } else if let crew = row.guild { CrewMark(emblem: crew.emblem, size: 56) }
                Text(row.name).font(Look.text(.subheadline, .heavy)).lineLimit(1)
                if row.key == you { Tag(text: "You") }
                Text(row.score.said(in: unit)).font(Look.display(17)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
            }
            .foregroundStyle(ink)
            .padding(.horizontal, 8)
            .padding(.top, 14)
            .padding(.bottom, first ? 52 : place == 1 ? 32 : 16)
            .frame(maxWidth: .infinity)
            .background(first ? Color(hex: room.color) : Look.deck, in: UnevenRoundedRectangle(topLeadingRadius: 18, bottomLeadingRadius: 6, bottomTrailingRadius: 6, topTrailingRadius: 18))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        // Read first to third, whatever stands where.
        .accessibilitySortPriority(Double(3 - place))
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("Rank \(row.rank), \(row.name), \(row.score.said(in: unit)) \(unit)")
    }
}
