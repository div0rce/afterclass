// Fingers on the room (docs/ROOM.md §2, §5): which of them move the view, pinch it, slide the piece in hand
// or are only a tap, and how the view runs on when it is let go. A finger that comes down on the piece in
// hand has the piece, and the view stands still under it; any other finger has the view. Only Foundation,
// so the checks can put fingers down where a phone would.
import Foundation

extension Room {
    struct Hand {
        enum Means: Equatable {
            /// The view goes along, and grows this much about a point of the screen.
            case view(dx: Double, dy: Double, by: Double, at: Dot)
            /// The view is let go, at so many points a second.
            case letGo(dx: Double, dy: Double)
            case tap(Dot)
            /// The piece in hand is held this many points from where it was.
            case slide(Dot)
            /// It is let go there.
            case drop(Dot)
            /// The phone took the finger away: the piece goes back to where it was.
            case back
        }

        /// A finger may shake this many points and still be a tap.
        static let shake = 6.0
        /// Held this long without moving, a piece is picked up.
        static let hold = 0.3

        private enum Doing { case nothing, maybe, view, piece(Int, moved: Bool, grabbed: Bool), spent }

        private var doing = Doing.nothing
        private var fingers: [(id: Int, start: Dot, at: Dot)] = []
        /// Where the view was let go to lately, to tell how fast it was going.
        private var trail: [(time: Double, x: Double, y: Double)] = []

        var isEmpty: Bool { fingers.isEmpty }
        /// The one finger that has not moved yet, which may turn out to be holding a piece.
        var resting: Dot? { if case .maybe = doing, fingers.count == 1 { fingers[0].start } else { nil } }

        /// `onPiece`: the finger came down on the piece in hand. `caught`: on a view that was still running on, which it only stops.
        mutating func down(_ id: Int, _ at: Dot, onPiece: Bool, caught: Bool = false) {
            // One finger has the piece: a second one on the glass is neither a slide nor a pinch.
            if case .piece = doing { return }
            fingers.append((id, at, at))
            if fingers.count == 1 {
                doing = caught ? .view : onPiece ? .piece(id, moved: false, grabbed: false) : .maybe
            } else {
                doing = .view
            }
            trail = []
        }

        /// The finger that rested on a piece has it now.
        mutating func grab() {
            if resting != nil { doing = .piece(fingers[0].id, moved: false, grabbed: true) }
        }

        mutating func move(_ moved: [(id: Int, at: Dot)], _ time: Double) -> Means? {
            let was = fingers
            for (id, at) in moved { if let i = fingers.firstIndex(where: { $0.id == id }) { fingers[i].at = at } }
            switch doing {
            case .nothing, .spent: return nil
            case .piece(let id, let already, let grabbed):
                guard let finger = fingers.first(where: { $0.id == id }) else { return nil }
                let gone = Dot(x: finger.at.x - finger.start.x, y: finger.at.y - finger.start.y)
                if !already, hypot(gone.x, gone.y) < Self.shake { return nil }
                doing = .piece(id, moved: true, grabbed: grabbed)
                return .slide(gone)
            case .maybe:
                guard let finger = fingers.first, hypot(finger.at.x - finger.start.x, finger.at.y - finger.start.y) >= Self.shake else { return nil }
                doing = .view
                // From here on, so the view does not jump by what the finger shook.
                return go(from: [finger.at], to: [finger.at], time)
            case .view:
                return go(from: was.map(\.at), to: fingers.map(\.at), time)
            }
        }

        private mutating func go(from: [Dot], to: [Dot], _ time: Double) -> Means {
            func middle(_ dots: [Dot]) -> Dot { Dot(x: dots.reduce(0) { $0 + $1.x } / Double(dots.count), y: dots.reduce(0) { $0 + $1.y } / Double(dots.count)) }
            func spread(_ dots: [Dot], _ about: Dot) -> Double { dots.reduce(0) { $0 + hypot($1.x - about.x, $1.y - about.y) } / Double(dots.count) }
            let (a, b) = (middle(from), middle(to))
            let was = spread(from, a), by = from.count > 1 && was > 1 ? spread(to, b) / was : 1
            let last = trail.last ?? (time, 0, 0)
            trail.append((time, last.x + b.x - a.x, last.y + b.y - a.y))
            trail.removeAll { $0.time < time - 0.1 }
            return .view(dx: b.x - a.x, dy: b.y - a.y, by: by, at: b)
        }

