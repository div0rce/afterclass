// Quad's living mural: a board in the manner of r/place that paints itself, for the arcade's stage and the
// feed's week card. A port of apps/web/src/components/campus-territories.ts; apps/ios/Checks paints the same
// boards here and compares them with the site's, pixel for pixel. Only Foundation in here.
import Foundation

/// Flags underneath, crews' art piled on top and overlapping, painted in by players who each start, pause
/// and finish on their own clock. Then rivals raid pixel by pixel, for as long as somebody watches.
final class Mural {
    static let width = 448
    static let height = 240
    private static let count = width * height
    private static let white = MuralArt.rgb(0xFFFFFF)

    /// Row by row, red in the lowest byte of each.
    private(set) var pixels: [UInt32]
    private(set) var raids = 0

    private struct Box: Equatable {
        var x0, y0, x1, y1: Int
        func meets(_ b: Box) -> Bool { x0 < b.x1 && b.x0 < x1 && y0 < b.y1 && b.y0 < y1 }
    }

    /// One piece of art where it stands. A class, so a piece is itself and not one like it.
    private final class Piece {
        let work: MuralArt.Work
        let pad: MuralArt.Pad
        let x, y: Int
        init(_ work: MuralArt.Work, _ pad: MuralArt.Pad, _ x: Int, _ y: Int) {
            self.work = work
            self.pad = pad
            self.x = x
            self.y = y
        }
        var box: Box { Box(x0: x, y0: y, x1: x + pad.w, y1: y + pad.h) }
    }

    /// A crew placing pixels: `colors` (or the settled board when absent) go down in `order`, in bursts.
    private final class Job {
        let order: [Int]
        let colors: [UInt32]?
        let stop: Int
        let rate, defend: Double
        let done: () -> Void
        var i = 0
        var wait: Double
        var carry = 0.0, tempo = 1.0, beat = 0.0, held = 0.0

        init(_ order: [Int], rate: Double, wait: Double, colors: [UInt32]? = nil, defend: Double = 0, stop: Int? = nil, done: @escaping () -> Void) {
            self.order = order
            self.rate = rate
            self.wait = wait
            self.colors = colors
            self.defend = defend
            self.stop = stop ?? order.count
            self.done = done
        }
    }

    private struct Stray { let at: Double, index: Int, was: UInt32, color: UInt32 }
    private final class Raid {
        let challenger: String
        init(_ challenger: String) { self.challenger = challenger }
    }

    private let lots: MuralArt.Lots
    private var base: [UInt32]
    private var target: [UInt32]
    private var guarded: [Bool]
    private var pieces: [Piece] = []
    private var tops: [Piece] = []
    private var jobs: [Job] = []
    private var busy: [Box] = []
    private var pending: Set<ObjectIdentifier> = []
    private var fronts: [Raid] = []
    /// The losing crew's name stays taken until its last pixels are painted over, so it can't turn up elsewhere meanwhile.
    private var leaving: [String] = []
    private var strays: [Stray] = []
    private var clock = 0.0, untilRaid = 8000.0, vandals = 0.0

    /// Lots that fall the same way every time: the same `seed`, the same board.
    static func seeded(_ seed: UInt32) -> MuralArt.Lots {
        var seed = seed
        return {
            seed = seed &* 1_664_525 &+ 1_013_904_223
            return Double(seed) / 4_294_967_296
        }
    }

    /// The mural as it stands when a screen opens. Moving, every visit gets a board of its own, already
    /// under way. Held still, it is one finished board, the same on every visit.
    static func opened(still: Bool) -> Mural {
        if still { return Mural(seeded(14), settled: true) }
        let mural = Mural()
        for _ in 0 ..< 140 { mural.step(100) }
        return mural
    }

    init(_ lots: @escaping MuralArt.Lots = { Double.random(in: 0 ..< 1) }, settled: Bool = false) {
        self.lots = lots
        let n = Self.count
        base = Array(repeating: 0, count: n)
        target = []
        guarded = Array(repeating: false, count: n)
        pixels = []

        // Flags first, so every gap between artworks is still somebody's territory.
        var flagOf = Array(repeating: 0, count: n), flags = 0
        split(0, 0, Self.width, Self.height, &flagOf, &flags)
        pile()

        target = base
        for piece in pieces { lay(piece, within: Box(x0: 0, y0: 0, x1: Self.width, y1: Self.height)) }
        var owner = Array(repeating: -1, count: n)
        for (number, piece) in pieces.enumerated() {
            let top = piece.work.top
            each(piece) { at, _ in
                owner[at] = number
                if top { guarded[at] = true }
            }
        }

        if settled {
            pixels = target
            return
        }
        pixels = Array(repeating: Self.white, count: n)
        // In the order their first pixel is met, reading the board like a page.
        var units: [(key: Int, cells: [Int])] = [], known: [Int: Int] = [:]
        for i in 0 ..< n {
            let key = owner[i] >= 0 ? owner[i] : 10_000 + flagOf[i]
            if let at = known[key] {
                units[at].cells.append(i)
            } else {
                known[key] = units.count
                units.append((key, [i]))
            }
        }
        for unit in units { opening(unit.cells, unit.key < 10_000 ? pieces[unit.key] : nil) }
    }

