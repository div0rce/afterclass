// Quad's war, for the arcade's stage and the feed's week card: a simulation of the game, never the campus's own
// board (docs/FRONTEND.md §4a). A port of apps/web/src/components/campus-territories.ts; apps/ios/Checks fights
// the same wars here and compares them with the site's, pixel for pixel. Only Foundation in here.
import Foundation

/// Nothing is ever stamped. Every painter is on one side, and paints one pixel in one of Quad's colors and then
/// waits out Quad's cooldown. Everything seen on the board comes of that.
final class Mural {
    static let width = 256
    static let height = 160
    private static let count = width * height
    /// Quad's shortest cooldown, as the game itself has it. Nobody here paints faster.
    static let cooldownMs = 5 * 60000
    static let painters = 1500
    /// The board's own time runs this much faster than the clock on the wall.
    static let speed = 120.0
    private static let turnMs = Double(cooldownMs / painters)
    /// How long the war has been going when a board opens, in turns.
    static let history = 72 * painters

    private static let nobody: UInt8 = 255
    /// The kinds of drawing that are a picture and no words: the board has room for a few of each.
    private static let pictures = ["afterclass", "gaming", "cute"]

    private enum Kind { case art, flag, swarm }

    /// One side. A drawing has a plan (`cells`, `inks`); a flag has a pattern; the swarm has only its color.
    private final class Side {
        let id: UInt8
        let kind: Kind
        let name: String
        var cells: [Int] = []
        var inks: [UInt8] = []
        var at: (Int, Int) -> UInt8 = { _, _ in 0 }
        /// How many hands turn up, against the others.
        var pull: Int
        /// The turn its raid, or its time on the board, is over. 0: no end to it.
        var until = 0
        var raiding = false
        var x0 = 0, y0 = 0, x1 = 0, y1 = 0

        init(_ id: UInt8, _ kind: Kind, _ name: String, _ pull: Int) {
            self.id = id
            self.kind = kind
            self.name = name
            self.pull = pull
        }

        func stand(_ x: Int, _ y: Int) { (x0, y0, x1, y1) = (x, y, x + 1, y + 1) }
    }

    /// Row by row, red in the lowest byte of each: the board as the screen takes it.
    private(set) var pixels = [UInt32](repeating: MuralArt.palette[0], count: count)
    private(set) var turn = 0
    private(set) var raids = 0

    private let lots: MuralArt.Lots
    private var board = [UInt8](repeating: 0, count: count)
    /// Whose hand was last on a pixel; whose drawing it belongs to; who is fighting them for it.
    private var hand = [UInt8](repeating: nobody, count: count)
    private var holder = [UInt8](repeating: nobody, count: count)
    private var raider = [UInt8](repeating: nobody, count: count)
    private var sides = [Side?](repeating: nil, count: 96)
    private var member = [UInt8](repeating: nobody, count: painters)
    private var pulls = 0
    private var carry = 0.0

    /// Lots that fall the same way every time: the same `seed`, the same board.
    static func seeded(_ seed: UInt32) -> MuralArt.Lots {
        var seed = seed
        return {
            seed = seed &* 1_664_525 &+ 1_013_904_223
            return Double(seed) / 4_294_967_296
        }
    }

    /// The war as it stands when a screen opens, hours old. Moving, every visit gets a war of its own. Held
    /// still, it is one board, the same on every visit.
    static func opened(still: Bool) -> Mural {
        let mural = Mural(seeded(still ? 14 : UInt32.random(in: 0 ... .max)))
        mural.play(history)
        return mural
    }

    init(_ lots: @escaping MuralArt.Lots) {
        self.lots = lots
        // The flags go in first, each from a place of its own.
        for (n, flag) in (MuralArt.flags + MuralArt.flags).enumerated() {
            let x = (n * 7 % 20 % 5) * 51 + lot(51), y = n * 7 % 20 / 5 * 40 + lot(40)
            guard let side = add(.flag, flag.name, 3000 + lot(3000)) else { continue }
            side.at = flag.at
            side.stand(x, y)
            hand[y * Self.width + x] = side.id
        }
    }

