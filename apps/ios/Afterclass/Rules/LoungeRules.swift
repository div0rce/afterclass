// The lounge first run happens in: what is in it, who sits there, and what they do on every beat. The drawings
// and the script are in Lounge.json, written from the site's (apps/web/src/platform/lounge.tsx, lounge-art.tsx);
// how they are put together is worked out here the way the site does it, and CI compares the pictures cell for cell
// (docs/IOS.md §1l). x runs from the middle of the couch and y down from the string lights, one unit to a cell.
import Foundation

/// `Lounge.json`, as it is.
struct LoungeBook: Decodable {
    /// Something to put in the room.
    struct Thing: Decodable, Identifiable {
        let key: String
        let name: String
        /// The part of the screen it fills: x, y, width and height.
        let at: [Int]
        var id: String { key }
    }

    /// Something to flip to on the wall: the word on the frame of the screen, and the line under the lounge that goes
    /// with it, in two rows.
    struct Show: Decodable, Identifiable {
        let key: String
        let label: String
        let line: [String]
        var id: String { key }
    }

    /// What somebody on the couch does on one beat. They sit, with a phone in their hands or without one, and the
    /// rest is in the face: nobody in the lounge puts a hand up, gets up or jumps.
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

    /// A board of 16 by 9 pixels, and the order they land in.
    struct Board: Decodable {
        let rows: [String]
        let order: [Int]
    }

    /// A drawing cut to what is drawn, at its own place in the lounge or on the screen.
    struct Drawing: Decodable {
        let name: String
        let x: Int
        let y: Int
        let palette: [String]
        /// Rows of places in the palette; "." is nothing, and "=" is the row above again.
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

    /// The three who are always here.
    let friends: [String]
    /// The middle of each cushion. The third one is the player's.
    let seats: [Int]
    /// The height of a seated face.
    let faceY: Int
    /// Quad's colors, by the letters its boards are written in.
    let paints: [String: String]
    /// In the order they come round.
    let shows: [Show]
    let pieces: [Thing]
    let boards: [Board]
    let script, party: [Beat]
    private let pictures: [Drawing]

    func drawing(_ name: String) -> Drawing? { pictures.first { $0.name == name } }
}

struct LoungeRules {
    let book: LoungeBook

    /// How long a beat lasts, in seconds, and the one a still picture shows.
    static let beat = 0.38
    static let still = 9
    /// The world's cells that are ever on a phone: the bottom of the scene is this far down.
    static let foot = 154
    /// How far up the wall is drawn, over the string lights.
    static let sky = 130
    /// The screen on the wall, in the lounge.
    static let screen = (x: -48, y: 22, w: 96, h: 54)
    /// How far down the couch goes, in cells, before it is behind the panel: all the way with a keyboard up, when half
    /// the scene is gone, and as far as it takes when the name over it is short of room (`lowered`).
    static let sunk = 15
    /// How many beats everybody laughs for something the player did.
    static let cheer = 5

    var yours: Int { book.seats[2] }
    /// Where the three friends sit.
    var places: [Int] { [book.seats[0], book.seats[1], book.seats[3]] }

    // MARK: Who does what

    private static let blink: [Field: Int] = [.eyes: 6]
    private static let laugh: [Field: Int] = [.eyes: 5, .mouth: 12]
    private static let grin: [Field: Int] = [.eyes: 5, .mouth: 4]

    /// The three friends on a beat. `happy`: everybody is laughing at once.
    func acts(_ beat: Int, happy: Bool) -> [LoungeBook.Act] {
        let script = happy ? book.party : book.script
        return script[beat % script.count].acts
    }

    /// The player on a beat: laughing at a phone of their own once they are in, grinning along with the others before.
    func you(_ beat: Int, happy: Bool, party: Bool) -> LoungeBook.Act {
        if party { return .init(.play, beat % 4 < 2 ? Self.laugh : Self.grin) }
        return .init(.sit, happy ? Self.grin : beat % 12 == 0 ? Self.blink : [:])
    }

    // MARK: What is on

    /// How many beats a show is on, the beat of snow it comes in with counted.
    static let showBeats = 10

    /// Which of these shows is on at a beat, how far into it we are, and how many times the screen has been all the
    /// way round.
    static func showing(_ beat: Int, of shows: Int) -> (show: Int, into: Int, round: Int) {
        let since = max(0, beat - still)
        let n = since / showBeats
        return (n % shows, since % showBeats, n / shows)
    }

    /// Every turn of the dial but the first goes through a beat of snow.
    static func snowing(_ beat: Int, into: Int) -> Bool { into == 0 && beat != still }

