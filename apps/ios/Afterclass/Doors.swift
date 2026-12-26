// Written from the site's own doors (hub.ts) by apps/web/src/platform/native-you.test.ts. Do not edit: change
// them there, then run that test with `-u`.

struct Door: Identifiable {
    let room: String
    let label: String
    let path: String
    var id: String { path }

    static let main: [Door] = [
        Door(room: "shop", label: "Shop", path: "/shop"),
        Door(room: "locker", label: "Locker", path: "/locker"),
        Door(room: "friends", label: "Friends", path: "/friends"),
        Door(room: "scores", label: "Scores", path: "/scores"),
    ]

    static let more: [Door] = [
        Door(room: "daily", label: "Daily", path: "/daily"),
        Door(room: "rps", label: "RPS", path: "/rps"),
        Door(room: "drop", label: "Drops", path: "/drops"),
        Door(room: "hunt", label: "The Hunt", path: "/hunt"),
        Door(room: "guilds", label: "Crews", path: "/guilds"),
        Door(room: "events", label: "Events", path: "/events"),
        Door(room: "achievements", label: "Achievements", path: "/achievements"),
        Door(room: "wrapped", label: "Wrapped", path: "/wrapped"),
        Door(room: "invite", label: "Invite", path: "/invite"),
        Door(room: "workshop", label: "Workshop", path: "/workshop"),
        Door(room: "market", label: "Market", path: "/market"),
        Door(room: "store", label: "Store", path: "/store"),
    ]

    static let wide = Door(room: "plus", label: "Afterclass+", path: "/plus")
}
