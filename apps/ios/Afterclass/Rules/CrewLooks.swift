// Written from the site's crew emblems by apps/web/src/platform/native-crews.test.ts. Do not edit: change them
// there, then run that test with `-u`.

enum CrewLooks {
    static let shapes = ["shield", "star", "bolt", "crown", "flag", "heart", "trophy", "pad", "eye", "banner"]
    static let patterns = ["solid", "stripes", "checker", "grid", "rays", "dots", "waves", "stars"]
    /// `level` is the crew level that unlocks the color.
    static let colors: [(key: String, name: String, level: Int)] = [
        ("#f7f4ea", "Paper", 1),
        ("#0b0d1c", "Ink", 1),
        ("#cc0033", "Scarlet", 1),
        ("#ff4d8f", "Pink", 1),
        ("#ff7a1a", "Orange", 1),
        ("#ffd635", "Gold", 1),
        ("#b6f03c", "Lime", 1),
        ("#0fa697", "Teal", 1),
        ("#51e9f4", "Cyan", 1),
        ("#2743ff", "Blue", 1),
        ("#c77dff", "Violet", 1),
        ("#8a8fb5", "Slate", 1),
        ("#b0703c", "Bronze", 3),
        ("#c3cad6", "Silver", 3),
        ("#c9a227", "Brass", 5),
        ("#5b2a86", "Royal", 5),
    ]
    static let first = (shape: "shield", fg: "#f7f4ea", bg: "#0fa697", pattern: "stripes")
    /// Who can join.
    static let doors: [(key: String, label: String, detail: String, short: String)] = [
        ("public", "Anyone can join", "Players walk straight in.", "Open"),
        ("request", "Ask to join", "An officer approves each player.", "Ask to join"),
        ("invite", "Invite only", "Hidden from the list. Members invite their friends.", "Invite only"),
    ]
}
