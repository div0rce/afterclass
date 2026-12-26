// The character maker's rules, held to the site's own answers (docs/IOS.md §1c). maker.json is written by
// apps/web/src/platform/native-maker.test.ts.
import Foundation

private struct Answers: Decodable {
    struct Person: Decodable {
        let look: String
        let gone, off: [Field]
        let neck: Field
        let counts: [Int]
        let wearing: [[String: Int]]
    }
    struct Swatches: Decodable {
        let look: String
        let field: Field
        let colors: [String]
    }
    struct Pushed: Decodable {
        let field: Field
        let look: String
        let back, on: String?
    }
    struct Photo: Decodable {
        struct Shape: Decodable {
            let round: Bool
            let x, y, rx, ry: Int
            let color: UInt32
            let grain: Int

            init(from decoder: Decoder) throws {
                var list = try decoder.unkeyedContainer()
                round = try list.decode(String.self) == "round"
                x = try list.decode(Int.self)
                y = try list.decode(Int.self)
                rx = try list.decode(Int.self)
                ry = try list.decode(Int.self)
                color = Paint.hex(try list.decode(String.self))
                grain = try list.decode(Int.self)
            }

            init(wall: UInt32) {
                (round, x, y, rx, ry, color, grain) = (false, 0, 0, PhotoFrame.width, PhotoFrame.height, wall, 0)
            }
        }

        let wall: String
        let shapes: [Shape]
        let look: String
        let offered: [String]

        /// Flat shapes on a wall, painted the way the test paints them.
        var pixels: [UInt8] {
            let (width, height) = (PhotoFrame.width, PhotoFrame.height)
            var out = [UInt8](repeating: 0, count: width * height * 4)
            for shape in [Shape(wall: Paint.hex(wall))] + shapes {
                let (rx, ry) = (shape.rx, shape.ry)
                let rgb = [16, 8, 0].map { Int(shape.color >> $0 & 0xFF) }
                for y in max(0, shape.y - ry) ... min(height - 1, shape.y + ry) {
                    for x in max(0, shape.x - rx) ... min(width - 1, shape.x + rx) {
                        let (dx, dy) = (x - shape.x, y - shape.y)
                        if shape.round, dx * dx * ry * ry + dy * dy * rx * rx > rx * rx * ry * ry { continue }
                        var bump = 0
                        if shape.grain == 1 { bump = x % 3 == 0 ? 10 : 0 }
                        if shape.grain == 2 { bump = ((x >> 2) + (y >> 2)) % 2 == 0 ? 26 : -10 }
                        let i = (y * width + x) * 4
                        for (k, c) in rgb.enumerated() { out[i + k] = UInt8(min(255, max(0, c + bump))) }
                        out[i + 3] = 255
                    }
                }
            }
            return out
        }
    }
    struct Fit: Decodable {
        let width, height: Double
        let moves: [[Double]]
        let views: [[Double]]
    }

    let people: [Person]
    let swatches: [Swatches]
    let nudges: [Pushed]
    let shuffles: [String]
    let photos: [Photo]
    let fits: [Fit]
}

/// Says which ones differ, so a failure names where to look.
private func same<T>(_ what: String, _ list: [T], least: Int, _ name: (T) -> String, _ holds: (T) -> Bool) {
    let off = list.filter { !holds($0) }
    check("\(list.count) \(what)", list.count >= least && off.isEmpty)
    for one in off.prefix(5) { print("      \(name(one))") }
}

