// What the character maker offers, and where. The groups, their parts, every name and the people to start
// from are in Maker.json, written from the site's own (apps/web/src/platform/maker-rules.ts, docs/IOS.md §1c).
// What depends on the person is worked out here, and CI holds each answer to the site's. No views here, so the
// checks can run it without a phone.
import Foundation

/// `Maker.json`, as it is.
struct MakerBook: Decodable {
    /// Every option's name, in the order a look stores the picks.
    let names: [[String]]
    /// The people to start from.
    let starters: [String]
    /// How far back Undo goes.
    let kept: Int
    private let colors: [String: String]
    /// What the player's own face does on the stage: a blink, for eyes that have lids left to close, and when it is saved.
    private let blink, cheer: [String: Int]
    private let shut: [Int]
    /// Hair for each reading of a photo, and what cloth round a face is offered as: names (`SelfieRead.swift`).
    let styles: [String: [String]]
    let wraps: [String]
    let groups: [Group]

    /// Every pick changed in one place, under one picture: Face.
    struct Group: Decodable, Identifiable {
        let key: String
        let label: String
        /// The part of the player its picture shows. Without one it is a patch of their skin.
        let crop: [Int]?
        let parts: [Part]
        var id: String { key }
    }

    /// One thing to change: a name in the row under the groups, and a sheet of its options.
    struct Part: Decodable, Identifiable {
        enum Kind: String, Decodable {
            /// The player with each option.
            case pictures
            /// Plain swatches.
            case colors
            /// The player's face on each color.
            case backs
        }

        let field: Field
        let label: String
        /// The stage comes in on the face, or shows the whole person.
        let near: Bool
        let kind: Kind
        /// The part of the picture its options show: x, y, width and height in cells.
        let crop: [Int]?
        /// Laid over the player's own look in the options, where something else would hide what is being picked.
        let over: [Field: Int]
        /// Its colors stay when it is gone: they can be seen on something else.
        let colorStays: Bool
        let nudge: Nudge?
        var id: Field { field }

        private enum Word: String, CodingKey { case field, label, near, kind = "as", crop, over, colorStays, nudge }

        init(from decoder: Decoder) throws {
            let box = try decoder.container(keyedBy: Word.self)
            field = try box.decode(Field.self, forKey: .field)
            label = try box.decode(String.self, forKey: .label)
            near = try box.decode(Bool.self, forKey: .near)
            kind = try box.decode(Kind.self, forKey: .kind)
            crop = try box.decodeIfPresent([Int].self, forKey: .crop)
            over = Field.keyed(try box.decodeIfPresent([String: Int].self, forKey: .over) ?? [:])
            colorStays = try box.decodeIfPresent(Bool.self, forKey: .colorStays) ?? false
            nudge = try box.decodeIfPresent(Nudge.self, forKey: .nudge)
        }
    }

    /// Two keys on the stage that move a part of the face, one step at a time.
    struct Nudge: Decodable {
        struct Key: Decodable {
            let label: String
            let icon: String
        }

        let field: Field
        let label: String
        /// Its options from one end to the other: the list itself only grows at its end.
        let order: [Int]
        /// Back along the order, and on.
        let keys: [Key]
    }

    var cheering: [Field: Int] { Field.keyed(cheer) }
    func blinking(_ who: Figure) -> [Field: Int] { shut.contains(who[.eyes]) ? [:] : Field.keyed(blink) }

    func name(_ field: Field, _ option: Int) -> String { names[field.rawValue][option] }
    /// The place of an option by its name. A list only ever grows, so a name never stops being there.
    func place(_ field: Field, _ name: String) -> Int { names[field.rawValue].firstIndex(of: name) ?? 0 }
    fileprivate func colorLabel(_ field: Field) -> String { colors[field.name] ?? "Color" }
}

extension Field: Decodable {
    private static let named = Dictionary(uniqueKeysWithValues: allCases.map { ($0.name, $0) })

    /// The site's name for it.
    var name: String { String(describing: self) }

