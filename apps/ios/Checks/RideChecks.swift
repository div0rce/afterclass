// The bus to the room is the site's: its way, its sky, its route and every lamp of its sign (docs/IOS.md §1f).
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
    for sky in [Ride.Sky.day, .dusk, .night] {
        for name in [Ride.street(sky), Ride.bus(sky, .left), Ride.bus(sky, .right)] {
            check("\(name) is in the app", FileManager.default.fileExists(atPath: "apps/ios/Afterclass/Ride/\(name).png"))
        }
    }
}
