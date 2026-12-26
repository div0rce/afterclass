// The bus to the room is the site's: its way, its sky, its route and every lamp of its sign (docs/IOS.md §1d).
import Foundation

private struct Rides: Decodable {
    struct Moment: Decodable {
        let at: Double
        let campus: String
        let zone: String?
        let sky: Ride.Sky
        let sign: String
    }
    struct Sign: Decodable {
        let sign: String
        let side: Ride.Side
        /// Each lit run's four corners, x then y.
        let runs: [[Double]]
    }
    struct Far: Decodable {
        let side: Ride.Side
        let x, y: Double
    }
    let moments: [Moment]
    let signs: [Sign]
    let far: [Far]
    let pullUp, driveOff, giveUp: Double
}

private func near(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 0.06 }
private func same(_ lit: [Ride.Point], _ run: [Double]) -> Bool {
    let flat = lit.flatMap { [$0.x, $0.y] }
    return flat.count == run.count && zip(flat, run).allSatisfy { near($0, $1) }
}

func rideChecks() {
    let bus: Ride.Art = read("apps/ios/Afterclass/Ride.json")
    let rides: Rides = read("apps/ios/Checks/ride.json")
    let wrong = rides.moments.filter { one in
        guard let campus = bus.campuses[one.campus] else { return true }
        let now = Date(timeIntervalSince1970: one.at)
        return Ride.sky(at: now, over: campus.place) != one.sky || campus.sign(at: now, zone: one.zone) != one.sign
    }
    check("the sky and the route are the site's at \(rides.moments.count) moments of a year", rides.moments.count > 100 && wrong.isEmpty)
    for one in rides.signs {
        let lit = bus.lamps(one.sign, one.side)
        check("\(one.sign) on a bus driving \(one.side.rawValue) is lit as on the site", !lit.isEmpty && lit.count == one.runs.count && zip(lit, one.runs).allSatisfy { same($0, $1) })
    }
    for one in rides.far {
        let far = bus.far(one.side)
        check("a bus driving \(one.side.rawValue) comes out of the end of the road", near(far.x, one.x) && near(far.y, one.y))
    }
    check("the bus takes as long as on the site", Ride.pullUp == rides.pullUp && Ride.driveOff == rides.driveOff && Ride.giveUp == rides.giveUp)
    check("the bus to the room drives right, and back left", Ride.side(from: .feed, to: .room) == .right && Ride.side(from: .arcade, to: .room) == .right && Ride.side(from: .room, to: .feed) == .left)
    // The filmed walk: a look every tenth of a second, at a tab the bus leaves for after so long.
    func stop(rides: Bool = true, leaves: Double, clears: Double = Ride.driveOff, skips: ClosedRange<Double>? = nil) -> (said: String, took: Double) {
        var stop = Ride.Stop(.room, rides: rides)
        var ticks = 0
        while true {
            let now = Double(ticks) / 10
            if skips?.contains(now) != true, !stop.look(at: now, gone: now >= leaves, over: rides && now < leaves + clears) { return (stop.said(bar: false), now) }
            ticks += 1
        }
    }
    let quick = stop(leaves: 0.7), slow = stop(leaves: 4.5), late = stop(leaves: Ride.giveUp), none = stop(rides: false, leaves: 0)
    check("a stop where the bus leaves soon is three seconds long", quick == ("room bare by bus (bus left at 0.7 s, stuck for 0.1 s)", 3))
    check("a slow tab is waited for, and then seen without the bus", slow == ("room bare by bus (bus left at 4.5 s, stuck for 0.1 s)", 5))
    check("a tab the bus gives up on has not been reached", late.said == "room bare and the bus still there (stuck for 0.1 s)" && late.took < Ride.giveUp)
    check("a stop with no ride says so", none == ("room bare (stuck for 0.1 s)", 3))
    let stays = stop(leaves: 0.7, clears: 60)
    check("a bus that drives off and never clears the screen does not pass", stays.said.hasPrefix("room bare and the bus still there") && stays.took < 5)
    let froze = stop(leaves: Ride.giveUp, skips: 4 ... 5.5)
    check("an app that stands still past the moment the bus gives up does not pass", froze.said == "room bare and the bus still there (stuck for 1.7 s)")
    for sky in [Ride.Sky.day, .dusk, .night] {
        for name in [Ride.street(sky), Ride.bus(sky, .left), Ride.bus(sky, .right)] {
            check("\(name) is in the app", FileManager.default.fileExists(atPath: "apps/ios/Afterclass/Ride/\(name).png"))
        }
    }
}
