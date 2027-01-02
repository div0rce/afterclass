// Who a player is, as one card (docs/PROFILES.md §5), as on the site (apps/web/src/platform/profile-card.tsx): their
// room across the top, their face over its edge, their name with their crew and what they have won, and a figure
// for each game they play. The same card stands on You and at /u/<name>. Nothing on it says who is here right
// now, and there is nowhere on it to write to anybody.
import SwiftUI

/// What a player's page is made of (GET /api/v1/players/<name>).
struct PlayerPage: Decodable {
    struct Crew: Decodable { let slug: String; let name: String; let tag: String? }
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
    var card: Card
    let relation: Relation
    let limited: Bool
    let banner: ItemArt?
    let university: String?
    let joinedAt: String?
    var bio: String?
    let guild: Crew?
    let friends: Int?
    let ambassador: Term?
    let plus: Bool?
    let prestige: Prestige?
    let games: [Game]?
    let achievements: Badges?
    let predictions: Calls?
    let instagram: String?
    var look: ProfileLook?
}

/// The color and the cut an owner picked for their page. Nothing picked is the plain look.
struct ProfileLook: Codable, Equatable {
    var color: String?
    var card: String?
}

/// What is being tried on, on the owner's own page: the words as typed, and the look.
struct ProfileDraft: Equatable {
    var name: String
    var bio: String
    var look: ProfileLook

    init(_ page: PlayerPage) { (name, bio, look) = (page.card.displayName ?? "", page.bio ?? "", page.look ?? ProfileLook()) }

    private static func bare(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// The page as it will stand with this kept. An emptied name goes back to the username, an emptied line away.
    func on(_ page: PlayerPage) -> PlayerPage {
        var page = page
        let (name, bio) = (Self.bare(name), Self.bare(bio))
        page.card.displayName = name.isEmpty ? nil : name
        page.bio = bio.isEmpty ? nil : bio
        page.look = look
        return page
    }

    /// What a save sends: the words always, the look only from someone who may keep one. What is not picked is taken off.
    func body(member: Bool) -> Json {
        var body: [String: Json] = ["displayName": .text(Self.bare(name)), "bio": .text(Self.bare(bio))]
        if member { body["look"] = ["color": Json(look.color), "card": Json(look.card)] }
        return .box(body)
    }
}

/// The page's colors: the look's when one is picked, else the banner's or the character's own.
struct Hue {
    let own: UInt32
    let color: UInt32

    @MainActor
    init(_ page: PlayerPage) {
        if case .pattern(_, let colors)? = page.banner, let first = colors.first { own = first } else { own = Cast.person(page.card.look).tile }
        color = page.look?.color.flatMap { key in Looks.colors.first { $0.key == key }?.color } ?? own
    }

    var face: Color { Color(hex: color) }
    var ink: Color { Self.ink(on: color) }
    /// The deck with some of the color in it, for the card under its picture.
    var deck: Color { Color(hex: Paint.mix(0x141838, color, 0.34)) }

    static func ink(on color: UInt32) -> Color { Paint.light(color) > 150.0 / 255 ? Look.ink : Look.paper }
}

/// A key on the card, full in the page's color or dark.
struct CardKey: ButtonStyle {
    var face = Look.ink
    var ink = Look.paper
    var wide = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Look.text(.body, .heavy))
            .foregroundStyle(ink)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.horizontal, 16)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 48)
            .background(face, in: RoundedRectangle(cornerRadius: 14))
            .offset(y: configuration.isPressed ? 2 : 0)
            .opacity(enabled ? 1 : 0.6)
            .contentShape(Rectangle())
    }
}

