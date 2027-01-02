// Written from the site's own list (packages/core/src/platform/surfaces.ts) by
// apps/web/src/platform/native-shell.test.ts. Do not edit: change it there, then run that test with `-u`.
import Foundation

enum Surfaces {
    /// After this long away, coming back is a new visit.
    static let idle: TimeInterval = 1800

    /// The id a page is counted under, or nothing for a path no page serves. "*" stands for any one part.
    static func of(_ path: String) -> String? {
        let parts = path.split(separator: "/").map(String.init)
        return pages.first { page in
            page.parts.count == parts.count && zip(page.parts, parts).allSatisfy { $0 == "*" || $0 == $1 }
        }?.id
    }

    /// The fewest "*" first, so a page with a name of its own wins.
    private static let pages: [(id: String, parts: [String])] = [
        ("home", []),
        ("achievements", ["achievements"]),
        ("arcade", ["arcade"]),
        ("desk", ["admin"]),
        ("desk.events", ["admin", "events"]),
        ("desk.money", ["admin", "money"]),
        ("desk.schools", ["admin", "schools"]),
        ("desk.sponsors", ["admin", "sponsors"]),
        ("desk.drops", ["admin", "drops"]),
        ("desk.bracket", ["admin", "bracket"]),
        ("desk.valentine", ["admin", "valentine"]),
        ("desk.daily", ["admin", "daily"]),
        ("desk.bar", ["admin", "bar"]),
        ("ambassadors", ["ambassadors"]),
        ("events", ["events"]),
        ("friends", ["friends"]),
        ("guilds", ["guilds"]),
        ("invite", ["invite"]),
        ("locker", ["locker"]),
        ("character", ["character"]),
        ("market", ["market"]),
        ("notifications", ["notifications"]),
        ("partners", ["partners"]),
        ("partners.deal", ["partners", "deal"]),
        ("partners.media-kit", ["partners", "media-kit"]),
        ("plus", ["plus"]),
        ("privacy", ["privacy"]),
        ("drops", ["drops"]),
        ("hunt", ["hunt"]),
        ("daily", ["daily"]),
        ("feed", ["feed"]),
        ("room", ["room"]),
        ("rps", ["rps"]),
        ("bracket", ["bracket"]),
        ("blackout", ["blackout"]),
        ("squirrels", ["squirrels"]),
        ("bus", ["bus"]),
        ("exam", ["exam"]),
        ("sandwich", ["sandwich"]),
        ("ground", ["ground"]),
        ("deadline", ["deadline"]),
        ("valentine", ["valentine"]),
        ("party", ["party"]),
        ("schools", ["schools"]),
        ("schools.confirm", ["schools", "confirm"]),
        ("schools.unsubscribe", ["schools", "unsubscribe"]),
        ("scores", ["scores"]),
        ("settings", ["settings"]),
        ("shop", ["shop"]),
        ("signin", ["signin"]),
        ("signin.confirm", ["signin", "confirm"]),
        ("start", ["start"]),
        ("store", ["store"]),
        ("terms", ["terms"]),
        ("unsubscribe", ["unsubscribe"]),
        ("workshop", ["workshop"]),
        ("wrapped", ["wrapped"]),
        ("you", ["you"]),
        ("archives", ["archives"]),
        ("canvas", ["canvas"]),
        ("moderation", ["moderation"]),
        ("moderation.quad", ["moderation", "quad"]),
        ("passing", ["passing"]),
        ("household", ["home"]),
        ("household.room", ["home", "room"]),
        ("policy", ["policy"]),
        ("list", ["list"]),
        ("whats-on", ["whats-on"]),
        ("desk.clubs", ["admin", "clubs"]),
        ("desk.section", ["admin", "*"]),
        ("desk.event", ["admin", "events", "*"]),
        ("ambassadors.certificate", ["ambassadors", "certificate", "*"]),
        ("event", ["events", "*"]),
        ("guild", ["guilds", "*"]),
        ("partners.plan", ["partners", "plan", "*"]),
        ("drop", ["d", "*"]),
        ("room.visit", ["room", "*"]),
        ("rps.tournament", ["rps", "*"]),
        ("party.room", ["party", "*"]),
        ("school", ["schools", "*"]),
        ("profile", ["u", "*"]),
        ("archive", ["archives", "*"]),
        ("archive.replay", ["archives", "*", "replay"]),
    ]
}