        mutating func up(_ id: Int, _ time: Double) -> Means? {
            guard let i = fingers.firstIndex(where: { $0.id == id }) else { return nil }
            let finger = fingers.remove(at: i)
            defer { if fingers.isEmpty { doing = .nothing } }
            switch doing {
            case .nothing, .spent: return nil
            case .maybe: return .tap(finger.start)
            case .piece(_, let moved, let grabbed):
                doing = .spent
                if moved { return .drop(Dot(x: finger.at.x - finger.start.x, y: finger.at.y - finger.start.y)) }
                // Picked up and let go again, it stays in hand.
                return grabbed ? nil : .tap(finger.start)
            case .view:
                // The fingers still down go on with it from where they are.
                guard fingers.isEmpty else {
                    trail = []
                    return nil
                }
                let lately = trail.filter { $0.time >= time - 0.1 }
                guard let first = lately.first, let last = lately.last, last.time - first.time > 0.008 else { return .letGo(dx: 0, dy: 0) }
                let took = last.time - first.time
                return .letGo(dx: (last.x - first.x) / took, dy: (last.y - first.y) / took)
            }
        }

        /// The phone took the fingers away: a call, or a swipe back from the edge.
        mutating func cancel() -> Means? {
            defer { (doing, fingers, trail) = (.nothing, [], []) }
            switch doing {
            case .piece(_, moved: true, _): return .back
            case .view: return .letGo(dx: 0, dy: 0)
            default: return nil
            }
        }
    }

    // MARK: A view that moves by itself

    /// The view on its way somewhere without a finger on it, as a place for every moment.
    enum Drift {
        /// Along the site's curve, in so many seconds.
        case travel(from: Camera, to: Camera, seconds: Double)
        /// Let go at this speed: it runs on until it is spent, and comes back from past an edge.
        case flick(from: Camera, dx: Double, dy: Double)

        /// Where the view is after so long, and whether it has come to rest there.
        func at(_ time: Double, _ board: Board) -> (camera: Camera, done: Bool) {
            switch self {
            case .travel(let from, let to, let seconds):
                return time >= seconds ? (to, true) : (Camera.travel(from, to, ease(time / seconds), board.world), false)
            case .flick(let from, let dx, let dy):
                let reach = board.reach(from.k)
                let (x, over) = Self.along(from.x, dx, reach.x, time), (y, spent) = Self.along(from.y, dy, reach.y, time)
                return (Camera(k: from.k, x: x, y: y), over && spent)
            }
        }

        /// One side of a flick: it slows down as a scroll view does, and past an edge a spring brings it back to it.
        private static func along(_ from: Double, _ speed: Double, _ edge: ClosedRange<Double>, _ time: Double) -> (Double, Bool) {
            func spring(_ at: Double, _ speed: Double, _ rest: Double, _ time: Double) -> (Double, Bool) {
                let stiff = 13.0, off = at - rest, pull = speed + stiff * off
                let left = (off + pull * time) * exp(-stiff * time)
                return time > 0.15 && abs(left) < 0.25 ? (rest, true) : (rest + left, false)
            }
            guard edge.contains(from) else { return spring(from, speed, min(edge.upperBound, max(edge.lowerBound, from)), time) }
            if abs(speed) < 20 { return (from, true) }
            let rest = speed > 0 ? edge.upperBound : edge.lowerBound
            if let meets = runs(rest - from, at: speed), time > meets { return spring(rest, coast(speed, meets).speed, rest, time - meets) }
            let now = coast(speed, time)
            return (from + now.gone, abs(now.speed) < 12)
        }
    }

    /// How long a flick takes to go so far, or nil when it is spent before.
    private static func runs(_ far: Double, at speed: Double) -> Double? {
        let whole = coast(speed, 60).gone, share = far / whole
        return share < 1 ? log(1 - share) / (log(0.998) * 1000) : nil
    }
}

extension Room.Camera {
    /// Part of the way from one view to another. The size changes by the same share at every moment, about the
    /// room itself, so a view that comes nearer does not swing.
    static func travel(_ a: Self, _ b: Self, _ share: Double, _ world: Room.World) -> Self {
        let k = a.k * pow(b.k / a.k, share)
        let (from, to) = (a.corner(world), b.corner(world))
        let corner = Room.Dot(x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share)
        return Self(k: k, x: corner.x - world.ox * k, y: corner.y - world.oy * k)
    }
}

extension Room.Board {
    /// How far the drawing's corner may be on the screen at a size: past these the view gives and comes back.
    func reach(_ k: Double) -> (x: ClosedRange<Double>, y: ClosedRange<Double>) {
        let far = 1e9
        let low = clamped(Room.Camera(k: k, x: -far, y: -far)), high = clamped(Room.Camera(k: k, x: far, y: far))
        return (min(low.x, high.x) ... max(low.x, high.x), min(low.y, high.y) ... max(low.y, high.y))
    }

    /// The view when the player goes from a room on one floor to one on another: the building stays where it is
    /// on the screen, and the view then travels to the new room. More than two floors away it comes from two.
    func onward(_ corner: Room.Dot, _ k: Double, from last: Int, to floor: Int) -> Room.Camera {
        let storeys = floor - last
        guard abs(storeys) <= 2 else { return start(from: last, to: floor) }
        return Room.Camera(k: k, x: corner.x - world.ox * k, y: corner.y + Double(storeys) * Room.storey * k - world.oy * k)
    }
}
