// One room painted from its back corner, stroke for stroke as the site draws it (`RoomArt` in
// apps/web/src/platform/room-scene.tsx, room-light.tsx, room.css): the walls, the floor, the loft, every
// piece, the person who lives there, the shadows, the window's light and the hour. Only Foundation in here:
// it is painted off the main thread, and in the checks.
import Foundation

extension Room {
    /// Everything a picture of a room is made of. Two that are equal look the same, so nothing is painted twice.
    struct Scene: Hashable {
        struct Stamp: Hashable {
            /// The icon, a row of marks at a time.
            let icon: [String]
            let color: UInt32
            var picked = false
        }

        var layout = Layout()
        var floor: Pattern?
        var wallpaper: Pattern?
        var outlook = Outlook(season: .fall, light: .day)
        var standing: [Standing] = []
        /// The drawings of the pieces, by id.
        var art: [String: Drawing] = [:]
        /// Whoever lives here, as a drawing of the room's own cells.
        var person: Cells?
        /// The stamps the short wall has room for, and how many more there are.
        var stamps: [Stamp] = []
        var more = 0
        /// The icon that counts the rest.
        var plus: [String] = []
        /// A picture of a room over another (your own above a friend's): it brings no light and no shadow.
        var still = false
        /// The light is on: the hour is off, so what is being placed or painted shows its own colors.
        var lit = false
        /// The loft is looked through.
        var see = false
        var picked: String?
        /// The picked piece is held: the steps round it show, and whether it fits where it is.
        var held: Bool?
        /// The empty tile waiting for a piece.
        var target: Dot?
        /// What opens the rest of Afterclass from here: only in the player's own room.
        var things: Things?

        /// Only what `shell(_:scale:)` paints: two scenes with the same walls and floor have the same one.
        var bare: Scene {
            Scene(layout: layout, floor: floor, wallpaper: wallpaper, outlook: outlook, stamps: stamps, more: more, plus: plus, still: still)
        }
    }

    static let night: UInt32 = 0x0B0D1C
    static let paper: UInt32 = 0xF7F4EA
    static let bad: UInt32 = 0xFF6B6B
    /// How strong every shadow is.
    static let shade = 0.3

    /// What the hour does to a room: the color all of it is multiplied by, how near a lamp brings what it
    /// lights back to its own color, and the light through the window.
    static func hour(_ light: Light) -> (tint: UInt32?, lamps: Double, beam: Ink) {
        switch light {
        case .dawn: (0xFFD9D6, 0.7, Ink(0xFFD6A0, 0.4))
        case .day: (nil, 0, Ink(0xFFF6C8, 0.3))
        case .dusk: (0xECB2BC, 0.9, Ink(0xFFA050, 0.42))
        case .night: (0x9490DC, 1, Ink(0xBECDFF, 0.2))
        }
    }

    /// The window's light, or nil when nothing outside throws any: under cloud, and on a night with no moon up.
    static func beam(_ look: Outlook) -> Ink? {
        if look.weather != nil, look.gray || (look.light == .night && !look.moon) { return nil }
        return hour(look.light).beam
    }

    /// The four panes of the window on the floor, in tiles: what the light through each one falls on.
    static func panes(_ rows: Double) -> [[Dot]] {
        let high = wallRows - window.y, low = wallRows - window.y - window.h, bar = 0.08
        func on(_ u: Double, _ z: Double) -> Dot { Dot(x: u + 0.3 * z, y: min(rows, z)) }
        var out: [[Dot]] = []
        for (u0, u1) in [(window.x + bar, window.x + window.w / 2 - bar), (window.x + window.w / 2 + bar, window.x + window.w - bar)] {
            for (z0, z1) in [(low + 0.25, low + window.h / 2 - bar), (low + window.h / 2 + bar, high - bar)] {
                out.append([on(u0, z1), on(u1, z1), on(u1, z0), on(u0, z0)])
            }
        }
        return out
    }

    // MARK: Floors and walls

    /// The item patterns are sized for a banner; a floor or a wall shows them at the room's scale.
    private static let pattern = 8.0 / 14