func makerChecks(_ art: CharacterArt) {
    let book: MakerBook = read("apps/ios/Afterclass/Maker.json")
    let site: Answers = read("apps/ios/Checks/maker.json")
    let rules = MakerRules(art: art, book: book)
    let every = book.groups.flatMap(\.parts)

    check("every pick has a name for each of its options", book.names.map(\.count) == art.options)
    check("the people to start from are characters", book.starters.count > 11 && book.starters.allSatisfy { rules.who($0) != nil })
    check("a look is written the way it was read", (book.starters + site.shuffles).allSatisfy { rules.who($0)?.look == $0 })

    same("people are offered what the site offers them", site.people, least: 100, \.look) { person in
        guard let who = rules.who(person.look) else { return false }
        return every.filter { rules.gone($0.field, on: who) }.map(\.field) == person.gone
            && every.filter { rules.colors($0.field, on: who)?.off == true }.map(\.field) == person.off
            && rules.colors(.neck, on: who)?.field == person.neck
            && book.groups.map { rules.parts($0, on: who).count } == person.counts
            && book.groups.map { rules.wearing($0, on: who) } == person.wearing.map(Field.keyed)
    }
    same("rows of colors come out as the site's", site.swatches, least: 50, { "\($0.field.name) \($0.look)" }) { row in
        rules.who(row.look).flatMap { rules.swatches(row.field, on: $0) } == row.colors.map(Paint.hex)
    }
    same("steps of the mouth and the eyes", site.nudges, least: 7, { "\($0.field.name) \($0.look)" }) { step in
        guard let who = rules.who(step.look), let nudge = every.compactMap(\.nudge).first(where: { $0.field == step.field }) else { return false }
        return rules.nudged(who, nudge, by: -1)?.look == step.back && rules.nudged(who, nudge, by: 1)?.look == step.on
    }

    var n: UInt32 = 1225
    let shuffled = site.shuffles.map { _ in
        rules.shuffle {
            n = (n &* 1_103_515_245 &+ 12345) & 0x7FFF_FFFF
            return Double(n) / 2_147_483_648
        }.look
    }
    check("the same dice shuffle the same \(shuffled.count) people", shuffled.count == 200 && shuffled == site.shuffles)

    same("photos of nobody give the people the site gives", site.photos, least: 40, { "\($0.wall) \($0.look)" }) { photo in
        guard let now = rules.who(photo.look) else { return false }
        return SelfieReading(photo.pixels, art: art).people(like: now, rules) == photo.offered
    }
    same("photos sit in the frame where the site puts them", site.fits, least: 5, { "\($0.width) by \($0.height)" }) { fit in
        var view = PhotoFit(width: fit.width, height: fit.height)
        var seen = [view]
        for (i, move) in fit.moves.enumerated() {
            view = i % 3 == 0 ? view.zoomed(to: view.scale * move[2], around: (90 + move[0] / 2, 112 + move[1] / 2)) : view.moved(move[0], move[1])
            seen.append(view)
        }
        return seen.count == fit.views.count && zip(seen, fit.views).allSatisfy { mine, theirs in
            zip([mine.x, mine.y, mine.scale], theirs).allSatisfy { abs($0 - $1) < 1e-6 }
        }
    }

    // What is open when the part a player was on is not there any more.
    if let hair = book.groups.first(where: { $0.key == "hair" }), let body = book.groups.first(where: { $0.key == "body" }), let who = rules.who(book.starters[0]) {
        check("a group opens on the part it was left on", rules.opened(hair, on: who, asked: .beard)?.field == .beard)
        check("and on its first when it was never opened", rules.opened(hair, on: who, asked: nil)?.field == .hair)
        check("a part that cannot be seen gives way to the first", rules.opened(body, on: who.with(.move, 1), asked: .height)?.field == .build)
    } else {
        check("the maker has Hair and Body", false)
    }

    var steps = MakerSteps(from: book.starters[0], to: book.starters[1], kept: 3)
    check("a draft can be undone to what is saved", steps.now == book.starters[1] && steps.canUndo)
    for look in book.starters.dropFirst(1).prefix(5) { steps.step(to: look) }
    for _ in 0 ..< 9 { steps.back() }
    check("undo goes back only as far as is kept", steps.now == book.starters[3] && !steps.canUndo)

    // A save answered after the player left and came back must not take what they changed since.
    let (sent, later) = (book.starters[0], book.starters[1])
    MakerDraft.keep("Checks", sent)
    MakerDraft.settle("checks", sent)
    check("a saved draft is let go", MakerDraft.read("checks") == nil)
    MakerDraft.keep("checks", later)
    MakerDraft.settle("checks", sent)
    check("a newer one is still there", MakerDraft.read("checks") == later)
    MakerDraft.keep("checks", nil)
}
