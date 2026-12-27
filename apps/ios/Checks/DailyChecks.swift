// Today's game works out its clock, tiles, words and reminder as the site does (docs/IOS.md §1a).
import Foundation

private struct Cases: Decodable {
    struct Clock: Decodable { let now: String; let left: Int }
    struct Low: Decodable { let seconds: Int; let low: Int }
    struct Tier: Decodable { let points: Int; let tier: Int }
    struct Said: Decodable { let view: Daily.Answer; let note: String }
    struct Due: Decodable { let zone: String; let finished: String; let opens: String; let held: String?; let due: String }
    let deadline: String
    let clock: [Clock]
    let low: [Low]
    let tiers: [Tier]
    let answers: [Said]
    let link: String
    let reminders: [Due]
}

func dailyChecks() {
    let site: Cases = read("apps/ios/Checks/daily.json")
    let deadline = Daily.time(site.deadline)!
    check("the seconds left are the site's", site.clock.count > 5 && site.clock.allSatisfy { Daily.left(until: deadline, now: Daily.time($0.now)!, of: 10) == $0.left })
    check("the clock turns red with the site's", site.low.allSatisfy { Daily.low(of: $0.seconds) == $0.low })
    var attempt = Daily.Attempt()
    check("an answer goes once while the request is in flight", attempt.begin(automatic: false) && !attempt.begin(automatic: true))
    attempt.retry()
    check("a failure leaves the same prompt open to another press", !attempt.sending && attempt.begin(automatic: false))
    attempt.retry()
    check("the clock can still send the answer at zero", attempt.begin(automatic: true))
    attempt.retry()
    check("at zero a failure waits for a press instead of sending in a loop", !attempt.begin(automatic: true) && attempt.begin(automatic: false))
    check("a tile has the site's color", site.tiers.allSatisfy { Daily.tier($0.points) == $0.tier })
    check("an answer has the site's words", site.answers.allSatisfy { ($0.view.note ?? "") == $0.note })
    check("a result is shared with the site's link", Daily.link(root: "afterclass.lol", campus: "rutgers")?.absoluteString == site.link)
    let wrong = site.reminders.filter { one in
        let due = Remind.due(finished: Daily.time(one.finished)!, opens: Daily.time(one.opens)!, held: one.held.flatMap(Daily.time), zone: TimeZone(identifier: one.zone)!)
        return abs(due.timeIntervalSince(Daily.time(one.due)!)) > 0.001
    }
    check("the reminder is due when the site's would be", site.reminders.count > 50 && wrong.isEmpty)
    for one in wrong.prefix(5) { print("      \(one)") }
    check("a time without parts of a second is read too", Daily.time("2026-12-25T18:00:10Z") != nil)
    check("a day has its short name", Daily.label("2026-12-05") == "Dec 5" && Daily.label("x") == "x")
}