    /// The color of a pattern at a point of the box it fills, in the site's own pixels.
    static func color(_ art: Pattern, _ x: Double, _ y: Double, _ w: Double, _ h: Double) -> UInt32 {
        let a = art.colors.first ?? 0x141838
        let b = art.colors.count > 1 ? art.colors[1] : a
        let c = art.colors.count > 2 ? art.colors[2] : b
        func within(_ v: Double, _ n: Double) -> Double { v - (v / n).rounded(.down) * n }
        func dot(_ side: Double, _ slip: Double, _ r: Double) -> Bool {
            let i = within(x - slip, side) - side / 2, j = within(y - slip, side) - side / 2
            return i * i + j * j < r * r
        }
        switch art.name {
        case "stripes": return within((x + y) / 2.0.squareRoot(), 28) < 14 ? a : b
        case "checker": return (within(x, 28) < 14) == (within(y, 28) < 14) ? a : b
        case "grid": return within(x, 22) < 2 || within(y, 22) < 2 ? b : a
        case "rays":
            let turn = atan2(x - w / 2, h * 1.2 - y) * 180 / .pi
            return within(turn + 8, 16) < 8 ? a : b
        case "dots": return dot(20, 0, 4.1) ? b : a
        case "waves":
            let i = within(x, 32) - 16, j = within(y, 18) - 18, far = (i * i + j * j).squareRoot()
            return far > 9.27 && far < 12.64 ? b : a
        case "stars": return dot(34, 0, 2.4) ? b : dot(34, 17, 1.68) ? c : a
        default: return a
        }
    }

    /// A bare floor is boards along the long wall, the joints of one row half way along the next.
    private static func boards(_ x: Double, _ y: Double) -> UInt32 {
        let row = (y / 14).rounded(.down), down = y - row * 14
        let odd = Int(row) % 2 != 0
        let along = (x + (odd ? 42 : 0)).truncatingRemainder(dividingBy: 84)
        if along < 1 || down < 1 { return 0x7C4425 }
        return down < 2 ? 0xEFB877 : odd ? 0xB57341 : 0xC07F4A
    }

    private static func dim(_ color: UInt32, _ by: Double) -> UInt32 {
        func part(_ shift: UInt32) -> UInt32 { UInt32((Double(color >> shift & 0xFF) * by).rounded()) << shift }
        return part(16) | part(8) | part(0)
    }

    /// The parts of a room that a slide does not change, painted once: walls, skirting, floor and slab, the window's light.
    static func shell(_ scene: Scene, scale: Int) -> Sheet {
        let world = World(scene.layout)
        var sheet = Sheet(from: Dot(x: -world.ox, y: -world.oy), w: world.w, h: world.h, scale: scale)
        let long = cols * tile, short = world.depth * tile, up = Dot(x: 0, y: -wallH)
        // A room that is only seen through is a line round each side, with a little of its paint.
        let much = scene.still ? 0.28 : 1
        func line(_ plane: Plane, _ width: Double, _ height: Double) {
            if scene.still { sheet.lay(plane, w: width, h: height) { u, v in u < 1 || v < 1 || u >= width - 1 || v >= height - 1 ? Ink(paper) : .none } }
        }
        func wall(_ plane: Plane, _ width: Double, _ light: Double) {
            let hung = scene.wallpaper
            line(plane, width, wallH)
            sheet.lay(plane, w: width, h: wallH) { u, v in
                Ink(dim(hung.map { color($0, u / pattern, v / pattern, width / pattern, wallH / pattern) } ?? 0x33408C, light), much)
            }
            if scene.still { return }
            sheet.lay(plane, y: wallH - 5, w: width, h: 5) { _, v in
                let down = v - (wallH - 5)
                return Ink(down < 0.5 || down >= 4.5 ? night : down < 1 ? white[0] : down < 3 ? white[1] : down < 4 ? white[2] : white[3])
            }
            // The corner the walls meet in is a little darker, in two steps.
            sheet.lay(plane, w: 3, h: wallH) { _, _ in Ink(night, 0.26) }
            sheet.lay(plane, x: 3, w: 5, h: wallH) { _, _ in Ink(night, 0.12) }
        }
        wall(.short(up), short, 0.86)
        for (i, stamp) in (scene.stamps + (scene.more > 0 ? [Scene.Stamp(icon: scene.plus, color: paper)] : [])).enumerated() {
            stick(stamp, i, scene.layout, on: &sheet)
        }
        wall(.long(up), long, 1)

        let floor = scene.floor
        line(.floor(Dot(x: 0, y: 0)), long, short)
        sheet.lay(.floor(Dot(x: 0, y: 0)), w: long, h: short) { u, v in
            Ink(floor.map { color($0, u / pattern, v / pattern, long / pattern, short / pattern) } ?? boards(u / pattern, v / pattern), much)
        }
        edge(.long(project(0, world.depth)), long, slab, 0x3A2A4A, much, on: &sheet)
        edge(.short(project(cols, 0)), short, slab, 0x241A33, much, on: &sheet)
        if scene.still { return sheet }
        // A line to a tile, and the floor a little darker along both walls.
        sheet.lay(.floor(Dot(x: 0, y: 0)), w: long, h: short) { u, v in u.truncatingRemainder(dividingBy: 16) < 0.5 ? Ink(night, 0.1) : .none }
        sheet.lay(.floor(Dot(x: 0, y: 0)), w: long, h: short) { u, v in v.truncatingRemainder(dividingBy: 16) < 0.5 ? Ink(night, 0.1) : .none }
        sheet.lay(.floor(Dot(x: 0, y: 0)), w: long, h: 4) { _, v in Ink(night, v < 2 ? 0.24 : 0.12) }
        sheet.lay(.floor(Dot(x: 0, y: 0)), w: 4, h: short) { u, _ in Ink(night, u < 2 ? 0.24 : 0.12) }
        if let beam = beam(scene.outlook) {
            let plane = Plane.floor(Dot(x: 0, y: 0))
            for pane in panes(world.depth) { sheet.fill(pane.map { plane.on($0.x * tile, $0.y * tile) }, beam) }
        }
        return sheet
    }