    private func lot(_ n: Int) -> Int { Int(lots() * Double(n)) }

    var onBoard: [String] { sides.compactMap { $0?.name } }

    // MARK: Sides.

    private func side(_ id: UInt8) -> Side? { id == Self.nobody ? nil : sides[Int(id)] }

    private func add(_ kind: Kind, _ name: String, _ pull: Int) -> Side? {
        guard let id = sides.firstIndex(where: { $0 == nil }) else { return nil }
        pulls += pull
        let side = Side(UInt8(id), kind, name, pull)
        sides[id] = side
        return side
    }

    /// A side turns up in other numbers.
    private func rally(_ side: Side, _ pull: Int) {
        pulls += pull - side.pull
        side.pull = pull
    }

    /// A side goes home. What it painted stays where it is until somebody paints over it.
    private func leave(_ side: Side) {
        let id = side.id
        for i in 0 ..< Self.count {
            if holder[i] == id {
                holder[i] = raider[i]
                raider[i] = Self.nobody
            }
            if raider[i] == id { raider[i] = Self.nobody }
            if hand[i] == id { hand[i] = Self.nobody }
        }
        for p in member.indices where member[p] == id { member[p] = Self.nobody }
        pulls -= side.pull
        sides[Int(id)] = nil
    }

    /// How many of the four pixels next to one were last painted by a side.
    private func beside(_ c: Int, _ id: UInt8) -> Int {
        let x = c % Self.width
        return (x < Self.width - 1 && hand[c + 1] == id ? 1 : 0) + (x > 0 && hand[c - 1] == id ? 1 : 0)
            + (c + Self.width < Self.count && hand[c + Self.width] == id ? 1 : 0) + (c >= Self.width && hand[c - Self.width] == id ? 1 : 0)
    }

    private func kept(_ side: Side) -> Int { side.cells.reduce(0) { $0 + (holder[$1] == side.id ? 1 : 0) } }

    /// A drawing's plan, set down at a place: where each pixel goes and in which color.
    private func plan(_ work: MuralArt.Work, _ pad: MuralArt.Pad, _ x: Int, _ y: Int, _ pull: Int, _ turn: Int) -> Side? {
        var cells: [Int] = [], inks: [UInt8] = []
        for j in 0 ..< pad.h {
            for i in 0 ..< pad.w {
                let c = pad.px[j * pad.w + i]
                if c != MuralArt.clear {
                    cells.append((y + j) * Self.width + x + i)
                    inks.append(c)
                }
            }
        }
        guard let side = add(.art, work.name, cells.count * pull) else { return nil }
        (side.cells, side.inks) = (cells, inks)
        for c in cells {
            if holder[c] == Self.nobody {
                holder[c] = side.id
            } else if raider[c] == Self.nobody {
                raider[c] = side.id
                side.raiding = true
                side.until = turn + Self.painters * (5 + lot(5))
            }
        }
        return side
    }

    /// How much of a drawing at a place would lie on ground nobody draws on, and how much on somebody's drawing.
    private func ground(_ pad: MuralArt.Pad, _ x: Int, _ y: Int) -> (free: Int, taken: Int) {
        var free = 0, taken = 0
        for j in 0 ..< pad.h {
            for i in 0 ..< pad.w where pad.px[j * pad.w + i] != MuralArt.clear {
                if holder[(y + j) * Self.width + x + i] == Self.nobody { free += 1 } else { taken += 1 }
            }
        }
        return (free, taken)
    }

