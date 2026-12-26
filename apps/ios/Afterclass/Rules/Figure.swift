// A player's character, put together the way the site does it (packages/core/src/character/draw.ts): small
// sprites of role letters painted one over the other, then colored in. The art, the colors and the order of
// the picks are in Character.json, written from the site's own (docs/IOS.md §1b); CI compares more than a
// thousand finished people with the site's. No views here, so the checks can run it without a phone.
import Foundation

/// Everything a player can pick, in the order a look stores it.
enum Field: Int, CaseIterable {
    case skin, head, ears, cheeks, freckles, mark
    case eyes, eyeColor, eyeGap, brows, nose, mouth, lips
    case hair, hairColor, beard, beardColor
    case glasses, glassesColor, hat, hatColor, earrings, piercing, aid, metal
    case build, height, top, topColor, bottom, bottomColor, shoes, shoeColor, move, tile
    case makeup, neck, neckColor
    case mouthAt
}

struct Picture {
    let w: Int
    let h: Int
    /// One color per cell, row by row, as 0xRRGGBB. Nil is an empty cell.
    let cells: [UInt32?]
}

struct Figure {
    /// What the whole person is doing. `sit` is on something low, facing us: its top edge goes at row `seat`
    /// and the soles are at row 53, whatever the person's height. `play` and `laugh` sit too, with a phone in both
    /// hands, and with one arm up and one on the belly. `cheer` stands. Someone in a wheelchair stays in it, in every pose.
    enum Pose: String, CaseIterable, Decodable {
        case stand, sit, play, laugh, cheer
    }

    /// The row of the big picture where the top edge of what a sitting person sits on goes.
    static let seat = 46

    enum Kind: String {
        /// The head and shoulders, 40 cells square.
        case icon
        /// The whole person, 40 by 54.
        case big
        /// The whole person on the dorm room's own pixels, 20 by 27.
        case room
    }

    private let art: CharacterArt
    private var picks: [Int]

    subscript(field: Field) -> Int { picks[field.rawValue] }

    /// How long a look was when the first characters were saved: the version and 38 picks. None is shorter.
    private static let least = 39

    /// Nil for anything that is not exactly a look. A pick added since the first release is written only once
    /// it, or one after it, is off its first option, so a shorter look is one where the rest are.
    init?(look: String, art: CharacterArt) {
        let marks = Array(look.utf8)
        let first = UInt8(ascii: "0")
        guard (Self.least ... Field.allCases.count + 1).contains(marks.count), marks[0] == UInt8(ascii: "1") else { return nil }
        guard marks.count == Self.least || marks.last != first else { return nil }
        var picks: [Int] = []
        for at in Field.allCases.indices {
            guard let n = Self.digits.firstIndex(of: at + 1 < marks.count ? marks[at + 1] : first), n < art.options[at] else { return nil }
            picks.append(n)
        }
        self.art = art
        self.picks = picks
    }

    /// The person as they are saved: one way to write each.
    var look: String {
        var marks = [UInt8(ascii: "1")] + picks.map { Self.digits[$0] }
        while marks.count > Self.least, marks.last == UInt8(ascii: "0") { marks.removeLast() }
        return String(decoding: marks, as: UTF8.self)
    }

    private static let digits = Array("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ".utf8)

    /// The same person with one thing changed for one picture: a frown, closed eyes for a blink.
    func with(_ field: Field, _ option: Int) -> Figure {
        var other = self
        if (0 ..< art.options[field.rawValue]).contains(option) { other.picks[field.rawValue] = option }
        return other
    }

    /// The color of the tile an icon sits on.
    var tile: UInt32 { Paint.hex(art.tiles[self[.tile]]) }

    /// Only the big picture has poses.
    func picture(_ kind: Kind, _ pose: Pose = .stand) -> Picture {
        switch kind {
        case .big:
            return paint(room: false, pose)
        case .room:
            return paint(room: true)
        case .icon:
            // The same face whatever the person's height.
            let whole = with(.height, 1).paint(room: false, top: Self.tops[1])
            let from = (Self.tops[1] - 4) * whole.w
            return Picture(w: whole.w, h: 40, cells: Array(whole.cells[from ..< from + 40 * whole.w]))
        }
    }