    /// The front edge of a slab, with an ink line round it.
    private static func edge(_ plane: Plane, _ w: Double, _ h: Double, _ color: UInt32, _ much: Double = 1, on sheet: inout Sheet) {
        sheet.lay(plane, w: w, h: h) { u, v in Ink(u < 1 || v < 1 || u >= w - 1 || v >= h - 1 ? night : color, much) }
    }

    /// A friend's stamp on the short wall, stuck on a little crooked.
    private static func stick(_ stamp: Scene.Stamp, _ n: Int, _ layout: Layout, on sheet: inout Sheet) {
        let box = stampBox(n, layout), rows = stamp.icon.map { Array($0.utf8) }
        let turn = (n % 2 == 1 ? 5.0 : -6) * .pi / 180
        let around = 3.0
        sheet.lay(.short(Dot(x: 0, y: -wallH)), x: box.x - around, y: box.y - around, w: box.w + around * 2, h: box.h + around * 2) { u, v in
            // Seen from inside the room the wall runs the other way, so the stamp is turned back to read right.
            let i = -(u - box.x - 7), j = v - box.y - 7
            let x = i * cos(turn) + j * sin(turn), y = j * cos(turn) - i * sin(turn)
            func round(_ out: Double, _ r: Double) -> Bool {
                let over = (x: max(0, abs(x) - (7 + out - r)), y: max(0, abs(y) - (7 + out - r)))
                return over.x * over.x + over.y * over.y < r * r
            }
            guard round(0, 3) else { return stamp.picked && round(1.5, 4.5) ? Ink(paper) : .none }
            let col = Int(((x + 5) / 10 * 9).rounded(.down)), row = Int(((y + 5) / 10 * 9).rounded(.down))
            let drawn = rows.indices.contains(row) && rows[row].indices.contains(col) && rows[row][col] == UInt8(ascii: "#")
            return Ink(drawn ? stamp.color : night)
        }
    }

    // MARK: The whole room

    struct Painting {
        let sheet: Sheet
        /// What falls past the window, for each of its four steps: only where the window still shows.
        let falling: [Sheet]
    }

