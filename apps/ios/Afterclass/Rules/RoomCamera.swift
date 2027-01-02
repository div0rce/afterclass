// Where the room is on the screen, and what a finger on it means (docs/ROOM.md §2, §2a): the view it opens
// with, how far it can be dragged and pinched, stepping back to the whole hall, coming in from another
// floor, and what is under a tap. The same numbers as the site (`useBoard` in room-scene.tsx); the way a
// flick runs on and an edge gives is the phone's own. Only Foundation, so the checks run all of it.
import Foundation

extension Room {
    /// Points to a cell, and where the drawing's top left corner is on the screen.
    struct Camera: Equatable {
        var k: Double
        var x: Double
        var y: Double

        /// Where a point of the screen is in the room, in cells from the back corner.
        func under(_ point: Dot, _ world: World) -> Dot { Dot(x: (point.x - x) / k - world.ox, y: (point.y - y) / k - world.oy) }
        /// Where the room's back corner is on the screen.
        func corner(_ world: World) -> Dot { Dot(x: x + world.ox * k, y: y + world.oy * k) }
    }

    /// The board a room is moved on: its screen, its drawing and how far along the building it reaches.
    struct Board: Equatable {
        /// A part of the drawing, in its own cells.
        struct Part: Equatable {
            var x0, y0, x1, y1: Double
        }

        var screen: Size
        var world: World
        /// How far past the room it may be dragged to look along the building, in cells.
        var up = 0.0
        var down = 0.0
        /// The whole hall, with some sky over it and the block in front of its door.
        var whole: Part

        /// The sky over the horizon that can be looked up at, in cells.
        static let skyUp = 84.0
        /// The keys over and under the view of the whole hall, in points.
        static let head = 76.0, foot = 132.0

        /// `bounds` is the box round the hall from the room's back corner, and `under` the storeys under the room.
        init(screen: Size, layout: Layout, floor: Int, under: Int, bounds: (x0: Double, y0: Double, x1: Double, y1: Double), horizon: Double) {
            let world = World(layout), over = Double(floor) * storey
            self.screen = screen
            self.world = world
            up = over + Self.skyUp
            down = Double(under) * storey
            whole = Part(x0: world.ox + bounds.x0 - 24, y0: world.oy + min(bounds.y0 - 24, -horizon - Self.skyUp) - over, x1: world.ox + bounds.x1 + 24, y1: world.oy + bounds.y1 + 48)
        }

        /// The view the room opens with.
        var home: Camera {
            let k = fit(screen, world)
            return Camera(k: k, x: (screen.w - world.w * k) / 2, y: (screen.h - world.h * k) * (screen.h > screen.w ? 0.5 : 0.42))
        }

        /// The view from across the street: the whole hall, clear of the keys over and under it.
        var away: Camera {
            let high = max(1, screen.h - Self.head - Self.foot)
            let k = min(screen.w / (whole.x1 - whole.x0), high / (whole.y1 - whole.y0))
            return Camera(k: k, x: (screen.w - (whole.x0 + whole.x1) * k) / 2, y: Self.head + (screen.h - Self.head - Self.foot - (whole.y1 - whole.y0) * k) / 2 - whole.y0 * k)
        }

        var closest: Double { home.k * 3 }
        var farthest: Double { min(home.k * 0.6, away.k) }

        /// Inside its zoom, with at least a third of the room, or of the floors in reach, on the screen.
        func clamped(_ camera: Camera) -> Camera {
            let k = min(closest, max(farthest, camera.k)), keep = 0.35
            let x = min(screen.w * (1 - keep), max(screen.w * keep - world.w * k, camera.x))
            let y = min(screen.h * (1 - keep) + up * k, max(screen.h * keep - (world.h + down) * k, camera.y))
            return Camera(k: k, x: x, y: y)
        }

        /// Past its edge the view gives, less the further it is pulled, as every scroll view on the phone does.
        func stretched(_ camera: Camera) -> Camera {
            let held = clamped(camera)
            func give(_ over: Double, _ side: Double) -> Double { over == 0 ? 0 : (1 - 1 / (abs(over) * 0.55 / side + 1)) * side * (over < 0 ? -1 : 1) }
            return Camera(k: held.k, x: held.x + give(camera.x - held.x, screen.w), y: held.y + give(camera.y - held.y, screen.h))
        }

        /// How far it was pulled to give so much: `stretched` the other way round.
        private func loosened(_ camera: Camera) -> Camera {
            let held = clamped(camera)
            func pull(_ given: Double, _ side: Double) -> Double { given == 0 ? 0 : (1 / (1 - min(0.99, abs(given) / side)) - 1) * side / 0.55 * (given < 0 ? -1 : 1) }
            return Camera(k: held.k, x: held.x + pull(camera.x - held.x, screen.w), y: held.y + pull(camera.y - held.y, screen.h))
        }

