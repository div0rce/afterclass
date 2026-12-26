// A crew's rules and words against the site's own answers (crews.json, docs/IOS.md §4).
import Foundation

private struct CrewAnswers: Decodable {
    struct Can: Decodable { let role: String?; let permissions: [String: Bool]; let what: String; let can: Bool }
    struct Log: Decodable { let type: String; let actor: String?; let target: String?; let line: String }
    struct Overlap: Decodable { let days: Int; let games: Int; let line: String }
    struct Week: Decodable { let at: String; let title: String }
    let can: [Can]
    let xp: [Int]
    let log: [Log]
    let overlap: [Overlap]
    let weeks: [Week]
}

func crewChecks() {
    let site: CrewAnswers = read("apps/ios/Checks/crews.json")
    check("a crew lets each role do what the site does", site.can.count >= 32 && site.can.allSatisfy { one in
        CrewRules.May(rawValue: one.what).map { CrewRules.can(one.role, one.permissions, $0) == one.can } ?? false
    })
    check("a crew's levels begin where the site's do", site.xp.count > 5 && site.xp.enumerated().allSatisfy { CrewRules.xp(level: $0.offset + 1) == $0.element })
    check("a crew's log has the site's words", site.log.count > 15 && site.log.allSatisfy { CrewRules.log($0.type, actor: $0.actor, target: $0.target) == $0.line })
    check("a shared schedule has the site's words", !site.overlap.isEmpty && site.overlap.allSatisfy { CrewRules.overlap(days: $0.days, games: $0.games) == $0.line })
    check("a crew's week has the site's words", !site.weeks.isEmpty && site.weeks.allSatisfy { CrewRules.week($0.at) == $0.title })
    check("only a crew's top scorers count", CrewRules.cutoff([5, 40, 30], top: 2) == 30 && CrewRules.cutoff([5], top: 2) == 0 && CrewRules.cutoff([], top: 0) == 0)
    check("a crew's tag is capitals and digits, five at most", CrewRules.tag("ni-te 99x") == "NITE9" && CrewRules.tag("é!") == "")
}
