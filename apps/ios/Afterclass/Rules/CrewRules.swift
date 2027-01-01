// What a crew's page works out for itself: who may do what, what counts this week, and the words of its log.
// The same rules as `guildCan` and `guildLevelXp` in packages/core and the lines in guild-ui.tsx, compared with
// them in Checks/CrewChecks.swift. The server decides again on everything done.
import Foundation

enum CrewRules {
    /// What an officer may be let do. The owner may always.
    enum May: String, CaseIterable { case invite, approve, kick, edit }

    static func can(_ role: String?, _ permissions: [String: Bool], _ what: May) -> Bool {
        role == "owner" || role == "officer" && permissions[what.rawValue] == true
    }

    /// The experience a level begins at.
    static func xp(level: Int) -> Int { 500 * level * (level - 1) / 2 }

    /// The lowest score that still counts for the week: only the top scorers do.
    static func cutoff(_ scores: [Int], top: Int) -> Int {
        let best = scores.sorted(by: >)
        return best.indices.contains(top - 1) ? best[top - 1] : 0
    }

    /// A tag as it may be typed: capitals and digits, five at most.
    static func tag(_ typed: String) -> String { String(typed.uppercased().filter { ("A" ... "Z").contains($0) || ("0" ... "9").contains($0) }.prefix(5)) }

    /// How well a player's days fit a crew's.
    static func overlap(days: Int, games: Int) -> String {
        if days == 0 { return "No shared play days yet" }
        return "\(days) shared play \(days == 1 ? "day" : "days")" + (games > 1 ? " · \(games) shared games" : "")
    }

    /// "Week of Nov 23, 2026".
    static func week(_ start: String) -> String { "Week of \(Daily.label(String(start.prefix(10)))), \(start.prefix(4))" }

    static func log(_ type: String, actor: String?, target: String?) -> String {
        let who = actor.map { "@\($0)" } ?? "Someone"
        let whom = target.map { "@\($0)" } ?? "a player"
        switch type {
        case "created": return "\(who) started the crew"
        case "joined": return actor != nil && target != nil && actor != target ? "\(whom) joined on \(who)’s invitation" : "\(whom) joined"
        case "approved": return "\(who) let \(whom) in"
        case "invited": return "\(who) invited \(whom)"
        case "left": return "\(who) left"
        case "removed": return "\(who) removed \(whom)"
        case "promoted": return "\(who) made \(whom) an officer"
        case "demoted": return "\(who) made \(whom) a member again"
        case "transferred": return "\(who) handed the crew to \(whom)"
        case "edited": return "\(who) changed the crew"
        case "suspended": return "A moderator suspended the crew"
        case "restored": return "A moderator restored the crew"
        case "club_asked": return "\(who) asked staff to check this crew is real"
        case "club_marked": return "Staff checked the crew is real"
        case "club_refused": return "Staff took the club mark off or could not confirm it"
        case "door_on": return "\(who) opened the house’s door to players"
        case "door_off": return "\(who) shut the house’s door"
        case "event_posted": return "\(who) posted an event"
        case "event_cancelled": return "\(who) took an event down"
        case "member_carried_over": return "\(whom) came over from Quad’s crews"
        case "membership_kept_as_history": return "\(whom) was in this crew on Quad and moved on to another"
        default: return type
        }
    }
}
