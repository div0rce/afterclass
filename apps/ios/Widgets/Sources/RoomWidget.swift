// The player's own room, by day or by night. The app draws it when it is put away (`Glances.swift`), because a room is
// far more than a widget may hold in memory; here it is only hung up.
import SwiftUI
import WidgetKit

struct RoomEntry: TimelineEntry {
    let date: Date
    let hour: Glance.Hour
    let picture: UIImage?
}

struct RoomProvider: TimelineProvider {
    func placeholder(in context: Context) -> RoomEntry { RoomEntry(date: .now, hour: .night, picture: nil) }

    func getSnapshot(in context: Context, completion: @escaping (RoomEntry) -> Void) {
        completion(Self.entries(context.family, now: .now)[0])
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<RoomEntry>) -> Void) {
        completion(Timeline(entries: Self.entries(context.family, now: .now), policy: .atEnd))
    }

    private static func entries(_ family: WidgetFamily, now: Date) -> [RoomEntry] {
        let shape: Glance.Shape = family == .systemMedium ? .wide : .square
        let season = Shelf.read("room-season").map { String(decoding: $0, as: UTF8.self) } ?? ""
        // Two pictures, however many moments hang them.
        let pictures = Dictionary(uniqueKeysWithValues: Glance.Hour.allCases.map { ($0, Shelf.read(Glance.roomFile(shape, $0)).flatMap(UIImage.init(data:))) })
        return Glance.hours(season, now: now).prefix(3).map { RoomEntry(date: $0.at, hour: $0.face, picture: pictures[$0.face] ?? nil) }
    }
}

struct RoomWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "room", provider: RoomProvider()) { entry in
            RoomHome(picture: entry.picture).containerBackground(Ground.night, for: .widget).widgetURL(Glance.link("/room"))
        }
        .configurationDisplayName("Room")
        .description("Your room, as you left it.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

struct RoomHome: View {
    let picture: UIImage?

    var body: some View {
        if let picture {
            Color.clear.overlay {
                Image(uiImage: picture).interpolation(.high).resizable().owned().scaledToFill()
            }
            .clipped()
            .accessibilityElement()
            .accessibilityLabel("Your room")
        } else {
            VStack(alignment: .leading) {
                Text("Room").font(.big(28)).foregroundStyle(Look.paper)
                Spacer(minLength: 0)
                Text("Open the app once").font(.system(size: 15, weight: .heavy)).foregroundStyle(Ground.ticket)
            }
            .padding(16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}
