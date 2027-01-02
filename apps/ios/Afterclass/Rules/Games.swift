// Written from the site's game registry by apps/web/src/platform/native-social.test.ts. Do not edit: change it there,
// then run that test with `-u`.

enum Games {
    /// The game friends are invited to.
    static let current = "quad"
    static let names: [String: String] = [
        "quad": "QUAD",
        "rps": "RPS",
        "bracket": "THE BRACKET",
        "daily": "CAMPUS RARITY",
        "hunt": "THE HUNT",
        "valentine": "VALENTINE",
        "squirrels": "SQUIRRELS",
        "list": "NOT ON THE LIST",
        "bus": "LAST BUS",
        "exam": "EYES DOWN",
        "sandwich": "FAT SANDWICH",
        "party": "PREGAME",
        "kitchen": "ORDER UP",
        "passback": "PASS IT BACK",
        "spacebus": "SPACE BUS",
        "readroom": "READ THE ROOM",
        "due": "DUE AT 11:59",
        "snitch": "SNITCH",
        "firealarm": "FIRE ALARM",
        "ontrial": "ON TRIAL",
        "wrongstop": "WRONG STOP",
        "noise": "NOISE COMPLAINT",
        "ground": "COMMON GROUND",
        "deadline": "DEADLINE",
    ]
    /// The campuses a visitor can look at.
    static let campuses: [(slug: String, title: String)] = [
        ("rutgers", "Rutgers Quad"),
    ]
}