struct ProfileCard<Corner: View, Keys: View, Tray: View>: View {
    let page: PlayerPage
    let paint: Hue
    /// The reader's own numbers, to set beside another player's.
    var mine: PlayerPage?
    /// Nobody has made this face yet: its key says so.
    var unmade = false
    /// On the picture's corner: the gear on your own, the menu on anyone else's.
    @ViewBuilder let corner: Corner
    /// What can be done here, in a row under the name.
    @ViewBuilder let keys: Keys
    /// Opens under the keys: the tray of words and colors.
    @ViewBuilder let tray: Tray
    @EnvironmentObject private var router: Router
    @Environment(\.openURL) private var openURL

    private static var seam: CGFloat { 168 }
    private var own: Bool { page.relation == .self }
    private var cut: String? { page.look?.card }
    private var round: CGFloat { cut == "photo" ? 8 : 24 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ProfileTop(page: page, paint: paint).frame(maxWidth: .infinity).frame(height: Self.seam).clipped()
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .bottom, spacing: 12) {
                    face
                    Spacer(minLength: 0)
                    marks
                }
                .padding(.top, -72)
                who
                HStack(spacing: 8) { keys }
                tray
                if page.limited {
                    HStack(spacing: 8) { Pixels("lock", size: 16); Text("The rest is for friends.") }
                        .font(Look.text(.body, .heavy))
                        .foregroundStyle(Look.paper)
                        .modifier(CardBox())
                } else {
                    about
                    numbers
                    games
                }
            }
            .padding(16)
        }
        .background(LinearGradient(colors: [paint.deck, Look.deck], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.7)))
        .overlay(alignment: .topTrailing) { corner.padding(12) }
        .clipShape(Stub(bite: cut == "ticket" ? Self.seam : nil, round: round), style: FillStyle(eoFill: true))
        .overlay { trim.allowsHitTesting(false).accessibilityHidden(true) }
        .frame(maxWidth: 640)
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
    }

    // MARK: Who they are

    @ViewBuilder
    private var face: some View {
        let picture = Avatar(card: page.card, size: 96)
            .background(RoundedRectangle(cornerRadius: 96 * Face.round + 6).fill(paint.deck).padding(-6))
        if own {
            Button { router.open("/character") } label: {
                picture.overlay(alignment: unmade ? .bottom : .bottomTrailing) {
                    Group {
                        if unmade {
                            Text("Make it you").font(Look.text(.footnote, .heavy)).fixedSize().padding(.horizontal, 8).padding(.vertical, 4)
                        } else {
                            Pixels("pencil", size: 16).padding(6)
                        }
                    }
                    .foregroundStyle(paint.ink)
                    .background(paint.face, in: RoundedRectangle(cornerRadius: 14))
                    .padding(3)
                    .background(Look.deck, in: RoundedRectangle(cornerRadius: 17))
                    .offset(x: unmade ? 0 : 8, y: unmade ? 14 : 8)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Style your character")
        } else {
            picture
        }
    }

    private struct Medal: Identifiable { let id: String; let icon: String; let tone: UInt32; let says: String }

    /// What they have won and what they are, as small medals: the newest first.
    private var held: [Medal] {
        var all: [Medal] = []
        if let term = page.ambassador?.term { all.append(Medal(id: "ambassador", icon: "crown", tone: 0x3DDC84, says: "Campus ambassador, \(term)")) }
        if page.plus == true { all.append(Medal(id: "plus", icon: "plus", tone: 0xA98BFF, says: "Afterclass+")) }
        if let rank = page.prestige?.rank { all.append(Medal(id: "rank", icon: "trophy", tone: 0xFFB35C, says: "\(rank), earned by spending tickets")) }
        return all + (page.achievements?.recent ?? []).prefix(5).map { Medal(id: $0.id, icon: Looks.medal($0.id), tone: 0xFFD635, says: $0.name) }
    }

    @ViewBuilder
    private var marks: some View {
        let all = held
        if !all.isEmpty {
            VStack(alignment: .trailing, spacing: 4) {
                ForEach(Array(stride(from: 0, to: all.count, by: 6)), id: \.self) { from in
                    HStack(spacing: 4) {
                        ForEach(all[from ..< min(from + 6, all.count)]) { one in
                            Pixels(one.icon, size: 16)
                                .foregroundStyle(Hue.ink(on: one.tone))
                                .frame(width: 28, height: 28)
                                .background(Color(hex: one.tone), in: RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }
            }
            .padding(6)
            .background(Look.ink, in: RoundedRectangle(cornerRadius: 14))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Badges: \(all.map(\.says).joined(separator: ", "))")
        }
    }

    private var who: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(page.card.displayName ?? "@\(page.card.handle)").font(Look.display(32)).foregroundStyle(Look.paper).lineLimit(2).minimumScaleFactor(0.6).accessibilityAddTraits(.isHeader)
            if page.card.displayName != nil || page.card.title != nil || crewTag != nil {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 12) { names }
                    VStack(alignment: .leading, spacing: 4) { names }
                }
                .font(Look.text(.body, .heavy))
                .lineLimit(1)
            }
        }
    }

    private var crewTag: String? { page.guild.map { $0.tag ?? $0.name } ?? page.card.guildTag }

    @ViewBuilder
    private var names: some View {
        if page.card.displayName != nil { Text("@\(page.card.handle)").foregroundStyle(Look.paper) }
        if let title = page.card.title { Text(title).foregroundStyle(paint.face) }
        if let tag = crewTag {
            let pill = HStack(spacing: 6) { Pixels("banner", size: 12); Text(tag) }
                .font(Look.text(.footnote, .heavy))
                .foregroundStyle(Look.ink)
                .padding(.horizontal, 10)
                .frame(minHeight: 28)
                .background(Color(hex: 0x0FA697), in: RoundedRectangle(cornerRadius: 8))
            if let crew = page.guild {
                Button { router.open("/guilds/\(crew.slug.escaped)") } label: { pill.contentShape(Rectangle().inset(by: -8)) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Crew: \(crew.name)")
            } else {
                pill
            }
        }
    }

    @ViewBuilder
    private var about: some View {
        if page.bio != nil || page.university != nil || page.joinedAt != nil || page.instagram != nil {
            VStack(alignment: .leading, spacing: 12) {
                if let bio = page.bio { Text(bio).font(Look.text(.body, .semibold)).foregroundStyle(Look.paper) }
                VStack(alignment: .leading, spacing: 4) {
                    if let campus = page.university { Text(campus) }
                    if let joined = page.joinedAt { Text("Here since \(Days.month(joined))") }
                    if let name = page.instagram, let url = URL(string: "https://www.instagram.com/\(name.escaped)/") {
                        Button { openURL(url) } label: { Text("Instagram @\(name)").underline().frame(minHeight: 44).contentShape(Rectangle()) }.buttonStyle(.plain)
                    }
                }
                .font(Look.text(.footnote, .heavy))
                .foregroundStyle(Look.dim)
            }
            .modifier(CardBox())
        }
    }

    // MARK: What they have

    private var numbers: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 12, alignment: .topLeading)], alignment: .leading, spacing: 16) {
            if let friends = page.friends { figure(friends == 1 ? "Friend" : "Friends", friends.said, nil, to: own ? "/friends" : nil) }
            if let held = page.achievements {
                figure("Badges", held.unlocked.said, "/\(held.total)", to: own ? "/achievements" : nil)
                figure("Points", held.points.said, nil)
            }
            if let prestige = page.prestige, let spent = prestige.spent {
                figure(prestige.next.map { "To \($0.name)" } ?? "Tickets spent", spent.said, prestige.next.map { "/\($0.spent.said)" }, locked: true)
            }
            if own, let calls = page.predictions { figure("RPS calls", calls.correct.said, "/\(calls.settled)", locked: true) }
        }
        .padding(.horizontal, 4)
    }

    /// One figure and its name. A locked one is sent to its owner only, and says so.
    @ViewBuilder
    private func figure(_ name: String, _ value: String, _ of: String?, to path: String? = nil, locked: Bool = false) -> some View {
        let tile = VStack(alignment: .leading, spacing: 4) {
            // On one line, so every figure in a row is as tall as the next.
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Text(value).font(Look.display(28)).foregroundStyle(Look.paper)
                if let of { Text(of).font(Look.display(16)).foregroundStyle(Look.dim) }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            HStack(spacing: 4) {
                if locked { Pixels("lock", size: 12) }
                Text(name).lineLimit(1).minimumScaleFactor(0.7)
            }
            .font(Look.text(.footnote, .heavy))
            .foregroundStyle(Look.dim)
        }
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .topLeading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name): \(value)\(of.map { " of \($0.dropFirst())" } ?? "")\(locked ? ". Only you see this." : "")")
        if let path { Button { router.open(path) } label: { tile }.buttonStyle(.plain) } else { tile }
    }

    private var games: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let played = page.games, !played.isEmpty {
                ForEach(played, id: \.gameId) { game in PlayedRow(game: game, mine: own ? nil : mine?.games?.first { $0.gameId == game.gameId }) }
            } else if own {
                Button { router.open("/arcade") } label: { Text("Play something and it lands here").underline().frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle()) }
                    .buttonStyle(.plain)
            } else {
                Text("No games yet.")
            }
        }
        .font(Look.text(.footnote, .heavy))
        .foregroundStyle(Look.dim)
        .modifier(CardBox())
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
    fileprivate struct Stub: Shape {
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

/// A darker box on the card.
struct CardBox: ViewModifier {
    func body(content: Content) -> some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Look.ink.opacity(0.62), in: RoundedRectangle(cornerRadius: 16))
    }
}

