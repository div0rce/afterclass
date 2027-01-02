// A round in play on a page (docs/IOS.md §1a): while a game says one is on, nothing the app draws leads out of
// it. The page says so through the bridge (`inPlay` in native.ts) and says it again every two seconds; a page
// that has gone quiet is no longer believed, so one that hangs cannot hold a player. Only Foundation in here:
// apps/ios/Checks runs these rules on their own, without a phone.
import Foundation

struct InPlay: Equatable {
    /// A page in play says so again this often (`PLAY_BEAT_MS` in native.ts).
    static let beat: TimeInterval = 2
    /// And is believed for this long after it last did: two beats may go missing.
    static let trust: TimeInterval = 6

    /// When the page last said a round is on. Nothing when it said it is over, or never said.
    private(set) var heard: Date?
    /// Since when the app has been out of sight. A page cannot speak then, so the wait stands still.
    private(set) var away: Date?

    mutating func say(_ on: Bool, at now: Date) {
        heard = on ? now : nil
    }

    /// The page is gone: a new one loaded, it crashed, or it could not be reached.
    mutating func forget() {
        heard = nil
    }

    mutating func slept(at now: Date) {
        if away == nil { away = now }
    }

    mutating func woke(at now: Date) {
        guard let since = away else { return }
        away = nil
        if let heard { self.heard = heard.addingTimeInterval(max(0, now.timeIntervalSince(since))) }
    }

    /// How much longer the page is believed, or nothing when no round is in play.
    func left(at now: Date) -> TimeInterval? {
        guard let heard else { return nil }
        let left = InPlay.trust - (away ?? now).timeIntervalSince(heard)
        return left > 0 ? left : nil
    }

    func on(at now: Date) -> Bool { left(at: now) != nil }

    /// Whether the app's own way back (its round key and the swipe from the edge) is there over a page of the site:
    /// never over a round, and not over signing in or first run, which draw their own. A page that is lost always has it.
    static func wayBack(lost: Bool, passing: Bool, inPlay: Bool) -> Bool {
        lost || (!passing && !inPlay)
    }

    /// Whether a reminder's tap opens its page now. Mid-round it is let go: the round's own quit is the way out.
    static func opens(inPlay: Bool) -> Bool { !inPlay }
}