    /// Paint a room. `shell` is what `shell(_:scale:)` made for the same walls and floor, when there is one.
    static func paint(_ scene: Scene, scale: Int = 4, shell known: Sheet? = nil) -> Painting {
        let world = World(scene.layout), layout = scene.layout, still = scene.still
        var sheet = known ?? shell(scene, scale: scale)
        let up = Dot(x: 0, y: -wallH), wall = Plane.long(up)
        let drawn = scene.standing.compactMap { standing in scene.art[standing.itemId].map { (standing, $0) } }
        let hung = drawn.filter { $0.0.surface == .wall }
        let things = still ? nil : scene.things
        /// A thing that is open, or catches the light, has a thin line round it.
        func rimmed(_ place: Door.Place, _ cells: Cells, _ fine: Int) -> (cells: Cells, pad: Double, fine: Int) {
            guard let things, !things.busy, things.lit == place else { return (cells, 0, fine) }
            return (outline(fine == 1 ? cells.doubled : cells, 1, paper), 0.5, 2)
        }
        func rim(_ place: Door.Place, _ box: (x: Double, y: Double, w: Double, h: Double), on sheet: inout Sheet) {
            guard let things, !things.busy, things.lit == place else { return }
            let (x, y, w, h) = (box.x * tile, box.y * tile, box.w * tile, box.h * tile)
            sheet.lay(wall, x: x - 0.5, y: y - 0.5, w: w + 1, h: h + 1) { u, v in u < x || v < y || u >= x + w || v >= y + h ? Ink(paper) : .none }
        }
        /// The piece in hand has a line round it, and shows it cannot stand there.
        func outlined(_ id: String, _ cells: Cells, _ fine: Int) -> (cells: Cells, pad: Double, opacity: Double) {
            guard !still, scene.picked == id else { return (cells, 0, 1) }
            return (outline(cells, fine, scene.held == false ? bad : paper), 1, scene.held == false ? 0.85 : 1)
        }

        // The long wall: what hangs there throws its own shape a cell and a half down and to the right.
        if !still {
            var fallen = sheet.shadow()
            for box in [window, board] {
                let (x, y) = (box.x * tile + 1.5, box.y * tile + 1.5), (w, h) = (box.w * tile, box.h * tile)
                sheet.cast([wall.on(x, y), wall.on(x + w, y), wall.on(x + w, y + h), wall.on(x, y + h)], on: &fallen)
            }
            let edge = [wall.on(0, 0), wall.on(cols * tile, 0), wall.on(cols * tile, wallH), wall.on(0, wallH)]
            sheet.lay(fallen, inside: edge, Ink(night, shade))
            for (standing, art) in hung {
                let cells = art.side(0).cells, fine = Double(art.fine)
                let (x, y) = (standing.x * tile + 1.5, standing.y * tile + 1.5)
                sheet.lay(wall, x: x, y: y, w: Double(cells.w) / fine, h: Double(cells.h) / fine) { u, v in
                    let i = Int((u - x) * fine), j = Int((v - y) * fine)
                    // Behind the window and the board the wall is already dark.
                    let dark = [window, board].contains { u >= $0.x * tile + 1.5 && u < ($0.x + $0.w) * tile + 1.5 && v >= $0.y * tile + 1.5 && v < ($0.y + $0.h) * tile + 1.5 }
                    return cells.painted(i, j) && !dark ? Ink(night, shade) : .none
                }
            }
        }
        rim(.window, (window.x, window.y, window.w, window.h), on: &sheet)
        rim(.board, (board.x, board.y, board.w, board.h), on: &sheet)
        lay(windowArt(scene.outlook), on: wall, x: window.x * tile, y: window.y * tile, w: 32, h: 32, sheet: &sheet)
        lay(corkArt, on: wall, x: board.x * tile, y: board.y * tile, w: 32, h: 32, sheet: &sheet)
        if let things { stick(things.flyers, pinned: scene.standing.filter { $0.surface == .board }.map(\.x), on: wall, sheet: &sheet) }
        for (pin, art) in drawn where pin.surface == .board {
            let n = Int(pin.x), cells = art.side(0).cells
            // As large as it goes in its slot, in the middle of it.
            let by = 8 / Double(max(cells.w, cells.h, 1)), w = Double(cells.w) * by, h = Double(cells.h) * by
            lay(cells, on: wall, x: board.x * tile + 3 + Double(n % 3 * 9) + (8 - w) / 2, y: board.y * tile + 4 + Double(n / 3 * 13) + (8 - h) / 2, w: w, h: h, sheet: &sheet)
        }
        let view = scene.outlook.falls == nil ? nil : sheet
        foot(scene, .wall, on: wall, sheet: &sheet)
        for (standing, art) in hung {
            let piece = outlined(standing.itemId, art.side(0).cells, art.fine)
            let w = Double(piece.cells.w) / Double(art.fine), h = Double(piece.cells.h) / Double(art.fine)
            lay(piece.cells, on: wall, x: standing.x * tile - piece.pad, y: standing.y * tile - piece.pad, w: w, h: h, opacity: piece.opacity, sheet: &sheet)
        }

        // The floor, and what falls on it.
        let ground = Plane.floor(Dot(x: 0, y: 0))
        foot(scene, .floor, on: ground, sheet: &sheet)
        if !still, let target = scene.target {
            let (x, y) = (target.x * tile, target.y * tile)
            sheet.lay(ground, x: x, y: y, w: tile, h: tile) { u, v in u - x < 1 || v - y < 1 || u - x >= tile - 1 || v - y >= tile - 1 ? Ink(paper) : Ink(paper, 0.3) }
        }
        let boxes = Dictionary(uniqueKeysWithValues: drawn.filter { $0.0.surface == .floor || $0.0.surface == .loft }.map { ($0.0.itemId, box($0.0, $0.1)) })
        let byId = Dictionary(uniqueKeysWithValues: drawn.map { ($0.0.itemId, $0) })
        let spots = stands(scene), someone = scene.person == nil ? nil : spots.person
        let order = order(layout, scene.standing.filter { boxes[$0.itemId] != nil }, flat: Set(boxes.filter(\.value.flat).keys), person: spots.person, laptop: spots.laptop)
        func shadows(_ surface: Surface, inside edge: [Dot], also: [[Dot]], on sheet: inout Sheet) {
            var fallen = sheet.shadow()
            for shape in also { sheet.cast(shape, on: &fallen) }
            for (standing, art) in drawn where standing.surface == surface {
                guard let box = boxes[standing.itemId], let shadow = art.side(standing.turn).shadow else { continue }
                let fine = Double(art.fine)
                sheet.cast(shadow.cells, at: Dot(x: box.left + Double(shadow.x) / fine, y: box.top + Double(shadow.y) / fine), fine: art.fine, on: &fallen)
            }
            sheet.lay(fallen, inside: edge, Ink(night, shade))
        }
        func deck(_ z: Double, slip: Double = 0) -> [Dot] {
            [project(loft.x, loft.y, z), project(loft.x + loft.w, loft.y, z), project(loft.x + loft.w, loft.y + loft.h, z), project(loft.x, loft.y + loft.h, z)].map { Dot(x: $0.x + slip, y: $0.y) }
        }
        if !still {
            var also: [[Dot]] = layout.loft ? [deck(0, slip: 17)] : []
            if let someone {
                let at = project(someone.x, someone.y)
                also.append([Dot(x: at.x - 7, y: at.y + 8), Dot(x: at.x + 3, y: at.y + 4), Dot(x: at.x + 12, y: at.y + 8), Dot(x: at.x + 3, y: at.y + 12)])
            }
            shadows(.floor, inside: [project(0, 0), project(cols, 0), project(cols, world.depth), project(0, world.depth)], also: also, on: &sheet)
        }

        func stand(_ id: String, on sheet: inout Sheet) {
            guard let (standing, art) = byId[id], let box = boxes[id] else { return }
            if id == Door.laptop, things?.lit == .laptop {
                let desk = rimmed(.laptop, art.side(standing.turn).cells, art.fine)
                return sheet.draw(desk.cells, at: Dot(x: box.left - desk.pad, y: box.top - desk.pad), fine: desk.fine)
            }
            let piece = outlined(id, art.side(standing.turn).cells, art.fine)
            sheet.draw(piece.cells, at: Dot(x: box.left - piece.pad, y: box.top - piece.pad), fine: art.fine, opacity: piece.opacity)
        }
        for part in order.floor {
            switch part {
            case .piece(let id): stand(id, on: &sheet)
            case .person:
                guard let someone, let person = scene.person else { continue }
                let box = personBox(someone), you = rimmed(.you, person, 1)
                sheet.draw(you.cells, at: Dot(x: box.left - you.pad, y: box.top - you.pad), fine: you.fine)
            case .laptop:
                guard let at = spots.laptop else { continue }
                let box = laptopBox(at), screen = rimmed(.laptop, laptop, 2)
                sheet.draw(screen.cells, at: Dot(x: box.left - screen.pad, y: box.top - screen.pad), fine: screen.fine)
            case .post(let n):
                let at = project(posts[n].x, posts[n].y)
                sheet.lay(Plane(a: 1, b: 0, c: 0, d: 1, at: Dot(x: at.x - 1, y: at.y - deckZ)), w: 3, h: deckZ) { u, v in
                    Ink(u < 0.5 || u >= 2.5 || v < 0.5 || v >= deckZ - 0.5 ? night : u < 1 ? wood[1] : u < 1.5 ? wood[2] : wood[3])
                }
            case .loft:
                var top = Sheet(from: sheet.from, w: world.w, h: world.h, scale: sheet.scale)
                let plane = Plane.floor(project(loft.x, loft.y, deckZ)), w = loft.w * tile, h = loft.h * tile
                top.lay(plane, w: w, h: h) { u, v in
                    if u < 1 || v < 1 || u >= w - 1 || v >= h - 1 { return Ink(night) }
                    let down = v.truncatingRemainder(dividingBy: 8)
                    return Ink(down < 0.5 ? wood[3] : down < 1 ? wood[0] : wood[1])
                }
                foot(scene, .loft, on: plane, sheet: &top)
                Room.edge(.long(project(loft.x, loft.y + loft.h, deckZ)), w, 4, wood[2], on: &top)
                Room.edge(.short(project(loft.x + loft.w, loft.y, deckZ)), h, 4, wood[3], on: &top)
                if !still { shadows(.loft, inside: deck(deckZ), also: [], on: &top) }
                for id in order.loft { stand(id, on: &top) }
                sheet.lay(top, opacity: scene.see ? 0.26 : 1)
            }
        }

        var falling = view.map { fall(scene.outlook, over: $0, now: sheet) } ?? []
        if !still, !scene.lit {
            let (tint, strength, _) = hour(scene.outlook.light)
            if let tint {
                let glows = glows(drawn, boxes, tint, strength)
                let whole = [project(0, 0, wallH), project(cols, 0, wallH), project(cols, 0), project(cols, world.depth), project(0, world.depth), project(0, world.depth, wallH)]
                sheet.tint(whole, tint, glows)
                for i in falling.indices { falling[i].tint(whole, tint, glows) }
            }
        }
        if still { sheet.fade() }
        return Painting(sheet: sheet, falling: falling)
    }

