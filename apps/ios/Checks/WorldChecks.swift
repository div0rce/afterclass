// The world round a room comes out of the app as the site draws it, cell for cell (docs/IOS.md §1f). The
// halls, the pictures and the places to match are world.json, written by native-world.test.ts.
import Foundation

private struct WorldChecks: Decodable {
    struct Named: Decodable {
        let id: String
        let look: HallLook
    }
    struct Shot: Decodable {
        struct Told: Decodable {
            let depth: Int
            let under: Int
            let homes: Set<Int>
            let whole: Bool
            let season: Sky.Season
            let light: Sky.Light
            let weather: Sky.Weather
            let white: Bool
        }
        struct Frame: Decodable {
            let w, h, ox, oy, horizon: Int
        }
        let hall: String
        let scene: Told
        let frame: Frame
        let print: UInt32
    }
    struct Home: Decodable {
        let hall: String
        let under, down, at, w, h, top: Int
    }
    struct Box: Decodable {
        let hall: String
        let depth, under: Int
        let x0, y0, x1, y1: Double
    }
    struct Street: Decodable {
        struct Spot: Decodable { let x, y: Double }
        struct Spots: Decodable { let stop, post: Spot }
        struct Trip: Decodable { let x, y, dx, dy: Double }
        struct Bus: Decodable {
            let stop: Spot
            let `in`, out: Trip
        }
        struct Walker: Decodable {
            let who: Int
            let away: Bool
            let takes, begun: Double
            let trip: Trip
        }
        let hall: String
        let depth, under: Int
        let light: Sky.Light
        let weather: Sky.Weather
        let spots: Spots?
        let bus: Bus?
        let walkers: [Walker]
    }
    struct Lit: Decodable {
        let light: Sky.Light
        let weather: Sky.Weather
        let bus: [Rgb]
    }
    struct Over: Decodable {
        let sky: Sky
        let ground: UInt32
        let puff: String
        let falling: String?
    }
    struct View: Decodable {
        struct Corners: Decodable {
            let x0, y0, x1, y1: Double
        }
        struct Hung: Decodable {
            let x, scale, span: Double
        }
        struct Spot: Decodable {
            let at: Double
            let x, y: Int
        }
        let seen: Corners
        let squares: [[Int]]
        let over: Hung
        let spots: [Spot]
    }
    struct Moon: Decodable {
        let phase: Double
        let rows: [Far.Run]
    }
    let halls: [Named]
    let shots: [Shot]
    let homes: [Home]
    let street: [Street]
    let inks: [Lit]
    let bounds: [Box]
    let grounds: [Over]
    let views: [View]
    let moons: [Moon]
}
/// FNV-1a over a painting's size and bytes, as native-world.test.ts works it out.
private func sum(_ painting: Painting) -> UInt32 {
    var h: UInt32 = 0x811C9DC5
    func take(_ byte: Int) { h = (h ^ UInt32(byte)) &* 0x01000193 }
    for n in [painting.w & 255, painting.w >> 8, painting.h & 255, painting.h >> 8] { take(n) }
    for byte in painting.bytes { take(Int(byte)) }
    return h
}