/// Across the top: a banner they wear; or their room, for whoever may come in; or their color with their face writ large.
private struct ProfileTop: View {
    let page: PlayerPage
    let paint: Hue
    @State private var shot: RoomShot?

    var body: some View {
        Group {
            if let art = page.banner {
                Color.clear.overlay { ItemView(art: art, cover: true) }
            } else if let shot {
                RoomWindow(shot: shot, look: page.card.look)
            } else {
                paint.face.overlay(alignment: .trailing) { Face(look: page.card.look, size: 240).opacity(0.16).rotationEffect(.degrees(9)).offset(x: -16) }
            }
        }
        .accessibilityHidden(true)
        // Looking at the picture is not a visit, and a shut door answers with none.
        .task(id: page.card.handle) {
            guard page.banner == nil, !page.limited else { return }
            shot = try? await API.shared.get("/api/v1/rooms/\(page.card.handle.escaped)/picture")
        }
    }
}

/// A room and the hall it is in, as a picture (GET /api/v1/rooms/<name>/picture).
struct RoomShot: Decodable, Equatable {
    let room: Room.Still
    let sky: Sky
    let hall: Hall?
}

/// The room in its hall under its own sky, close enough to fill the box. Nothing in it can be tapped.
private struct RoomWindow: View {
    private static let close: CGFloat = 1.5