    /// What each thing looks like while it catches the light: only the cells of the picture that change, so it can be shown over it.
    static func glints(_ scene: Scene, over made: Sheet, scale: Int, shell: Sheet? = nil) -> [(place: Door.Place, sheet: Sheet)] {
        guard let asked = scene.things, !asked.busy, !scene.still else { return [] }
        return things.compactMap { place in
            var lit = scene
            lit.things?.lit = place
            return paint(lit, scale: scale, shell: shell).sheet.changed(from: made).map { (place, $0) }
        }
    }

    /// Something on campus on a flyer, pinned up a little uneven.
    private static func stick(_ flyers: [Things.Flyer], pinned: [Double], on wall: Plane, sheet: inout Sheet) {
        for (flyer, at) in zip(flyers, Room.flyers(flyers.count, pinned: pinned)) {
            let x = board.x * tile + at.x, y = board.y * tile + at.y, rows = flyer.icon.map { Array($0.utf8) }
            let soft = UInt32(0x28140A)
            sheet.lay(wall, x: x + 0.5, y: y + 1, w: 8, h: 10) { u, v in u >= x + 8 || v >= y + 10 ? Ink(soft, 0.45) : .none }
            sheet.lay(wall, x: x, y: y, w: 8, h: 10) { u, v in
                let col = Int(((u - x - 1) / 6 * 9).rounded(.down)), row = Int(((v - y - 2) / 6 * 9).rounded(.down))
                return Ink(rows.indices.contains(row) && rows[row].indices.contains(col) && rows[row][col] == UInt8(ascii: "#") ? flyer.ink : flyer.color)
            }
            sheet.lay(wall, x: x, y: y, w: 8, h: 10) { u, v in u < x + 0.5 || v < y + 0.5 ? Ink(0xFFFFFF, 0.6) : u >= x + 7.5 || v >= y + 9.5 ? Ink(0, 0.3) : .none }
            sheet.lay(wall, x: x + 3.5, y: y, w: 2, h: 2) { u, v in u >= x + 5 || v >= y + 1.5 ? Ink(soft, 0.6) : .none }
            sheet.lay(wall, x: x + 3, y: y - 0.5, w: 2, h: 2) { _, _ in Ink(0xE8304A) }
        }
    }

