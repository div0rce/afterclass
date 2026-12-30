// Quad's mural comes out as the site paints it, pixel for pixel, raids and all (docs/IOS.md §1i).
import Foundation

private struct Boards: Decodable {
    struct Art: Decodable {
        let name: String
        let print: UInt32
    }
    struct Board: Decodable {
        let seed: UInt32
        let ms, raids: Int?
        let print: UInt32
    }
    let width, height: Int
    let arts: [Art]
    let flags, finished, moving: [Board]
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
    check("the mural is as large as the site's", boards.width == Mural.width && boards.height == Mural.height)
    check("it has the site's art, in the site's order", boards.arts.map(\.name) == MuralArt.all.map(\.name))
    let seeds = boards.flags.map(\.seed)
    let unlike = zip(boards.arts, MuralArt.all).filter { art, work in
        let pads = seeds.map { work.make(Mural.seeded($0)) }
        return mark(pads.flatMap { [[UInt32($0.w), UInt32($0.h)], $0.px] }) != art.print
    }
    check("each of its \(boards.arts.count) drawings is the site's", boards.arts.count > 60 && unlike.isEmpty)
    for (art, _) in unlike { print("      \(art.name)") }
    check("the flags under them too", boards.flags.allSatisfy { mark([MuralArt.flag(64, 41, Mural.seeded($0.seed))]) == $0.print })
    check("a finished board is the site's", boards.finished.allSatisfy { mark([Mural(Mural.seeded($0.seed), settled: true).pixels]) == $0.print })
    for board in boards.moving {
        let mural = Mural(Mural.seeded(board.seed)), ms = board.ms ?? 0
        for _ in 0 ..< ms / 100 { mural.step(100) }
        check("board \(board.seed) after \(ms / 1000) s, \(board.raids ?? 0) raids in", mural.raids == board.raids && mark([mural.pixels]) == board.print)
    }
}
