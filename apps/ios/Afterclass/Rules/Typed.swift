// What a player typed where a name goes.
import Foundation

enum Typed {
    /// Without the spaces around it or an "@" in front.
    static func plain(_ typed: String) -> String {
        let name = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.hasPrefix("@") ? String(name.dropFirst()) : name
    }

    static func same(_ typed: String, _ handle: String) -> Bool { !handle.isEmpty && plain(typed).lowercased() == handle.lowercased() }

    /// A mailed or texted code: its digits, six at most.
    static func code(_ typed: String) -> String { String(typed.filter { ("0" ... "9").contains($0) }.prefix(6)) }
}
