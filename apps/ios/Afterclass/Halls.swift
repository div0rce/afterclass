// Where you live (docs/ROOM.md §2b): every hall of the campus as a small picture of its own corner, by part
// of campus. Picking one is a request. The server checks it is on the campus's list, and the room is drawn
// again as that hall by whoever put this up.
import SwiftUI

struct HallPicker: View {
    /// The hall the player has now: an id, `Hall.none`, or nil when they have not been asked.
    let own: String?
    /// Who it is drawn for besides the player, as the server says: "friends", or nobody.
    let seenBy: String?
    let season: Sky.Season
    let busy: Bool
    let pick: (String) -> Void

    @State private var halls: [Hall]?
    @State private var refusal: Refusal?
    /// The part of campus on show, once one is tapped.
    @State private var zone = ""

    private struct Answer: Decodable { let halls: [Hall] }

    private var zones: [Art.Named] {
        var known = Set<String>()
        return (halls ?? []).filter { known.insert($0.zone).inserted }.map { Art.Named(key: $0.zone, label: $0.zone) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(seenBy == "friends" ? "Only your friends see it." : "Only you see it.")
                .font(Look.text(.subheadline))
                .foregroundStyle(Look.dim)
            if let halls {
                Choices(options: zones, room: Art.room("room"), value: $zone)
                grid {
                    ForEach(halls.filter { $0.zone == zone && $0.id != Hall.other } + halls.filter { $0.id == Hall.other }) { card($0.id, $0.name, $0.look) }
                    card(Hall.none, "Rather not say", SkyArt.kept.plain)
                }
            } else if let refusal {
                Notice(text: refusal.message, tone: .bad)
                Button("Try again") { Task { await load() } }.buttonStyle(Pill())
            } else {
                grid {
                    ForEach(0 ..< 4, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: 12).fill(Look.deck2).aspectRatio(168.0 / 148.0, contentMode: .fit).opacity(0.5)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Loading halls")
            }
        }
        .task { if halls == nil { await load() } }
    }

    private func grid(@ViewBuilder _ cards: () -> some View) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 12, alignment: .top)], spacing: 12, content: cards)
    }

    private func card(_ id: String, _ name: String, _ look: HallLook) -> some View {
        Button { pick(id) } label: {
            VStack(alignment: .leading, spacing: 8) {
                HallThumb(look: look, season: season)
                Text(name)
                    .font(Look.text(.subheadline, .heavy))
                    .foregroundStyle(Look.paper)
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 10)
            }
            .padding(.bottom, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Look.deck2)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay {
                if own == id { RoundedRectangle(cornerRadius: 12).strokeBorder(Color(hex: Art.room("room").color), lineWidth: 3) }
            }
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .accessibilityLabel(name)
        .accessibilityAddTraits(own == id ? .isSelected : [])
    }

    private func load() async {
        refusal = nil
        do {
            let answer: Answer = try await API.shared.get("/api/v1/room/halls")
            zone = answer.halls.first { $0.id == own }?.zone ?? answer.halls.first?.zone ?? ""
            halls = answer.halls
        } catch let problem as Refusal {
            refusal = problem
        } catch {}
    }
}

/// A hall from the corner a room would be in, its top storeys and the sky: enough to know it by.
private struct HallThumb: View {
    let look: HallLook
    let season: Sky.Season
    @State private var picture: CGImage?

    private struct Drawn: Equatable {
        let look: HallLook
        let season: Sky.Season
    }

    var body: some View {
        Color(hex: 0x74C4F2)
            .aspectRatio(336.0 / 224.0, contentMode: .fit)
            .overlay {
                if let picture { Image(decorative: picture, scale: 1).interpolation(.none).resizable() }
            }
            .task(id: Drawn(look: look, season: season)) {
                let scene = World.Scene.thumb(look, season)
                let made = await Task.detached(priority: .utility) { World(scene).draw(.thumb).picture }.value
                if !Task.isCancelled { picture = made }
            }
    }
}
