// Quad: the board as it is, and the pixels in hand. Anyone may look at the board, so it is there before signing in.
import SwiftUI
import WidgetKit

struct QuadEntry: TimelineEntry {
    let date: Date
    /// Nothing until the board has been read once.
    let board: CGImage?
    /// Nothing for somebody who is not playing.
    let battery: Glance.Battery?
}

struct QuadProvider: TimelineProvider {
    private static let current = "/api/v1/canvas/current"

    /// The newest board and battery there are. The lock screen has no room for the board, so it is not asked for there.
    private struct Found {
        var board: CGImage?
        var game: Quad.Game?
        /// When `game` was the truth.
        var at: Date
        var fresh: Bool
    }

    private struct Stamp: Codable { let at: Date }

    func placeholder(in context: Context) -> QuadEntry { QuadEntry(date: .now, board: nil, battery: Glance.Battery(charges: 3, cap: 5)) }

    func getSnapshot(in context: Context, completion: @escaping (QuadEntry) -> Void) {
        let home = Self.home(context.family)
        Task {
            var found = Self.kept(home: home)
            // In the gallery before the first read: the real board is the best picture of itself.
            if home, found.board == nil { found = await Self.find(home: true) }
            let entry = Self.entries(found.board, found.game, at: found.at, now: .now).first
            completion(QuadEntry(date: .now, board: entry?.board, battery: entry?.battery ?? (context.isPreview ? Glance.Battery(charges: 3, cap: 5) : nil)))
        }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<QuadEntry>) -> Void) {
        let home = Self.home(context.family)
        Task {
            let found = await Self.find(home: home)
            let now = Date()
            // The board is the heavy read, and a campus paints slowly enough to look at it once an hour.
            let next = found.fresh ? now + 3600 + .random(in: 0 ... 900) : Ask.again(now)
            completion(Timeline(entries: Self.entries(found.board, found.game, at: found.at, now: now), policy: .after(next)))
        }
    }

    static func entries(_ board: CGImage?, _ game: Quad.Game?, at: Date, now: Date) -> [QuadEntry] {
        guard let game, let me = game.me else { return [QuadEntry(date: now, board: board, battery: nil)] }
        return Glance.ahead(Glance.batteries(me, server: game.now, now: at), from: now).map { QuadEntry(date: $0.at, board: board, battery: $0.face) }
    }

    private static func home(_ family: WidgetFamily) -> Bool { family == .systemSmall || family == .systemLarge }

    private static func kept(home: Bool) -> Found {
        let game: Ask.Kept<Quad.Game> = Ask.kept("quad-game.json")
        let stamp: Ask.Kept<Stamp> = Ask.kept("quad-at.json")
        return Found(board: home ? picture() : nil, game: game.body, at: stamp.body?.at ?? .now, fresh: false)
    }

    private static func picture() -> CGImage? {
        let meta: Ask.Kept<Quad.Meta> = Ask.kept("quad-meta.json"), cells: Ask.Kept<Quad.Snapshot> = Ask.kept("quad-cells.json")
        guard let size = meta.body, let pixels = cells.body else { return nil }
        return CGImage.board(size, pixels)
    }

    private static func find(home: Bool) async -> Found {
        async let asked: Ask.Kept<Quad.Game> = Ask.get(current + "/game", host: Ask.quad, as: "quad-game.json")
        var board: CGImage?
        var drawn = true
        if home {
            async let meta: Ask.Kept<Quad.Meta> = Ask.get(current, host: Ask.quad, as: "quad-meta.json")
            async let cells: Ask.Kept<Quad.Snapshot> = Ask.get(current + "/snapshot", host: Ask.quad, as: "quad-cells.json")
            let (shape, painted) = await (meta, cells)
            if let size = shape.body, let pixels = painted.body { board = CGImage.board(size, pixels) }
            drawn = shape.fresh && painted.fresh
        }
        let game = await asked
        let now = Date()
        if game.fresh {
            if let data = try? JSONEncoder().encode(Stamp(at: now)) { Shelf.keep(data, "quad-at.json") }
            return Found(board: board, game: game.body, at: now, fresh: drawn)
        }
        let stamp: Ask.Kept<Stamp> = Ask.kept("quad-at.json")
        return Found(board: board, game: game.body, at: stamp.body?.at ?? now, fresh: false)
    }
}

struct QuadWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "quad", provider: QuadProvider()) { entry in
            QuadPlace(entry: entry).widgetURL(Glance.link("/canvas"))
        }
        .configurationDisplayName("Quad")
        .description("The campus board, and the pixels you have to place.")
        .supportedFamilies([.systemSmall, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

private struct QuadPlace: View {
    let entry: QuadEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryInline: QuadInline(battery: entry.battery)
        case .accessoryCircular: QuadRound(battery: entry.battery).containerBackground(.clear, for: .widget)
        case .accessoryRectangular: QuadWide(battery: entry.battery).containerBackground(.clear, for: .widget)
        default: QuadHome(board: entry.board, battery: entry.battery).containerBackground(Look.deck, for: .widget)
        }
    }
}

struct QuadHome: View {
    let board: CGImage?
    let battery: Glance.Battery?

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            Look.deck
            if let board {
                Color.clear.overlay {
                    Image(board, scale: 1, label: Text("Quad's board")).interpolation(.none).resizable().owned().scaledToFill()
                }
                .clipped()
            } else {
                Text("Quad").font(.big(30)).foregroundStyle(Look.paper).padding(16).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
            if let battery { Pips(battery: battery).padding(12) }
        }
    }
}

/// The battery: a yellow square for each pixel in hand.
private struct Pips: View {
    let battery: Glance.Battery

    var body: some View {
        HStack(spacing: 4) {
            if battery.cap <= 7 {
                ForEach(0 ..< battery.cap, id: \.self) { place in
                    Rectangle().fill(place < battery.charges ? Ground.ticket : Look.line).frame(width: 12, height: 12)
                }
            } else {
                Rectangle().fill(Ground.ticket).frame(width: 12, height: 12)
                Text("\(battery.charges)").font(.system(size: 15, weight: .heavy)).foregroundStyle(Look.paper)
            }
        }
        .padding(8)
        .background(Look.ink, in: RoundedRectangle(cornerRadius: 10))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(battery.line)
    }
}

struct QuadRound: View {
    let battery: Glance.Battery?

    var body: some View {
        Gauge(value: Double(battery?.charges ?? 0), in: 0 ... Double(battery?.cap ?? 1)) {
            Text("pixels")
        } currentValueLabel: {
            if let battery { Text("\(battery.charges)").font(.system(size: 20, weight: .heavy)) } else { Pixels("bucket", size: 22) }
        }
        .gaugeStyle(.accessoryCircular)
        .accessibilityLabel(battery?.line ?? "Quad")
    }
}

struct QuadWide: View {
    let battery: Glance.Battery?

    var body: some View {
        Wide(icon: "bucket", title: "Quad", line: battery?.line ?? "Open the board")
    }
}

struct QuadInline: View {
    let battery: Glance.Battery?

    var body: some View {
        Label(battery.map { "\($0.line) to place" } ?? "Quad", systemImage: "square.grid.3x3.fill")
    }
}
