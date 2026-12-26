// Invite three friends, in Swift: three seats, a link and the lifetime track. Sharing happens in the player's
// own apps: the app never asks for a contact and never sends anything itself.
import SwiftUI
import UIKit

private struct Invites: Decodable {
    struct Links: Decodable { let platform: String; let game: String? }
    struct Lifetime: Decodable { let qualified: Int; let waiting: Int; let perFriend: Int; let welcome: Int }
    struct Milestone: Decodable {
        struct Item: Decodable { let name: String; let kind: String; let art: ItemArt }
        let count: Int
        let tickets: Int
        let item: Item?
        let reached: Bool
    }
    struct Game: Decodable {
        struct Reward: Decodable { let tickets: Int; let label: String }
        let name: String
        let open: Bool
        let have: Int
        let goal: Int
        let unlocked: Bool
        let reward: Reward
    }
    struct Friend: Decodable {
        let card: Card
        let lifetime: String?
        let season: String?
        var played: Bool { lifetime == "played" || season == "played" }
    }
    let links: Links
    let lifetime: Lifetime
    let milestones: [Milestone]
    let game: Game?
    let friends: [Friend]
}

struct Invite: View {
    private let room = Art.room("invite")

    var body: some View {
        ForPlayer(room: "invite", ask: "/api/v1/invites", path: "/invite") { (_: Invites) in
            Text("Invite three friends. Unlock a reward.").font(Look.text(.headline, .heavy))
        } content: { invites in
            if let game = invites.game { seats(game, invites.friends) }
            Part(title: "Your link") { YourLink(links: invites.links, game: invites.game?.name, room: room) }
            Part(title: "Lifetime track") { track(invites) }
            Part(title: "Friends you brought in") { brought(invites) }
        }
    }

    // MARK: Three seats

    private func seats(_ game: Invites.Game, _ friends: [Invites.Friend]) -> some View {
        let played = friends.filter { $0.season == "played" }
        let waiting = friends.filter { $0.season == "waiting" }
        let have = min(game.have, game.goal)
        return VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text(game.name).font(Look.display(24)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 12)
                Text("\(have) of \(game.goal)")
                    .font(Look.text(.subheadline, .heavy))
                    .foregroundStyle(Color(hex: room.ink))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color(hex: room.color), in: Capsule())
                    .accessibilityLabel("\(have) of \(game.goal) friends")
            }
            HStack(alignment: .top, spacing: 8) {
                ForEach(0 ..< game.goal, id: \.self) { at in
                    let filled = at < game.have
                    let from = filled ? played : waiting
                    let index = filled ? at : at - game.have
                    seat(index < from.count ? from[index].card : nil, filled: filled)
                }
            }
            HStack(spacing: 8) {
                Pixels(game.unlocked ? "check" : "lock", size: 18).foregroundStyle(game.unlocked ? Color(hex: room.ink) : Color(hex: room.color))
                Tickets(amount: game.reward.tickets, sign: true, icon: game.unlocked ? Color(hex: room.ink) : Look.ticket)
                Text("and \(game.reward.label) in \(game.name)")
                Spacer(minLength: 0)
            }
            .font(Look.text(.subheadline, .heavy))
            .foregroundStyle(game.unlocked ? Color(hex: room.ink) : Look.paper)
            .padding(12)
            .background(game.unlocked ? Color(hex: room.color) : Look.deck2, in: RoundedRectangle(cornerRadius: 12))
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(game.unlocked ? "Unlocked" : "Unlocks"): \(game.reward.tickets.said) tickets and \(game.reward.label) in \(game.name)")
            Text(game.open ? "A friend counts when they follow your link and then play. The seats empty again every season." : "\(game.name) is between seasons. Your link starts counting when the next one opens.")
                .font(Look.text(.footnote, .semibold))
                .foregroundStyle(Look.dim)
        }
        .modifier(Deck())
    }

    private func seat(_ card: Card?, filled: Bool) -> some View {
        let color = Color(hex: room.color)
        let ink = filled ? Color(hex: room.ink) : Look.paper
        return VStack(spacing: 8) {
            if let card {
                Avatar(card: card, size: 56).opacity(filled ? 1 : 0.55)
            } else {
                Pixels(filled ? "check" : "plus", size: 24)
                    .foregroundStyle(filled ? color : Look.dim)
                    .frame(width: 56, height: 56)
                    .background(filled ? Color(hex: room.ink) : Look.deck2, in: RoundedRectangle(cornerRadius: 12))
            }
            Text(card.map { "@\($0.handle)" } ?? (filled ? "A friend" : "Open seat")).font(Look.text(.footnote, .heavy)).lineLimit(1)
            if filled || card != nil { Text(filled ? "Playing" : "Yet to play").font(Look.text(.caption, .bold)).opacity(0.75) }
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 6)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, minHeight: 124)
        .background(filled ? color : .clear, in: RoundedRectangle(cornerRadius: 16))
        .overlay {
            RoundedRectangle(cornerRadius: 16)
                .strokeBorder(filled || card != nil ? color : Look.line, style: StrokeStyle(lineWidth: 2, dash: filled ? [] : [6, 5]))
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: The track

    private func track(_ invites: Invites) -> some View {
        let all = invites.lifetime
        return VStack(alignment: .leading, spacing: 16) {
            Text("\(all.qualified.said) \(all.qualified == 1 ? "friend" : "friends") joined Afterclass through you\(all.waiting > 0 ? " · \(all.waiting.said) yet to play" : "")")
                .font(Look.text(.body, .heavy))
                .foregroundStyle(Look.paper)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(invites.milestones, id: \.count) { stop($0, last: $0.count == invites.milestones.last?.count) }
            }
            Text("Every new player who joins through your link and plays: +\(all.perFriend.said) tickets for you, +\(all.welcome.said) for them.")
                .font(Look.text(.footnote, .semibold))
                .foregroundStyle(Look.dim)
        }
        .modifier(Deck())
    }

    private func stop(_ one: Invites.Milestone, last: Bool) -> some View {
        let color = Color(hex: room.color)
        return HStack(alignment: .top, spacing: 14) {
            ZStack {
                if one.reached { Pixels("check", size: 18) } else { Text("\(one.count)").font(Look.display(15)) }
            }
            .foregroundStyle(one.reached ? Color(hex: room.ink) : Look.dim)
            .frame(width: 40, height: 40)
            .background(one.reached ? color : Look.deck2, in: Circle())
            VStack(alignment: .leading, spacing: 4) {
                Text("\(one.count) \(one.count == 1 ? "friend" : "friends")").font(Look.text(.subheadline, .heavy)).foregroundStyle(Look.dim)
                HStack(spacing: 12) {
                    Tickets(amount: one.tickets, sign: true)
                    if let item = one.item {
                        // A title is its own words: drawn this small it would only say them twice.
                        if case .title = item.art {} else { ItemView(art: item.art).frame(width: 22, height: 22).background(Look.deck2).clipShape(RoundedRectangle(cornerRadius: 5)) }
                        Text(item.name).lineLimit(1)
                    }
                }
                .font(Look.text(.subheadline, .heavy))
                .foregroundStyle(Look.paper)
            }
            .padding(.bottom, last ? 0 : 18)
            Spacer(minLength: 0)
        }
        .background(alignment: .topLeading) {
            if !last { (one.reached ? color : Look.deck2).frame(width: 4).padding(.top, 40).padding(.leading, 18) }
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(one.reached ? "Reached" : "")
    }

    @ViewBuilder
    private func brought(_ invites: Invites) -> some View {
        if invites.friends.isEmpty {
            Text("Nobody yet").font(Look.text()).foregroundStyle(Look.dim)
        } else {
            Rows {
                ForEach(invites.friends, id: \.card.handle) { one in
                    PlayerRow(card: one.card, sub: one.lifetime != nil ? "New to Afterclass" : "Joined you in \(invites.game?.name ?? "the game")") {
                        Tag(text: one.played ? "Playing" : "Yet to play")
                    }
                }
            }
        }
    }
}