    init(from decoder: Decoder) throws {
        let box = try decoder.singleValueContainer()
        let name = try box.decode(String.self)
        guard let field = Self.named[name] else { throw DecodingError.dataCorruptedError(in: box, debugDescription: "no pick is called \(name)") }
        self = field
    }

    static func keyed(_ words: [String: Int]) -> [Field: Int] {
        words.reduce(into: [:]) { all, word in
            if let field = named[word.key] { all[field] = word.value }
        }
    }
}

/// The maker's rules, for one person at a time.
struct MakerRules {
    let art: CharacterArt
    let book: MakerBook

    /// The colors a part comes in, in one row over its options.
    struct Colors: Equatable {
        let field: Field
        let label: String
        /// Nothing is on to color. The row keeps its place, so nothing jumps.
        let off: Bool
    }

    func who(_ look: String) -> Figure? { Figure(look: look, art: art) }

    // MARK: What is there for this person

    /// What the headwear covers entirely: hair and ears picked under it would not be seen.
    func hairCovered(_ who: Figure) -> Bool { art.hats[who[.hat]].hides }
    func earsCovered(_ who: Figure) -> Bool { !art.hats[who[.hat]].ears }
    private func seated(_ who: Figure) -> Bool { who[.move] == 1 }

    /// What this part changes cannot be seen on this person.
    func gone(_ field: Field, on who: Figure) -> Bool {
        switch field {
        // Covered all round, so the shape of the head under it cannot be told.
        case .head: hairCovered(who) && earsCovered(who)
        case .hair: hairCovered(who)
        case .ears, .aid, .earrings: earsCovered(who)
        case .height, .bottom: seated(who)
        default: false
        }
    }

    func parts(_ group: MakerBook.Group, on who: Figure) -> [MakerBook.Part] {
        group.parts.filter { $0.colorStays || !gone($0.field, on: who) }
    }

    /// The part of a group that is open: the one asked for, or the first when that one is not there for this person.
    func opened(_ group: MakerBook.Group, on who: Figure, asked: Field?) -> MakerBook.Part? {
        let there = parts(group, on: who)
        return there.first { $0.field == asked } ?? there.first
    }

    /// What a group's own picture is seen wearing.
    func wearing(_ group: MakerBook.Group, on who: Figure) -> [Field: Int] {
        switch group.key {
        case "face": [.glasses: 0]
        case "extras": who[.glasses] > 0 ? [:] : [.glasses: 1]
        default: [:]
        }
    }

    // MARK: Colors

    func colors(_ part: Field, on who: Figure) -> Colors? {
        func ink(_ field: Field, off: Bool = false) -> Colors { Colors(field: field, label: book.colorLabel(field), off: off) }
        switch part {
        case .eyes: return ink(.eyeColor)
        case .mouth: return ink(.lips)
        case .hair: return ink(.hairColor)
        case .hat: return ink(.hatColor, off: who[.hat] == 0)
        case .beard: return ink(.beardColor, off: who[.beard] == 0)
        case .top: return ink(.topColor)
        case .bottom: return ink(.bottomColor)
        case .shoes: return ink(.shoeColor)
        case .neck:
            // A chain and a pendant are metal. Everything else round a neck is cloth, or has only its own color.
            let metal = ["Chain", "Pendant"].contains(book.name(.neck, who[.neck]))
            let field: Field = metal ? .metal : .neckColor
            return ink(field, off: same(field, on: who))
        case .glasses: return ink(.glassesColor, off: who[.glasses] == 0)
        case .earrings, .piercing: return ink(.metal, off: same(.metal, on: who))
        default: return nil
        }
    }

    /// Whether another color of this kind would not show on them.
    private func same(_ field: Field, on who: Figure) -> Bool {
        who.with(field, 0).picture(.big).cells == who.with(field, 1).picture(.big).cells
    }

