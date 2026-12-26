// What a finger does to the room, and what the room looks like when it is painted (docs/IOS.md §1d). The
// pictures are held to what they were, as the middle color of every twelve cells: room-paint.json. Meant to
// change one? Look at it first, then run the checks with ROOM_PAINT=write in front.
import Foundation

private typealias Dot = Room.Dot

@MainActor
func handling(_ told: RoomTold) {
    guard case .open(let mine)? = told.answers.first(where: { $0.name == "your own" })?.answer else { return check("there is a room to handle", false) }
    touches(mine)
    board()
    pictures(mine)
}

private func touches(_ home: Room.Home) {
    var home = home
    home.standing = ["lamp": Room.Spot(surface: .floor, x: 5, y: 3), "bed": Room.Spot(surface: .loft, x: 0, y: 0, turn: 1), "poster": Room.Spot(surface: .wall, x: 3.5, y: 1), "rug": Room.Spot(surface: .floor, x: 3, y: 1)]
        .compactMap { id, spot in home.item(id)?.standing(spot) }
    var scene = home.scene(person: nil, icons: ["star": ["#"], "plus": ["#"]])
    scene.stamps = [.init(icon: ["#"], color: 0xFFFFFF), .init(icon: ["#"], color: 0xFFFFFF)]
    scene.more = 3
    // The made-up drawings have holes in them, so a tap here is a finger's tip wide.
    func tap(_ x: Double, _ y: Double, _ z: Double = 0, homes: Set<Int> = [], slack: Double = 1) -> Room.Touch? { Room.touch(Room.project(x, y, z), scene, homes: homes, slack: slack) }
    func tapWall(_ x: Double, _ y: Double) -> Room.Touch? { Room.touch(Room.Plane.long(Dot(x: 0, y: -Room.wallH)).on(x * 16, y * 16), scene, homes: [], slack: 1) }

    check("a tap on a piece is that piece", tap(5.5, 3.5, 12) == .piece("lamp") && tap(3.3, 1.3) == .piece("rug") && tapWall(4.05, 1.55) == .piece("poster"))
    check("a tap on bare floor is its tile", tap(6.5, 4.5) == .tile(Dot(x: 6, y: 4)) && tap(3.5, 3.9) == .tile(Dot(x: 3, y: 3)))
    let beside = Dot(x: Room.project(5, 4).x - 5, y: Room.project(5, 4, 12).y)
    var alone = scene
    alone.standing.removeAll { $0.itemId == "rug" }
    check("a small piece is reached a little beside it", Room.touch(beside, alone, homes: [], slack: 0) == .tile(Dot(x: 4, y: 3)) && Room.touch(beside, alone, homes: [], slack: 7) == .piece("lamp"))
    check("the corkboard is one thing", tapWall(1.5, 0.5) == .corkboard && tapWall(2.9, 1.9) == .corkboard && tapWall(6, 1) == nil)
    var bare = scene
    bare.layout.loft = false
    bare.standing = []
    func tapStamp(_ n: Int) -> Room.Touch? {
        let box = Room.stampBox(n, bare.layout)
        return Room.touch(Room.Plane.short(Dot(x: 0, y: -Room.wallH)).on(box.x + box.w / 2, box.y + box.h / 2), bare, homes: [], slack: 7)
    }
    check("a stamp is that stamp, and the last one is the rest", tapStamp(0) == .stamp(0) && tapStamp(1) == .stamp(1) && tapStamp(2) == .moreStamps && tapStamp(3) == nil)
    check("the loft and what is on it are in front", tap(0.5, 1, Room.deckZ + 6) == .piece("bed") && tap(1.5, 3.5, Room.deckZ) == .deck)
    scene.see = true
    check("looked through, a tap goes to what is under it", tap(0.5, 3.5) == .tile(Dot(x: 0, y: 3)) && tap(1.5, 3.5, Room.deckZ) != .deck)
    scene.see = false
    let front = Room.project(3, home.layout.floorRows)
    check("a friend's floor is under the room", Room.touch(Dot(x: front.x, y: front.y + Room.storey + 20), scene, homes: [2], slack: 0) == .floor(2) && Room.touch(Dot(x: front.x, y: front.y + 20), scene, homes: [2], slack: 0) == nil)
    check("the sky is nothing", tap(-6, -6, 90) == nil)
}