    // MARK: Laying the board out.

    private func split(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ flagOf: inout [Int], _ flags: inout Int) {
        if w > 96 || h > 64 || (w > 40 && h > 28 && lots() < 0.55) {
            let shape = Double(w) / Double(h)
            if shape > 1.4 || (shape > 0.8 && lots() < 0.5) {
                let s = Self.round(Double(w) * (0.3 + lots() * 0.4))
                split(x, y, s, h, &flagOf, &flags)
                split(x + s, y, w - s, h, &flagOf, &flags)
            } else {
                let s = Self.round(Double(h) * (0.3 + lots() * 0.4))
                split(x, y, w, s, &flagOf, &flags)
                split(x, y + s, w, h - s, &flagOf, &flags)
            }
            return
        }
        let px = MuralArt.flag(w, h, lots)
        for j in 0 ..< h {
            for i in 0 ..< w {
                base[(y + j) * Self.width + x + i] = px[j * w + i]
                flagOf[(y + j) * Self.width + x + i] = flags
            }
        }
        flags += 1
    }

    /// Undisputed scarlet sits right of centre; everything else piles on wherever it fits.
    private func pile() {
        let w = Double(Self.width), h = Double(Self.height)
        var claimed = Array(repeating: UInt8(0), count: Self.count)
        func claim(_ piece: Piece, _ mark: UInt8) { each(piece) { at, _ in claimed[at] = mark } }

        for work in MuralArt.all where work.top {
            let pad = work.make(lots)
            for _ in 0 ..< 200 {
                let x = max(0, Int((w * 0.5 + lots() * (w * 0.5 - Double(pad.w))).rounded(.down)))
                let piece = Piece(work, pad, x, Int(lots() * (h - Double(pad.h))))
                let room = Box(x0: piece.x - 4, y0: piece.y - 4, x1: piece.x + pad.w + 4, y1: piece.y + pad.h + 4)
                if tops.contains(where: { $0.box.meets(room) }) { continue }
                tops.append(piece)
                claim(piece, 2)
                break
            }
        }

        let drawn = shuffled(MuralArt.all.filter { !$0.top })
        let pool = drawn.filter(\.fixed) + drawn.filter { !$0.fixed }
        var covered = 0
        for work in pool {
            if Double(covered) > Double(Self.count) * 0.74 || pieces.count >= pool.count - 14 { break }
            let pad = work.make(lots)
            if pad.w > Self.width || pad.h > Self.height { continue }
            var best: Piece?, gain = 0
            for _ in 0 ..< 30 {
                let x = Int(lots() * Double(Self.width - pad.w + 1)), y = Int(lots() * Double(Self.height - pad.h + 1))
                guard let (fresh, over) = room(for: pad, x, y, claimed) else { continue }
                // Overlap is fine (that's the collage), as long as most of the piece still shows.
                if Double(over) <= Double(fresh + over) * 0.3, fresh > gain {
                    best = Piece(work, pad, x, y)
                    gain = fresh
                }
            }
            guard let best else { continue }
            pieces.append(best)
            claim(best, 1)
            covered += gain
        }
        pieces += tops
    }

    /// How much of a drawing would lie on free board and how much on somebody's. Nil when it would touch what is undisputed.
    private func room(for pad: MuralArt.Pad, _ x: Int, _ y: Int, _ claimed: [UInt8]) -> (fresh: Int, over: Int)? {
        var fresh = 0, over = 0
        for j in 0 ..< pad.h {
            for i in 0 ..< pad.w where pad.px[j * pad.w + i] != 0 {
                switch claimed[(y + j) * Self.width + x + i] {
                case 2: return nil
                case 0: fresh += 1
                default: over += 1
                }
            }
        }
        return (fresh, over)
    }

    /// Every drawn cell of a piece that is on the board.
    private func each(_ piece: Piece, _ visit: (_ at: Int, _ color: UInt32) -> Void) {
        let pad = piece.pad
        for j in 0 ..< pad.h where piece.y + j < Self.height {
            for i in 0 ..< pad.w where piece.x + i < Self.width {
                let c = pad.px[j * pad.w + i]
                if c != 0 { visit((piece.y + j) * Self.width + piece.x + i, c) }
            }
        }
    }

