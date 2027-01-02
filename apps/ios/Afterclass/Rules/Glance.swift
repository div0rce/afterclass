// What a widget says and when it says something else (docs/IOS.md §6): worked out once from one answer, for hours
// ahead, so the Home Screen stays right without asking the server again. Shared by the app and the widgets
// (apps/ios/Widgets). Only Foundation in here: apps/ios/Checks runs these rules without a phone.
import Foundation

enum Glance {
    /// One thing a widget shows, from `at` until the next one.
    struct Moment<Face: Equatable>: Equatable {
        let at: Date
        let face: Face
    }

    /// The moments still to come, and the one that holds now first. An answer kept from this morning is read the same way.
    static func ahead<Face>(_ moments: [Moment<Face>], from now: Date) -> [Moment<Face>] {
        let sorted = moments.sorted { $0.at < $1.at }
        guard let current = sorted.last(where: { $0.at <= now }) ?? sorted.first else { return [] }
        return [Moment(at: now, face: current.face)] + sorted.filter { $0.at > now && $0.at > current.at }
    }

    // MARK: The streak

    struct Flame: Equatable {
        let days: Int
        /// Today's play is in.
        let done: Bool
        /// The end of the day, only once it is close. Before that it would only nag.
        var ends: Date?

        /// Under the number, or nothing when the check says it. A time and not a countdown: a clock that runs on the
        /// Home Screen pulls at the eye, and one that is not drawn in time is wrong.
        func line(_ calendar: Calendar = .current) -> String? {
            if done { return nil }
            guard let ends else { return "Today's is open" }
            if calendar.startOfDay(for: ends) == ends { return "Ends at midnight" }
            var style = Date.FormatStyle(date: .omitted, time: .shortened, locale: Locale(identifier: "en_US"))
            style.timeZone = calendar.timeZone
            return "Ends at \(ends.formatted(style))"
        }
        /// On the lock screen, where there is no fire to see.
        var count: String { days == 1 ? "1 day" : "\(days) days" }
    }

    /// How long before midnight the widget says when the day ends.
    static let late: TimeInterval = 3 * 3600

    /// Today as it is, its last hours, and tomorrow before anything is played.
    static func flames(_ streak: Streak, now: Date) -> [Moment<Flame>] {
        let today = Flame(days: max(0, streak.current), done: streak.playedToday)
        guard let ends = streak.ends else { return [Moment(at: now, face: today)] }
        var all = [Moment(at: min(now, ends - 86_400), face: today)]
        if !today.done, today.days > 0 {
            var closing = today
            closing.ends = ends
            all.append(Moment(at: ends - late, face: closing))
        }
        // A day missed is paid with a freeze, on top of those already owed. Without one the streak is over.
        let kept = today.done || streak.freezes > streak.freezesNeeded
        all.append(Moment(at: ends, face: Flame(days: kept ? today.days : 0, done: false)))
        return ahead(all, from: now)
    }

    /// When to ask again. Played, nothing changes before midnight. `chance`, 0 to 1, spreads the phones out, so
    /// midnight does not bring every one of them to the server in the same second.
    static func nextFlame(_ streak: Streak, now: Date, chance: Double) -> Date {
        let soon = now + 2 * 3600 + chance * 1800
        guard let ends = streak.ends, ends > now else { return soon }
        let morning = ends + 60 + chance * 1800
        return streak.playedToday ? morning : min(soon, morning)
    }

    // MARK: Quad

    struct Battery: Equatable {
        let charges: Int
        let cap: Int
        var full: Bool { charges >= cap }
        var line: String { charges == 1 ? "1 pixel" : "\(charges) pixels" }
    }

    /// The charges now, and one more as each comes back. Every phone's clock is a little off: `server` is the time the answer was made.
    static func batteries(_ me: Quad.Me, server: Quad.Instant, now: Date) -> [Moment<Battery>] {
        let cap = max(1, me.cap)
        var charges = min(cap, max(0, me.charges))
        var all = [Moment(at: now, face: Battery(charges: charges, cap: cap))]
        for back in me.refills.map(\.until).sorted() where charges < cap {
            charges += 1
            all.append(Moment(at: now + max(0, (back - server) / 1000), face: Battery(charges: charges, cap: cap)))
        }
        // Two that come back together are one moment.
        return all.enumerated().filter { $0.offset + 1 == all.count || all[$0.offset + 1].at > $0.element.at }.map(\.element)
    }