    /// A drawing in the plane of a wall, `w` by `h` cells of the room.
    private static func lay(_ cells: Cells, on plane: Plane, x: Double, y: Double, w: Double, h: Double, opacity: Double = 1, sheet: inout Sheet) {
        let inks = cells.palette.map { Ink($0, opacity) }
        let across = Double(cells.w) / w, down = Double(cells.h) / h
        sheet.lay(plane, x: x, y: y, w: w, h: h) { u, v in
            let mark = cells.at[min(cells.h - 1, Int((v - y) * down)) * cells.w + min(cells.w - 1, Int((u - x) * across))]
            return mark == Cells.clear ? .none : inks[Int(mark)]
        }
    }

    /// Under the piece in hand: the quarter steps round it, and the floor or the wall it would take, lit where it can go and marked where it cannot.
    private static func foot(_ scene: Scene, _ surface: Surface, on plane: Plane, sheet: inout Sheet) {
        guard !scene.still, let fits = scene.held, let piece = scene.standing.first(where: { $0.itemId == scene.picked }), piece.surface == surface else { return }
        let size = grid(surface, scene.layout)
        let x0 = max(0, piece.x.rounded(.down) - 1) * tile, y0 = max(0, piece.y.rounded(.down) - 1) * tile
        let x1 = min(size.w, (piece.x + piece.w).rounded(.up) + 1) * tile, y1 = min(size.h, (piece.y + piece.h).rounded(.up) + 1) * tile
        let faint = Ink(paper, 0.2)
        for along in [true, false] {
            sheet.lay(plane, x: x0, y: y0, w: x1 - x0, h: y1 - y0) { u, v in (along ? u - x0 : v - y0).truncatingRemainder(dividingBy: 4) < 1 ? faint : .none }
        }
        let (x, y, w, h) = (piece.x * tile, piece.y * tile, piece.w * tile, piece.h * tile)
        let color = fits ? paper : bad
        sheet.lay(plane, x: x, y: y, w: w, h: h) { u, v in u - x < 1 || v - y < 1 || u - x >= w - 1 || v - y >= h - 1 ? Ink(color) : Ink(color, fits ? 0.3 : 0.55) }
    }

