// What a finger does to the room, and what the room looks like when it is painted (docs/IOS.md §1g). The
// pictures are held to what they were, as the middle color of every twelve cells: room-paint.json. Meant to
// change one? Look at it first, then run the checks with ROOM_PAINT=write in front.
import Foundation

private typealias Dot = Room.Dot

@MainActor
func handling(_ told: RoomTold) {
    guard case .open(let mine)? = told.answers.first(where: { $0.name == "your own" })?.answer else { return check("there is a room to handle", false) }
    touches(mine)
    things(mine)
    fingers()
    board()
    if case .open(let friend)? = told.answers.first(where: { $0.name == "a friend, not stamped" })?.answer { building(mine, friend) } else { check("there is a friend's room", false) }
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

/// The player's own room with nothing in it but what is named, and the things in it that open the app.
private func fitted(_ home: Room.Home, _ places: [String: Room.Spot], person: Room.Cells?) -> Room.Scene {
    var home = home
    home.standing = places.compactMap { id, spot in home.item(id == Door.laptop ? "desk" : id)?.standing(spot) }.map { Room.Standing(itemId: $0.itemId == "desk" ? Door.laptop : $0.itemId, surface: $0.surface, x: $0.x, y: $0.y, turn: $0.turn, w: $0.w, h: $0.h) }
    var scene = home.scene(person: person, icons: [:])
    scene.layout.loft = false
    scene.art[Door.laptop] = scene.art["desk"]
    let mark = Array(repeating: "##.###.##", count: 9)
    scene.things = Room.Things(flyers: [0x19C2A0, 0xFF7A1A, 0x4FB4F2, 0xFFD635].map { Room.Things.Flyer(icon: mark, color: $0, ink: 0x0B0D1C) })
    return scene
}

private func things(_ home: Room.Home) {
    let person = Room.Cells(w: 20, h: 28, palette: [0xF0C090], at: Array(repeating: 0, count: 560))
    let bare = fitted(home, [:], person: person)
    func tap(_ at: Dot, _ scene: Room.Scene) -> Room.Touch? { Room.touch(at, scene, homes: [], slack: 2) }
    func middle(_ box: Room.Box) -> Dot { Dot(x: box.left + box.w / 2, y: box.top + box.h / 2) }
    func wall(_ area: Room.Area) -> Dot { Room.Plane.long(Dot(x: 0, y: -Room.wallH)).on((area.x + area.w / 2) * 16, (area.y + area.h / 2) * 16) }
    let spots = Room.stands(bare)
    guard let me = spots.person, let floor = spots.laptop else { return check("there is a laptop on the floor and somebody by it", false) }
    check("every thing in the room answers a tap", tap(middle(Room.personBox(me)), bare) == .thing(.you) && tap(middle(Room.laptopBox(floor)), bare) == .thing(.laptop) && tap(wall(Room.window), bare) == .thing(.window) && tap(wall(Room.board), bare) == .thing(.board))
    var busy = bare
    busy.things?.busy = true
    check("with a piece in hand they are only things", tap(middle(Room.laptopBox(floor)), busy) != .thing(.laptop) && tap(wall(Room.window), busy) == nil && tap(wall(Room.board), busy) == .corkboard)
    let desk = fitted(home, [Door.laptop: Room.Spot(surface: .floor, x: 1, y: 1)], person: person)
    let box = Room.box(desk.standing[0], desk.art[Door.laptop]!)
    check("the laptop is on its desk while that stands, and not on the floor too", Room.stands(desk).laptop == nil && tap(Dot(x: box.left + box.w / 2 + 1, y: box.top + box.h / 2), desk) == .thing(.laptop))
    check("a count hangs at the laptop and at the window's far corner", Room.count(.laptop, desk) == Dot(x: box.left + box.w / 2 + 3, y: box.top + box.h * 0.12) && Room.count(.laptop, bare) == Room.project(floor.x, floor.y) && Room.count(.window, bare) == Room.project(Room.window.x + Room.window.w, 0, Room.wallH) && Room.count(.you, bare) == nil)
    check("more than 99 is said short", Room.Waiting.many(99) == "99" && Room.Waiting.many(100) == "99+")
    check("the flyers go where no pin is", Room.flyers(4, pinned: [1, 4]).map(\.slot) == [0, 2, 3, 5] && Room.flyers(9, pinned: []).count == 6)
    let made = Room.paint(bare).sheet, lit = Room.glints(bare, over: made, scale: 4)
    check("each of them catches the light, in a picture no larger than it has to be", lit.map(\.place) == Room.things && lit.allSatisfy { $0.sheet.w * $0.sheet.h < made.w * made.h / 12 && $0.sheet.dots.contains { $0 != 0 } })
    check("none do while a piece is in hand", Room.glints(busy, over: made, scale: 4).isEmpty)

    let lot = told(plainHall: "apps/ios/Checks/world.json", "brett").lot, on: Set<Door.Switch> = [.whatsOn]
    guard let street = Life.street(lot, depth: 80, under: 3) else { return check("a bus stops at the hall", false) }
    func door(_ at: Life.Spot, _ on: Set<Door.Switch>, _ scale: Double = 0.5) -> String? { Room.street(at: Dot(x: at.x, y: at.y - 8), lot, depth: 5, under: 3, on, scale: scale)?.id }
    check("the bus stop and the campus board are doors", door(street.stop, on) == "arcade" && door(street.post, on) == "campus" && door(street.post, []) == nil && door(Life.Spot(x: street.stop.x, y: street.stop.y - 300), on) == nil)
    check("from far off each is still a thumb wide", Room.street(lot, depth: 5, under: 3, on, scale: 0.25).allSatisfy { $0.box.w * 0.25 >= 48 })
}

private func fingers() {
    var hand = Room.Hand()
    hand.down(1, Dot(x: 100, y: 100), onPiece: false)
    check("a finger that shakes is a tap where it came down", hand.move([(1, Dot(x: 103, y: 102))], 0.02) == nil && hand.up(1, 0.1) == .tap(Dot(x: 100, y: 100)) && hand.isEmpty)

    hand.down(1, Dot(x: 100, y: 100), onPiece: false)
    let first = hand.move([(1, Dot(x: 108, y: 100))], 0.016)
    let then = hand.move([(1, Dot(x: 124, y: 100))], 0.032)
    check("one that goes takes the view along, without a jump at the start", first == .view(dx: 0, dy: 0, by: 1, at: Dot(x: 108, y: 100)) && then == .view(dx: 16, dy: 0, by: 1, at: Dot(x: 124, y: 100)))
    _ = hand.move([(1, Dot(x: 140, y: 100))], 0.048)
    guard case .letGo(let dx, let dy)? = hand.up(1, 0.05) else { return check("a view is let go", false) }
    check("and lets it go as fast as it went", abs(dx - 1000) < 1 && dy == 0)

    hand.down(1, Dot(x: 100, y: 100), onPiece: false)
    _ = hand.move([(1, Dot(x: 140, y: 100))], 0.02)
    _ = hand.move([(1, Dot(x: 160, y: 100))], 0.04)
    check("one that stopped before it was lifted lets go of a view at rest", hand.up(1, 0.4) == .letGo(dx: 0, dy: 0))

    hand.down(1, Dot(x: 100, y: 100), onPiece: false)
    hand.down(2, Dot(x: 200, y: 100), onPiece: true)
    check("two fingers pinch, about the middle of them", hand.move([(1, Dot(x: 90, y: 110)), (2, Dot(x: 210, y: 110))], 0.02).map { means in
        if case .view(let dx, let dy, let by, let at) = means { dx == 0 && dy == 10 && by > 1.19 && at == Dot(x: 150, y: 110) } else { false }
    } == true)
    check("and the one left on the glass goes on with the view", hand.up(2, 0.03) == nil && hand.move([(1, Dot(x: 95, y: 110))], 0.04) == .view(dx: 5, dy: 0, by: 1, at: Dot(x: 95, y: 110)))
    _ = hand.up(1, 0.05)

    hand.down(1, Dot(x: 100, y: 100), onPiece: true)
    check("a finger on the piece in hand has the piece and not the view", hand.move([(1, Dot(x: 102, y: 100))], 0.02) == nil && hand.move([(1, Dot(x: 110, y: 105))], 0.04) == .slide(Dot(x: 10, y: 5)))
    hand.down(2, Dot(x: 300, y: 300), onPiece: false)
    check("whatever another finger does", hand.move([(2, Dot(x: 350, y: 300)), (1, Dot(x: 111, y: 105))], 0.06) == .slide(Dot(x: 11, y: 5)) && hand.up(2, 0.07) == nil && hand.up(1, 0.08) == .drop(Dot(x: 11, y: 5)) && hand.isEmpty)
    hand.down(1, Dot(x: 100, y: 100), onPiece: true)
    check("tapped, it is a tap", hand.up(1, 0.1) == .tap(Dot(x: 100, y: 100)))

    hand.down(1, Dot(x: 100, y: 100), onPiece: false)
    let rests = hand.resting
    hand.grab()
    check("held still on another piece, the finger picks that one up", rests == Dot(x: 100, y: 100) && hand.resting == nil && hand.move([(1, Dot(x: 100, y: 120))], 0.5) == .slide(Dot(x: 0, y: 20)) && hand.up(1, 0.6) == .drop(Dot(x: 0, y: 20)))
    hand.down(1, Dot(x: 100, y: 100), onPiece: false)
    hand.grab()
    check("picked up and let go, it stays in hand", hand.up(1, 0.6) == nil && hand.isEmpty)
    hand.down(1, Dot(x: 100, y: 100), onPiece: false, caught: true)
    check("a finger that stops a view running on taps nothing", hand.up(1, 0.6) == .letGo(dx: 0, dy: 0))
    hand.down(1, Dot(x: 100, y: 100), onPiece: true)
    _ = hand.move([(1, Dot(x: 100, y: 120))], 0.5)
    check("taken away by the phone, the piece goes back", hand.cancel() == .back && hand.isEmpty && hand.move([(1, Dot(x: 0, y: 0))], 1) == nil)
}

private func building(_ mine: Room.Home, _ friend: Room.Home) {
    let hall = told(plainHall: "apps/ios/Checks/world.json")
    let person = Room.Cells(w: 20, h: 28, palette: [0xF0C090], at: Array(repeating: 0, count: 560))
    let around = Room.Around(friend, plain: hall) { _ in person }
    check("a friend's room has the viewer's own over it and the rest of the building under it", around.floor == 2 && around.ghost?.still == true && around.ghost?.person != nil && around.under >= around.below.keys.max() ?? 0 && around.above.keys.allSatisfy { $0 < 2 })
    let made = Room.paint(around) { _ in nil }
    check("three sheets stand over it, the room at the top two storeys up", made.above.count == 3 && made.above[1].from.y == Room.paint(around.ghost ?? Room.Scene()).sheet.from.y - 2 * Room.storey)
    let own = Room.Around(mine, plain: hall) { _ in person }
    check("over the viewer's own room there is only sky", own.ghost == nil && Room.paint(own) { _ in nil }.above.isEmpty && Room.paint(own) { _ in nil }.floors.count == own.below.count && own.below.count == 2)
    func shot(_ home: Room.Home, _ change: (inout Room.Scene) -> Void = { _ in }) -> Room.Shot {
        var scene = home.scene(person: person, icons: [:])
        change(&scene)
        return Room.Shot(home, scene, Room.Around(home, plain: hall) { _ in person })
    }
    func under(_ home: Room.Home, _ sky: String) -> Room.Home {
        var home = home
        home.sky = try! JSONDecoder().decode(Sky.self, from: Data(sky.utf8))
        return home
    }
    let night = under(mine, #"{"season":"winter","light":"night","weather":"clear","moon":{"at":0.4,"phase":0.5}}"#)
    let later = under(mine, #"{"season":"winter","light":"night","weather":"clear","moon":{"at":0.41,"phase":0.5}}"#)
    let snow = under(mine, #"{"season":"winter","light":"night","weather":"snow","moon":{"at":0.4,"phase":0.5}}"#)
    check("a moon a little further on is another sky over the same picture", shot(later) != shot(night) && shot(later).painted(as: shot(night)))
    check("snow past the window is painted", !shot(snow).painted(as: shot(night)))
    check("so is a piece in hand, and a friend's room", !shot(night) { $0.picked = "bed" }.painted(as: shot(night)) && !shot(friend).painted(as: shot(night)))
    check("a building that did not change is the same building", Room.Around(mine, plain: hall) { _ in person } == own && around != own)
}

private func board() {
    let screen = Room.Size(w: 390, h: 844)
    let board = Room.Board(screen: screen, layout: Room.Layout(), floor: 2, under: 4, bounds: (-150, -200, 150, 500), horizon: 60)
    let home = board.home, middle = Dot(x: 195, y: 422)
    func still(_ camera: Room.Camera, _ point: Dot, _ was: Room.Camera) -> Bool {
        let (a, b) = (camera.under(point, board.world), was.under(point, board.world))
        return abs(a.x - b.x) < 0.001 && abs(a.y - b.y) < 0.001
    }
    check("a pinch holds the room under the fingers", still(board.pulled(home, dx: 0, dy: 0, by: 1.4, at: Dot(x: 120, y: 500)), Dot(x: 120, y: 500), home))
    check("and stops at both ends", board.pulled(home, dx: 0, dy: 0, by: 50, at: middle).k == home.k * 3 && board.pulled(home, dx: 0, dy: 0, by: 0.001, at: middle).k == board.farthest && board.farthest <= board.away.k)
    check("where the view rests it is let be", board.clamped(home) == home && board.stretched(home) == home)
    var pulled = home
    pulled.x += 4000
    let held = board.clamped(pulled), given = board.stretched(pulled)
    check("past its edge it gives, less and less, and never a whole screen", given.x > held.x && given.x - held.x < screen.w && held.x == screen.w * 0.65)
    var more = pulled
    more.x += 100
    check("the further the slower", board.stretched(more).x - given.x < 20)
    let bit = (0 ..< 40).reduce(home) { at, _ in board.pulled(at, dx: 100, dy: 0, by: 1, at: middle) }
    let back = (0 ..< 40).reduce(bit) { at, _ in board.pulled(at, dx: -100, dy: 0, by: 1, at: middle) }
    check("pulled bit by bit it gives as much as at once, and comes back the way it went", abs(bit.x - given.x) < 0.5 && abs(back.x - home.x) < 0.5 && back.k == home.k)
    let away = board.away, box = board.whole
    check("the whole hall fits between the keys", away.x + box.x0 * away.k >= -0.001 && away.x + box.x1 * away.k <= screen.w + 0.001 && away.y + box.y0 * away.k >= Room.Board.head - 0.001 && away.y + box.y1 * away.k <= screen.h - Room.Board.foot + 0.001)
    let down = board.start(from: 0, to: 2)
    check("coming from two floors up the view starts there", abs(down.y - home.y - 2 * Room.storey * home.k) < 0.001 && down.x == home.x && board.start(from: 2, to: 2) == home)
    check("the way there starts and ends where it should, and never turns back", Room.ease(0) == 0 && Room.ease(1) == 1 && (1 ... 40).allSatisfy { Room.ease(Double($0) / 40) >= Room.ease(Double($0 - 1) / 40) } && Room.ease(0.25) > 0.6)
    let quick = Room.Drift.flick(from: home, dx: 0, dy: -900)
    let path = (0 ... 400).map { quick.at(Double($0) / 60, board).camera.y }
    check("a flick carries the view on and it comes to rest inside", path[1] < home.y && quick.at(400 / 60.0, board).done && board.reach(home.k).y.contains(path[400]) && zip(path, path.dropFirst()).allSatisfy { abs($0 - $1) < 20 })
    let hard = Room.Drift.flick(from: home, dx: 6000, dy: 0), wide = (0 ... 400).map { hard.at(Double($0) / 60, board).camera.x }
    check("thrown past an edge it comes back to it", (wide.max() ?? 0) > board.reach(home.k).x.upperBound + 1 && wide[400] == board.reach(home.k).x.upperBound && hard.at(400 / 60.0, board).done)
    var past = home
    past.x = -900
    check("and so does one let go past it", Room.Drift.flick(from: past, dx: 0, dy: 0).at(3, board).camera.x == board.reach(home.k).x.lowerBound)
    let step = Room.Drift.travel(from: home, to: board.away, seconds: 0.5)
    check("stepping back starts and ends where it says", still(step.at(0, board).camera, middle, home) && step.at(0.5, board).camera == board.away && step.at(0.5, board).done && !step.at(0.4, board).done)
    let below = board.onward(home.corner(board.world), home.k, from: 0, to: 2), far = board.onward(home.corner(board.world), home.k, from: 0, to: 9)
    check("from one floor to the next the building stands still, and the view sets off from there", abs(below.y - home.y - 2 * Room.storey * home.k) < 0.001 && below.x == home.x && far == board.start(from: 0, to: 9))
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
    var open = fitted(home, ["pin": Room.Spot(surface: .board, x: 5, y: 0)], person: person)
    open.things?.lit = .laptop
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
        look("day", day), look("night", night), look("snow at dusk", snow.sheet), look("a piece that does not fit", stuck), look("seen through", ghost), look("the things, with the laptop open", Room.paint(open).sheet),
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

private func told(plainHall path: String, _ id: String = "plain") -> HallLook {
    struct World: Decodable { struct Named: Decodable { let id: String, look: HallLook }; let halls: [Named] }
    let world: World = read(path)
    return world.halls.first { $0.id == id }?.look ?? world.halls[0].look
}