    /// A new side picks its ground: out of `tries` places, where it gets the most room, or the best fight.
    private func found(_ work: MuralArt.Work, tries: Int, fight: Bool, _ turn: Int) {
        let pad = work.make(lots)
        if pad.w > Self.width || pad.h > Self.height { return }
        var best = 0, bx = 0, by = 0
        for _ in 0 ..< tries {
            let x = lot(Self.width - pad.w + 1), y = lot(Self.height - pad.h + 1), (free, taken) = ground(pad, x, y)
            let worth = fight ? min(taken, free * 2) + 1 : free - taken * 3
            if worth > best { (best, bx, by) = (worth, x, y) }
        }
        if best == 0 { return }
        guard let side = plan(work, pad, bx, by, fight ? 4 + lot(4) : 2 + lot(3), turn), side.raiding else { return }
        raids += 1
        // Whoever is raided calls its people in.
        for case let other? in sides where other.kind == .art && other !== side && side.cells.contains(where: { holder[$0] == other.id }) {
            rally(other, min(other.pull * 2, other.cells.count * (3 + lot(5))))
        }
    }

    /// The raid is over. The line stays where the fighting left it: a pixel goes to whoever has the most hands on and around it.
    private func settle(_ side: Side) {
        side.raiding = false
        side.until = 0
        var won: [Int] = []
        for (n, c) in side.cells.enumerated() where raider[c] == side.id {
            if (board[c] == side.inks[n] ? 1 : 0) + beside(c, side.id) >= 3 { won.append(c) }
        }
        for c in side.cells where raider[c] == side.id { raider[c] = Self.nobody }
        var hurt: Set<UInt8> = [side.id]
        for c in won {
            hurt.insert(holder[c])
            holder[c] = side.id
        }
        for id in hurt.sorted() {
            guard let s = self.side(id), s.kind == .art else { continue }
            // Too little left to be worth a cooldown.
            if kept(s) * 5 < s.cells.count * 2 { leave(s) } else { rally(s, s.cells.count * (2 + lot(3))) }
        }
    }

    /// With the board crowded, whoever has the least of their drawing left gives it up.
    private func tire() {
        var weakest: Side?, least = 101
        for case let side? in sides where side.kind == .art && !side.raiding && !MuralArt.home.contains(side.name) {
            let share = kept(side) * 100 / side.cells.count
            if share < least { (least, weakest) = (share, side) }
        }
        if let weakest { leave(weakest) }
    }

    /// What happens between turns, some forty times in a cooldown: raids begin and end, the swarm comes and goes.
    private func news(_ turn: Int) {
        for id in sides.indices {
            guard let side = sides[id], side.until > 0, turn >= side.until else { continue }
            if side.kind == .swarm { leave(side) } else { settle(side) }
        }
        var fights = 0, arts = 0, swarm = false
        for case let side? in sides {
            if side.raiding { fights += 1 }
            if side.kind == .art { arts += 1 }
            if side.kind == .swarm { swarm = true }
        }
        if lot(15) == 0 {
            var many: [String: Int] = [:]
            for name in onBoard { many[name, default: 0] += 1 }
            let waiting = MuralArt.all.filter { many[$0.name, default: 0] < (Self.pictures.contains($0.group) ? 2 : 1) }
            // The home side never stays away for long. Of the others, each kind has the same chance, however many it
            // has, and a picture twice that of a sign.
            var groups: [String] = []
            for work in waiting where !groups.contains(work.group) { groups.append(work.group) }
            let group = MuralArt.pick(groups + groups.filter(Self.pictures.contains), lots)
            let work = waiting.first { MuralArt.home.contains($0.name) } ?? MuralArt.pick(waiting.filter { $0.group == group }, lots)
            if arts < 34 { found(work, tries: 24, fight: false, turn) } else if fights < 6 { found(work, tries: 12, fight: true, turn) }
            if arts >= 52 { tire() }
        }
        if !swarm, lot(260) == 0 {
            let c = lot(Self.count)
            guard let side = add(.swarm, "The swarm", 9000) else { return }
            side.at = { x, y in (x * 3 + y * 5) % 11 == 0 ? 26 : 1 }
            side.until = turn + Self.painters * 5
            side.stand(c % Self.width, c / Self.width)
            hand[c] = side.id
        }
    }

