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

    struct Point: Equatable {
        let x, y: Double
    }

    /// `Ride.json`, written from the site by native-ride.test.ts.
    struct Art: Decodable {
        struct Campus: Decodable {
            struct Home: Decodable {
                let zone, weekday, weekend: String
            }
            struct Place: Decodable {
                let lat, lon: Double
            }
            let timeZone: String?
            let place: Place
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

    /// The sky over campus now, by where the sun stands there (packages/core/src/room/sky.ts). Sunrise and sunset share one drawing.
    static func sky(at now: Date, over place: Art.Campus.Place) -> Sky {
        func rad(_ degrees: Double) -> Double { degrees * .pi / 180 }
        func deg(_ radians: Double) -> Double { radians * 180 / .pi }
        func turn(_ degrees: Double) -> Double { (degrees.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360) }
        // Since noon on 1 January 2000, in Greenwich.
        let days = now.timeIntervalSince1970 / 86_400 - 10_957.5
        let g = rad(357.528 + 0.9856003 * days)
        let along = rad(turn(280.46 + 0.9856474 * days + 1.915 * sin(g) + 0.02 * sin(2 * g)))
        let tilt = rad(23.439 - 0.0000004 * days)
        let north = asin(sin(tilt) * sin(along))
        let east = turn(deg(atan2(sin(along) * cos(tilt), cos(along))))
        // How far the sun is past its highest point, and how far it is up on each side of it. The air lifts it a little at the edge.
        let hour = turn(turn(280.46062 + 360.98564737 * days + place.lon) - east + 180) - 180
        let edge = (sin(rad(-0.833)) - sin(rad(place.lat)) * sin(north)) / (cos(rad(place.lat)) * cos(north))
        let left = deg(acos(max(-1, min(1, edge)))) - abs(hour)
        return left > 11.25 ? .day : left < -7.5 ? .night : .dusk
    }
}

extension Ride.Art.Campus {
    /// The campus's own clock; the phone's when the campus has none listed.
    var clock: TimeZone { timeZone.flatMap(TimeZone.init(identifier:)) ?? .current }

    /// The route on the sign. `zone` is the part of campus a player lives in, when it is known.
    func sign(at now: Date, zone: String? = nil) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = clock
        let day = calendar.component(.weekday, from: now)
        let home = homes.first { $0.zone == zone }
        return day == 1 || day == 7 ? home?.weekend ?? weekend : home?.weekday ?? weekday
    }
}

extension Ride {
    /// One stop of the filmed walk from tab to tab (`Rehearsal`). The app looks at itself many times a second, and
    /// this says how long to go on looking and what the stop came to.
    struct Stop {
        /// How long a thumb stays on a tab. While the bus waits for one it is longer, since the Mac that films is slow,
        /// but it ends before the bus gives up: by then the tab must have said by itself that it was there.
        static let stay = 3.0
        static let most = Ride.giveUp - 0.3
        /// How long the bus may take to be off the screen once it drives off, on the same slow Mac.
        static let clear = 2.0

        let tab: MainTab
        let rides: Bool
        /// When the bus drove off, in seconds from the tap.
        private(set) var left: Double?
        /// Whether the bus was still over the tab at the last look.
        private(set) var over = false
        /// The longest the app went without an answer.
        private(set) var stuck = 0.0
        private var last = 0.0

        init(_ tab: MainTab, rides: Bool) { (self.tab, self.rides) = (tab, rides) }

        /// False once the stop is over. `gone`: no bus is waiting for the tab. `over`: one is still on the screen, driving off or not.
        mutating func look(at seconds: Double, gone: Bool, over: Bool) -> Bool {
            self.over = over
            stuck = max(stuck, seconds - last)
            last = seconds
            if rides, gone, left == nil, seconds < Self.most { left = seconds }
            if rides, left == nil { return seconds < Self.most }
            // It is seen without the bus too, as a player sees it.
            if over, let left { return seconds < left + Self.clear }
            return seconds < max(Self.stay, (left ?? 0) + 0.5)
        }

        /// In brackets what was measured, which nothing is held to.
        func said(bar: Bool) -> String {
            let bus = !rides ? "" : left == nil || over ? " and the bus still there" : " by bus"
            let times = (left.map { [String(format: "bus left at %.1f s", $0)] } ?? []) + [String(format: "stuck for %.1f s", stuck)]
            return "\(tab.rawValue) \(bar ? "bar" : "bare")\(bus) (\(times.joined(separator: ", ")))"
        }
    }
}