/// The link, and the three ways to hand it over.
private struct YourLink: View {
    let links: Invites.Links
    let game: String?
    let room: Art.Room
    @State private var which = "game"
    @State private var copied = false
    @Environment(\.openURL) private var openURL

    private var toGame: String? { which == "game" ? links.game : nil }
    private var link: String { toGame ?? links.platform }
    private var message: String { toGame != nil ? "Play \(game ?? "the game") with me on Afterclass:" : "Come play on Afterclass with me:" }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if links.game != nil {
                Choices(options: [Art.Named(key: "game", label: "\(game ?? "Game") link"), Art.Named(key: "platform", label: "Afterclass link")], room: room, value: $which)
            }
            Text(link.replacingOccurrences(of: "https://", with: ""))
                .font(Look.text(.subheadline))
                .foregroundStyle(Look.dim)
                .lineLimit(1)
                .accessibilityLabel("Your invite link")
            Button("Share") { share() }.buttonStyle(Pill(face: Color(hex: room.color), ink: Color(hex: room.ink), wide: true))
            HStack(spacing: 10) {
                Button("Text a friend") { text() }.buttonStyle(Pill.quiet(wide: true))
                Button(copied ? "Copied" : "Copy") { copy() }.buttonStyle(Pill.quiet(wide: true))
            }
            Text("We never see your contacts.").font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
        }
        .modifier(Deck())
        .sensoryFeedback(.success, trigger: copied) { _, now in now }
        .onChange(of: which) { copied = false }
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { copied = false }
        }
    }

    private func share() {
        guard let url = URL(string: link) else { return }
        Sharing.sheet([message, url]) { await Sharing.count("invite") }
    }

    /// Messages, with the words ready. The player picks who, and sends it.
    private func text() {
        guard let url = URL(string: "sms:?&body=\("\(message) \(link)".escaped)") else { return }
        openURL(url)
        Task { await Sharing.count("invite") }
    }

    private func copy() {
        UIPasteboard.general.string = link
        copied = true
        Task { await Sharing.count("invite") }
    }
}