    // MARK: Parts

    private struct Layer {
        let key: String
        var dy = 0
        /// Painted only where the bare face is.
        var face = false
        /// A small part laid on the face: the light never falls on it.
        var feature = false
        /// A thin line on the face: on the deepest skin it is drawn light, or ink would lose it.
        var line = false
        /// Hair: what is worn on the head may hide it or cut it off.
        var hair = false
        /// Nothing of it above this row of the drawing: a nose starts under the bridge of a pair of glasses.
        var from = Int.min
    }

    /// Where a mouth can be: the rows it moves down from where it is drawn, in the big picture and in the room's,
    /// whose rows are twice as tall. When it goes up the nose goes with it, so the two never meet.
    private static let mouthAt = [[0, 0], [-1, 0], [1, 1], [2, 1]]
    /// What goes where the mouth goes: a mole by the lip and dimples, and a lip piercing.
    private static let marksByTheMouth: Set = [3, 8]
    private static let lipPiercing = 4
    /// What goes where the nose goes: the stud and the septum ring.
    private static let nosePiercings: Set = [1, 2]
    /// The beards with hair on the lip. It stays between the nose and the mouth.
    private static let moustaches: Set = [1, 2, 3, 6, 7, 9]
    /// The row of the big drawing where a pair of glasses crosses the nose.
    private static let bridge = 16

    /// Tops that reach over the knees of someone sitting: a tunic and a dress.
    private static let longTops: Set = [9, 11]

    /// How far down the drawing starts for a short, medium and tall person.
    private static let tops = [8, 6, 4]
    private static let roomTops = [4, 3, 2]
    private static let wheelchair = 1
    /// Stands for ink in a thin line on the face, until the colors are filled in. No role uses it.
    private static let line: UInt8 = 1
    /// The same on a beard, which can be as dark as ink itself.
    private static let lineOnBeard: UInt8 = 2
    private static let empty: UInt8 = 0

    private var hat: CharacterArt.Hat { art.hats[self[.hat]] }
    private var chair: Bool { self[.move] == Self.wheelchair }

    /// On something low that is not their own chair.
    private func couch(_ pose: Pose) -> Bool { !chair && [.sit, .play, .laugh].contains(pose) }
    private func stature(_ pose: Pose) -> Int { chair || couch(pose) ? 1 : self[.height] }

    /// What each arm does, left and right; nil hangs at the side. A cane stays in its hand unless both are needed.
    private func arms(_ pose: Pose) -> (left: String?, right: String?) {
        let raised = [2, 3].contains(self[.move]) ? "down" : "up"
        switch pose {
        case .stand, .sit: return (nil, nil)
        case .play: return ("hold", "hold")
        case .laugh: return ("belly", raised)
        case .cheer: return ("up", raised)
        }
    }

