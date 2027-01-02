// Where first run happens, moving (docs/IOS.md §1l): class gets out and the bus pulls in, the back of the bus at sunset
// with three friends on it and a seat kept for the player, and a dorm room of their own at night. The same places as the
// site's (apps/web/src/platform/first-scene.tsx), from the same drawings. The friends step on one slow beat, like a
// sprite sheet; with less motion asked for, the beat stops on a frame that already says it all. Who is where and does
// what is FirstRules.swift, and the light on them Relief.swift.
import SwiftUI
import UIKit

/// The places, read once.
@MainActor
enum Firsts {
    static let rules: FirstRules = {
        guard let book: FirstBook = read("First") else { fatalError("First.json is missing from the app") }
        return FirstRules(book: book)
    }()

    /// The bus is the one that drives to a player's room, and so are the lamps of its sign.
    fileprivate static let ride: Ride.Art? = read("Ride")

    private static func read<Book: Decodable>(_ name: String) -> Book? {
        Bundle.main.url(forResource: name, withExtension: "json").flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Book.self, from: $0) }
    }

    private static var kept: [String: UIImage] = [:]

    fileprivate static func drawing(_ name: String) -> UIImage {
        if let known = kept[name] { return known }
        let read = UIImage(named: name) ?? UIImage()
        kept[name] = read
        return read
    }

    /// The places further on, read while the player is in the first, so none of them comes in late.
    static func ready() async {
        let pieces = rules.book.pieces.map { "first-room-phone-\($0.key)" }
        for name in [Ride.bus(.day, .right), "first-stop-phone", "first-cabin-phone", "first-town", "first-room-phone"] + pieces where kept[name] == nil {
            if let read = await UIImage(named: name)?.byPreparingForDisplay() { kept[name] = read }
        }
    }

    /// Somebody in a light: three drawn pixels to a cell.
    fileprivate static func person(_ look: String?, _ over: [Field: Int], _ pose: Figure.Pose, in light: String) -> UIImage {
        Cast.image(named: "first \(light) \(pose.rawValue) \(look.map { Cast.key($0, over) } ?? "nobody")") {
            let flat = look.map { Cast.person($0, over).picture(.big, pose) } ?? rules.book.nobody.first { $0.name == (pose == .stand ? "stand" : "sit") }?.picture
            guard let flat, let lamp = rules.book.lights.first(where: { $0.key == light }) else { return Picture(w: 0, h: 0, cells: []) }
            return Relief(flat, Relief.Light(lit: Paint.hex(lamp.lit), body: Paint.hex(lamp.body), shade: Paint.hex(lamp.shade), rim: Paint.hex(lamp.rim))).picture
        }
    }
}

/// The one beat for everything that keeps time with the scene.
@MainActor
final class Tempo: ObservableObject {
    @Published fileprivate(set) var beat = FirstRules.still
}

/// Whether what is behind the phone's own clock is light, so that its numbers are dark.
struct Daylight: PreferenceKey {
    static let defaultValue = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

struct FirstScene: View {
    /// Who is in the place that was kept for the player: no one, somebody without a name yet, or them.
    enum Seat: Equatable {
        case open
        case nobody
        case taken(look: String)
    }

    @ObservedObject var tempo: Tempo
    /// The place, or nil for the opening, which goes from one to the next and says what each is.
    let place: FirstBook.Place?
    let seat: Seat
    /// What the player has put in the room.
    var pieces: [String] = []
    /// Go up to the seat: what is being typed decides who is in it.
    var near = false
    /// Half the scene is under the keyboard.
    var typing = false
    /// Each new number gets a laugh out of everybody.
    var cheer = 0
    /// The player is in: the friends have come round, nobody stops laughing, and paper falls.
    var party = false
    /// How much of the glass is over the panel, from its very top, and how much of that the phone's clock has.
    let seen: CGFloat
    let wide: CGFloat
    var clock: CGFloat = 0

    @Environment(\.accessibilityReduceMotion) private var calm
    @Environment(\.scenePhase) private var phase
    /// The beat the last laugh began on.
    @State private var cheered: Int?
    /// The place that is drawn. It follows a moment behind, once it is known which way to go.
    @State private var shown: FirstBook.Place?
    @State private var onward = true

