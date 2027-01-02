// What the widgets say, hours ahead and without a phone (docs/IOS.md §6).
import Foundation

private let noon = Date(timeIntervalSince1970: 1_798_909_200)

private func streak(_ current: Int, played: Bool, freezes: Int = 0, needed: Int = 0, endsIn hours: Double = 12) -> Streak {
    let ends = Date.ISO8601FormatStyle(includingFractionalSeconds: true).format(noon + hours * 3600)
    let text = """
    {"current":\(current),"best":40,"freezes":\(freezes),"maxFreezes":2,"playedToday":\(played),"freezesNeeded":\(needed),"comebackDue":false,
    "comebackTickets":0,"endsAt":"\(ends)","dailies":[],"standing":""}
    """
    return try! JSONDecoder().decode(Streak.self, from: Data(text.utf8))
}

private func me(_ charges: Int, cap: Int, back: [Double]) -> Quad.Me {
    let refills = back.map { "{\"from\":0,\"until\":\($0)}" }.joined(separator: ",")
    let text = "{\"charges\":\(charges),\"cap\":\(cap),\"refills\":[\(refills)],\"nextChargeAt\":null,\"freeAt\":null,\"powerups\":[],\"rally\":false}"
    return try! JSONDecoder().decode(Quad.Me.self, from: Data(text.utf8))
}

