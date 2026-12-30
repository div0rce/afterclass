// How much of the glass a keyboard takes, for a screen that has to make room for one before it is up
// (docs/IOS.md §1l). iOS says how tall a keyboard is only when it is already on its way.
import Foundation

enum KeyRoom {
    /// Whether one has been up since the app was opened. The first one can take a slow phone seconds to fetch, and
    /// nothing on the screen moves meanwhile.
    static var met = false
    /// Whether one was asked for and never came: there is a real one plugged in. Room is not made for the next.
    static var missing = false

    /// What the last one on this phone took. Digits have a lower one than letters.
    static func last(digits: Bool) -> Double? { UserDefaults.standard.object(forKey: key(digits)) as? Double }

    /// One is up, and takes this much.
    static func came(_ room: Double, digits: Bool) {
        (met, missing) = (true, false)
        UserDefaults.standard.set(room, forKey: key(digits))
    }

    private static func key(_ digits: Bool) -> String { digits ? "keys.room.digits" : "keys.room" }

    /// Whether this much is a keyboard, and not only the bar that stands in for one while a real one is plugged in.
    static func whole(_ room: Double) -> Bool { room > 120 }

    /// How much to make on a phone this tall, with this much at its foot for the home bar: what the last one took, when
    /// that can be true here, or else what iOS's own takes, letters with their row of suggestions and digits without.
    static func expected(_ last: Double?, digits: Bool = false, glass: Double, foot: Double) -> Double {
        if let last, whole(last), last < glass * 0.6 { return last }
        return (foot == 0 ? 260 : glass > 890 ? 346 : 336) - (digits ? 33 : 0)
    }
}