private func board() {
    let screen = Room.Size(w: 390, h: 844)
    let board = Room.Board(screen: screen, layout: Room.Layout(), floor: 2, under: 4, bounds: (-150, -200, 150, 500), horizon: 60)
    let home = board.home, middle = Dot(x: 195, y: 422)
    func still(_ camera: Room.Camera, _ point: Dot, _ was: Room.Camera) -> Bool {
        let (a, b) = (camera.under(point, board.world), was.under(point, board.world))
        return abs(a.x - b.x) < 0.001 && abs(a.y - b.y) < 0.001
    }
    check("a pinch holds the room under the fingers", still(board.zoomed(home, by: 1.4, at: Dot(x: 120, y: 500)), Dot(x: 120, y: 500), home))
    check("and stops at both ends", board.zoomed(home, by: 50, at: middle).k == home.k * 3 && board.zoomed(home, by: 0.001, at: middle).k == board.farthest && board.farthest <= board.away.k)
    check("where the view rests it is let be", board.clamped(home) == home && board.stretched(home) == home)
    var pulled = home
    pulled.x += 4000
    let held = board.clamped(pulled), given = board.stretched(pulled)
    check("past its edge it gives, less and less, and never a whole screen", given.x > held.x && given.x - held.x < screen.w && held.x == screen.w * 0.65)
    var more = pulled
    more.x += 100
    check("the further the slower", board.stretched(more).x - given.x < 20)
    let away = board.away, box = board.whole
    check("the whole hall fits between the keys", away.x + box.x0 * away.k >= -0.001 && away.x + box.x1 * away.k <= screen.w + 0.001 && away.y + box.y0 * away.k >= Room.Board.head - 0.001 && away.y + box.y1 * away.k <= screen.h - Room.Board.foot + 0.001)
    let down = board.start(from: 0, to: 2)
    check("coming from two floors up the view starts there", abs(down.y - home.y - 2 * Room.storey * home.k) < 0.001 && down.x == home.x && board.start(from: 2, to: 2) == home)
    check("the way there starts and ends where it should, and never turns back", Room.ease(0) == 0 && Room.ease(1) == 1 && (1 ... 40).allSatisfy { Room.ease(Double($0) / 40) >= Room.ease(Double($0 - 1) / 40) } && Room.ease(0.25) > 0.6)
    let (soon, late) = (Room.coast(1000, 0.1), Room.coast(1000, 3))
    check("a flick runs on and out", soon.speed < 1000 && soon.speed > 700 && late.speed < 5 && late.gone > soon.gone && abs(late.gone - 500) < 5)
}

// MARK: Pictures

private struct Look: Codable, Equatable {
    let name: String
    let w: Int
    let h: Int
    /// The middle color of each twelve cells by twelve, a row at a time, as "aarrggbb".
    let rows: [String]
}

private func look(_ name: String, _ sheet: Room.Sheet) -> Look {
    let side = 12 * sheet.scale
    let rows = stride(from: 0, to: sheet.h, by: side).map { top in
        stride(from: 0, to: sheet.w, by: side).map { left -> String in
            var sums = [0, 0, 0, 0]
            let (down, across) = (top ..< min(sheet.h, top + side), left ..< min(sheet.w, left + side))
            for y in down { for x in across { for part in 0 ..< 4 { sums[part] += Int(sheet.dots[y * sheet.w + x] >> UInt32(24 - part * 8) & 0xFF) } } }
            return sums.map { let hex = String($0 / (down.count * across.count), radix: 16); return hex.count < 2 ? "0" + hex : hex }.joined()
        }.joined()
    }
    return Look(name: name, w: sheet.w, h: sheet.h, rows: rows)
}

/// The same but for a shade: a phone's own arithmetic may round a pixel at an edge the other way.
private func alike(_ a: Look, _ b: Look) -> Bool {
    func parts(_ look: Look) -> [Int] {
        look.rows.flatMap { row -> [Int] in
            let marks = Array(row.utf8)
            return stride(from: 0, to: marks.count, by: 2).map { Int(String(decoding: marks[$0 ..< $0 + 2], as: UTF8.self), radix: 16) ?? -9 }
        }
    }
    let (one, other) = (parts(a), parts(b))
    return a.name == b.name && a.w == b.w && a.h == b.h && one.count == other.count && zip(one, other).allSatisfy { abs($0 - $1) <= 2 }
}

