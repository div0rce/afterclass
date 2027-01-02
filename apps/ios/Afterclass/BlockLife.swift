// The bus, its stop and the people on the walks (docs/ROOM.md §2c), over the ground and behind the building. Where
// they go is `Rules/Life.swift`. Each is one small picture, and the phone's own animator moves it, so the block costs
// the app nothing while the room is dragged. With less motion asked for, the bus waits at its stop and everyone stands.
import UIKit

extension Life {
    static let kept: Life = {
        guard let file = Bundle.main.url(forResource: "Life", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let life = try? JSONDecoder().decode(Life.self, from: data)
        else { fatalError("Life.json is missing from the app") }
        return life
    }()
}

@MainActor
final class BlockLife {
    let layer = CALayer()

    private struct Shown: Equatable {
        let lot: HallLook.Lot
        let depth, under: Int
        let light: Sky.Light
        let weather: Sky.Weather
        let post, still: Bool
    }

    private var shown: Shown?

    init() { layer.anchorPoint = .zero }

    /// `post`: the campus board stands by the bus stop.
    func show(_ scene: World.Scene, post: Bool, still: Bool) {
        let next = Shown(lot: scene.look.lot, depth: scene.depth, under: scene.under, light: scene.light, weather: scene.weather, post: post, still: still)
        if shown == next { return }
        shown = next
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        let life = Life.kept, lot = next.lot
        func stand(_ sprite: Life.Sprite?, at spot: Life.Spot) -> CALayer? { sprite.map { Self.stand([$0], at: spot, next) } }

        for one in Life.walkers(lot, next.light, next.weather, depth: next.depth, under: next.under) {
            let steps = life.people[one.who % life.people.count][one.away ? 1 : 0]
            let walker = Self.stand(still ? [steps[0]] : steps, at: one.trip.from, next)
            let by = one.trip.by
            if still {
                // Nobody stands on the edge of the picture: they are out on the walk, one foot still.
                let share = 0.3 + one.begun * 0.5
                walker.setAffineTransform(CGAffineTransform(translationX: by.x * share, y: by.y * share))
            } else {
                let ends = [CGSize.zero, CGSize(width: by.x, height: by.y)]
                Self.go(walker, one.away ? ends.reversed() : ends, [0, 1], seen: [0, 1, 1, 0], [0, 0.04, 0.96, 1], seconds: one.takes, begun: one.begun)
            }
            layer.addSublayer(walker)
        }

        guard let bus = lot.bus, let street = Life.street(lot, depth: next.depth, under: next.under) else { return }
        let run = bus.run.rawValue, ride = Life.ride(bus, depth: next.depth, under: next.under)
        let kerb = [post ? stand(life.post[run], at: street.post) : nil, stand(life.stop[run], at: street.stop)].compactMap { $0 }
        let coach = stand(life.bus[run], at: ride.stop)
        if let coach, !still {
            let far = CGSize(width: -ride.in.x, height: -ride.in.y), gone = CGSize(width: ride.out.x, height: ride.out.y)
            Self.go(coach, [far, .zero, .zero, gone, gone], [0, 0.26, 0.46, 0.74, 1], seen: [0, 1, 1, 0, 0], [0, 0.03, 0.7, 0.74, 1], seconds: 34, begun: 0, curves: [
                CAMediaTimingFunction(controlPoints: 0.3, 0.45, 0.35, 1), CAMediaTimingFunction(name: .linear),
                CAMediaTimingFunction(controlPoints: 0.6, 0, 0.8, 0.6), CAMediaTimingFunction(name: .linear),
            ])
        }
        // On a road along the right face the shelter is behind the bus, on the other in front of it.
        let parts = coach.map { bus.run == .y ? kerb + [$0] : [$0] + kerb } ?? kerb
        parts.forEach(layer.addSublayer)
    }

    /// A drawing on its own spot of the ground; more than one is a walk, a step at a time.
    private static func stand(_ sprites: [Life.Sprite], at spot: Life.Spot, _ shown: Shown) -> CALayer {
        let first = sprites[0], layer = CALayer()
        layer.anchorPoint = .zero
        layer.frame = CGRect(x: spot.x - Double(first.ox), y: spot.y - Double(first.oy), width: Double(first.w), height: Double(first.h))
        layer.magnificationFilter = .nearest
        layer.minificationFilter = .nearest
        let pictures = sprites.compactMap { Life.paint($0, shown.light, shown.weather).picture }
        layer.contents = pictures.first
        if pictures.count > 1 {
            let step = CAKeyframeAnimation(keyPath: "contents")
            step.values = pictures
            step.calculationMode = .discrete
            step.duration = 0.56
            forever(step, on: layer, "step")
        }
        return layer
    }

    private static func go(_ layer: CALayer, _ places: [CGSize], _ times: [NSNumber], seen: [Double], _ seenAt: [NSNumber], seconds: Double, begun: Double, curves: [CAMediaTimingFunction]? = nil) {
        let way = CAKeyframeAnimation(keyPath: "transform.translation")
        (way.values, way.keyTimes, way.timingFunctions) = (places, times, curves)
        let fade = CAKeyframeAnimation(keyPath: "opacity")
        (fade.values, fade.keyTimes) = (seen, seenAt)
        for (move, key) in [(way, "way"), (fade, "seen")] {
            move.duration = seconds
            move.timeOffset = seconds * begun
            forever(move, on: layer, key)
        }
    }

    private static func forever(_ move: CAAnimation, on layer: CALayer, _ key: String) {
        move.repeatCount = .infinity
        // It goes on when the app has been away.
        move.isRemovedOnCompletion = false
        layer.add(move, forKey: key)
    }
}