    private var rules: FirstRules { Firsts.rules }
    private var beat: Int { tempo.beat }

    /// Whoever asked for less motion stays on the bus in the opening, and is told all of it at once.
    private var now: (place: FirstBook.Place, into: Int) {
        if let place { return (place, 0) }
        if calm { return (.bus, 0) }
        let at = rules.opening(beat)
        return (rules.book.places[at.place].key, at.into)
    }

    var body: some View {
        let here = shown ?? now.place
        // The glass decides how big this is and the drawing lies over it: in the layout, the drawing is wider than most
        // phones and would push the panel's right edge, and its key, off the glass.
        Color(hex: 0x1B2350)
            .overlay(alignment: .topLeading) {
                ZStack(alignment: .topLeading) {
                    inside(here)
                        .id(here)
                        .transition(slide)
                }
            }
            .clipped()
            .accessibilityHidden(true)
            .allowsHitTesting(false)
            .preference(key: Daylight.self, value: here != .room)
            .onChange(of: cheer) { cheered = beat }
            .onChange(of: now.place, initial: true) { was, next in turn(from: was, to: next) }
            .task { await Firsts.ready() }
            // Counts while it is looked at; otherwise it stands still.
            .task(id: calm || phase == .background) {
                if calm { tempo.beat = FirstRules.still }
                while !calm, phase != .background, !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(FirstRules.beat))
                    if !Task.isCancelled { tempo.beat += 1 }
                }
            }
    }

    // MARK: From one place to the next

    private static let glide = Animation.timingCurve(0.3, 0.9, 0.3, 1, duration: 0.42)

    private func turn(from was: FirstBook.Place, to next: FirstBook.Place) {
        guard let shown, shown != next, !calm else { return shown = next }
        let order = rules.book.places.map(\.key)
        // The opening goes round: after the last place the first one comes, and that is still onward.
        onward = place == nil || order.firstIndex(of: next)! > order.firstIndex(of: shown)!
        // What is leaving has to hear which way before it goes.
        Task { withAnimation(Self.glide) { self.shown = now.place } }
    }

    private var slide: AnyTransition {
        .asymmetric(insertion: .move(edge: onward ? .trailing : .leading), removal: .move(edge: onward ? .leading : .trailing))
    }

    // MARK: A place

    private func inside(_ here: FirstBook.Place) -> some View {
        let u = FirstRules.unit(across: wide)
        let camera = FirstRules.camera(here, wide: wide, seen: seen, whole: place == nil, near: near, typing: typing)
        let size = (w: FirstRules.drawing.w * u, h: FirstRules.drawing.h * u)
        return (here == .stop ? Color(hex: 0x3FA4EE) : .clear).overlay(alignment: .topLeading) {
            world(here, Spot(u: u))
                .frame(width: size.w, height: size.h, alignment: .topLeading)
                // It moves as one thing: without this each drawing in it finds its own way to where it is going.
                .geometryGroup()
                .scaleEffect(camera.zoom)
                .offset(x: camera.x - size.w / 2, y: camera.y - size.h / 2)
                .animation(calm ? nil : Self.glide, value: near)
        }
        .overlay(alignment: .topLeading) {
            if place == nil { Said(places: rules.book.places, here: here, wide: wide, calm: calm).padding(.top, clock + 40).padding(.horizontal, 20) }
        }
        .clipped()
    }

    @ViewBuilder
    private func world(_ here: FirstBook.Place, _ spot: Spot) -> some View {
        let happy = party || cheered.map { beat - $0 < FirstRules.cheer } == true
        switch here {
        case .stop:
            ZStack(alignment: .topLeading) {
                Drawn(name: "first-stop-phone", u: spot.u)
                if let ride = Firsts.ride { PullsIn(ride: ride, sign: rules.book.sign, u: spot.u, calm: calm) }
            }
        case .bus:
            ZStack(alignment: .topLeading) {
                Outside(u: spot.u, calm: calm)
                Drawn(name: "first-cabin-phone", u: spot.u)
                people(at: rules.book.bench, yours: rules.book.seat, light: "bus", happy: happy, spot)
            }
        case .room:
            ZStack(alignment: .topLeading) {
                Drawn(name: "first-room-phone", u: spot.u)
                let inside = place == nil ? rules.pieces(into: now.into) : pieces
                ForEach(rules.book.pieces.filter { inside.contains($0.key) }) { piece in
                    Drawn(name: "first-room-phone-\(piece.key)", u: spot.u).modifier(Drop(from: -60 * spot.u, seconds: 0.26, calm: calm))
                }
                people(at: place == nil || party ? rules.book.cushions : [], yours: rules.book.rug, light: "room", happy: happy, spot)
                if party { Papers(beat: beat, spot: spot) }
            }
        }
    }

    /// Everybody in the picture, and the place kept for the player in it.
    @ViewBuilder
    private func people(at places: [[Int]], yours: [Int], light: String, happy: Bool, _ spot: Spot) -> some View {
        let acts = rules.acts(beat, happy: happy)
        let act = rules.you(beat, happy: happy, party: party)
        let pose = light == "room" ? Figure.Pose.stand : act.pose
        ForEach(places.indices, id: \.self) { i in
            Somebody(look: rules.book.friends[i], over: acts[i].over, pose: acts[i].pose, at: places[i], light: light, spot: spot)
        }
        // Whoever has just sat down, or just changed, lands on the cushion.
        switch seat {
        case .open:
            Arrow(u: spot.u)
                .offset(x: spot.x(yours[0] - 22), y: spot.y(yours[1] - (light == "room" ? 78 : 110) - (beat % 2 == 0 ? 8 : 0)))
        case .nobody:
            Somebody(look: nil, over: [:], pose: pose, at: yours, light: light, spot: spot)
                .modifier(Drop(from: -9 * spot.u, seconds: 0.2, calm: calm))
                .id("nobody")
        case .taken(let look):
            Somebody(look: look, over: act.over, pose: pose, at: yours, light: light, spot: spot)
                .modifier(Drop(from: -9 * spot.u, seconds: 0.2, calm: calm))
                .id(look)
        }
        if !near {
            ForEach(places.indices, id: \.self) { i in
                if acts[i].ha {
                    // Spelled out beside whoever is laughing.
                    Letters(text: "HA", size: 24 * spot.u, edge: 3.5 * spot.u)
                        .rotationEffect(.degrees(i == 2 ? 12 : -12))
                        .position(x: spot.x(places[i][0]), y: spot.y(places[i][1] - 153 - beat % 2 * 5))
                }
            }
        }
    }
}