    /// The parts of a character, in the order they are painted.
    private func stack(room: Bool, _ pose: Pose) -> [Layer] {
        let height = stature(pose)
        let couch = couch(pose)
        let arms = arms(pose)
        let sleeve = art.sleeves[self[.top]]
        let build = self[.build]
        let legs = art.heights[height][room ? 1 : 0]
        let up = art.heights[height][room ? 3 : 2]
        let tuck = hat.tuck ? 1 : 0
        // On the room's grid a pair of glasses is a ring round one cell, so the eye has to be that cell.
        let gap = room && self[.glasses] > 0 ? 0 : self[.eyeGap]
        let mouth = Self.mouthAt[self[.mouthAt]][room ? 1 : 0]
        let nose = min(0, mouth)
        let hair = self[.hair]
        let move = self[.move]
        var layers: [Layer] = []

        if chair { layers.append(Layer(key: "chair.back")) }
        layers.append(Layer(key: "hair.\(hair).behind", hair: true))
        if !couch {
            layers.append(Layer(key: chair ? "legs.seat" : "legs.\(self[.bottom]).\(build).\(height)", dy: -up))
            if move == 4 || move == 5 { layers.append(Layer(key: "limb.\(move - 4).\(height)", dy: -up)) }
            layers.append(Layer(key: "shoes.\(self[.shoes])", dy: legs - up))
        }
        if arms.left == nil { layers.append(Layer(key: "arms.\(sleeve).\(build)", dy: -up)) }
        layers.append(Layer(key: "top.\(self[.top]).\(build)", dy: -up))
        if couch {
            // The knees are nearer to us than the body is.
            layers.append(Layer(key: "lap.\(self[.bottom]).\(Self.longTops.contains(self[.top]) ? 1 : 0)"))
            if move == 4 || move == 5 { layers.append(Layer(key: "limb.\(move - 4).1")) }
            layers.append(Layer(key: "shoes.\(self[.shoes])"))
        }
        layers.append(Layer(key: "neck.\(self[.neck])", dy: -up))
        layers.append(Layer(key: "hair.\(hair).drape", hair: true))
        layers.append(Layer(key: "hat.\(self[.hat]).cloth", dy: -up))
        // Big curly hair under a hat is not cut flat: it is pressed out at the sides instead.
        let pressed = "hair.\(hair).pressed"
        if hat.cut != nil, art.big[pressed] != nil {
            layers.append(Layer(key: pressed))
        } else {
            layers.append(Layer(key: "hair.\(hair).back", hair: true))
        }
        if hat.ears { layers.append(Layer(key: "ears.\(self[.ears])")) }
        layers.append(Layer(key: "head.\(self[.head])"))
        layers.append(Layer(key: "mark.\(self[.mark]).under", dy: Self.marksByTheMouth.contains(self[.mark]) ? mouth : 0, face: true, feature: true))
        layers.append(Layer(key: "freckles.\(self[.freckles])", face: true, feature: true))
        layers.append(Layer(key: "cheeks.\(self[.cheeks]).\(tuck)", face: true, feature: true))
        layers.append(Layer(key: "beard.\(self[.beard]).hang"))
        layers.append(Layer(key: "beard.\(self[.beard]).on", dy: Self.moustaches.contains(self[.beard]) ? nose : 0, face: true))
        layers.append(Layer(key: "nose.\(self[.nose])", dy: nose, feature: true, from: !room && self[.glasses] > 0 ? Self.bridge + 1 : .min))
        layers.append(Layer(key: "mouth.\(self[.mouth])", dy: mouth, feature: true, line: true))
        // The eyes that are only a line: Happy and Line.
        layers.append(Layer(key: "eyes.\(self[.eyes]).\(gap)", feature: true, line: [5, 6].contains(self[.eyes])))
        layers.append(Layer(key: "makeup.\(self[.makeup]).\(gap)", feature: true))
        layers.append(Layer(key: "brows.\(self[.brows]).\(gap)", feature: true))
        layers.append(Layer(key: "mark.\(self[.mark]).over", feature: true))
        if self[.glasses] > 0, hat.ears { layers.append(Layer(key: "glasses.arms", feature: true)) }
        layers.append(Layer(key: "hair.\(hair).front", hair: true))
        layers.append(Layer(key: "hat.\(self[.hat]).front"))
        layers.append(Layer(key: "glasses.\(self[.glasses])", feature: true))
        if hat.ears {
            layers.append(Layer(key: "earrings.\(self[.earrings])", feature: true))
            layers.append(Layer(key: "aid.\(self[.aid])", feature: true))
        }
        let ring = self[.piercing]
        layers.append(Layer(key: "piercing.\(ring)", dy: ring == Self.lipPiercing ? mouth : Self.nosePiercings.contains(ring) ? nose : 0, feature: true))
        if chair { layers.append(Layer(key: "chair.front")) }
        // Arms that do something are in front of everything: the body, and long hair.
        if pose == .play { layers.append(Layer(key: "phone", dy: -up)) }
        if let left = arms.left { layers.append(Layer(key: "arm.\(left).0.\(sleeve).\(build)", dy: -up)) }
        if let right = arms.right { layers.append(Layer(key: "arm.\(right).1.\(sleeve).\(build)", dy: -up)) }
        if move == 2 || move == 3 { layers.append(Layer(key: "cane.\(move - 2).\(build).\(height)", dy: -up)) }
        return layers
    }

    // MARK: Painting