    // MARK: Painters.

    /// A painter picks a side, the busier the likelier.
    private func join() -> UInt8 {
        var at = lot(pulls)
        for case let side? in sides {
            at -= side.pull
            if at < 0 { return side.id }
        }
        return Self.nobody
    }

    /// A drawing's painter: a pixel of the plan that is wrong, best next to one that is right, so the work grows out from what stands.
    private func draw(_ side: Side) -> Int? {
        var best: Int?, worth = -1, found = 0
        for _ in 0 ..< 14 {
            if found == 4 { break }
            let n = lot(side.cells.count), c = side.cells[n]
            if board[c] == side.inks[n] || (holder[c] != side.id && raider[c] != side.id) { continue }
            found += 1
            let by = beside(c, side.id)
            if by > worth { (worth, best) = (by, n) }
        }
        return best
    }

    /// A flag's painter, or the swarm's: a pixel at the edge of their ground. Nil when there is none to be had.
    private func spread(_ side: Side) -> Int? {
        let swarm = side.kind == .swarm
        let x0 = max(0, side.x0 - 1), y0 = max(0, side.y0 - 1), w = min(Self.width, side.x1 + 1) - x0, h = min(Self.height, side.y1 + 1) - y0
        var other: Int?
        for t in 0 ..< 30 {
            if other != nil, t >= 12 { break }
            let x = x0 + lot(w), y = y0 + lot(h), c = y * Self.width + x
            // A flag keeps its own ground clean, and leaves drawings be but for a nibble at the edge.
            if hand[c] == side.id {
                if board[c] != side.at(x, y) { return c }
                continue
            }
            if !swarm, holder[c] != Self.nobody, lot(60) > 0 { continue }
            let by = beside(c, side.id)
            // The swarm grows in fingers; a flag fills in, and needs two hands beside a pixel to take it from another.
            if swarm ? by == 1 || (by > 1 && lot(5) == 0) : by > 0 && hand[c] == Self.nobody { return c }
            // Ground nobody holds comes first, a neighbor's after it.
            if !swarm, by > 1, other == nil { other = c }
        }
        return other
    }

    /// So many turns go by.
    func play(_ turns: Int) {
        for _ in 0 ..< turns {
            let turn = self.turn, painter = turn % Self.painters
            self.turn += 1
            if turn % 40 == 0 { news(turn) }
            var side = self.side(member[painter]), at: Int?, color: UInt8 = 0
            if lot(90) == 0 {
                // Somebody always paints just to paint.
                side = nil
                at = lot(Self.count)
                color = UInt8(lot(MuralArt.palette.count))
            }
            // Painters wander to where the fight is, and nobody hangs about a side with nothing left to paint.
            for t in 0 ..< 4 where at == nil {
                if side == nil || t > 0 || lot(10) == 0 {
                    member[painter] = join()
                    side = self.side(member[painter])
                }
                guard let side else { break }
                if side.kind == .art {
                    if let n = draw(side) { (at, color) = (side.cells[n], side.inks[n]) }
                } else if let c = spread(side) {
                    (at, color) = (c, side.at(c % Self.width, c / Self.width))
                }
            }
            guard let at else { continue }
            board[at] = color
            pixels[at] = MuralArt.palette[Int(color)]
            hand[at] = side?.id ?? Self.nobody
            if let side, side.kind != .art {
                let x = at % Self.width, y = at / Self.width
                (side.x0, side.y0, side.x1, side.y1) = (min(side.x0, x), min(side.y0, y), max(side.x1, x + 1), max(side.y1, y + 1))
            }
        }
    }

    /// `dt` thousandths of a second go by on the wall. Time spent away is not caught up on.
    func step(_ dt: Double) {
        carry += min(dt, 100) * Self.speed
        let turns = Int(carry / Self.turnMs)
        carry -= Double(turns) * Self.turnMs
        play(turns)
    }
}
