// The streak card comes out as the site works it out: the fire, the ice, the bar and the clock (docs/IOS.md §1a).
import Foundation

private struct Streaks: Decodable {
    struct Case: Decodable {
        let name: String
        let answer: Streak
        let stage: Int
        let ice: [String]
        let iceLine: String
        let fills: [Double]
        let daily: [String]
    }
    let cases: [Case]
}

func streakChecks() {
    let card: Streaks = read("apps/ios/Checks/streak.json")
    check("there are streaks to compare", card.cases.count > 10)
    for one in card.cases {
        let s = one.answer
        let stops = s.stops
        check(
            "a streak \(one.name) is the site's",
            Fire.stage(s.current) == one.stage
                && s.ice.map(\.rawValue) == one.ice
                && s.iceLine == one.iceLine
                && stops.map(\.daily.id) == one.daily
                && stops.count == one.fills.count
                && zip(stops, one.fills).allSatisfy { abs($0.fill - $1) < 0.0001 }
        )
    }
    check("every stage of the fire is whole", Fire.stages.count == 7 && Fire.stages.allSatisfy { $0.rows.count == Fire.height && $0.rows.allSatisfy { $0.count == Fire.width } })
    check("a streak below zero is cold logs, not a crash", Fire.stage(-1) == 0)
    let noon = Date(timeIntervalSince1970: 1_800_000_000)
    check("the clock counts whole minutes", Streak.left(until: noon.addingTimeInterval(4 * 3600 + 5 * 60 + 59), now: noon) == Streak.Left(hours: 4, minutes: 5))
    check("and stops at nothing", Streak.left(until: noon, now: noon.addingTimeInterval(90)) == Streak.Left(hours: 0, minutes: 0))
    check("the clock reads as on the site", Streak.Left(hours: 4, minutes: 5).short == "4h 05m")
    check("the end of the day is read as the server sends it", card.cases[0].answer.ends != nil)
}