    private func paint(room: Bool, _ pose: Pose = .stand, top forced: Int? = nil) -> Picture {
        let w = room ? 20 : 40
        let h = room ? 27 : 54
        let keys = room ? art.room : art.big
        let top = forced ?? (room ? Self.roomTops : Self.tops)[stature(pose)]
        let cut = hat.cut.map { room ? $0 / 2 : $0 }
        let ink = art.role("ink")
        let erase = art.role("erase")
        let beard = art.role("beard")
        let face = Set(["face", "blush", "freckle", "mole", "scar", "birthmark", "patch", "shade", "stubble", "beard"].map(art.role))
        var roles = [UInt8](repeating: Self.empty, count: w * h)
        var small = [Bool](repeating: false, count: w * h)

        for layer in stack(room: room, pose) {
            if layer.hair, hat.hides { continue }
            guard let at = keys[layer.key] else { continue }
            let sprite = art.sprites[at]
            for (r, row) in sprite.rows.utf8.split(separator: UInt8(ascii: "/"), omittingEmptySubsequences: false).enumerated() {
                let own = sprite.y + r
                if layer.hair, let cut, own < cut { continue }
                let y = own + top + layer.dy
                guard (0 ..< h).contains(y), y - top >= layer.from else { continue }
                for (c, role) in row.enumerated() {
                    let x = sprite.x + c
                    guard role != UInt8(ascii: "."), (0 ..< w).contains(x) else { continue }
                    let i = y * w + x
                    if layer.face, !face.contains(roles[i]) { continue }
                    if role == erase {
                        roles[i] = Self.empty
                    } else if layer.hair, own == cut {
                        // Hair pressed down by a hat gets a line along the top, where it comes out from under it.
                        roles[i] = ink
                    } else {
                        roles[i] = layer.line && role == ink ? (roles[i] == beard ? Self.lineOnBeard : Self.line) : role
                    }
                    small[i] = layer.feature
                }
            }
        }

        let palette = colors(room: room)
        let inked = Paint.hex(art.ink)
        var cells: [UInt32?] = roles.map { $0 == Self.empty ? nil : palette[$0] ?? inked }
        guard room else { return Picture(w: w, h: h, cells: cells) }
        // The room's furniture is lit from the upper left, so the cell just inside a person's right edge is darker.
        for y in 0 ..< h {
            for x in 0 ..< w - 1 {
                let i = y * w + x
                if roles[i] == Self.empty || roles[i] == ink || small[i] { continue }
                if roles[i + 1] != ink || small[i + 1] { continue }
                // An arm is one cell wide: the one on the lit side keeps its color.
                let thin = x == 0 || roles[i - 1] == ink || roles[i - 1] == Self.empty
                if !thin || x >= w / 2, let color = cells[i] { cells[i] = Paint.mix(color, 0x1A1040, 0.24) }
            }
        }
        return Picture(w: w, h: h, cells: cells)
    }

