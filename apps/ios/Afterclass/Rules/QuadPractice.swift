// Quad's practice round: a small board on this phone alone, played by the server's own rules with a short wait, so a
// charge is back while the player is still looking. Nothing here is sent to the real board. The site's is
// apps/web/src/canvas/quad-tutorial.tsx; both play the same rounds in the checks (apps/ios/Checks/quad.json).
import Foundation

extension Quad {
    struct Practice {
        /// One thing to do. It is over when it is done, not when it is read.
        struct Lesson: Equatable {
            let id: String
            let title: String
            let body: String
            /// Said once it is done.
            let done: String
        }

        enum Outcome: Equatable {
            case refused(wait: Double)
            case placed(cells: Int, free: Bool, earned: Bool)
        }

        static let side = 10
        static let burst = 3
        private static let (cap, hold, every) = (3, 2, 10)
        private static let refill = 15000.0

        private(set) var board: Ledger
        private(set) var events: [Event] = []
        private var refills: [Refill] = []
        private var powerups: [Power] = []
        private var placements = 0
        /// The last free pixel.
        private var freed: Instant?

        init() {
            board = Ledger(width: Practice.side, height: Practice.side)
            _ = board.load(Snapshot(seq: 0, cells: []))
        }

        /// Set up for a lesson: the Burst to try, the Frenzy to catch.
        mutating func prepare(_ lesson: String, now: Instant) {
            switch lesson {
            case "powerup":
                // It needs a charge: if the lessons before spent them all, the one furthest off comes back.
                if me(at: now).charges == 0 { refills.removeLast() }
                powerups = [.burst]
            case "event":
                let starts = now + 6000
                events = [Event(id: "practice", kind: .frenzy, announcedAt: now, startsAt: starts, endsAt: starts + 120_000, refillFactor: nil, freeEverySec: 10, zone: nil)]
            default: break
            }
        }

        func me(at now: Instant) -> Me {
            let coming = refills.filter { $0.until > now }.sorted { $0.until < $1.until }
            return Me(
                charges: max(0, Practice.cap - coming.count), cap: Practice.cap, refills: coming,
                nextChargeAt: coming.isEmpty ? nil : coming[max(0, coming.count - Practice.cap)].until, freeAt: free(at: now), powerups: powerups, rally: false
            )
        }

        /// While a Frenzy runs: when the next free pixel is due.
        private func free(at now: Instant) -> Instant? {
            guard let frenzy = events.first(where: { $0.runs(at: now) }) else { return nil }
            guard let freed, freed >= frenzy.startsAt else { return frenzy.startsAt }
            return freed + (frenzy.freeEverySec ?? 0) * 1000
        }

        func turn(at cell: Cell?, now: Instant, burst: Bool) -> Turn { Quad.turn(me(at: now), events, at: cell, now: now, burst: burst) }

        mutating func place(at cell: Cell, color: Int, burst: Bool, now: Instant) -> Outcome {
            let me = me(at: now)
            let gift = !burst && (me.freeAt.map { $0 <= now } ?? false)
            if !gift, me.charges < 1 { return .refused(wait: max(1, (min(me.nextChargeAt ?? .infinity, burst ? .infinity : me.freeAt ?? .infinity) - now).rounded(.up))) }
            let block = burst ? Quad.block(around: cell, Practice.burst, width: board.width, height: board.height) : Block(cell)
            for y in block.y ..< block.y + block.h {
                for x in block.x ..< block.x + block.w { _ = board.take(Delta(at: Cell(x: x, y: y), color: color, seq: board.seq + 1)) }
            }
            if gift { freed = now } else { refills = me.refills + [Refill(from: now, until: now + Practice.refill)] }
            if burst, let used = powerups.firstIndex(of: .burst) { powerups.remove(at: used) }
            placements += 1
            let earned = placements % Practice.every == 0 && powerups.count < Practice.hold
            if earned { powerups.append(.burst) }
            return .placed(cells: block.w * block.h, free: gift, earned: earned)
        }

        /// Whether that was the lesson.
        static func done(_ lesson: String, _ outcome: Outcome, burst: Bool) -> Bool {
            guard case .placed(_, let free, _) = outcome else { return false }
            switch lesson {
            case "powerup": return burst
            case "event": return free
            default: return true
            }
        }
    }
}
