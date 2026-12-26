// How much of the glass a keyboard takes, for a screen that has to make room for one before it is up
// (docs/IOS.md §1l). iOS says how tall a keyboard is only when it is already on its way.
import Foundation

enum KeyRoom {
    /// What the last one on this phone took.
    static var last: Double? {
        get { UserDefaults.standard.object(forKey: "keys.room") as? Double }
        set { UserDefaults.standard.set(newValue, forKey: "keys.room") }
    }

    /// Whether this much is a keyboard, and not only the bar that stands in for one while a real one is plugged in.
    static func whole(_ room: Double) -> Bool { room > 120 }

    /// How much to make on a phone this tall, with this much at its foot for the home bar: what the last one took, when
    /// that can be true here, or else what iOS's own takes with its row of suggestions.
    static func expected(_ last: Double?, glass: Double, foot: Double) -> Double {
        if let last, whole(last), last < glass * 0.6 { return last }
        return foot == 0 ? 260 : glass > 890 ? 346 : 336
    }
}