// MARK: - What is in a place

private extension FirstScene {
    /// Where the middle of the drawing is on it, and how wide one of its pixels is.
    struct Spot {
        let u: CGFloat
        func x(_ x: Int) -> CGFloat { (FirstRules.drawing.w / 2 + CGFloat(x)) * u }
        func y(_ y: Int) -> CGFloat { (FirstRules.drawing.h / 2 + CGFloat(y)) * u }
    }

    /// One of the drawings, whole, with hard edges.
    struct Drawn: View {
        let name: String
        let u: CGFloat

        var body: some View {
            Image(uiImage: Firsts.drawing(name))
                .interpolation(.none)
                .resizable()
                .frame(width: FirstRules.drawing.w * u, height: FirstRules.drawing.h * u)
        }
    }

    /// The bus, on its way home. It grows out of the point the road runs to, so it keeps to its lane.
    struct PullsIn: View {
        let ride: Ride.Art
        let sign: String
        let u: CGFloat
        let calm: Bool
        @State private var here = false

        var body: some View {
            let far = ride.far(.right)
            ZStack(alignment: .topLeading) {
                Drawn(name: Ride.bus(.day, .right), u: u)
                Lamps(runs: ride.lamps(sign, .right)).fill(Color(hex: 0xFFC23D)).frame(width: ride.w, height: ride.h).scaleEffect(u, anchor: .topLeading)
            }
            .frame(width: ride.w * u, height: ride.h * u, alignment: .topLeading)
            .scaleEffect(calm || here ? 1 : 0.22, anchor: UnitPoint(x: far.x / ride.w, y: far.y / ride.h))
            .onAppear { withAnimation(.timingCurve(0.2, 0.7, 0.25, 1, duration: 1.5)) { here = true } }
        }
    }