func glanceChecks() {
    // The streak.
    let open = Glance.flames(streak(12, played: false), now: noon)
    check("a streak not played today says so, and no more", open[0].at == noon && open[0].face == Glance.Flame(days: 12, done: false) && open[0].face.line() == "Today's is open")
    check("when the day ends is said in its last three hours only", open[1].at == noon + 9 * 3600 && open[1].face.ends == noon + 12 * 3600)
    check("at midnight a streak nobody played is over", open[2].at == noon + 12 * 3600 && open[2].face == Glance.Flame(days: 0, done: false) && open.count == 3)
    check("a freeze in hand keeps it", Glance.flames(streak(12, played: false, freezes: 1), now: noon).last?.face.days == 12)
    check("one that is already owed does not", Glance.flames(streak(12, played: false, freezes: 1, needed: 1), now: noon).last?.face.days == 0)
    let done = Glance.flames(streak(12, played: true), now: noon)
    check("played, it only waits for tomorrow", done.map(\.face) == [Glance.Flame(days: 12, done: true), Glance.Flame(days: 12, done: false)] && done[0].face.line() == nil)
    check("no streak has no end to lose it by", Glance.flames(streak(0, played: false), now: noon).allSatisfy { $0.face.ends == nil })
    let kept = Glance.flames(streak(12, played: true, endsIn: -2), now: noon)
    check("an answer from yesterday is read as today", kept == [Glance.Moment(at: noon, face: Glance.Flame(days: 12, done: false))])
    let evening = Glance.flames(streak(12, played: false, endsIn: 1), now: noon)
    check("opened late, the end is said at once", evening[0].face.ends == noon + 3600 && evening.count == 2)
    var campus = Calendar(identifier: .gregorian)
    campus.timeZone = TimeZone(identifier: "America/New_York")!
    let end = Glance.Flame(days: 12, done: false, ends: campus.startOfDay(for: noon + 86_400))
    var west = campus
    west.timeZone = TimeZone(identifier: "America/Los_Angeles")!
    check("midnight is called midnight", end.line(campus) == "Ends at midnight")
    check("and on a phone away from campus, what it is there", end.line(west)?.hasPrefix("Ends at 9:00") == true)
    check("the days are said as people say them", Glance.Flame(days: 1, done: true).count == "1 day" && Glance.Flame(days: 2, done: true).count == "2 days")
    check("played, nothing is asked before midnight", Glance.nextFlame(streak(12, played: true), now: noon, chance: 0) == noon + 12 * 3600 + 60)
    check("the phones do not all ask at midnight", Glance.nextFlame(streak(12, played: true), now: noon, chance: 1) == noon + 12 * 3600 + 1860)
    check("not played, it is asked again in two hours", Glance.nextFlame(streak(12, played: false), now: noon, chance: 0) == noon + 2 * 3600)
    check("a day that is over is not asked about in the past", Glance.nextFlame(streak(12, played: false, endsIn: -1), now: noon, chance: 0) > noon)

    // Quad's battery. The server's clock is a minute ahead of the phone's.
    let server = (noon.timeIntervalSince1970 + 60) * 1000
    let filling = Glance.batteries(me(3, cap: 5, back: [server + 600_000, server + 300_000]), server: server, now: noon)
    check("a battery fills as its charges come back", filling.map(\.face.charges) == [3, 4, 5] && filling.map(\.at) == [noon, noon + 300, noon + 600])
    check("two at once are one moment", Glance.batteries(me(3, cap: 5, back: [server + 300_000, server + 300_000]), server: server, now: noon).map(\.face.charges) == [3, 5])
    check("it never holds more than it can", Glance.batteries(me(5, cap: 5, back: [server + 1]), server: server, now: noon).map(\.face) == [Glance.Battery(charges: 5, cap: 5)])
    check("one pixel is one", Glance.Battery(charges: 1, cap: 5).line == "1 pixel" && Glance.Battery(charges: 0, cap: 5).line == "0 pixels")

    // The room.
    let hours = Glance.hours("winter", now: noon, calendar: campus)
    check("the room is lit by day, and dark from five in winter", hours[0].face == .day && hours[1].face == .night && campus.component(.hour, from: hours[1].at) == 17)
    check("and there is a next morning", hours[2].face == .day && campus.component(.hour, from: hours[2].at) == 7)
    check("before dawn it is night", Glance.hours("winter", now: campus.startOfDay(for: noon) + 3600, calendar: campus)[0].face == .night)
    check("every picture of the room has a file of its own", Set(Glance.Shape.allCases.flatMap { shape in Glance.Hour.allCases.map { Glance.roomFile(shape, $0) } }).count == 4)

    // A tap.
    check("a widget opens its own page", Glance.doors.allSatisfy { Glance.door(Glance.link($0)) == $0 })
    for other in ["https://afterclass.example/daily", "afterclass:/settings", "afterclass://evil.example/daily", "afterclass:daily", "other:/daily"] {
        check("\(other) opens nothing", Glance.door(URL(string: other)!) == nil)
    }

    // What is handed over.
    func baked(_ name: String, _ value: String, _ domain: String) -> HTTPCookie {
        HTTPCookie(properties: [.name: name, .value: value, .domain: domain, .path: "/", .secure: "TRUE", .expires: noon + 86_400])!
    }
    let all = [baked("ac_session", "one", ".play.example"), baked("ac_visit", "1", ".play.example"), baked("wall", "w", "play.example"), baked("ac_session", "no", ".other.example"), baked("ac_session", "no", ".display.example")]
    let handed = Glance.crumbs(all, root: "play.example", walled: false)
    check("the widgets get the session and nothing else", handed.map(\.value) == ["one"])
    check("behind a wall, its pass too, and never another site's", Glance.crumbs(all, root: "play.example", walled: true).map(\.name) == ["ac_session", "ac_visit", "wall"])
    check("nobody signed in hands over nothing, wall or not", Glance.crumbs([all[1], all[2]], root: "play.example", walled: true).isEmpty)
    let back = handed.compactMap(\.cookie)
    check("a cookie survives the way over", Jar.header(back, for: URL(string: "https://quad.play.example/api/v1/canvas/current")!, now: noon) == "ac_session=one" && Jar.header(back, for: URL(string: "http://play.example/")!, now: noon) == nil)
    check("signing in as somebody else is noticed", Glance.turned(from: handed, to: []) && !Glance.turned(from: handed, to: handed) && Glance.turned(from: [], to: handed))
}
