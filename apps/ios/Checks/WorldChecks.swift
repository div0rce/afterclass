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
        let storey, floors, face, width: Int
        let at: [Int]
        let w, h, top: Int
    }
    struct Box: Decodable {
        let hall: String
        let depth, under: Int
        let x0, y0, x1, y1: Double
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
    check("a friend's windows are where the site has them", world.homes.allSatisfy { home in
        let own = World.home(looks[home.hall]!, storey: home.storey, floors: home.floors, face: home.face, width: home.width)
        return own.at == home.at && own.w == home.w && own.h == home.h && own.top == home.top
    })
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
