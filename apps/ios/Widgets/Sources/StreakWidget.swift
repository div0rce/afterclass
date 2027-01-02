// The streak: how many days, and whether today's is still to be played. Opens today's game.
import SwiftUI
import WidgetKit

struct StreakEntry: TimelineEntry {
    enum Face: Equatable {
        case flame(Glance.Flame)
        /// Nobody is signed in, or nothing is known yet.
        case nobody
    }

    let date: Date
    let face: Face

    static let sample = StreakEntry(date: .now, face: .flame(Glance.Flame(days: 12, done: false)))
}

struct StreakProvider: TimelineProvider {
    private static let file = "streak.json"

    func placeholder(in context: Context) -> StreakEntry { .sample }

    func getSnapshot(in context: Context, completion: @escaping (StreakEntry) -> Void) {
        let kept: Ask.Kept<Streak> = Ask.kept(Self.file)
        completion(kept.body.flatMap { Glance.flames($0, now: .now).first }.map { StreakEntry(date: $0.at, face: .flame($0.face)) } ?? .sample)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StreakEntry>) -> Void) {
        Task {
            let found: Ask.Kept<Streak> = await Ask.get("/api/v1/streak", as: Self.file)
            completion(Self.timeline(found, now: .now, chance: .random(in: 0 ... 1)))
        }
    }

    static func timeline(_ found: Ask.Kept<Streak>, now: Date, chance: Double) -> Timeline<StreakEntry> {
        guard let streak = found.body else {
            // Signing in brings the app to say so. Out of reach, it is asked again.
            return Timeline(entries: [StreakEntry(date: now, face: .nobody)], policy: found.fresh ? .never : .after(Ask.again(now)))
        }
        let entries = Glance.flames(streak, now: now).map { StreakEntry(date: $0.at, face: .flame($0.face)) }
        return Timeline(entries: entries, policy: .after(found.fresh ? Glance.nextFlame(streak, now: now, chance: chance) : Ask.again(now)))
    }
}

struct StreakWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "streak", provider: StreakProvider()) { entry in
            StreakPlace(entry: entry).widgetURL(Glance.link("/daily"))
        }
        .configurationDisplayName("Streak")
        .description("Your days in a row, and whether today's game is played.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

private struct StreakPlace: View {
    let entry: StreakEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryInline: StreakInline(face: entry.face)
        case .accessoryCircular: ZStack { AccessoryWidgetBackground(); StreakRound(face: entry.face) }.containerBackground(.clear, for: .widget)
        case .accessoryRectangular: StreakWide(face: entry.face).containerBackground(.clear, for: .widget)
        default: StreakHome(face: entry.face).containerBackground(Ground.night, for: .widget)
        }
    }
}

struct StreakHome: View {
    let face: StreakEntry.Face

    private var flame: Glance.Flame? { if case .flame(let flame) = face { flame } else { nil } }

    var body: some View {
        GeometryReader { box in
            ZStack(alignment: .topLeading) {
                fire(box.size)
                VStack(alignment: .leading, spacing: 0) {
                    if let flame, flame.days > 0 {
                        Text("\(flame.days)").font(.big(box.size.width * 0.3)).foregroundStyle(Look.paper).lineLimit(1).minimumScaleFactor(0.5)
                    }
                    Spacer(minLength: 0)
                    foot(box.size)
                }
                .padding(box.size.width * 0.1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(said)
    }

    private func fire(_ box: CGSize) -> some View {
        let cell = (box.width / 50 * 3).rounded() / 3
        return Group {
            if let image = CGImage.fire(flame?.days ?? 0) {
                Image(image, scale: 1, label: Text(verbatim: "")).interpolation(.none).resizable().owned()
            }
        }
        .frame(width: cell * CGFloat(Fire.width), height: cell * CGFloat(Fire.height))
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
        .offset(y: -cell)
    }

    @ViewBuilder
    private func foot(_ box: CGSize) -> some View {
        if flame?.done == true {
            Pixels("check", size: 18)
                .foregroundStyle(Look.ink)
                .frame(width: 34, height: 34)
                .background(Ground.good, in: Circle())
        } else {
            Text(flame?.line() ?? "Sign in")
                .font(.system(size: 15, weight: .heavy))
                .foregroundStyle(Ground.ticket)
                .widgetAccentable()
                .lineLimit(2)
                .frame(maxWidth: box.width * 0.42, alignment: .leading)
        }
    }

    private var said: String {
        guard let flame else { return "Streak. Sign in" }
        return [flame.days > 0 ? "\(flame.count) in a row" : "No streak yet", flame.line() ?? "Today's is done"].joined(separator: ". ")
    }
}

struct StreakRound: View {
    let face: StreakEntry.Face

    var body: some View {
        switch face {
        case .flame(let flame): Round(icon: flame.done ? "check" : "flame", word: "\(flame.days)").accessibilityLabel(flame.count)
        case .nobody: Pixels("flame", size: 32).accessibilityLabel("Streak")
        }
    }
}

struct StreakWide: View {
    let face: StreakEntry.Face

    var body: some View {
        switch face {
        case .flame(let flame): Wide(icon: flame.done ? "check" : "flame", title: flame.days > 0 ? flame.count : "Streak", line: flame.line() ?? "Done today")
        case .nobody: Wide(icon: "flame", title: "Streak", line: "Sign in")
        }
    }
}

/// The line over the clock: iOS gives it one picture and one line, in its own letters.
struct StreakInline: View {
    let face: StreakEntry.Face

    var body: some View {
        switch face {
        case .flame(let flame) where flame.days > 0: Label("\(flame.days) day streak", systemImage: flame.done ? "checkmark" : "flame.fill")
        case .flame(let flame): Label(flame.done ? "Done today" : "Today's is open", systemImage: "flame.fill")
        case .nobody: Label("Afterclass", systemImage: "flame.fill")
        }
    }
}