    /// A piece's own colors onto the finished board, inside `box`.
    private func lay(_ piece: Piece, within box: Box) {
        guard piece.box.meets(box) else { return }
        let pad = piece.pad
        for y in max(piece.y, box.y0) ..< min(piece.y + pad.h, box.y1, Self.height) {
            for x in max(piece.x, box.x0) ..< min(piece.x + pad.w, box.x1, Self.width) {
                let c = pad.px[(y - piece.y) * pad.w + x - piece.x]
                if c != 0 { target[y * Self.width + x] = c }
            }
        }
    }

    private func compose(_ box: Box) {
        for y in max(0, box.y0) ..< min(Self.height, box.y1) {
            for x in max(0, box.x0) ..< min(Self.width, box.x1) { target[y * Self.width + x] = base[y * Self.width + x] }
        }
        for piece in pieces { lay(piece, within: box) }
    }

    // MARK: Painting.

    /// Each crew paints its own way: scanlines, outline first, one colour at a time, or spreading from a spot.
    private func opening(_ cells: [Int], _ piece: Piece?) {
        let width = Self.width
        var counts: [UInt32: Int] = [:]
        for i in cells { counts[target[i], default: 0] += 1 }
        let seed = cells[Int(lots() * Double(cells.count))], sx = Double(seed % width), sy = Double(seed / width)
        let flip = lots() < 0.75 ? 1.0 : -1.0, style = Int(lots() * (piece == nil ? 3 : 5))
        let order = sorted(cells) { i in
            let x = Double(i % width), y = Double(i / width)
            switch style {
            case 0: return y * flip + lots() * 2.5
            case 1: return x * flip + lots() * 2.5
            case 2: return hypot(x - sx, y - sy) + lots() * 6
            case 3: return (edge(i) ? 0 : 1000) + y + lots() * 4
            default: return Double(counts[target[i]]! * 1000) + y + lots() * 8
            }
        }
        let wait = piece == nil ? pow(lots(), 1.3) * 7000 : 600 + pow(lots(), 1.5) * 10_000
        let duration = (1500 + lots() * 5500) * (Double(cells.count) / 900 + 0.3).squareRoot()
        let mark = piece.map { ObjectIdentifier($0) }
        if let mark { pending.insert(mark) }
        jobs.append(Job(order, rate: Double(cells.count) / duration, wait: wait) { [unowned self] in
            if let mark { self.pending.remove(mark) }
        })
    }

    /// Where one color of the finished board meets another.
    private func edge(_ i: Int) -> Bool {
        for step in [1, -1, Self.width, -Self.width] where target.indices.contains(i + step) && target[i + step] != target[i] { return true }
        return false
    }

    private func invade() {
        let names = Set(pieces.map(\.work.name) + fronts.map(\.challenger) + leaving)
        func free(_ box: Box) -> Bool { !busy.contains { $0.meets(box) } }
        let waiting = MuralArt.all.filter { !$0.top && !$0.fixed && !names.contains($0.name) }
        let taken = pieces.filter { !$0.work.top && !$0.work.fixed && !pending.contains(ObjectIdentifier($0)) && free($0.box) }
        for held in shuffled(taken) {
            let rivals = waiting.filter { $0.group == held.work.group }
            let from = !rivals.isEmpty && lots() < 0.8 ? rivals : waiting
            let drawn = lots()
            guard !from.isEmpty else { return }
            let work = from[Int(drawn * Double(from.count))], pad = work.make(lots)
            func place(_ at: Double, _ size: Int, _ room: Int) -> Int {
                max(0, min(room - size, Self.round(at - Double(size) / 2 + (lots() - 0.5) * Double(size) * 0.5)))
            }
            let x = place(Double(held.x) + Double(held.pad.w) / 2, pad.w, Self.width)
            let y = place(Double(held.y) + Double(held.pad.h) / 2, pad.h, Self.height)
            let rival = Piece(work, pad, x, y), a = held.box, b = rival.box
            let box = Box(x0: min(a.x0, b.x0), y0: min(a.y0, b.y0), x1: min(Self.width, max(a.x1, b.x1)), y1: min(Self.height, max(a.y1, b.y1)))
            if !free(box) { continue }
            var cells: [Int] = [], inks: [UInt32] = []
            each(rival) { at, color in
                if !guarded[at] {
                    cells.append(at)
                    inks.append(color)
                }
            }
            if cells.isEmpty { continue }
            raid(held, by: rival, in: box, cells, inks)
            return
        }
    }