private func pictures(_ home: Room.Home) {
    let icon = ["..#..", ".###.", "#####", ".###.", "..#.."], icons = ["star": icon, "crown": icon, "plus": icon]
    // Someone in a green shirt, the size the room has for a person.
    let person = Room.Cells(w: 20, h: 28, palette: [0xF0C090, 0x30A060], at: (0 ..< 28).flatMap { y in (0 ..< 20).map { x in x < 5 || x > 14 ? Room.Cells.clear : y < 12 ? 0 : 1 } })
    func scene(_ light: Room.Light, _ weather: Room.Weather? = nil, _ change: (inout Room.Scene) -> Void = { _ in }) -> Room.Scene {
        var scene = home.scene(person: person, icons: icons)
        scene.outlook = Room.Outlook(season: .winter, light: light, weather: weather, white: weather == .snow, moon: false)
        change(&scene)
        return scene
    }
    let day = Room.paint(scene(.day)).sheet, night = Room.paint(scene(.night)).sheet, snow = Room.paint(scene(.dusk, .snow))
    let piece = home.standing.first { $0.surface == .floor }?.itemId ?? home.standing[0].itemId
    let stuck = Room.paint(scene(.day) { $0.picked = piece; $0.held = false; $0.see = true; $0.lit = true; $0.target = Dot(x: 6, y: 1) }).sheet
    let ghost = Room.paint(scene(.day) { $0.still = true }).sheet
    let head = Room.Cells(w: 18, h: 17, palette: [0xF0C090], at: Array(repeating: 0, count: 18 * 17))

    func light(_ sheet: Room.Sheet) -> Double { sheet.dots.reduce(0.0) { $0 + Double($1 >> 16 & 0xFF) + Double($1 >> 8 & 0xFF) + Double($1 & 0xFF) } }
    check("night is darker than day, and the glass outside the room stays clear", light(night) < light(day) * 0.85 && day.dots[0] == 0 && night.dots[0] == 0)
    check("snow falls past the window in four steps, and nothing does on a clear day", snow.falling.count == 4 && Set(snow.falling.map(\.dots)).count == 4 && Room.paint(scene(.day, .clear)).falling.isEmpty)
    check("a room seen through lets the one under it show", !ghost.dots.contains { $0 >> 24 > 78 } && ghost.dots.contains { $0 != 0 })
    var colors: [String: Room.Drawing] = home.scene(person: nil, icons: icons).art
    colors[piece] = nil
    check("a piece the app has no drawing for is left out, and the rest are painted", Room.paint(scene(.day) { $0.art = colors }).sheet.dots != day.dots)
    let shell = Room.shell(scene(.day), scale: 4)
    check("painted over walls and floor kept from before, it is the same picture", Room.paint(scene(.day), shell: shell).sheet.dots == day.dots)

    let hall = home.hall?.look ?? told(plainHall: "apps/ios/Checks/world.json")
    let glass = Room.glass(depth: 5, floor: 3, homes: [1: (true, head), 2: (false, nil)])
    let now = [
        look("day", day), look("night", night), look("snow at dusk", snow.sheet), look("a piece that does not fit", stuck), look("seen through", ghost),
        look("a friend's floor, played today", Room.floor(hall, depth: 5, under: 4, down: 1, lit: true, head: head)),
        look("a friend's floor, not today", Room.floor(hall, depth: 7, under: 4, down: 3, lit: false, head: head)),
        look("the floors above", glass.behind),
    ] + (glass.front.map { [look("the walls between", $0)] } ?? [])

    let path = "apps/ios/Checks/room-paint.json"
    if ProcessInfo.processInfo.environment["ROOM_PAINT"] == "write" {
        let coder = JSONEncoder()
        coder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do { try coder.encode(now).write(to: URL(fileURLWithPath: path)) } catch { check("\(path) is written", false) }
    }
    let was: [Look] = read(path)
    check("there are \(was.count) pictures to hold the room to", was.count == now.count && was.count >= 9)
    for (a, b) in zip(was, now) { check("the picture is as it was: \(b.name)", alike(a, b)) }
}

private func told(plainHall path: String) -> HallLook {
    struct World: Decodable { struct Named: Decodable { let id: String, look: HallLook }; let halls: [Named] }
    let world: World = read(path)
    return world.halls[0].look
}