    /// Every color a field offers, as it comes out on this person. Nil for a field that is not a color.
    func swatches(_ field: Field, on who: Figure) -> [UInt32]? {
        let list: [String]
        switch field {
        case .skin: list = art.skin
        case .eyeColor: list = art.eye
        case .lips:
            let own = Paint.mix(Paint.hex(art.skin[who[.skin]]), 0xC2475A, 0.5)
            return art.lips.map { $0.map(Paint.hex) ?? own }
        case .hairColor: list = art.hair
        case .beardColor: list = [art.hair[who[.hairColor]]] + art.hair
        case .glassesColor: list = art.frames
        case .metal: list = art.metal
        case .hatColor, .topColor, .bottomColor, .shoeColor, .neckColor: list = art.cloth
        case .tile: list = art.tiles
        default: return nil
        }
        return list.map(Paint.hex)
    }

    // MARK: Changes

    /// One step along a nudge, or nothing past its end.
    func nudged(_ who: Figure, _ nudge: MakerBook.Nudge, by step: Int) -> Figure? {
        guard let at = nudge.order.firstIndex(of: who[nudge.field]), nudge.order.indices.contains(at + step) else { return nil }
        return who.with(nudge.field, nudge.order[at + step])
    }

    /// A character picked by chance. `roll` gives a number from 0 up to, not including, 1.
    func shuffle(_ roll: () -> Double) -> Figure {
        var who = Figure(look: art.fallback, art: art)!
        func pick(_ n: Int) -> Int { min(n - 1, Int(roll() * Double(n))) }
        func rare(_ field: Field, _ chance: Double) -> Int { roll() < chance ? 1 + pick(art.options[field.rawValue] - 1) : 0 }
        func wear(_ field: Field, _ option: Int) { who = who.with(field, option) }
        for field in Field.allCases { wear(field, pick(art.options[field.rawValue])) }
        // Things most people do not wear stay off most of the time, so a shuffle is a person and not a costume.
        wear(.mark, rare(.mark, 0.12))
        wear(.freckles, rare(.freckles, 0.2))
        wear(.beard, rare(.beard, 0.25))
        wear(.beardColor, 0)
        wear(.glasses, rare(.glasses, 0.3))
        wear(.hat, rare(.hat, 0.25))
        wear(.earrings, rare(.earrings, 0.3))
        wear(.piercing, rare(.piercing, 0.1))
        wear(.aid, rare(.aid, 0.05))
        wear(.makeup, rare(.makeup, 0.12))
        wear(.neck, rare(.neck, 0.2))
        wear(.move, rare(.move, 0.06))
        wear(.nose, rare(.nose, 0.3))
        wear(.eyeGap, rare(.eyeGap, 0.3))
        wear(.mouthAt, rare(.mouthAt, 0.3))
        wear(.hairColor, roll() < 0.8 ? pick(12) : pick(art.options[Field.hairColor.rawValue]))
        wear(.eyeColor, roll() < 0.6 ? 0 : pick(art.options[Field.eyeColor.rawValue]))
        wear(.lips, rare(.lips, 0.3))
        wear(.height, roll() < 0.5 ? 1 : pick(3))
        return who
    }
}

/// The looks a player has been through, newest last.
struct MakerSteps {
    private var looks: [String]
    private let kept: Int

    init(from saved: String, to look: String, kept: Int) {
        looks = [saved]
        self.kept = kept
        step(to: look)
    }

    var now: String { looks[looks.count - 1] }
    var canUndo: Bool { looks.count > 1 }

    mutating func step(to look: String) {
        guard look != now else { return }
        looks = Array((looks + [look]).suffix(kept))
    }

    mutating func back() {
        if canUndo { looks.removeLast() }
    }
}

/// What a player has changed and not saved stays on this phone, so leaving halfway loses nothing.
enum MakerDraft {
    private static func key(_ handle: String) -> String { "afterclass.character.\(handle.lowercased())" }
    static func read(_ handle: String) -> String? { UserDefaults.standard.string(forKey: key(handle)) }
    static func keep(_ handle: String, _ look: String?) { UserDefaults.standard.set(look, forKey: key(handle)) }

    /// `look` is on the server, so it need not be kept. Something changed since it was sent still is.
    static func settle(_ handle: String, _ look: String) {
        if read(handle) == look { keep(handle, nil) }
    }
}