    let shot: RoomShot
    let look: String?
    @State private var painted: (image: CGImage, frame: CGRect)?

    /// Where the room's back corner is in the box, and how many points an art cell takes.
    private func stand(in box: CGSize) -> (corner: CGPoint, scale: CGFloat) {
        let world = Room.World(shot.room.layout)
        let (w, h) = (CGFloat(world.w), CGFloat(world.h))
        let k: CGFloat = min(box.width / w, box.height / h) * Self.close
        let x: CGFloat = (box.width - w * k) / 2 + CGFloat(world.ox) * k
        let y: CGFloat = (box.height - h * k) / 2 + CGFloat(world.oy) * k
        return (CGPoint(x: x, y: y), k)
    }

    var body: some View {
        GeometryReader { box in
            let at = stand(in: box.size)
            ZStack(alignment: .topLeading) {
                outside(at.corner, at.scale)
                if let painted { inside(painted.image, painted.frame, at.corner, at.scale) }
            }
            .frame(width: box.size.width, height: box.size.height, alignment: .topLeading)
            .clipped()
        }
        .allowsHitTesting(false)
        .task(id: shot) {
            var scene = shot.room.scene(person: RoomCast.whole(look), sky: shot.sky)
            scene.still = false
            let sheet = await Task.detached(priority: .userInitiated) { [scene] in Room.paint(scene).sheet }.value
            guard !Task.isCancelled, let image = CGImage.dots(sheet.dots, w: sheet.w, h: sheet.h) else { return }
            let scale = Double(sheet.scale)
            painted = (image, CGRect(x: sheet.from.x, y: sheet.from.y, width: Double(sheet.w) / scale, height: Double(sheet.h) / scale))
        }
    }

