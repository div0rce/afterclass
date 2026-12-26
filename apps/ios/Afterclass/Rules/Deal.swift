// A shop's deal as the server sends it (GET /api/v1/coupons, docs/SPONSORS.md §9.1), every word its screens
// say, and when an open screen may show it. Only Foundation in here: apps/ios/Checks holds the words and the
// clock to the site's own (apps/web/src/platform/shop-deal.tsx), without a phone.
import Foundation

struct Deal: Decodable, Equatable, Identifiable {
    enum State: String, Decodable { case ready, active, used, over }
    /// The shop's own look: the food it sells, its color, and its logo once it has given us one.
    struct Front: Decodable, Equatable {
        let kind: String
        let color: String
        let logo: String?
    }

    let id: String
    let sponsor: String
    let offer: String
    let minCents: Int?
    let look: Front
    let every: String
    var state: State
    let redeemBy: String
    /// Left on a running deal when the server answered, in milliseconds.
    var activeMs: Double
    /// The campus day a used deal is good again, "2027-01-11".
    let againOn: String?

    static let minutes = 30
    private static let often = ["any": "As often as you like", "day": "Once a day", "week": "Once a week", "month": "Once a month", "once": "Once"]

    // MARK: Words

    static let heading = "Your deals"
    static let activate = "Activate"
    static let show = "Show it"
    static let later = "Not yet"
    static let close = "Close"
    static let elsewhere = "Open on another screen"
    static let take = "Show it here"
    static let lost = "No signal"
    static let back = "Your deal comes back when it does."

    /// "$18 or more", or "$12.50 or more".
    var minimum: String? {
        minCents.map { cents in "$\(cents / 100)\(cents % 100 == 0 ? "" : String(format: ".%02d", cents % 100)) or more" }
    }

    /// "20% off, $18 or more".
    var text: String { minimum.map { "\(offer), \($0)" } ?? offer }

    var place: String { "at \(sponsor)" }

    var how: String { "\(Self.often[every] ?? ""), for \(Self.minutes) minutes. Start it when you pay." }

    /// Where it stands, in one line: what it is good for, or when it comes back.
    var line: String {
        switch state {
        case .over: "Over."
        case .active: "On now."
        case .used: againOn.flatMap(Self.campusDay).map { "Used. Yours again \($0)." } ?? "Used."
        case .ready: every == "once" ? "Good once, by \(Self.day(redeemBy))." : "\(Self.often[every] ?? "")."
        }
    }

    /// What its key says: nothing when there is nothing to press.
    var key: String? {
        switch state {
        case .ready: Self.activate
        case .active: Self.show
        case .used, .over: nil
        }
    }

    /// A long offer is set smaller.
    var long: Bool { offer.utf16.count > 28 }

    /// "9:05". It never shows more than there is, and ends on 0:00.
    static func clock(_ ms: Double) -> String {
        let s = Int(max(0, (ms / 1000).rounded(.up)))
        return "\(s / 60):\(String(format: "%02d", s % 60))"
    }

    private static func words(_ format: String, _ zone: TimeZone) -> DateFormatter {
        let made = DateFormatter()
        made.locale = Locale(identifier: "en_US_POSIX")
        made.timeZone = zone
        made.dateFormat = format
        return made
    }

    /// "Monday, Jan 11": a day at the campus, whatever clock the phone keeps.
    private static func campusDay(_ iso: String) -> String? {
        guard let utc = TimeZone(identifier: "UTC"), let day = words("yyyy-MM-dd", utc).date(from: iso) else { return nil }
        return words("EEEE, MMM d", utc).string(from: day)
    }

    private static func day(_ iso: String) -> String {
        let reader = ISO8601DateFormatter()
        reader.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return reader.date(from: iso).map { words("MMM d", .current).string(from: $0) } ?? ""
    }
}

/// The screen a deal is open on. Times are seconds on a clock that only runs forward, never the phone's own,
/// which a player can set.
struct DealScreen: Equatable {
    /// Asked before it starts; for the cashier; no answer for a while; open on another phone since.
    enum Mode: String, CaseIterable { case ask, live, lost, elsewhere }

    /// How often an open screen asks whether it is still the one.
    static let checkEvery = 10.0
    /// How long it stands without an answer: one missed check at the counter is not the end of it.
    static let lostAfter = 30.0
    /// How often a finished deal is asked about before it is left as used.
    static let asks = 30

    private(set) var mode: Mode
    private var heard = 0.0

    init(_ mode: Mode) { self.mode = mode }

    /// A lost screen keeps asking, so the deal comes back by itself.
    var watching: Bool { mode == .live || mode == .lost }

    /// The server gave this screen the deal.
    mutating func begin(now: Double) { (mode, heard) = (.live, now) }

    /// What it does with an answer about itself. One that says nothing is left leaves it: its own clock closes it.
    mutating func answered(here: Bool, activeMs: Double, now: Double) {
        guard watching, activeMs > 0 else { return }
        (mode, heard) = (here ? .live : .elsewhere, now)
    }

    mutating func tick(now: Double) {
        if mode == .live, now - heard >= Self.lostAfter { mode = .lost }
    }

    /// A name of its own for this phone, so the server can tell two open screens apart.
    static func name() -> String {
        (0 ..< 16).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
    }
}

extension Deal {
    /// Every line a screen has, top to bottom, its keys last.
    func said(_ mode: DealScreen.Mode, handle: String, left: Double) -> [String] {
        let deal = [offer, minimum, place].compactMap { $0 }
        return switch mode {
        case .ask: deal + [how, Self.activate, Self.later]
        case .live: deal + ["@\(handle)", Self.clock(left), Self.close]
        case .lost: [Self.lost, Self.back, Self.close]
        case .elsewhere: [Self.elsewhere, Self.take, Self.close]
        }
    }
}
