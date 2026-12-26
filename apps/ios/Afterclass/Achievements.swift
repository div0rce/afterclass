// Achievements, in Swift: everything there is to unlock, how far along the player is and what each one pays.
// The server decides what is unlocked; a secret arrives as a blank until it is theirs.
import SwiftUI

private struct Medals: Decodable {
    struct Group: Decodable, Identifiable { let id: String; let name: String }
    struct Entry: Decodable, Identifiable {
        struct Item: Decodable { let name: String?; let art: ItemArt? }
        struct Progress: Decodable { let have: Int; let need: Int }
        let id: String
        let group: String
        let name: String
        let secret: Bool?
        let description: String?
        let tickets: Int?
        let points: Int?
        let item: Item?
        let unlockedAt: String?
        let progress: Progress?
        let holders: Int?
    }
    let groups: [Group]
    let achievements: [Entry]
    let unlocked: Int
    let total: Int
    let points: Int
    let players: Int
}

struct Achievements: View {
    /// Where a group's achievements are earned. One not listed leads to the arcade.
    private static let places: [String: (label: String, path: String)] = [
        "social": (label: "Friends", path: "/friends"),
        "invites": (label: "Invite", path: "/invite"),
        "shop": (label: "Shop", path: "/shop"),
        "events": (label: "Events", path: "/events"),
    ]

    @EnvironmentObject private var router: Router

    var body: some View {
        ForPlayer(room: "achievements", ask: "/api/v1/achievements", path: "/achievements") { (all: Medals) in
            HStack(spacing: 28) {
                total("Points", all.points.said)
                total("Unlocked", "\(all.unlocked) of \(all.total)")
            }
        } content: { all in
            ForEach(all.groups) { group in
                let entries = all.achievements.filter { $0.group == group.id }
                if !entries.isEmpty {
                    Part(title: group.name) {
                        let place = Self.places[group.id] ?? ("Play", "/arcade")
                        Text("\(entries.filter { $0.unlockedAt != nil }.count) of \(entries.count)").font(Look.text(.subheadline)).foregroundStyle(Look.dim)
                        Button(place.label) { router.open(place.path) }.buttonStyle(Pill(small: true)).accessibilityLabel("\(group.name): \(place.label)")
                    } content: {
                        VStack(spacing: 10) { ForEach(entries) { Medal(entry: $0, players: all.players) } }
                    }
                }
            }
        }
    }

    private func total(_ name: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name.uppercased()).font(Look.text(.caption, .heavy))
            Text(value).font(Look.display(24)).lineLimit(1).minimumScaleFactor(0.6)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name): \(value)")
    }
}

private struct Medal: View {
    /// The medal each group wears. A group this copy of the app has not met gets the star.
    private static let icons = ["quad": "pad", "social": "heart", "invites": "mail", "shop": "ticket", "events": "flag", "platform": "star"]

    let entry: Medals.Entry
    let players: Int
    private let room = Art.room("achievements")

    init(entry: Medals.Entry, players: Int) {
        self.entry = entry
        self.players = players
    }

    private var done: Bool { entry.unlockedAt != nil }
    private var secret: Bool { entry.secret == true }
    private var color: Color { Color(hex: room.color) }

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Pixels(secret ? "lock" : Self.icons[entry.group] ?? "star", size: 30)
                .foregroundStyle(done ? Color(hex: room.ink) : Look.dim)
                .frame(width: 56, height: 56)
                .background(done ? color : Look.deck2, in: RoundedRectangle(cornerRadius: 16))
                .overlay(alignment: .bottomTrailing) { if done { check } }
            VStack(alignment: .leading, spacing: 6) {
                Text(secret ? "Secret" : entry.name).font(Look.text(.headline, .heavy)).foregroundStyle(Look.paper)
                if secret {
                    Text("Keep playing to find out what this is.").font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim)
                } else {
                    if let line = entry.description { Text(line).font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.paper) }
                    pays
                    if let at = entry.unlockedAt {
                        Text(held(at)).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
                    } else if let progress = entry.progress {
                        bar(progress)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(secret ? .clear : Look.deck, in: RoundedRectangle(cornerRadius: 18))
        .overlay {
            RoundedRectangle(cornerRadius: 18)
                .strokeBorder(done ? color : secret ? Look.line : .clear, style: StrokeStyle(lineWidth: 2, dash: secret ? [6, 5] : []))
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(done ? "Unlocked" : "")
    }

    private var check: some View {
        Pixels("check", size: 12)
            .foregroundStyle(Look.ink)
            .frame(width: 24, height: 24)
            .background(Look.good, in: Circle())
            .overlay(Circle().strokeBorder(Look.deck, lineWidth: 3))
            .offset(x: 6, y: 6)
    }

    private var pays: some View {
        HStack(spacing: 12) {
            if let tickets = entry.tickets, tickets > 0 { Tickets(amount: tickets, sign: true) }
            if let points = entry.points, points > 0 { Text("\(points.said) points").fixedSize() }
            if let item = entry.item {
                HStack(spacing: 6) {
                    if let art = item.art { ItemView(art: art).frame(width: 20, height: 20).background(Look.deck2).clipShape(RoundedRectangle(cornerRadius: 5)) }
                    Text(item.name ?? "A collectible").lineLimit(1)
                }
                .foregroundStyle(color)
            }
        }
        .font(Look.text(.subheadline, .heavy))
        .foregroundStyle(Look.paper)
    }

    private func bar(_ progress: Medals.Entry.Progress) -> some View {
        HStack(spacing: 10) {
            GeometryReader { box in
                Capsule().fill(Look.deck2).overlay(alignment: .leading) {
                    Capsule().fill(color).frame(width: box.size.width * min(1, Double(progress.have) / Double(max(1, progress.need))))
                }
            }
            .frame(height: 10)
            Text("\(progress.have.said) / \(progress.need.said)").font(Look.text(.footnote, .heavy)).monospacedDigit().foregroundStyle(Look.dim).fixedSize()
        }
    }

    private func held(_ at: String) -> String {
        guard let holders = entry.holders, holders > 0 else { return "Unlocked \(When.day(at))" }
        let percent = Int((Double(holders) / Double(max(1, players)) * 100).rounded())
        return "Unlocked \(When.day(at)) · held by \(percent < 1 ? "under 1%" : "\(percent)%") of players"
    }
}
