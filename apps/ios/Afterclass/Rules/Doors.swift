// Written from the site's own doors (room-doors.ts, docs/ROOM.md §13) by apps/web/src/platform/native-you.test.ts.
// Do not edit: change them there, then run that test with `-u`.

/// A part of Afterclass that opens from a thing in the dorm.
struct Door: Identifiable, Equatable {
    /// A thing in the dorm to press.
    enum Place: String, CaseIterable { case laptop, board, window, you, stop, post }
    /// A door only some campuses have: it stands when the server says so.
    enum Switch { case whatsOn, home }

    let id: String
    let place: Place
    let room: String
    let label: String
    let path: String
    var needs: Switch?

    /// What a thing is called when it is read out.
    static let names: [Place: String] = [.laptop: "Laptop", .board: "Corkboard", .window: "Window", .you: "You", .stop: "Bus stop", .post: "Campus board"]
    /// The piece the laptop comes on.
    static let laptop = "fur_dorm_desk"
    /// The laptop by itself, for the floor of a room whose desk is put away (room-laptop.ts).
    static let screen: (palette: [UInt32], rows: [String]) = ([0x0B0D1C, 0xA0A2C4, 0xFFFFFF, 0x51E9F4, 0xEAFCFF, 0xD5D3E4, 0x6C709F, 0x3F4474], [
        ".........................000....................................",
        ".........................01200..................................",
        ".........................0311200................................",
        ".........................033311200..............................",
        ".........................03333311200............................",
        ".........................0332333311200..........................",
        ".........................033322333311200........................",
        ".........................03333322333311200......................",
        ".........................0334433322333311200....................",
        ".........................033344433322333311200..................",
        ".........................0334334443333333331560.................",
        ".........................0333443344433333333560.................",
        ".........................0333334433444333333560.................",
        ".........................0333333344334443333560.................",
        "........................01133333333443343333560.................",
        "......................0055511333333334333333560.................",
        "....................005577655113333333333333560.................",
        "..................00557666677551133333333333560.................",
        "................0055666666666675511333333333560.................",
        "..............005555566677666676655113333333560.................",
        "............00555555555766777666777551133333560.................",
        "............01225555555557666676666675511333560.................",
        ".............0012255551115566676666676655113560.................",
        "...............00122511111155666777666776551560.................",
        ".................00122511111155766667666552260..................",
        "...................00122511155555666665522600...................",
        ".....................0012255555555565522600.....................",
        ".......................001225555555522600.......................",
        ".........................00122555522600.........................",
        "...........................0012222600...........................",
        ".............................005600.............................",
        "...............................00...............................",
    ])

    static let all: [Door] = [
        Door(id: "shop", place: .laptop, room: "shop", label: "Shop", path: "/shop"),
        Door(id: "daily", place: .laptop, room: "daily", label: "Daily", path: "/daily"),
        Door(id: "rps", place: .laptop, room: "rps", label: "RPS", path: "/rps"),
        Door(id: "notifications", place: .laptop, room: "notifications", label: "Mail", path: "/notifications"),
        Door(id: "crews", place: .board, room: "guilds", label: "Crews", path: "/guilds"),
        Door(id: "events", place: .board, room: "events", label: "Events", path: "/events"),
        Door(id: "hunt", place: .board, room: "hunt", label: "The Hunt", path: "/hunt"),
        Door(id: "whats-on", place: .board, room: "whats-on", label: "What's on", path: "/whats-on", needs: .whatsOn),
        Door(id: "drops", place: .board, room: "drop", label: "Drops", path: "/drops"),
        Door(id: "friends", place: .window, room: "friends", label: "Friends", path: "/friends"),
        Door(id: "passing", place: .window, room: "passing", label: "Passing", path: "/passing"),
        Door(id: "invite", place: .window, room: "invite", label: "Invite", path: "/invite"),
        Door(id: "home", place: .window, room: "household", label: "Shared room", path: "/home", needs: .home),
        Door(id: "locker", place: .you, room: "locker", label: "Locker", path: "/locker"),
        Door(id: "character", place: .you, room: "character", label: "Character", path: "/character"),
        Door(id: "achievements", place: .you, room: "achievements", label: "Badges", path: "/achievements"),
        Door(id: "scores", place: .you, room: "scores", label: "Scores", path: "/scores"),
        Door(id: "wrapped", place: .you, room: "wrapped", label: "Wrapped", path: "/wrapped"),
        Door(id: "arcade", place: .stop, room: "games", label: "Arcade", path: "/arcade"),
        Door(id: "campus", place: .post, room: "whats-on", label: "Campus", path: "/whats-on", needs: .whatsOn),
    ]

    /// The doors of one place that stand, in order.
    static func at(_ place: Place, _ on: Set<Switch>) -> [Door] { all.filter { $0.place == place && ($0.needs.map(on.contains) ?? true) } }

    /// Every door that stands, each address once.
    static func list(_ on: Set<Switch>) -> [Door] {
        var seen = Set<String>()
        return all.filter { ($0.needs.map(on.contains) ?? true) && seen.insert($0.path).inserted }
    }
}
