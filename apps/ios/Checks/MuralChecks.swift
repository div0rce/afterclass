// Quad's war comes out as the site fights it, pixel for pixel, raids and all (docs/IOS.md §1i).
import Foundation

private struct Boards: Decodable {
    struct Art: Decodable {
        let name: String
        let print: UInt32
    }
    struct War: Decodable {
        let seed, opens, print: UInt32
        let turn, raids: Int
        let sides: [String]
    }
    let width, height, cooldownMs, painters, history: Int
    let speed: Double
    let palette: [UInt32]
    let arts, flags: [Art]
    let wars: [War]
    let campus: Campus
}
private struct Campus: Decodable {
    struct Moment: Decodable {
        let ms: Double
        let print: UInt32
    }
    let war: CampusWar.Replay
    let note: String
    let moments: [Moment]
    let finished: UInt32
}
/// FNV-1a over rows of pixels, lowest byte first, as native-mural.test.ts works it out.
private func mark(_ rows: [[UInt32]]) -> UInt32 {
    var h: UInt32 = 0x811C9DC5
    for row in rows {
        for n in row { for shift: UInt32 in [0, 8, 16, 24] { h = (h ^ (n >> shift & 0xFF)) &* 0x01000193 } }
    }
    return h
}

func muralChecks() {
    let boards: Boards = read("apps/ios/Checks/mural.json")
    check("the war is on as large a board as the site's", boards.width == Mural.width && boards.height == Mural.height)
    check("with as many painters, held to the same cooldown", boards.painters == Mural.painters && boards.cooldownMs == Mural.cooldownMs && boards.speed == Mural.speed && boards.history == Mural.history)
    check("in Quad's own colors", boards.palette == MuralArt.palette)
    check("it has the site's drawings, in the site's order", boards.arts.map(\.name) == MuralArt.all.map(\.name))
    let seeds = (0 ..< 24).map { UInt32($0 * 7919 + 3) }
    let unlike = zip(boards.arts, MuralArt.all).filter { art, work in
        let pads = seeds.map { work.make(Mural.seeded($0)) }
        return mark(pads.flatMap { [[UInt32($0.w), UInt32($0.h)], $0.px.map(UInt32.init)] }) != art.print
    }
    check("each of its \(boards.arts.count) drawings is the site's", boards.arts.count > 60 && unlike.isEmpty)
    for (art, _) in unlike { print("      \(art.name)") }
    let flags = MuralArt.flags.map { flag in mark([(0 ..< Mural.width * Mural.height).map { UInt32(flag.at($0 % Mural.width, $0 / Mural.width)) }]) }
    check("the flags under them too", boards.flags.map(\.name) == MuralArt.flags.map(\.name) && boards.flags.map(\.print) == flags)
    for war in boards.wars {
        let mural = Mural(Mural.seeded(war.seed))
        mural.play(Mural.history)
        check("war \(war.seed) opens as the site's", mark([mural.pixels]) == war.opens)
        for _ in 0 ..< 1800 { mural.step(33) }
        check("and a minute on, \(war.raids) raids in", mural.turn == war.turn && mural.raids == war.raids && mural.onBoard == war.sides && mark([mural.pixels]) == war.print)
    }
    let replay = boards.campus.war
    guard var war = CampusWar(replay) else { return check("the campus's own war can be read", false) }
    check("the campus's own war plays as on the site, and starts over", boards.campus.moments.allSatisfy { moment in
        war.show(moment.ms)
        return mark([war.pixels]) == moment.print
    })
    check("under the same words", war.note == boards.campus.note)
    war.finish()
    check("with less motion it is the board as it stands", mark([war.pixels]) == boards.campus.finished)
    let odd = CampusWar.Replay(width: replay.width, height: replay.height, colors: replay.colors, board: replay.board, placements: [replay.board.count, 0])
    check("an answer that points off the board is not played", CampusWar(odd) == nil)
}
