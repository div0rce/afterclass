// One game of Rock Paper Scissors played inside a chat: first to two rounds. The whole game travels
// in the message's own link, so there is no server, no account and nothing to look up.
//
// Every message answers the last throw and leads the next round, so a player learns how a round went
// the moment they answer it:
//   message 1: the opener leads round 1
//   message 2: the guest answers round 1 and leads round 2
//   message 3: the opener answers round 2 and leads round 3 (or sends the finished game)
import Foundation

enum Throw: Int, CaseIterable, Codable {
    case rock, paper, scissors

    func beats(_ other: Throw) -> Bool { (rawValue - other.rawValue + 3) % 3 == 1 }
}

enum Side {
    case opener, guest

    var other: Side { self == .opener ? .guest : .opener }
}

struct Duel: Equatable {
    static let winsNeeded = 2
    /// Ties are played again, so a game has no fixed length. After this many throws it is a draw.
    static let mostThrows = 60

    let id: UInt32
    private(set) var made: [Throw] = []
    /// Marks whoever answered the first throw, so in a group chat nobody else can play for them. Zero until then.
    private(set) var guest: UInt16 = 0

    init(id: UInt32 = .random(in: .min ... .max)) { self.id = id }

    /// The opener leads the first round and the lead changes hands every round.
    static func side(ofThrow index: Int) -> Side {
        let leader: Side = (index / 2).isMultiple(of: 2) ? .opener : .guest
        return index.isMultiple(of: 2) ? leader : leader.other
    }

    /// Rounds both players have thrown in.
    var roundsPlayed: Int { made.count / 2 }
    /// The round being played, or the last one of a finished game. Counted from 1.
    var round: Int { isOver ? roundsPlayed : roundsPlayed + 1 }

    func hand(of side: Side, inRound round: Int) -> Throw? {
        let first = (round - 1) * 2
        guard round > 0 else { return nil }
        return [first, first + 1].first { $0 < made.count && Duel.side(ofThrow: $0) == side }.map { made[$0] }
    }

    /// Who took a round, or nil for a tie or a round still open.
    func taker(ofRound round: Int) -> Side? {
        guard let a = hand(of: .opener, inRound: round), let b = hand(of: .guest, inRound: round) else { return nil }
        return a.beats(b) ? .opener : b.beats(a) ? .guest : nil
    }

    func wins(_ side: Side) -> Int {
        roundsPlayed == 0 ? 0 : (1 ... roundsPlayed).filter { taker(ofRound: $0) == side }.count
    }

    var winner: Side? { [Side.opener, .guest].first { wins($0) >= Duel.winsNeeded } }

    /// Won, or a draw that ran out of throws.
    var isOver: Bool { winner != nil || made.count >= Duel.mostThrows }

    /// Whose throw is next, or nil when the game is over.
    var next: Side? { isOver ? nil : Duel.side(ofThrow: made.count) }

    /// The next throw answers one already made, so making it shows how the round went.
    var nextIsAnswer: Bool { next != nil && !made.count.isMultiple(of: 2) }

    /// A message leaves with a throw waiting for its answer, or with the finished game.
    var canBeSent: Bool { isOver || nextIsAnswer }

    /// Who made the last throw, and so who sent the message that carries this game.
    var sender: Side { Duel.side(ofThrow: max(made.count - 1, 0)) }

    @discardableResult
    mutating func play(_ hand: Throw, as guest: UInt16 = 1) -> Bool {
        guard next != nil else { return false }
        if made.count == 1 { self.guest = max(guest, 1) }
        made.append(hand)
        return true
    }
}

// MARK: - The link

extension Duel {
    static let queryName = "duel"

    /// The game as a link to `/rps` on our own site: the page someone without the app lands on.
    func link(root: String) -> URL? {
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = root
        parts.path = "/rps"
        parts.queryItems = [URLQueryItem(name: Duel.queryName, value: code)]
        return parts.url
    }

    /// Reads a game back, or nil for a link that is damaged, edited or not a game a player could have sent.
    init?(link: URL) {
        guard let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
              let code = items.first(where: { $0.name == Duel.queryName })?.value else { return nil }
        self.init(code: code)
    }

    /// The game's number and its guest, then its throws and a check, sealed so a link read on a computer does not show
    /// the throw waiting in it. It keeps a secret from a glance, not from someone who reads this file:
    /// nothing rides on a game, and no result from here is ever sent to the site.
    var code: String {
        let sum = check
        let open = [UInt8(sum >> 8), UInt8(sum & 0xff)] + made.map { UInt8($0.rawValue) }
        return Duel.hex([24, 16, 8, 0].map { UInt8(truncatingIfNeeded: id >> $0) } + [UInt8(guest >> 8), UInt8(guest & 0xff)] + sealed(open))
    }

    init?(code: String) {
        guard let bytes = Duel.bytes(code), bytes.count > 8, bytes.count <= 8 + Duel.mostThrows else { return nil }
        self.init(id: bytes[0 ..< 4].reduce(0) { $0 << 8 | UInt32($1) })
        let seat = UInt16(bytes[4]) << 8 | UInt16(bytes[5])
        let open = sealed(Array(bytes[6...]))
        for raw in open[2...] {
            guard let hand = Throw(rawValue: Int(raw)), play(hand, as: seat) else { return nil }
        }
        guard canBeSent, guest == seat, check == UInt16(open[0]) << 8 | UInt16(open[1]) else { return nil }
    }

    private var check: UInt16 {
        var hash: UInt32 = 2_166_136_261 ^ id ^ UInt32(guest) &* 0x9E37_79B1
        for hand in made { hash = (hash ^ UInt32(hand.rawValue + 1)) &* 16_777_619 }
        return UInt16(truncatingIfNeeded: hash >> 16 ^ hash)
    }

    private func sealed(_ bytes: [UInt8]) -> [UInt8] {
        var state = UInt64(id) &+ 0x9E37_79B9_7F4A_7C15
        return bytes.map { byte in
            state = state &+ 0x9E37_79B9_7F4A_7C15
            var mixed = state
            mixed = (mixed ^ mixed >> 30) &* 0xBF58_476D_1CE4_E5B9
            mixed = (mixed ^ mixed >> 27) &* 0x94D0_49BB_1331_11EB
            return byte ^ UInt8(truncatingIfNeeded: mixed ^ mixed >> 31)
        }
    }

    private static func hex(_ bytes: [UInt8]) -> String {
        bytes.map { String(format: "%02x", $0) }.joined()
    }

    private static func bytes(_ hex: String) -> [UInt8]? {
        let digits = hex.compactMap { $0.isASCII ? $0.hexDigitValue : nil }
        guard digits.count == hex.count, digits.count.isMultiple(of: 2) else { return nil }
        return stride(from: 0, to: digits.count, by: 2).map { UInt8(digits[$0] * 16 + digits[$0 + 1]) }
    }
}
