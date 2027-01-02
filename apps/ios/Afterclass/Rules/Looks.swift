// Written from the site's profile looks and game covers by apps/web/src/platform/native-profile.test.ts. Do not
// edit: change them there, then run that test with `-u`.

enum Looks {
    static let colors: [(key: String, name: String, color: UInt32)] = [
        ("ticket", "Ticket gold", 0xFFD635),
        ("ice", "Ice", 0x51E9F4),
        ("rose", "Rose", 0xFF4D8F),
        ("cobalt", "Cobalt", 0x2743FF),
        ("teal", "Teal", 0x0FA697),
        ("ember", "Ember", 0xFF7A1A),
        ("mint", "Mint", 0x7CF29A),
        ("red", "Red", 0xFF5C5C),
        ("grape", "Grape", 0xC77DFF),
        ("lime", "Lime", 0xB6F03C),
        ("paper", "Paper", 0xF7F4EA),
    ]

    static let cards: [(key: String, name: String)] = [
        ("ticket", "Ticket stub"),
        ("photo", "Photo corners"),
        ("marquee", "Marquee"),
    ]

    /// Each game's own color.
    static let games: [String: UInt32] = [
        "quad": 0xCC0033,
        "rps": 0x2743FF,
        "bracket": 0xFFD635,
        "hunt": 0x0FA697,
        "valentine": 0xFF8FB1,
        "squirrels": 0x5CB646,
        "bus": 0xD8402C,
        "list": 0x4FB4F2,
        "exam": 0x96F2D3,
        "sandwich": 0xFFCC00,
        "party": 0xB9FF3D,
        "ground": 0x1C3350,
    ]

    /// The medal a badge wears, by the part of Afterclass it was won in.
    private static let medals = ["quad": "pad", "guild": "banner", "friend": "heart", "social": "heart", "invite": "mail", "event": "flag", "shop": "ticket", "room": "bed", "streak": "flame", "drop": "flag"]

    static func medal(_ badge: String) -> String {
        let part = badge.prefix { $0 != "." }
        return medals[String(part.hasSuffix("s") ? part.dropLast() : part)] ?? "star"
    }
}
