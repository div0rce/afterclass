// The places first run passes through on the way home from class: who is in each, where they are, and what they do on
// every beat. The script and the places are in First.json, written from the site's (apps/web/src/platform/first-beat.ts,
// first-scene.tsx); how they are put together is worked out here the way the site does it, and CI compares the answers
// (docs/IOS.md §1l). A place is measured from the middle of its drawing, one unit to a drawn pixel, and y runs down.
import Foundation

/// `First.json`, as it is.
struct FirstBook: Decodable {
    /// A place on the way, and the line the opening says there, a row at a time.
    struct Stop: Decodable {
        let key: Place
        let line: [String]
    }

    /// Something to put in the room.
    struct Thing: Decodable, Identifiable {
        let key: String
        let name: String
        /// Where it is in the drawing of the room: x, y, width and height, from the drawing's corner.
        let at: [Int]
        var id: String { key }
    }

    enum Place: String, Decodable { case stop, bus, room }

    /// What somebody does on one beat. They sit, with a phone in their hands or without one, and the rest is in the
    /// face: nobody here puts a hand up, gets up or jumps.
    struct Act: Decodable, Equatable {
        let pose: Figure.Pose
        let over: [Field: Int]
        /// Laughing out loud.
        let ha: Bool

        private enum Word: CodingKey { case pose, over, ha }
        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Word.self)
            pose = try box.decode(Figure.Pose.self, forKey: .pose)
            over = Field.keyed(try box.decodeIfPresent([String: Int].self, forKey: .over) ?? [:])
            ha = try box.decodeIfPresent(Bool.self, forKey: .ha) ?? false
        }

        init(_ pose: Figure.Pose, _ over: [Field: Int] = [:]) { (self.pose, self.over, ha) = (pose, over, false) }
    }

    struct Beat: Decodable { let acts: [Act] }

    /// Somebody without a name yet, sitting or standing.
    struct Drawing: Decodable {
        let name: String
        let palette: [String]
        /// Forty cells to a row, rows of places in the palette; "." is nothing, and "=" is the row above again.
        let rows: String

        private static let digits = Array("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ".utf8)

        var picture: Picture {
            let colors = Dictionary(uniqueKeysWithValues: zip(Self.digits, palette.map(Paint.hex)))
            var whole: [[UInt32?]] = []
            for row in rows.utf8.split(separator: UInt8(ascii: "/"), omittingEmptySubsequences: false) {
                if row.elementsEqual([UInt8(ascii: "=")]), let last = whole.last { whole.append(last) } else { whole.append(row.map { colors[$0] }) }
            }
            return Picture(w: whole.first?.count ?? 0, h: whole.count, cells: whole.flatMap { $0 })
        }
    }

    /// The light somebody stands in: what it makes of a color where it falls, beside that and away from it, and the
    /// edge it comes from behind.
    struct Lamp: Decodable { let key, lit, body, shade, rim: String }

    /// The three who are always here.
    let friends: [String]
    /// In the order you get to them.
    let places: [Stop]
    /// Where the three sit on the bus and in the room, and the place in each that is kept for the player.
    let bench, cushions: [[Int]]
    let seat, rug: [Int]
    /// What the bus says over its windshield.
    let sign: String
    let pieces: [Thing]
    let lights: [Lamp]
    let script, party: [Beat]
    let nobody: [Drawing]
}

struct FirstRules {
    let book: FirstBook

    /// How long a beat lasts, in seconds, and the one a still picture shows.
    static let beat = 0.38
    static let still = 9
    /// The size of the drawings, a pixel of theirs to a unit.
    static let drawing = (w: 440.0, h: 956.0)
    /// How many beats the opening stays in one place.
    static let stay = 10
    /// How many beats everybody laughs for something the player did.
    static let cheer = 5

    // MARK: Where

    /// Where the opening is at a beat, and how far into it. It starts on the first place and goes round.
    func opening(_ beat: Int) -> (place: Int, into: Int) {
        let since = max(0, beat - Self.still)
        return (since / Self.stay % book.places.count, since % Self.stay)
    }

    /// What is in the room this far into the opening's look at it.
    func pieces(into: Int) -> [String] { book.pieces.prefix(into / 2).map(\.key) }

    // MARK: Who does what

    private static let blink: [Field: Int] = [.eyes: 6]
    private static let laugh: [Field: Int] = [.eyes: 5, .mouth: 12]
    private static let grin: [Field: Int] = [.eyes: 5, .mouth: 4]

    /// The three friends on a beat. `happy`: everybody is laughing at once.
    func acts(_ beat: Int, happy: Bool) -> [FirstBook.Act] {
        let script = happy ? book.party : book.script
        return script[beat % script.count].acts
    }

    /// The player on a beat: laughing at a phone of their own once they are in, grinning along with the others before.
    func you(_ beat: Int, happy: Bool, party: Bool) -> FirstBook.Act {
        if party { return .init(.play, beat % 4 < 2 ? Self.laugh : Self.grin) }
        return .init(.sit, happy ? Self.grin : beat % 12 == 0 ? Self.blink : [:])
    }

    // MARK: Paper

    struct Paper: Equatable {
        let x, y, w, h: Int
        let color: UInt32
    }

    /// Paper falling when the player is in. Each piece has its own column and its own start.
    static func paper(_ beat: Int) -> [Paper] {
        let colors: [UInt32] = [0xD8203A, 0xF4F1E8, 0x5FD0F4, 0x8A5FC7, 0x53C07B]
        return (0 ..< 40).map { i in
            let flat = (beat + i) % 2 == 0
            return Paper(x: -215 + i * 97 % 430, y: -230 + (i * 83 + beat * 26) % 430, w: flat ? 12 : 6, h: flat ? 6 : 12, color: colors[i % 5])
        }
    }

    // MARK: How it is looked at

    struct Camera: Equatable {
        /// Where the middle of the drawing is on the glass, from its top left corner.
        let x, y: Double
        let zoom: Double
    }

    /// How wide a drawn pixel is on a screen: a point, and on a phone too narrow for the four of them a little less.
    static func unit(across width: Double) -> Double { width <= 374 ? width / 380 : 1 }

    /// `seen` is how much of the glass is over the panel, from its top. The middle of the drawing is as low as the last
    /// row that matters allows, and never so low that there is nothing over it. `whole`: the opening has all of the glass.
    /// `near`: the face in the seat comes to the middle. `typing`: half of it is under a keyboard, and their faces come
    /// down to the edge of what is left.
    static func camera(_ place: FirstBook.Place, wide: Double, seen: Double, whole: Bool = false, near: Bool = false, typing: Bool = false) -> Camera {
        let u = unit(across: wide)
        if near { return Camera(x: wide / 2 - 43 * u * 1.6667, y: seen * 0.54 - 28 * u * 1.6667, zoom: 1.6667) }
        if whole { return Camera(x: wide / 2, y: seen / 2, zoom: 1) }
        let floor = typing ? 125.0 : place == .room ? 215 : 185
        return Camera(x: wide / 2, y: min(drawing.h / 2 * u, seen - floor * u), zoom: 1)
    }
}