    // MARK: The room

    enum Hour: String, CaseIterable { case day, night }

    /// The hours it is light outside, near enough for a picture.
    static func light(_ season: String) -> Range<Int> {
        switch season {
        case "winter": 7 ..< 17
        case "summer": 6 ..< 20
        default: 7 ..< 19
        }
    }

    /// The room by day or by night, now and for the day ahead.
    static func hours(_ season: String, now: Date, calendar: Calendar = .current) -> [Moment<Hour>] {
        let light = light(season), midnight = calendar.startOfDay(for: now)
        let turns = (-1 ... 1).flatMap { day -> [Moment<Hour>] in
            guard let base = calendar.date(byAdding: .day, value: day, to: midnight) else { return [] }
            return [(light.lowerBound, Hour.day), (light.upperBound, .night)].compactMap { hour, face in
                calendar.date(bySettingHour: hour, minute: 0, second: 0, of: base).map { Moment(at: $0, face: face) }
            }
        }
        return ahead(turns, from: now)
    }

    /// A widget's two shapes: the square ones and the wide one.
    enum Shape: String, CaseIterable {
        case square, wide
        var ratio: Double { self == .square ? 1 : 2.13 }
    }

    static func roomFile(_ shape: Shape, _ hour: Hour) -> String { "room-\(shape.rawValue)-\(hour.rawValue).png" }

    // MARK: A tap

    /// Where a widget may lead. Anything else that arrives this way opens nothing.
    static let doors: Set<String> = ["/daily", "/canvas", "/room", "/rides"]

    /// A widget's address. Only iOS hands it over, to the app the widget came with, so the scheme is not registered
    /// and no page or other app can use it.
    static func link(_ door: String) -> URL { URL(string: "afterclass:\(door)")! }

    static func door(_ url: URL) -> String? {
        url.scheme == "afterclass" && url.host == nil && doors.contains(url.path) ? url.path : nil
    }

    // MARK: Who is playing

    /// One of the player's cookies, as the app hands it to the widgets.
    struct Crumb: Codable, Equatable {
        let name: String
        let value: String
        let domain: String
        let path: String
        let secure: Bool
        let expires: Date?

        init(_ cookie: HTTPCookie) {
            (name, value, domain, path) = (cookie.name, cookie.value, cookie.domain, cookie.path)
            (secure, expires) = (cookie.isSecure, cookie.expiresDate)
        }

        var cookie: HTTPCookie? {
            var parts: [HTTPCookiePropertyKey: Any] = [.name: name, .value: value, .domain: domain, .path: path]
            if secure { parts[.secure] = "TRUE" }
            if let expires { parts[.expires] = expires }
            return HTTPCookie(properties: parts)
        }
    }

    static let session = "ac_session"

    /// What the widgets need to ask as the player: the session and nothing else. Behind a test site's sign-in wall
    /// (`walled`) its pass is needed too. Nobody signed in hands over nothing.
    static func crumbs(_ all: [HTTPCookie], root: String, walled: Bool) -> [Crumb] {
        let ours = all.filter { cookie in
            let host = cookie.domain.lowercased().drop { $0 == "." }
            return !root.isEmpty && (host == root || host.hasSuffix(".\(root)"))
        }
        guard ours.contains(where: { $0.name == session && !$0.value.isEmpty }) else { return [] }
        return ours.filter { walled || $0.name == session }.map(Crumb.init).sorted { ($0.name, $0.domain, $0.path) < ($1.name, $1.domain, $1.path) }
    }

    /// Another player than the one the kept answers belong to.
    static func turned(from old: [Crumb], to new: [Crumb]) -> Bool {
        old.first { $0.name == session }?.value != new.first { $0.name == session }?.value
    }
}
