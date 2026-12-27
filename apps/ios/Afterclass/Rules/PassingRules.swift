// Passing's rules on the phone (docs/PASSING.md §2, §9): what it keeps, what the screen says, and what the
// phone and the server tell each other. Only Foundation in here, so apps/ios/Checks runs them without a phone.
import Foundation

/// What the phone keeps between launches: whose codes these are, the codes it broadcasts and the ones it heard.
struct PassingBook: Codable, Equatable {
    struct Code: Codable, Equatable {
        let code: String
        let from: Date
        let until: Date
    }
    struct Heard: Codable, Equatable {
        let code: String
        let at: Date
    }

    /// The server refuses older reports, so older ones are dropped here too.
    static let keep: TimeInterval = 24 * 60 * 60
    /// The server reads this many to a report.
    static let most = 200

    /// The player's handle. What was heard while one player was signed in is never sent as another's.
    var owner: String
    var codes: [Code] = []
    var heard: [Heard] = []

    /// The code to broadcast at `now`, or nil when the codes have run out.
    func code(at now: Date) -> String? {
        codes.first { $0.from <= now && now < $0.until }?.code
    }

    /// Note a code. A code already noted, or one of our own, adds nothing.
    mutating func note(_ code: String, at now: Date) {
        heard.removeAll { now.timeIntervalSince($0.at) > Self.keep }
        guard !heard.contains(where: { $0.code == code }), !codes.contains(where: { $0.code == code }) else { return }
        heard.append(Heard(code: code, at: now))
        if heard.count > Self.most { heard.removeFirst(heard.count - Self.most) }
    }

    /// A code is 16 bytes: 32 hex characters to the server, raw bytes over the air.
    static func bytes(_ code: String) -> Data? {
        let hex = Array(code.utf8)
        guard hex.count == 32 else { return nil }
        var out = Data(capacity: 16)
        for i in stride(from: 0, to: 32, by: 2) {
            guard let byte = UInt8(String(decoding: hex[i...i + 1], as: UTF8.self), radix: 16) else { return nil }
            out.append(byte)
        }
        return out
    }

    static func hex(_ data: Data) -> String? {
        data.count == 16 ? data.map { String(format: "%02x", $0) }.joined() : nil
    }
}

/// The phone's side of passing, as a screen needs it.
struct PassingPhone: Equatable {
    enum Bluetooth {
        /// iOS has not asked the player yet.
        case ask
        case on
        /// Switched off on the phone.
        case off
        /// Refused to Afterclass; only iPhone Settings undoes it.
        case denied
    }

    /// The phone is offering codes and listening for others.
    var on: Bool
    var bluetooth: Bluetooth
}

/// What stands between this player and passing, most in the way first.
enum PassingStep: Equatable {
    /// They said they are under 18.
    case minor
    /// They have not said.
    case age
    case ask
    case denied
    case off
    /// Nothing: it is on.
    case on

    static func now(needsAge: Bool, minor: Bool, serverOn: Bool, phone: PassingPhone) -> PassingStep {
        if needsAge { return minor ? .minor : .age }
        guard serverOn, phone.on else { return serverOn && phone.bluetooth == .denied ? .denied : .ask }
        switch phone.bluetooth {
        case .denied: return .denied
        case .off: return .off
        case .ask, .on: return .on
        }
    }
}

/// Keep a copy with each request. Signing out and back in, even as the same player, ends the old session.
struct PassingSession: Equatable {
    private(set) var player: String?
    private var turn = 0

    /// True when the phone must stop and forget its book, including one restored on launch.
    mutating func change(to next: String?, owner: String?) -> Bool {
        if player != next {
            turn += 1
            player = next
        }
        return next == nil || (owner != nil && owner != next)
    }
}

/// What the app does when it is opened, and every few minutes while it is: bring the phone and the server together.
enum PassingPlan {
    enum Act: Equatable {
        /// Go quiet and forget every code.
        case stop
        /// Tell the server the player said no: it could not be reached when they did.
        case refuse
        /// Send what was heard.
        case report
        /// Fetch a day of codes.
        case codes
    }

    /// A day of codes comes at a time; asking once an hour keeps nearly a day on the phone.
    static let codesEvery: TimeInterval = 60 * 60

    /// Whether there is anything to ask the server at all. A player who never met passing costs no request.
    static func asks(phone: PassingPhone, refused: Bool) -> Bool {
        phone.on || refused || phone.bluetooth != .ask
    }

    /// - Parameters:
    ///   - player: who is signed in now; nil for nobody.
    ///   - owner: whose codes the phone holds.
    ///   - refused: who turned passing off here without the server hearing of it.
    ///   - codesAge: how long ago codes were last fetched; nil for not since the app started.
    static func acts(player: String?, owner: String?, refused: String?, serverOn: Bool, phone: PassingPhone, codesAge: TimeInterval?) -> [Act] {
        guard let player else { return phone.on ? [.stop] : [] }
        if serverOn, refused == player { return phone.on ? [.stop, .refuse] : [.refuse] }
        // Off, perhaps from a browser: the phone hears of it here.
        guard serverOn else { return phone.on ? [.stop] : [] }
        let another = phone.on && owner != player
        var acts: [Act] = another ? [.stop] : phone.on ? [.report] : []
        // On for this player but not on this phone (a new one): it starts by itself only if iOS has already
        // asked. Its question belongs to a tap, on passing's own screen.
        if phone.bluetooth == .ask { return acts }
        if another || !phone.on || (codesAge ?? codesEvery) >= codesEvery { acts.append(.codes) }
        return acts
    }
}
