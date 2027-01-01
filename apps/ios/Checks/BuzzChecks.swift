// The buzzes a night of a room game leaves on a phone (Rules/Buzzes.swift, docs/SNITCH.md §4).
import Foundation

func buzzChecks() {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    let at = { (seconds: Double) in (now.timeIntervalSince1970 + seconds) * 1000 }
    check("buzzes come soonest first", Buzzes.waits([at(900), at(420)], now: now) == [420, 900])
    check("one that has passed is not held", Buzzes.waits([at(-5), at(0), at(60)], now: now) == [60])
    check("the same moment twice is one buzz", Buzzes.waits([at(60), at(60)], now: now) == [60])
    check("nothing is held for another day", Buzzes.waits([at(90_000)], now: now).isEmpty)
    check("and nothing that is not a time", Buzzes.waits([.nan, .infinity], now: now).isEmpty)
    check("no more than iOS keeps", Buzzes.waits((1...100).map { at(Double($0) * 60) }, now: now).count == Buzzes.most)
    check("a tap opens the room", Buzzes.path("/party/ABCD") == "/party/ABCD")
    check("and never another site", Buzzes.path("//evil.example") == "/" && Buzzes.path("https://evil.example") == "/" && Buzzes.path(nil) == "/")
}