    /// Every role's color for these picks.
    private func colors(room: Bool) -> [UInt8: UInt32] {
        let ink = Paint.hex(art.ink)
        let white: UInt32 = 0xFFFFFF
        func cloth(_ field: Field) -> UInt32 { Paint.hex(art.cloth[self[field]]) }
        func dark(_ color: UInt32) -> UInt32 { Paint.mix(color, ink, 0.3) }
        let skin = Paint.hex(art.skin[self[.skin]])
        let hair = Paint.hex(art.hair[self[.hairColor]])
        let beard = self[.beardColor] == 0 ? hair : Paint.hex(art.hair[self[.beardColor] - 1])
        let top = cloth(.topColor)
        let bottom = cloth(.bottomColor)
        let hat = cloth(.hatColor)
        let neck = cloth(.neckColor)
        let frame = Paint.hex(art.frames[self[.glassesColor]])
        let lips = art.lips[self[.lips]].map(Paint.hex) ?? Paint.mix(skin, 0xC2475A, 0.5)

        var named: [String: UInt32] = [:]
        named["ink"] = ink
        named["skin"] = skin
        named["face"] = skin
        named["shade"] = Paint.mix(skin, 0x7A2F2A, 0.3)
        named["blush"] = Paint.mix(skin, 0xFF3D77, 0.42)
        named["freckle"] = Paint.mix(skin, 0x7A3B1E, 0.5)
        named["mole"] = Paint.mix(skin, ink, 0.65)
        named["scar"] = Paint.mix(skin, 0xFF8FA0, Paint.light(skin) > 0.5 ? 0.6 : 0.45)
        named["birthmark"] = Paint.mix(skin, 0xB0304A, 0.42)
        named["patch"] = Paint.mix(skin, 0xFFF1E6, 0.72)
        named["hair"] = hair
        named["hairLight"] = Paint.mix(hair, white, 0.28)
        named["hairDark"] = Paint.mix(hair, ink, 0.35)
        named["fade"] = Paint.mix(skin, hair, 0.5)
        named["brow"] = Paint.light(hair) > 0.55 ? Paint.mix(hair, 0x5A3A22, 0.55) : Paint.mix(hair, ink, 0.45)
        named["beard"] = beard
        named["stubble"] = Paint.mix(skin, beard, 0.4)
        named["eye"] = Paint.hex(art.eye[self[.eyeColor]])
        named["white"] = white
        named["pink"] = 0xFF6F91
        named["lip"] = lips
        named["top"] = top
        named["topDark"] = dark(top)
        named["trim"] = Paint.light(top) > 0.8 ? Paint.mix(top, ink, 0.45) : 0xF7F4EA
        named["bottom"] = bottom
        named["bottomDark"] = dark(bottom)
        named["shoe"] = cloth(.shoeColor)
        named["hat"] = hat
        named["hatDark"] = dark(hat)
        named["hatLight"] = Paint.mix(hat, white, 0.4)
        // A frame in the room is one cell thick round a one-cell eye: softened, or the eye would be lost in it.
        named["frame"] = room ? Paint.mix(frame, white, 0.34) : frame
        named["lens"] = 0x2A2F4D
        named["metal"] = Paint.hex(art.metal[self[.metal]])
        named["device"] = 0xD8DCEF
        named["steel"] = 0xAAB3C8
        named["steelDark"] = 0x59617D
        named["red"] = 0xE63946
        named["neck"] = neck
        named["neckDark"] = dark(neck)
        named["shadow"] = Paint.hex(art.paint[self[.makeup]])

        var palette: [UInt8: UInt32] = [:]
        for (name, color) in named { palette[art.role(name)] = color }
        // Anything deeper than this gets light lines.
        func line(on color: UInt32) -> UInt32 { Paint.light(color) < 0.25 ? Paint.mix(color, 0xFFC9B8, 0.5) : ink }
        palette[Self.line] = line(on: skin)
        palette[Self.lineOnBeard] = line(on: beard)
        return palette
    }
}

/// `Character.json`, as it is.
struct CharacterArt: Decodable {
    struct Hat: Decodable {
        let hides: Bool
        let cut: Int?
        let ears: Bool
        let tuck: Bool
    }
    struct Sprite: Decodable {
        let x: Int
        let y: Int
        let rows: String
    }

    let options: [Int]
    /// Who is drawn for a look this copy of the app has no art for: a starting character, never nothing.
    let fallback: String
    let ink: String
    let skin, hair, eye, frames, cloth, metal, tiles, paint: [String]
    let lips: [String?]
    let roles: [String: String]
    let hats: [Hat]
    let sleeves: [Int]
    let heights: [[Int]]
    let sprites: [Sprite]
    let big, room: [String: Int]

    func role(_ name: String) -> UInt8 { roles[name]?.utf8.first ?? 0 }
}

/// Colors as 0xRRGGBB, mixed the way the site mixes them (packages/core/src/character/palette.ts).
enum Paint {
    static func hex(_ text: String) -> UInt32 { UInt32(text.dropFirst(), radix: 16) ?? 0 }

    private static func channels(_ color: UInt32) -> [Double] { [color >> 16 & 0xFF, color >> 8 & 0xFF, color & 0xFF].map(Double.init) }

    /// `a` moved toward `b` by `t`, from 0 (all `a`) to 1 (all `b`).
    static func mix(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
        zip(channels(a), channels(b)).reduce(0) { sum, pair in
            sum << 8 | UInt32((pair.0 + (pair.1 - pair.0) * t).rounded())
        }
    }

    /// How light a color is, from 0 to 1.
    static func light(_ color: UInt32) -> Double {
        let c = channels(color)
        return (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) / 255
    }
}
