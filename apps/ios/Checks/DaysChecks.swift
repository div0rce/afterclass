// A day in the site's words (docs/IOS.md §4).
import Foundation

private struct Said: Decodable {
    struct Day: Decodable { let day: String; let label: String }
    let now: String
    let days: [Day]
    let months: [Day]
}

func daysChecks() {
    let site: Said = read("apps/ios/Checks/days.json")
    let now = Daily.time(site.now)!
    check("a day has the site's words", site.days.count > 5 && site.days.allSatisfy { Days.label($0.day, now: now) == $0.label })
    check("and so has a month", !site.months.isEmpty && site.months.allSatisfy { Days.month($0.day) == $0.label })
}
