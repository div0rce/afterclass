// Quad's war, for the arcade's stage and the feed's week card where a campus has no war of its own to show: a
// simulation of the game, never the campus's own board (docs/FRONTEND.md §4a). Nothing fills the ground but
// drawings and what is left of them: there is no pattern anywhere that nobody drew. A port of apps/web/src/components/campus-territories.ts; apps/ios/Checks fights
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

    /// The first hours are a scramble: everybody draws over everybody. What stands later stands on what that left.
    private static let wild = 28 * painters

    private static let nobody: UInt8 = 255
    /// The swarm paints everything black.
    private static let swarm: UInt8 = 1
    /// How many sides can be on the board at once.
    private static let sideCount = 96
    /// How many drawings the board holds before the weakest gives up.
    private static let crowd = 68
    /// The colors a side paints its own ground in.
    private static let fields: [UInt8] = [2, 22, 15, 4, 28, 1, 21, 13, 26, 0, 18, 10, 23, 17, 29, 3, 19, 11, 24, 5]
    /// The kinds of drawing that are a picture and no words: the board has room for a few of each.
    private static let pictures = ["afterclass", "gaming", "cute"]

    private enum Kind { case art, swarm }

    /// One side. A drawing has a plan (`cells`, `inks`); the swarm has only its color.
    private final class Side {
        let id: UInt8
        let kind: Kind
        let name: String
        var cells: [Int] = []
        var inks: [UInt8] = []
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
    private var sides = [Side?](repeating: nil, count: sideCount)
    /// Whether anybody has ever painted a pixel.
    private var painted = [Bool](repeating: false, count: count)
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
    private func ground(_ pad: MuralArt.Pad, _ x: Int, _ y: Int) -> (free: Int, taken: Int, fresh: Int) {
        var free = 0, taken = 0, fresh = 0
        for j in 0 ..< pad.h {
            for i in 0 ..< pad.w where pad.px[j * pad.w + i] != MuralArt.clear {
                let c = (y + j) * Self.width + x + i
                if holder[c] == Self.nobody {
                    free += 1
                    if !painted[c] { fresh += 1 }
                } else {
                    taken += 1
                }
            }
        }
        return (free, taken, fresh)
    }

    /// A drawing with its plot about it: every side paints its own ground in one color of its own, as a crew on a
    /// real board does, so two drawings meet at a line and not across bare ground. `by`: how far the plot runs
    /// past the drawing on each side.
    private func plot(_ pad: MuralArt.Pad, _ field: UInt8, _ by: Int) -> MuralArt.Pad {
        var out = MuralArt.Pad(pad.w + by * 2, pad.h + by * 2)
        out.rect(0, 0, out.w, out.h, field)
        for j in 0 ..< pad.h {
            for i in 0 ..< pad.w where pad.px[j * pad.w + i] != MuralArt.clear { out.set(i + by, j + by, pad.px[j * pad.w + i]) }
        }
        return out
    }

    /// A new side picks its ground: out of `tries` places, where it gets the most room, or the best fight.
    /// Whether it found any.
    @discardableResult
    private func found(_ work: MuralArt.Work, tries: Int, fight: Bool, _ turn: Int) -> Bool {
        let bare = work.make(lots)
        // Its own color for its ground: never the one most of the drawing is in.
        var counts = [Int](repeating: 0, count: MuralArt.palette.count)
        for c in bare.px where c != MuralArt.clear { counts[Int(c)] += 1 }
        var field = lot(Self.fields.count)
        while counts[Int(Self.fields[field])] * 4 > bare.w * bare.h { field = (field + 1) % Self.fields.count }
        // Half of them square their ground off; the rest draw on what is there.
        let by = lot(2) == 0 ? 0 : 1 + lot(2)
        let pad = by > 0 ? plot(bare, Self.fields[field], by) : bare
        if pad.w > Self.width || pad.h > Self.height { return false }
        var best = 0, bx = 0, by0 = 0
        for _ in 0 ..< tries {
            let x = lot(Self.width - pad.w + 1), y = lot(Self.height - pad.h + 1), (free, taken, fresh) = ground(pad, x, y)
            // Ground nobody has ever painted is worth the most: the board fills up before it is fought over.
            let worth = fight ? min(taken, free * 2) + 1 : free + fresh * 2 - taken * (turn < Self.wild ? 3 : 8)
            if worth > best { (best, bx, by0) = (worth, x, y) }
        }
        if best == 0 { return false }
        guard let side = plan(work, pad, bx, by0, fight ? 4 + lot(4) : 2 + lot(3), turn) else { return false }
        if !side.raiding { return true }
        raids += 1
        // Whoever is raided calls its people in.
        for case let other? in sides where other.kind == .art && other !== side && side.cells.contains(where: { holder[$0] == other.id }) {
            rally(other, min(other.pull * 2, other.cells.count * (3 + lot(5))))
        }
        return true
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
        if lot(6) == 0 {
            var many: [String: Int] = [:]
            for name in onBoard { many[name, default: 0] += 1 }
            let waiting = MuralArt.all.filter { many[$0.name, default: 0] < (Self.pictures.contains($0.group) ? 3 : 1) }
            // The home side never stays away for long. Of the others, each kind has the same chance, however many it
            // has, and a picture twice that of a sign.
            var groups: [String] = []
            for work in waiting where !groups.contains(work.group) { groups.append(work.group) }
            let group = MuralArt.pick(groups + groups.filter(Self.pictures.contains), lots)
            let work = waiting.first { MuralArt.home.contains($0.name) } ?? MuralArt.pick(waiting.filter { $0.group == group }, lots)
            // With room left a newcomer looks for ground of its own; without, or when it finds none, it takes somebody's.
            if !(arts < Self.crowd && lot(3) > 0 && found(work, tries: 40, fight: false, turn)), fights < 8, arts < Self.sideCount - 8 {
                found(work, tries: 12, fight: true, turn)
            }
            if arts >= Self.crowd - 4 { tire() }
        }
        if !swarm, lot(260) == 0 {
            let c = lot(Self.count)
            guard let side = add(.swarm, "The swarm", 9000) else { return }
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

    /// The swarm's painter: a pixel at the edge of what it has, so it grows in fingers. Nil when there is none to be had.
    private func spread(_ side: Side) -> Int? {
        let x0 = max(0, side.x0 - 1), y0 = max(0, side.y0 - 1), w = min(Self.width, side.x1 + 1) - x0, h = min(Self.height, side.y1 + 1) - y0
        for _ in 0 ..< 30 {
            let x = x0 + lot(w), y = y0 + lot(h), c = y * Self.width + x
            if hand[c] == side.id {
                if board[c] != Self.swarm { return c }
                continue
            }
            let by = beside(c, side.id)
            if by == 1 || (by > 1 && lot(5) == 0) { return c }
        }
        return nil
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
                    (at, color) = (c, Self.swarm)
                }
            }
            guard let at else { continue }
            board[at] = color
            painted[at] = true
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
