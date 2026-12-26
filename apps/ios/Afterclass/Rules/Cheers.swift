// Which unlocks are cheered, as the site decides it (apps/web/src/platform/cheer.tsx, docs/FRONTEND.md §9c-3).
// Nothing is asked of the server but the notices it already keeps: an unlock is one of them.
import Foundation

enum Cheers {
    /// The parts of a notice this needs. What a notice carries differs by its type, so what doesn't fit is left out.
    struct Notice: Decodable {
        let id: String
        let type: String
        let at: String
        let read: Bool
        let name: String?
        let tickets: Double?

        private enum Key: String, CodingKey { case id, type, at, read, data, name, tickets }

        init(from decoder: Decoder) throws {
            let notice = try decoder.container(keyedBy: Key.self)
            id = try notice.decode(String.self, forKey: .id)
            type = try notice.decode(String.self, forKey: .type)
            at = try notice.decode(String.self, forKey: .at)
            read = try notice.decode(Bool.self, forKey: .read)
            let data = try? notice.nestedContainer(keyedBy: Key.self, forKey: .data)
            name = try? data?.decode(String.self, forKey: .name)
            tickets = try? data?.decode(Double.self, forKey: .tickets)
        }

        var when: Double? { Quad.date(at).map { $0.timeIntervalSince1970 * 1000 } }
    }

    struct List: Decodable { let items: [Notice] }

    struct Cheer: Equatable, Codable {
        let id: String
        let name: String
        let tickets: Int
    }

    /// How long one is on screen: read, then gone.
    static let lasts = 1.7
    /// With no mark kept on this phone, only an unlock this fresh is cheered: old news is not replayed.
    private static let fresh: Double = 2 * 60 * 1000

    /// The ones to show, oldest first: unread, newer than the last one cheered here (`mark`, the server's time in
    /// milliseconds), three at most so a pile of them never holds the screen.
    static func due(_ items: [Notice], mark: Double?, now: Double) -> [Cheer] {
        let since = mark ?? now - fresh
        let new = items.filter { $0.type == "achievement" && !$0.read && ($0.when ?? 0) > since }
        let order = new.sorted { ($0.when ?? 0) < ($1.when ?? 0) }
        return order.suffix(3).map { Cheer(id: $0.id, name: $0.name ?? "", tickets: max(0, Int($0.tickets ?? 0))) }
    }

    /// The newest unlock there is, for the mark: the server's time, so a phone whose clock runs fast never misses the next.
    static func newest(_ items: [Notice]) -> Double? {
        items.filter { $0.type == "achievement" }.compactMap(\.when).max()
    }

    /// Where everything stands at `at`, from 0 when it starts to 1 when it is gone.
    struct Pose: Equatable {
        /// The medal: how far down in screens' heights, how large, how far turned in degrees.
        var drop = 0.0
        var size = 1.0
        var turn = 0.0
        /// How far in the words are, 0 to 1.
        var words = 1.0
        /// How yellow the wash still is, 0 to 1, and how much of all of it shows.
        var glow = 0.0
        var shows = 1.0

        /// With less motion the same card stands still for the same moment.
        static let still = Pose()

        init() {}

        init(at: Double) {
            let part = { (from: Double, to: Double) in max(0, min(1, (at - from) / (to - from))) }
            // The site's own curve, near enough: quick off the mark and long to settle.
            let eased = { (t: Double) in 1 - pow(1 - t, 4) }
            glow = 1 - part(0, 0.09)
            shows = 1 - part(0.82, 1)
            words = 1 - pow(1 - part(0.14, 0.28), 2)
            if at < 0.16 {
                let t = eased(part(0, 0.16))
                (drop, size, turn) = (0.46 - 0.49 * t, 0.3 + 1.2 * t, -24 + 33 * t)
            } else if at < 0.28 {
                let t = eased(part(0.16, 0.28))
                (drop, size, turn) = (-0.03 * (1 - t), 1.5 - 0.5 * t, 9 * (1 - t))
            } else if at > 0.82 {
                let t = eased(part(0.82, 1))
                (drop, size) = (-0.12 * t, 1 - 0.4 * t)
            }
        }
    }
}