func worldChecks() {
    let world: WorldChecks = read("apps/ios/Checks/world.json")
    let looks = Dictionary(uniqueKeysWithValues: world.halls.map { ($0.id, $0.look) })
    let wrong = world.shots.filter { shot in
        let told = shot.scene
        let scene = World.Scene(look: looks[shot.hall]!, depth: told.depth, under: told.under, homes: told.homes, whole: told.whole, season: told.season, light: told.light, weather: told.weather, white: told.white)
        let frame = World.Frame(w: shot.frame.w, h: shot.frame.h, ox: shot.frame.ox, oy: shot.frame.oy, horizon: shot.frame.horizon)
        return sum(World(scene).draw(frame)) != shot.print
    }
    check("\(world.shots.count) pictures of \(looks.count) halls come out as the site draws them", looks.count > 1 && world.shots.count > 5 * looks.count && wrong.isEmpty)
    for shot in wrong.prefix(12) { print("      \(shot.hall) \(shot.scene.season) \(shot.scene.light) \(shot.scene.weather) at \(shot.frame.ox), \(shot.frame.oy)") }
    check("a friend looks out of the window the site has them at", world.homes.count > 2 * looks.count && world.homes.allSatisfy { home in
        World.home(looks[home.hall]!, under: home.under, down: home.down) == World.Home(at: home.at, w: home.w, h: home.h, top: home.top)
    })
    check("the bus, its stop and the people on the walks are where the site has them", world.street.count == looks.count && world.street.contains { $0.bus != nil && !$0.walkers.isEmpty } && world.street.allSatisfy { one in
        let lot = looks[one.hall]!.lot
        func at(_ a: Life.Spot, _ x: Double, _ y: Double) -> Bool { abs(a.x - x) < 1e-6 && abs(a.y - y) < 1e-6 }
        let street = Life.street(lot, depth: one.depth, under: one.under), ride = lot.bus.map { Life.ride($0, depth: one.depth, under: one.under) }
        let out = Life.walkers(lot, one.light, one.weather, depth: one.depth, under: one.under)
        return (street == nil) == (one.spots == nil) && (street == nil || at(street!.stop, one.spots!.stop.x, one.spots!.stop.y) && at(street!.post, one.spots!.post.x, one.spots!.post.y))
            && (ride == nil || at(ride!.stop, one.bus!.stop.x, one.bus!.stop.y) && at(ride!.in, one.bus!.in.dx, one.bus!.in.dy) && at(ride!.out, one.bus!.out.dx, one.bus!.out.dy))
            && out.count == one.walkers.count && zip(out, one.walkers).allSatisfy { $0.who == $1.who && $0.away == $1.away && $0.takes == $1.takes && abs($0.begun - $1.begun) < 1e-9 && at($0.trip.from, $1.trip.x, $1.trip.y) && at($0.trip.by, $1.trip.dx, $1.trip.dy) }
    })
    let life: Life = read("apps/ios/Afterclass/Life.json")
    check("they take the light of the hour as the site's do", world.inks.allSatisfy { lit in life.bus["x"]!.layers.map { Life.ink($0, lit.light, lit.weather) } == lit.bus })
    check("there is a drawing of each, coming and going, a step at a time", ["x", "y"].allSatisfy { life.bus[$0] != nil && life.stop[$0] != nil && life.post[$0] != nil } && life.people.count > 3 && life.people.allSatisfy { $0.count == 2 && $0.allSatisfy { $0.count == 2 } })
    let bus = life.bus["y"]!, painted = Life.paint(bus, .day, .clear)
    check("and it is painted whole", painted.bytes.count == bus.w * bus.h * 4 && stride(from: 3, to: painted.bytes.count, by: 4).filter { painted.bytes[$0] == 255 }.count == bus.layers.flatMap(\.runs).reduce(0) { $0 + $1[2] })
    check("a building's outline is the site's", world.bounds.allSatisfy { box in
        World.bounds(looks[box.hall]!, depth: box.depth, under: box.under) == (box.x0, box.y0, box.x1, box.y1)
    })
    check("so are the plain ground, the clouds' color and what falls", world.grounds.allSatisfy { over in
        World.ground(over.sky.season, over.sky.light, over.sky.air, white: over.sky.snowy) == over.ground && over.sky.puff == over.puff && over.sky.falling == over.falling
    })
    check("the sun and moon stand where the site has them, and the same squares are drawn", world.views.allSatisfy { view in
        let seen = Seen(x0: view.seen.x0, y0: view.seen.y0, x1: view.seen.x1, y1: view.seen.y1)
        let far = Far(seen)
        let squares = seen.squares.map { [$0.x, $0.y] }.sorted { ($0[1], $0[0]) < ($1[1], $1[0]) }
        return squares == view.squares && far.x == view.over.x && far.scale == view.over.scale && far.span == view.over.span
            && view.spots.allSatisfy { far.spot($0.at) == ($0.x, $0.y) }
    })
    check("the moon has the site's shape on every night", world.moons.allSatisfy { Far.moon($0.phase, r: 9) == $0.rows })

    let skies: SkyArt = read("apps/ios/Afterclass/World.json")
    check("the sky has colors for every hour, and something for each thing that falls", ["dawn", "day", "dusk", "night"].allSatisfy { skies.bands[$0]?.sky.count == 4 && skies.bands[$0]?.dull.count == 4 } && ["rain", "snow", "petals", "leaves"].allSatisfy { skies.falls[$0] != nil })
    check("a path of the site's is read step by step", Runs.steps("M5 -4h4v1h-4z") == [.move(5, -4), .line(9, -4), .line(9, -3), .line(5, -3), .close])
    // A square is a piece of the whole picture, so two of them meet without a seam.
    let plain = World.Scene(look: skies.plain, depth: 80, under: 3, season: .summer, light: .day, weather: .clear)
    let left = World(plain).square(-1, 0), right = World(plain).square(0, 0)
    let side = World.square + World.lap
    check("two squares meet without a seam", left.w == side && (0 ..< side).allSatisfy { y in
        (0 ..< World.lap).allSatisfy { x in
            let a = (y * side + World.square + x) * 4, b = (y * side + x) * 4
            return left.bytes[a ..< a + 4].elementsEqual(right.bytes[b ..< b + 4])
        }
    })
    let newer = try? JSONDecoder().decode(HallLook.Wall.self, from: Data(##"{"kind":"slate","color":"#112233","light":"#112233","dark":"#112233","line":"#112233"}"##.utf8))
    check("a wall this app has not heard of is a plain one", newer?.kind == .smooth)
}