    /// Sunset in flat bands behind the windows, and the town going by in front of it.
    struct Outside: View {
        let u: CGFloat
        let calm: Bool

        private static let bands: [(UInt32, CGFloat, CGFloat)] = [
            (0x6A63B4, 0, 0.24), (0x8A6CB4, 0.24, 0.33), (0xAB75B0, 0.33, 0.42), (0xCA7EA4, 0.42, 0.51), (0xE48A92, 0.51, 0.6), (0xF59880, 0.6, 0.7), (0xFFAB72, 0.7, 1),
        ]
        /// How long the town takes to come round again.
        private static let lap = 9.0

        var body: some View {
            TimelineView(.animation(paused: calm)) { tick in
                let gone = calm ? 0 : tick.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: Self.lap) / Self.lap
                HStack(spacing: 0) {
                    ForEach(0 ..< 2, id: \.self) { _ in
                        Image(uiImage: Firsts.drawing("first-town")).interpolation(.none).resizable().frame(width: 960 * u, height: 190 * u)
                    }
                }
                .offset(x: -960 * u * gone, y: 5 * u)
            }
            .frame(width: 980 * u, height: 200 * u, alignment: .topLeading)
            .background(LinearGradient(stops: Self.bands.flatMap { [Gradient.Stop(color: Color(hex: $0.0), location: $0.1), Gradient.Stop(color: Color(hex: $0.0), location: $0.2)] }, startPoint: .top, endPoint: .bottom))
            .clipped()
            .offset(x: (FirstRules.drawing.w / 2 - 490) * u, y: (FirstRules.drawing.h / 2 - 150) * u)
        }
    }

    /// A player's own character, lit like the place they are in. `at` is the middle of their seat, or of their feet.
    struct Somebody: View {
        let look: String?
        let over: [Field: Int]
        let pose: Figure.Pose
        let at: [Int]
        let light: String
        let spot: Spot

        var body: some View {
            Image(uiImage: Firsts.person(look, over, pose, in: light))
                .interpolation(.none)
                .resizable()
                .frame(width: 120 * spot.u, height: 162 * spot.u)
                .shadow(color: Look.ink.opacity(0.28), radius: 0, x: 7 * spot.u, y: 3 * spot.u)
                .offset(x: spot.x(at[0] - 60), y: spot.y(at[1] - (pose == .stand ? 53 : Figure.seat) * Relief.fine))
        }
    }

    /// The arrow over a place that is still the player's to take, three drawn pixels to a cell.
    struct Arrow: View {
        let u: CGFloat

        var body: some View {
            Head()
                .stroke(Look.ink, style: StrokeStyle(lineWidth: 7.8 * u, lineJoin: .miter))
                .overlay { Head().fill(Start.Hue.red) }
                .overlay { Head().stroke(Start.Hue.night, lineWidth: 2.7 * u) }
                .frame(width: 39 * u, height: 39 * u)
                .padding([.top, .leading], 3 * u)
        }

        private struct Head: Shape {
            func path(in rect: CGRect) -> Path {
                // The shaft, then a row a step narrower on each side at a time.
                let rows = [(3, 10, 0, 6)] + (0 ..< 7).map { ($0, 13 - $0, 6 + $0, 7 + $0) }
                let right = rows.flatMap { [CGPoint(x: $0.1, y: $0.2), CGPoint(x: $0.1, y: $0.3)] }
                let left = rows.reversed().flatMap { [CGPoint(x: $0.0, y: $0.3), CGPoint(x: $0.0, y: $0.2)] }
                var path = Path()
                path.addLines((right + left).map { CGPoint(x: rect.minX + $0.x * rect.width / 13, y: rect.minY + $0.y * rect.height / 13) })
                path.closeSubpath()
                return path
            }
        }
    }

    /// Comes down to where it belongs, a little too far and back. It starts over with the view it is on.
    struct Drop: ViewModifier {
        let from: CGFloat
        let seconds: Double
        let calm: Bool
        @State private var down = false

        func body(content: Content) -> some View {
            content
                .offset(y: calm || down ? 0 : from)
                .onAppear { withAnimation(.timingCurve(0.3, 1.5, 0.5, 1, duration: seconds)) { down = true } }
        }
    }

    struct Papers: View {
        let beat: Int
        let spot: Spot

        var body: some View {
            ForEach(Array(FirstRules.paper(beat).enumerated()), id: \.offset) { _, one in
                Color(hex: one.color)
                    .frame(width: CGFloat(one.w) * spot.u, height: CGFloat(one.h) * spot.u)
                    .offset(x: spot.x(one.x), y: spot.y(one.y))
            }
        }
    }

    /// What the opening says in a place, in rows; all of it at once for whoever is not shown it move.
    struct Said: View {
        let places: [FirstBook.Stop]
        let here: FirstBook.Place
        let wide: CGFloat
        let calm: Bool

        var body: some View {
            let size = calm ? min(38.4, max(25.6, wide * 0.08)) : min(54.4, max(35.2, wide * 0.122))
            Group {
                if calm {
                    Text(places.map { $0.line.joined(separator: " ") }.joined(separator: " ")).lineSpacing(-size * 0.3).fixedSize(horizontal: false, vertical: true)
                } else {
                    VStack(alignment: .leading, spacing: 0) {
                        // Rows as close as the site sets them: this face leaves half a line between two.
                        ForEach(places.first { $0.key == here }?.line ?? [], id: \.self) { Text($0).fixedSize().frame(height: size) }
                    }
                }
            }
            .font(.custom("DelaGothicOne-Regular", fixedSize: size))
            .kerning(-0.02 * size)
            .foregroundStyle(here == .room ? Start.Hue.night : Look.ink)
        }
    }

    /// Words as a picture: SwiftUI has no outline for text, and the edge must not cost anything on every beat.
    struct Letters: View {
        let text: String
        let size: CGFloat
        let edge: CGFloat

        @MainActor private static var kept: [String: UIImage] = [:]

        var body: some View { Image(uiImage: made) }

        private var made: UIImage {
            let name = "\(text) \(size) \(edge)"
            if let known = Self.kept[name] { return known }
            let font = UIFont(name: "DelaGothicOne-Regular", size: size) ?? .systemFont(ofSize: size, weight: .black)
            func words(_ color: Color) -> NSAttributedString { NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: UIColor(color)]) }
            let room = words(.white).size()
            let whole = CGSize(width: (room.width + edge * 2).rounded(.up), height: (room.height + edge * 2).rounded(.up))
            let image = UIGraphicsImageRenderer(size: whole).image { _ in
                // Round and round by the width of the edge.
                for turn in 0 ..< 16 {
                    let angle = Double(turn) / 16 * 2 * .pi
                    words(Look.ink).draw(at: CGPoint(x: edge + CGFloat(cos(angle)) * edge, y: edge + CGFloat(sin(angle)) * edge))
                }
                words(.white).draw(at: CGPoint(x: edge, y: edge))
            }
            Self.kept[name] = image
            return image
        }
    }
}

// MARK: - A thing on a key

/// A piece of the room by itself, cut out of the drawing it is dropped into.
struct FirstThing: View {
    let thing: FirstBook.Thing
    let tall: CGFloat
    let wide: CGFloat

    var body: some View {
        let (x, y, w, h) = (CGFloat(thing.at[0]), CGFloat(thing.at[1]), CGFloat(thing.at[2]), CGFloat(thing.at[3]))
        let scale = min(tall / h, wide / w)
        FirstScene.Drawn(name: "first-room-phone-\(thing.key)", u: scale)
            .offset(x: -x * scale, y: -y * scale)
            .frame(width: w * scale, height: h * scale, alignment: .topLeading)
            .clipped()
            .accessibilityHidden(true)
    }
}