    /// The raid comes in from one side, ragged; defenders keep repainting behind the front.
    private func raid(_ held: Piece, by rival: Piece, in box: Box, _ cells: [Int], _ inks: [UInt32]) {
        let width = Double(Self.width), side = Int(lots() * 4)
        let ranked = sorted(Array(cells.indices)) { n in
            let i = cells[n], down = Double(i) / width, across = Double(i % Self.width)
            return [down, -down, across, -across][side] + lots() * 9
        }
        let holds = lots() < 0.3, raid = Raid(rival.work.name)
        fronts.append(raid)
        busy.append(box)
        raids += 1
        let rate = 0.08 + lots() * 0.22, defend = 0.02 + lots() * 0.08
        let stop = holds ? Int(Double(cells.count) * (0.35 + lots() * 0.35)) : cells.count
        jobs.append(Job(ranked.map { cells[$0] }, rate: rate, wait: 0, colors: ranked.map { inks[$0] }, defend: defend, stop: stop) { [unowned self] in
            self.lost(held, rival, holds, box)
            self.fronts.removeAll { $0 === raid }
        })
    }

    /// Whatever lost now pixels out: the loser's leftovers (or the failed raid) get painted over, bit by bit.
    private func lost(_ held: Piece, _ rival: Piece, _ holds: Bool, _ box: Box) {
        let loser = holds ? rival.work.name : held.work.name
        leaving.append(loser)
        if !holds {
            pieces.removeAll { $0 === held }
            pieces.insert(rival, at: pieces.count - tops.count)
            compose(box)
        }
        var dirty: [Int] = []
        for y in box.y0 ..< box.y1 {
            for x in box.x0 ..< box.x1 where pixels[y * Self.width + x] != target[y * Self.width + x] { dirty.append(y * Self.width + x) }
        }
        let cx = Double(rival.x) + Double(rival.pad.w) * lots(), cy = Double(rival.y) + Double(rival.pad.h) * lots()
        let order = sorted(dirty) { i in hypot(Double(i % Self.width) - cx, Double(i / Self.width) - cy) + lots() * 12 }
        let rate = 0.1 + lots() * 0.25, wait = 300 + lots() * 900
        jobs.append(Job(order, rate: rate, wait: wait) { [unowned self] in
            if let at = self.busy.firstIndex(of: box) { self.busy.remove(at: at) }
            if let at = self.leaving.firstIndex(of: loser) { self.leaving.remove(at: at) }
        })
    }

    /// True when the crew has placed its last.
    private func run(_ job: Job, _ dt: Double) -> Bool {
        job.wait -= dt
        if job.wait > 0 { return false }
        // Players come and go, so every crew paints in bursts and lulls rather than at a machine's steady rate.
        job.beat -= dt
        if job.beat <= 0 {
            job.beat = 200 + lots() * 500
            job.tempo = lots() < 0.15 ? 0 : 0.4 + lots() * 1.3
        }
        job.carry += job.rate * job.tempo * dt
        while job.carry >= 1, job.i < job.stop {
            let at = job.order[job.i]
            pixels[at] = job.colors?[job.i] ?? target[at]
            job.carry -= 1
            job.i += 1
        }
        job.held += job.defend * dt
        while job.held >= 1, job.i > 0 {
            let at = job.order[Int(lots() * Double(job.i))]
            pixels[at] = target[at]
            job.held -= 1
        }
        return job.i >= job.stop
    }

    /// `dt` thousandths of a second go by.
    func step(_ dt: Double) {
        let dt = min(dt, 100)
        clock += dt
        for job in jobs where run(job, dt) {
            jobs.removeAll { $0 === job }
            job.done()
        }
        untilRaid -= dt
        if untilRaid <= 0 {
            if fronts.count < 4 { invade() }
            untilRaid = 1200 + lots() * 2200
        }
        vandals += 0.015 * dt
        while vandals >= 1 {
            let index = Int(lots() * Double(Self.count)), color = MuralArt.pick(MuralArt.place, lots)
            if !guarded[index] {
                strays.append(Stray(at: clock + 500 + lots() * 2500, index: index, was: pixels[index], color: color))
                pixels[index] = color
            }
            vandals -= 1
        }
        while let first = strays.first, first.at <= clock {
            strays.removeFirst()
            if pixels[first.index] == first.color { pixels[first.index] = first.was }
        }
    }

    // MARK: Lots.

    private func shuffled<T>(_ items: [T]) -> [T] {
        var result = items
        for i in stride(from: result.count - 1, to: 0, by: -1) { result.swapAt(i, Int(lots() * Double(i + 1))) }
        return result
    }

    /// Smallest key first; each key is asked for once, in the order given.
    private func sorted(_ items: [Int], _ key: (Int) -> Double) -> [Int] {
        items.map { (item: $0, key: key($0)) }.sorted { $0.key < $1.key }.map(\.item)
    }

    private static func round(_ n: Double) -> Int { Int((n + 0.5).rounded(.down)) }
}