    /// A drawing with a line round it, a cell of the room thick, and that much larger on every side.
    static func outline(_ cells: Cells, _ fine: Int, _ color: UInt32) -> Cells {
        let w = cells.w + fine * 2, h = cells.h + fine * 2, line = UInt8(cells.palette.count)
        var at = Array(repeating: Cells.clear, count: w * h)
        for y in 0 ..< cells.h {
            for x in 0 ..< cells.w where cells.at[y * cells.w + x] != Cells.clear {
                for j in 0 ... fine * 2 { for i in 0 ... fine * 2 { at[(y + j) * w + x + i] = line } }
            }
        }
        for y in 0 ..< cells.h {
            for x in 0 ..< cells.w where cells.at[y * cells.w + x] != Cells.clear { at[(y + fine) * w + x + fine] = cells.at[y * cells.w + x] }
        }
        return Cells(w: w, h: h, palette: cells.palette + [color], at: at)
    }

    /// The rings of every lamp in the room, the outer ones of all first, so two near each other join up.
    private static func glows(_ drawn: [(Standing, Drawing)], _ boxes: [String: Box], _ tint: UInt32, _ strength: Double) -> [Sheet.Glow] {
        let up = drawn.filter { $0.0.surface == .floor } + drawn.filter { $0.0.surface == .loft } + drawn.filter { $0.0.surface == .wall }
        return [(1, 0.4), (0.72, 0.72), (0.44, 1)].flatMap { share, lit in
            up.compactMap { standing, art -> Sheet.Glow? in
                guard let lamp = art.side(standing.surface == .wall ? 0 : standing.turn).lamp else { return nil }
                let fine = Double(art.fine), at: Dot
                if standing.surface == .wall {
                    // A point of the wall lands half as far down as it is along.
                    let along = standing.x * tile + Double(lamp.x) / fine
                    at = Dot(x: along, y: standing.y * tile - wallH + along / 2 + Double(lamp.y) / fine)
                } else {
                    guard let box = boxes[standing.itemId] else { return nil }
                    at = Dot(x: box.left + Double(lamp.x) / fine, y: box.top + Double(lamp.y) / fine)
                }
                let color = Paint.mix(tint, Paint.mix(0xFFFFFF, lamp.color, 0.3), lit * strength)
                return Sheet.Glow(x: (at.x + 0.5).rounded(.down), y: (at.y + 0.5).rounded(.down), r: Double(lamp.reach) / fine * share, color: color)
            }
        }
    }