    private func outside(_ corner: CGPoint, _ scale: CGFloat) -> some View {
        let look = shot.hall?.look ?? SkyArt.kept.plain
        let depth = Room.World(shot.room.layout).depth * Room.tile
        return Backdrop(look: look, depth: Int(depth), under: Room.below(0, [], storeys: look.floors).count, sky: shot.sky, corner: corner, scale: scale)
    }

    private func inside(_ image: CGImage, _ frame: CGRect, _ corner: CGPoint, _ scale: CGFloat) -> some View {
        Image(uiImage: UIImage(cgImage: image))
            .interpolation(.none)
            .resizable()
            .frame(width: frame.width * scale, height: frame.height * scale)
            .offset(x: corner.x + frame.minX * scale, y: corner.y + frame.minY * scale)
    }
}

/// One game: its cover, when it was last played, and the figure that says most. A press opens the rest of them.
private struct PlayedRow: View {
    let game: PlayerPage.Game
    let mine: PlayerPage.Game?
    @State private var open = false

    private func yours(_ label: String) -> String? { mine?.stats.first { $0.label == label }?.value }

    var body: some View {
        if game.stats.count > 1 {
            VStack(alignment: .leading, spacing: 12) {
                Button { open.toggle() } label: { row.contentShape(Rectangle()) }
                    .buttonStyle(.plain)
                    .accessibilityHint(open ? "Hides the other figures" : "Shows the other figures")
                if open { rest }
            }
        } else {
            row
        }
    }

    private var row: some View {
        let first = game.stats.first, now = Date()
        return HStack(spacing: 12) {
            cover.frame(width: 42, height: 56).clipShape(RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 4) {
                Text(game.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                Text(game.lastPlayed.map { "Last played \(Days.label($0, now: now))" } ?? "Since \(Days.label(game.firstPlayed, now: now))")
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 4) {
                Text(first?.value ?? game.daysPlayed.said).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                Text(first?.label ?? (game.daysPlayed == 1 ? "day" : "days"))
                if let first, let you = yours(first.label) { Text("You: \(you)") }
            }
            .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var cover: some View {
        let name = "cover.\(game.gameId)"
        if Drawing.has(name) {
            Drawing.color(name).overlay { Drawing(name) }
        } else {
            let color = Looks.games[game.gameId] ?? 0xF7F4EA
            Color(hex: color).overlay { Pixels(game.gameId == "daily" ? "clock" : "pad", size: 24).foregroundStyle(Hue.ink(on: color)) }
        }
    }

    private var rest: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 120), spacing: 12, alignment: .topLeading)], alignment: .leading, spacing: 12) {
            ForEach(game.stats.dropFirst(), id: \.label) { stat in
                VStack(alignment: .leading, spacing: 4) {
                    Text(stat.label)
                    HStack(spacing: 6) {
                        if let color = stat.color { RoundedRectangle(cornerRadius: 4).fill(Color(hex: Paint.hex(color))).frame(width: 12, height: 12) }
                        Text(stat.value).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                        if let you = yours(stat.label) { Text("You: \(you)") }
                    }
                }
                .accessibilityElement(children: .combine)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("Days played")
                Text(game.daysPlayed.said).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
            }
            .accessibilityElement(children: .combine)
        }
        .padding(.leading, 54)
    }
}

