// The rules of the bus ride to a player's room: which way the bus drives, the sky over campus, what its
// sign reads and where the sign's lamps land in the drawing. The same as the site's (ride-scene.tsx,
// `skyAt` and `busSign` in @quad/core), and held to it by apps/ios/Checks. Only Foundation in here.
import Foundation

enum Ride {
    enum Side: String, Decodable { case left, right }
    enum Sky: String, Decodable { case day, dusk, night }

    /// How long the bus takes to pull up, and to leave (motion.tsx). The tab it goes to loads underneath.
    static let pullUp = 0.52
    static let driveOff = 0.32
    /// A tab that never says it is there is not left under the street.
    static let giveUp = 5.0
    /// Without a ride: the slide of the last few points, and how long the screen before may stand in for a page that has not drawn yet.
    static let step = 0.18
    static let patience = 0.3

    /// Toward a tab further right, the new screen comes from the right.
    static func side(from: MainTab, to: MainTab) -> Side {
        let all = MainTab.allCases
        return all.firstIndex(of: to)! > all.firstIndex(of: from)! ? .right : .left
    }

    /// What is left of a drawing's file name: one empty street to a sky, and the bus each way.
    static func street(_ sky: Sky) -> String { "ride-\(sky.rawValue)-phone" }
    static func bus(_ sky: Sky, _ side: Side) -> String { "\(street(sky))-\(side.rawValue)" }

    /// Where a campus is, in degrees: north and east are positive.
    struct Place: Decodable {
        let lat, lon: Double
    }

    struct Point: Equatable {
        let x, y: Double
    }

    /// `Ride.json`, written from the site by native-ride.test.ts.
    struct Art: Decodable {
        struct Campus: Decodable {
            struct Home: Decodable {
                let zone, weekday, weekend: String
            }
            let timeZone: String?
            let place: Place?
            let weekday, weekend: String
            let homes: [Home]
        }
        struct Camera: Decodable {
            let eye, forward, right, up: [Double]
            let top, lampH, lampW, rowW: Double
        }
        /// The drawing's own size, one of its pixels to a point, and how long its lens is.
        let w, h, lens: Double
        let camera: Camera
        /// Seven rows of five lamps to a letter; "1" is lit.
        let letters: [String: [String]]
        /// The campuses with buses, by slug.
        let campuses: [String: Campus]

        /// The point the street runs to: the bus grows out of it.
        func far(_ side: Side) -> Point {
            let x = w / 2 - camera.right[0] / camera.forward[0] * lens
            return Point(x: side == .left ? w - x : x, y: h / 2 - camera.up[0] / camera.forward[0] * lens)
        }

        /// The lit lamps of a sign, each run of them as four corners in the drawing.
        func lamps(_ sign: String, _ side: Side) -> [[Point]] {
            let columns = Double(sign.count * 6 - 1)
            let lampW = min(camera.lampW, camera.rowW / columns)
            func at(_ column: Int, _ row: Int) -> Point {
                let along = Double(column) * lampW - columns * lampW / 2
                return place(side == .left ? along : -along, camera.top - Double(row) * camera.lampH, side)
            }
            var runs: [[Point]] = []
            for (i, letter) in sign.enumerated() {
                for (v, row) in (letters[String(letter)] ?? []).enumerated() {
                    // Lamps side by side are one run, so no seam shows between them.
                    var start: Int?
                    for (u, lamp) in (row + "0").enumerated() {
                        if lamp == "1" {
                            if start == nil { start = u }
                        } else if let first = start {
                            let from = i * 6 + first, to = i * 6 + u
                            runs.append([at(from, v), at(to, v), at(to, v + 1), at(from, v + 1)])
                            start = nil
                        }
                    }
                }
            }
            return runs
        }

        /// How far forward the nose stands at a height and a distance from its middle: the curve the drawing uses.
        private func nose(_ y: Double, _ z: Double) -> Double {
            let a = abs(y) / 1.3
            return -0.09 * a * a - 0.2 * pow(a, 9) - 0.11 * (z - 1.2) - 0.12 * pow(max(0, z - 2.3), 2)
        }

        /// Where a point of the nose lands in the drawing.
        private func place(_ y: Double, _ z: Double, _ side: Side) -> Point {
            let d = [nose(y, z) - camera.eye[0], y - camera.eye[1], z - camera.eye[2]]
            func along(_ axis: [Double]) -> Double { d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2] }
            let deep = along(camera.forward)
            let x = w / 2 - along(camera.right) / deep * lens
            return Point(x: side == .left ? w - x : x, y: h / 2 - along(camera.up) / deep * lens)
        }
    }

    /// The light over campus now, as the site works it out (packages/core/src/room/sky.ts): by how far the sun
    /// is from rising or setting there. Sunrise and sunset share one drawing.
    static func sky(at now: Date, over place: Place) -> Sky {
        func rad(_ deg: Double) -> Double { deg * .pi / 180 }
        func deg(_ rad: Double) -> Double { rad * 180 / .pi }
        func turn(_ d: Double) -> Double { (d.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360) }
        // Days since noon on 1 January 2000, in Greenwich.
        let days = now.timeIntervalSince1970 / 86_400 - 10_957.5
        let g = rad(357.528 + 0.9856003 * days)
        let along = rad(turn(280.46 + 0.9856474 * days + 1.915 * sin(g) + 0.02 * sin(2 * g)))
        let tilt = rad(23.439 - 0.0000004 * days)
        let north = asin(sin(tilt) * sin(along))
        let ra = turn(deg(atan2(sin(along) * cos(tilt), cos(along))))
        // How far the sun is past its highest point, in degrees of the sky's turn, and how many it is up on each side of it.
        let hour = turn(turn(280.46062 + 360.98564737 * days + place.lon) - ra + 180) - 180
        let half = deg(acos(max(-1, min(1, (sin(rad(-0.833)) - sin(rad(place.lat)) * sin(north)) / (cos(rad(place.lat)) * cos(north))))))
        let toEdge = half - abs(hour)
        return toEdge > 11.25 ? .day : toEdge < -7.5 ? .night : .dusk
    }
}

extension Ride.Art.Campus {
    /// The campus's own clock; the phone's when the campus has none listed.
    var clock: TimeZone { timeZone.flatMap(TimeZone.init(identifier:)) ?? .current }

    /// The sky over it now. A campus that does not say where it is gets the one the site gives it.
    func sky(at now: Date) -> Ride.Sky { Ride.sky(at: now, over: place ?? Ride.Place(lat: 40, lon: 0)) }

    /// The route on the sign. `zone` is the part of campus a player lives in, when it is known.
    func sign(at now: Date, zone: String? = nil) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = clock
        let day = calendar.component(.weekday, from: now)
        let home = homes.first { $0.zone == zone }
        return day == 1 || day == 7 ? home?.weekend ?? weekend : home?.weekday ?? weekday
    }
}