    /// What falls past the window at each of its four steps, on the glass that is still in view when the room is done.
    private static func fall(_ look: Outlook, over window: Sheet, now: Sheet) -> [Sheet] {
        guard let falls = look.falls, let (color, runs) = falling[falls] else { return [] }
        let plane = Plane.long(Dot(x: 0, y: -wallH)), x0 = Room.window.x * tile, y0 = Room.window.y * tile
        let top = plane.on(x0, y0), foot = plane.on(x0 + 32, y0 + 32)
        return (0 ..< 4).map { step in
            var sheet = Sheet(from: top, w: foot.x - top.x, h: foot.y - top.y, scale: now.scale)
            for run in runs { sheet.lay(plane, x: x0 + Double(run.x) / 2, y: y0 + Double(run.y + step) / 2, w: Double(run.w) / 2, h: Double(run.h) / 2) { _, _ in Ink(color) } }
            let left = Int(((top.x - now.from.x) * Double(now.scale)).rounded()), down = Int(((top.y - now.from.y) * Double(now.scale)).rounded())
            for y in 0 ..< sheet.h {
                for x in 0 ..< sheet.w {
                    let i = (y + down) * now.w + x + left
                    if window.dots[i] != now.dots[i] { sheet.dots[y * sheet.w + x] = 0 }
                }
            }
            return sheet
        }
    }

    /// What stands or hangs under a point, the one in front first: a piece where it is painted, or else the nearest
    /// within a thumb's slack, and in the player's own room the laptop and whoever lives there.
    static func standing(at point: Dot, _ scene: Scene, slack: Double = 0) -> Touch? {
        var hits: [Touch] = []
        let things = scene.things.map { !$0.busy } ?? false, spots = stands(scene)
        func within(_ box: Box, _ x: Double, _ y: Double) -> Bool {
            point.x >= box.left - x && point.x < box.left + box.w + x && point.y >= box.top - y && point.y < box.top + box.h + y
        }
        let drawn = scene.standing.compactMap { standing in scene.art[standing.itemId].map { (standing, $0) } }
        func near(_ cells: Cells, _ x: Double, _ y: Double, _ fine: Int) -> Bool {
            let i = Int((x * Double(fine)).rounded(.down)), j = Int((y * Double(fine)).rounded(.down)), r = Int(slack * Double(fine))
            for dy in -r ... r { for dx in -r ... r where dx * dx + dy * dy <= r * r && cells.painted(i + dx, j + dy) { return true } }
            return false
        }
        let on = Plane.long(Dot(x: 0, y: -wallH)).under(point)
        for (standing, art) in drawn where standing.surface == .wall {
            if near(art.side(0).cells, on.x - standing.x * tile, on.y - standing.y * tile, art.fine) { hits.append(.piece(standing.itemId)) }
        }
        var boxes: [String: Box] = [:]
        var byId: [String: (Standing, Drawing)] = [:]
        for (standing, art) in drawn where standing.surface == .floor || standing.surface == .loft {
            boxes[standing.itemId] = box(standing, art)
            byId[standing.itemId] = (standing, art)
        }
        let order = order(scene.layout, scene.standing.filter { boxes[$0.itemId] != nil }, flat: Set(boxes.filter(\.value.flat).keys), person: things ? spots.person : nil, laptop: things ? spots.laptop : nil)
        func hit(_ id: String) {
            guard let box = boxes[id], let (standing, art) = byId[id] else { return }
            if near(art.side(standing.turn).cells, point.x - box.left, point.y - box.top, art.fine) { hits.append(things && id == Door.laptop ? .thing(.laptop) : .piece(id)) }
        }
        for part in order.floor {
            switch part {
            case .piece(let id): hit(id)
            case .loft: if !scene.see { order.loft.forEach(hit) }
            // You are narrower than a thumb: a tap reaches a little past the drawing.
            case .person: if scene.person != nil, let at = spots.person, within(personBox(at), 4, 2) { hits.append(.thing(.you)) }
            case .laptop: if let at = spots.laptop, within(laptopBox(at), 0, 0) { hits.append(.thing(.laptop)) }
            default: break
            }
        }
        return hits.last
    }
}

extension Room.Cells {
    /// The same drawing twice as fine.
    var doubled: Self {
        Self(w: w * 2, h: h * 2, palette: palette, at: (0 ..< h * 2).flatMap { y in (0 ..< w * 2).map { x in at[y / 2 * w + x / 2] } })
    }

    /// Any picture of cells, a person's among them.
    init(_ picture: Picture) {
        var palette: [UInt32] = []
        var known: [UInt32: UInt8] = [:]
        let at = picture.cells.map { color -> UInt8 in
            guard let color else { return Self.clear }
            if let n = known[color] { return n }
            guard palette.count < Int(Self.clear) else { return 0 }
            let n = UInt8(palette.count)
            palette.append(color)
            known[color] = n
            return n
        }
        self.init(w: picture.w, h: picture.h, palette: palette, at: at)
    }
}