/// Editing your profile in place: your name, the line about you, and its look. Every word and every pick is seen
/// on the card before it is kept. The words are anyone's; keeping a look is Afterclass+'s, and the server decides.
struct EditTray: View {
    private static let most = 160

    @Binding var draft: ProfileDraft
    let own: UInt32
    let plus: Bool
    @ObservedObject var doing: Doing
    let kept: () async -> Void
    let close: () -> Void
    @EnvironmentObject private var router: Router

    private var look: ProfileLook { draft.look }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            field("Name", $draft.name, limit: 40)
            field("About you", $draft.bio, limit: Self.most, tall: true)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    swatch(nil, own, "Your own color")
                    ForEach(Looks.colors, id: \.key) { swatch($0.key, $0.color, $0.name) }
                }
                .padding(4)
            }
            HStack(spacing: 8) {
                cut(nil, "Plain")
                ForEach(Looks.cards, id: \.key) { cut($0.key, $0.name) }
            }
            if !plus, look.color != nil || look.card != nil {
                Button { router.open("/plus") } label: { HStack(spacing: 8) { Pixels("plus", size: 16); Text("Keep this look with Afterclass+") } }
                    .buttonStyle(CardKey(face: Color(hex: 0xA98BFF), ink: Look.ink, wide: true))
            }
            HStack(spacing: 8) {
                Button(doing.busy == "profile" ? "Saving…" : "Save") { save() }.buttonStyle(CardKey(face: Look.ticket, ink: Look.ink, wide: true))
                Button("Cancel", action: close).buttonStyle(CardKey(face: Look.deck2))
            }
        }
        .padding(16)
        .background(Look.ink, in: RoundedRectangle(cornerRadius: 16))
        // What is kept is what is on screen: nothing moves while a save is on its way.
        .disabled(doing.busy != nil)
        .sensoryFeedback(.selection, trigger: look)
    }

    private func field(_ title: String, _ text: Binding<String>, limit: Int, tall: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title)
                Spacer(minLength: 0)
                if tall { Text("\(limit - text.wrappedValue.count)").monospacedDigit() }
            }
            .font(Look.text(.footnote, .heavy))
            .foregroundStyle(Look.dim)
            .accessibilityHidden(true)
            TextField("", text: text, axis: tall ? .vertical : .horizontal)
                .lineLimit(tall ? 3 ... 5 : 1 ... 1)
                .font(Look.text(.body, .heavy))
                .foregroundStyle(Look.paper)
                .tint(Look.ticket)
                .padding(12)
                .frame(minHeight: 48)
                .background(Look.night, in: RoundedRectangle(cornerRadius: 12))
                .onChange(of: text.wrappedValue) { _, now in if now.count > limit { text.wrappedValue = String(now.prefix(limit)) } }
                .accessibilityLabel(title)
        }
    }

    private func swatch(_ key: String?, _ color: UInt32, _ name: String) -> some View {
        let on = look.color == key
        return Button { draft.look.color = key } label: {
            Circle()
                .fill(Color(hex: color))
                .overlay { if key == nil { Pixels("person", size: 18).foregroundStyle(Hue.ink(on: color)) } }
                .frame(width: 44, height: 44)
                .overlay(Circle().strokeBorder(on ? Look.paper : Look.deck2, lineWidth: 4))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func cut(_ key: String?, _ name: String) -> some View {
        let on = look.card == key
        return Button { draft.look.card = key } label: {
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
        Task { if await doing.act("profile", "PATCH", "/api/v1/account", body: draft.body(member: plus)) { await kept() } }
    }
}
