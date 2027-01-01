// The campus's own Quad board on the arcade's stage (docs/IOS.md §1i): its last placements, as the API sends them
// (GET /api/v1/quad/war), played again. The port of apps/web/src/components/war-replay.ts. Only Foundation in here.
import Foundation

/// What `Mural.swift` is not: every pixel of it was placed by somebody at the player's own campus.
struct CampusWar: Equatable {
    struct Replay: Decodable, Equatable {
        let width, height: Int
        /// Hex. The first is a cell nobody has painted.
        let colors: [String]
        /// The board before the placements, and then a cell and its new color for each of them, oldest first.
        let board, placements: [Int]
    }
    struct Answer: Decodable { let war: Replay? }

    static let play = 30_000.0
    static let hold = 4_000.0

    let width, height: Int
    /// Placements in one showing.
    let count: Int
    /// Row by row, red in the lowest byte of each: the board as the screen takes it.
    private(set) var pixels: [UInt32]

    private let inks: [UInt32]
    private let board, placements: [Int]
    private var up = 0

    /// Nil for an answer that does not add up: the stage then has its made-up war.
    init?(_ replay: Replay) {
        let cells = replay.width * replay.height
        inks = replay.colors.compactMap(Self.ink)
        let (colors, count) = (0 ..< inks.count, replay.placements.count / 2)
        guard replay.width > 0, replay.height > 0, inks.count == replay.colors.count, replay.board.count == cells, count > 0,
              replay.placements.count == count * 2, replay.board.allSatisfy(colors.contains),
              (0 ..< count).allSatisfy({ (0 ..< cells).contains(replay.placements[$0 * 2]) && colors.contains(replay.placements[$0 * 2 + 1]) })
        else { return nil }
        (width, height, self.count) = (replay.width, replay.height, count)
        (board, placements) = (replay.board, replay.placements)
        pixels = replay.board.map { [inks] in inks[$0] }
    }

    /// Puts up the board as it is `ms` into the stage's own time. It starts over after the hold.
    mutating func show(_ ms: Double) {
        put(min(count, Int(ms.truncatingRemainder(dividingBy: Self.play + Self.hold) / Self.play * Double(count))))
    }

    /// Puts up the board as it stands today.
    mutating func finish() { put(count) }

    /// Over the art: what is being played.
    var note: String { "Your campus: the last \(Self.grouped(count)) pixels" }

    private mutating func put(_ n: Int) {
        if n < up {
            pixels = board.map { inks[$0] }
            up = 0
        }
        while up < n {
            pixels[placements[up * 2]] = inks[placements[up * 2 + 1]]
            up += 1
        }
    }

    private static func ink(_ hex: String) -> UInt32? {
        guard hex.count == 7, hex.hasPrefix("#"), let n = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return 0xFF00_0000 | (n & 0xFF) << 16 | (n & 0xFF00) | n >> 16
    }

    private static func grouped(_ n: Int) -> String {
        n < 1000 ? "\(n)" : "\(grouped(n / 1000)),\(String(format: "%03d", n % 1000))"
    }
}