    /// How many of a board's pixels are down this far into its show: the whole picture is up before the channel turns.
    func placed(_ board: Int, into: Int) -> Int { min(book.boards[board].order.count, 12 + into * 14) }
    /// What stands in the room this far into its show.
    func pieces(into: Int) -> [String] { book.pieces.prefix(into / 2).map(\.key) }
    /// The beat the daily's answer comes back on.
    static let scored = 6

    /// The moment between two channels, never the same twice running.
    static func snow(_ beat: Int) -> Picture {
        let colors: [UInt32] = [0x17113F, 0x46509E, 0xA7ADD8, 0xF7F4EA]
        let (w, h) = (screen.w, screen.h)
        return Picture(w: w, h: h, cells: (0 ..< w * h).map { i in
            let (x, y) = (i % w / 4, i / w / 6)
            return colors[(x * 31 + y * 57 + beat * 43 + x * y * 7) % 11 % colors.count]
        })
    }

    private static let across = 16
    private static let pixel = 6

    /// A board with its first `placed` pixels down.
    func board(_ n: Int, placed: Int) -> Picture {
        let (w, h, side) = (Self.screen.w, Self.screen.h, Self.pixel)
        let board = book.boards[n]
        let marks = board.rows.flatMap { Array($0) }
        let down = Set(board.order.prefix(placed))
        let colors: [UInt32?] = marks.indices.map { down.contains($0) ? book.paints[String(marks[$0])].map(Paint.hex) : nil }
        var cells = [UInt32?](repeating: 0xFFFFFF, count: w * h)
        for y in 0 ..< h {
            for x in 0 ..< w {
                if let color = colors[y / side * Self.across + x / side] {
                    cells[y * w + x] = color
                } else if (x > 0 && x % side == 0) != (y > 0 && y % side == 0) {
                    // The lines of the grid stop short of each other, so where two would cross stays white.
                    cells[y * w + x] = 0xE4E7F0
                }
            }
        }
        return Picture(w: w, h: h, cells: cells)
    }

    // MARK: Paper

    struct Paper: Equatable {
        let x, y, w, h: Int
        let color: UInt32
    }

    /// Paper falling when the player is in. Each piece has its own column and its own start.
    static func confetti(_ beat: Int) -> [Paper] {
        let colors: [UInt32] = [0xFF4D8F, 0xFFD635, 0x51E9F4, 0xA98BFF, 0x53E07B]
        return (0 ..< 36).map { i in
            let wide = (beat + i) % 2 == 0
            return Paper(x: -90 + i * 53 % 180, y: -10 + (i * 37 + beat * 9) % 150, w: wide ? 4 : 2, h: wide ? 2 : 4, color: colors[i % 5])
        }
    }

    // MARK: How much of it a phone shows

    /// How wide a cell is on a screen: whole pixels of the screen's own, so the picture stays sharp.
    static func cell(across width: Double, scale: Double) -> Double {
        if width > 380 { return 3 }
        return scale > 2.5 ? 8.0 / 3 : 2.5
    }

    /// What is up on the wall over the screen, by how many cells its top is over the bottom of the scene: the name,
    /// with the ink round its letters, and the string of lights.
    enum Hung: Int { case name = 178, lights = 157 }
    /// How far down the line of steps comes, and the air under it.
    static let steps = 28.0

    /// How far the couch goes down, in points, to make room for the name over it. `height` is as much of the scene as is
    /// under the phone's own clock.
    static func lowered(cell: Double, height: Double) -> Double {
        min(max(0, Double(Hung.name.rawValue) * cell + steps - height), Double(sunk) * cell)
    }

    /// How many cells the TV's frame comes over the edge of the panel with the couch down, and how far down it has to stay
    /// for the line of steps to be clear of it.
    static let tv = 126
    static let line = 26.0

    /// How far back the camera goes over a panel so tall that the TV would be in the way of the line of steps: a whole
    /// pixel of the screen to a cell at a time, and not under two points.
    static func far(cell: Double, scale: Double, height: Double) -> Double {
        let whole = (cell * scale).rounded()
        var pixels = whole
        while pixels - 1 >= 2 * scale, height < Double(tv) * pixels / scale + line { pixels -= 1 }
        return pixels / whole
    }

    /// Whether it shows: only while all of it is clear of the line of steps over it, with the couch down as far as it goes.
    static func shows(_ hung: Hung, cell: Double, height: Double) -> Bool { height >= Double(hung.rawValue - sunk) * cell + steps }
}