        /// The view under fingers that went so far and spread `by` so much about a point of the screen.
        func pulled(_ camera: Camera, dx: Double, dy: Double, by: Double, at point: Dot) -> Camera {
            let from = loosened(camera), k = min(closest, max(farthest, from.k * by)), ratio = k / from.k
            let was = Dot(x: point.x - dx, y: point.y - dy)
            return stretched(Camera(k: k, x: point.x - (was.x - from.x) * ratio, y: point.y - (was.y - from.y) * ratio))
        }

        /// Where the view starts when the room is come to from another floor: beside it by so many storeys, so
        /// the building stands still and the view travels.
        func start(from last: Int?, to floor: Int) -> Camera {
            var at = home
            at.y += Double(glide(to: floor, from: last)) * storey * at.k
            return at
        }
    }

    /// How a flick runs on: the speed left after so many seconds, and how far it has gone. A phone's scroll view keeps 0.998 of its speed every thousandth of a second.
    static func coast(_ speed: Double, _ seconds: Double) -> (speed: Double, gone: Double) {
        let keep = log(0.998) * 1000
        let left = exp(keep * seconds)
        return (speed * left, speed * (left - 1) / keep)
    }

    /// The site's curve for a view that travels, `cubic-bezier(0.2, 0.8, 0.2, 1)`: how far it is after a share of its time.
    static func ease(_ time: Double) -> Double {
        if time <= 0 { return 0 }
        if time >= 1 { return 1 }
        func on(_ a: Double, _ b: Double, _ t: Double) -> Double { 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t }
        var low = 0.0, high = 1.0
        for _ in 0 ..< 24 {
            let mid = (low + high) / 2
            if on(0.2, 0.2, mid) < time { low = mid } else { high = mid }
        }
        return on(0.8, 1, (low + high) / 2)
    }

    // MARK: What is under a tap

    enum Touch: Hashable {
        case piece(String)
        /// The nth stamp the short wall shows, or the one that counts the rest.
        case stamp(Int)
        case moreStamps
        case corkboard
        /// One of the things in the player's own room that open the rest of Afterclass.
        case thing(Door.Place)
        /// The loft's deck, looked under and back.
        case deck
        case tile(Dot)
        /// A friend's floor, so many storeys down.
        case floor(Int)
    }

    /// What a tap on the room means. `slack` is a thumb's, in cells: a small piece is reached a little beside it,
    /// but never through what is really under the thumb.
    static func touch(_ point: Dot, _ scene: Scene, homes: Set<Int>, slack: Double) -> Touch? {
        if let hit = standing(at: point, scene) { return hit }
        let near = slack > 0 ? standing(at: point, scene, slack: slack) : nil, things = scene.things.map { !$0.busy } ?? false
        let layout = scene.layout, long = cols * tile, short = layout.floorRows * tile
        if layout.loft, !scene.see {
            let on = Plane.floor(project(loft.x, loft.y, deckZ)).under(point)
            if on.x >= 0, on.y >= 0, on.x < loft.w * tile, on.y < loft.h * tile { return near ?? .deck }
        }
        let up = Dot(x: 0, y: -wallH)
        let side = Plane.short(up).under(point)
        if side.x >= 0, side.x < short, side.y >= 0, side.y < wallH {
            let shown = scene.stamps.count + (scene.more > 0 ? 1 : 0)
            // A stamp is 14 cells wide with 3 between, so the space between two goes to the nearer one.
            let hit = (0 ..< shown).first { n in
                let box = stampBox(n, layout)
                return side.x >= box.x - 1.5 && side.x < box.x + box.w + 1.5 && side.y >= box.y - 1.5 && side.y < box.y + box.h + 1.5
            }
            if let hit { return hit == scene.stamps.count ? .moreStamps : .stamp(hit) }
            return near
        }
        let wall = Plane.long(up).under(point)
        if wall.x >= 0, wall.x < long, wall.y >= 0, wall.y < wallH {
            if near == nil, wall.x >= board.x * tile, wall.x < (board.x + board.w) * tile, wall.y < (board.y + board.h) * tile { return things ? .thing(.board) : .corkboard }
            if near == nil, things, wall.x >= window.x * tile, wall.x < (window.x + window.w) * tile, wall.y >= window.y * tile, wall.y < (window.y + window.h) * tile { return .thing(.window) }
            return near
        }
        if let near { return near }
        if let tile = tile(at: point, layout) { return isFree(layout, scene.standing, tile.x, tile.y) ? .tile(tile) : nil }
        for (plane, width) in [(Plane.long(project(0, layout.floorRows)), long), (Plane.short(project(cols, 0)), short)] {
            let on = plane.under(point)
            if on.x >= 0, on.x < width, on.y >= 0 {
                let down = Int(on.y / storey) + 1
                return homes.contains(down) ? .floor(down) : nil
            }
        }
        return nil
    }
}
