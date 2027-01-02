// What the arcade says and works out for itself is what the site says (docs/IOS.md §1j). The cases are written
// from the site's own code by apps/web/src/platform/native-arcade.test.ts.
import Foundation

private struct Cases: Decodable {
    struct Live: Decodable {
        struct Line: Decodable {
            let text, label: String
            let lit: Bool
        }
        let zone: String
        let now: Double
        let game: GameLive
        let line: Line?
    }
    struct Said: Decodable {
        let card: Note
        let quadOnTop: Bool
        let said: String
        let go, note, foot: String?
        let spots, why, links: [String]
    }
    struct Stage: Decodable {
        let stage, hint, quad: Bool
        let who: String
        let card: Note?
        let figure, says, off: String?
    }
    struct Slot: Decodable {
        let line: SlotLine
        let tag, key: String
    }
    struct Daily: Decodable {
        let status: String?
        let http: Int
        let text: String
        let key: Bool
    }
    struct Countdown: Decodable {
        let until: String
        let left: [Int]
    }
    struct Turn: Decodable {
        let on: [String]
        let last, next: String?
        let beat: Double
    }
    struct Week: Decodable {
        struct Resets: Decodable { let zone, text: String }
        let rivalry: Rivalry
        let shares: [Double]
        let resets: [Resets]
    }
    let now, play: Double
    let live: [Live]
    let notes: [Said]
    /// Who stands on the stage, for every kind of visit.
    let stage: [Stage]
    /// What is laid over the character's own face, by note.
    let faces: [String: [String: Int]]
    let after: [NextGame]
    let slots: [Slot]
    let daily: [Daily]
    let countdowns: [Countdown]
    let turns: [Turn]
    let rivalries: [Week]
}

func arcadeChecks() {
    let cases: Cases = read("apps/ios/Checks/arcade.json")
    let now = Date(timeIntervalSince1970: cases.now / 1000)
    /// Every case of a kind holds; the first few that don't are printed.
    func hold<Case>(_ what: String, _ all: [Case], atLeast: Int, _ wrong: (Case) -> String?) {
        let off = all.compactMap(wrong)
        check("\(what) (\(all.count))", all.count >= atLeast && off.isEmpty)
        for line in off.prefix(5) { print("      \(line)") }
    }

    hold("a live line reads as on the site, in every time zone", cases.live, atLeast: 60) { one in
        let ours = one.game.line(now: Date(timeIntervalSince1970: one.now / 1000), zone: TimeZone(identifier: one.zone)!)
        if ours?.text == one.line?.text, ours?.label == one.line?.label, ours?.lit == one.line?.lit { return nil }
        return "\(one.zone): \(ours?.text ?? "nothing"), the site \(one.line?.text ?? "nothing")"
    }
    hold("the character says what the site's does", cases.notes, atLeast: 24) { one in
        let note = one.card, places = note.places
        let same = note.said(quadOnTop: one.quadOnTop).whole == one.said && note.go == one.go
            && (note.isOffer ? Note.grown : nil) == one.note
            && places.map(\.spot) == one.spots
            && places.map { $0.why(now: now).joined(separator: " · ") } == one.why
            && places.compactMap { $0.address(on: "https://quad.example.test") } == one.links
            && (places.isEmpty ? nil : note.pulse?.foot) == one.foot
        return same ? nil : "\(note.said(quadOnTop: one.quadOnTop).whole), the site \(one.said)"
    }
    hold("somebody stands on the stage for every visit the site has somebody for, and says the same from the same place", cases.stage, atLeast: 216) { one in
        guard let who = StageStand.Who(rawValue: one.who) else { return "nobody is \(one.who)" }
        let ours = StageStand(stage: one.stage, who: who, hint: one.hint, card: one.card, quad: one.quad)
        // What is said is the server's note itself, never another.
        let same = ours.figure?.rawValue == one.figure && ours.says?.kind.rawValue == one.says && ours.off?.rawValue == one.off
            && (ours.says == nil || ours.says == one.card)
        if same { return nil }
        let visit = "\(one.stage ? "a stage" : "no stage"), \(one.who)\(one.hint ? " with a hint" : ""), \(one.quad ? "Quad" : "no Quad"), \(one.card?.kind.rawValue ?? "no note")"
        return "\(visit): \(ours.figure?.rawValue ?? "nobody") says \(ours.says?.kind.rawValue ?? "nothing") with \(ours.off?.rawValue ?? "nothing") off; the site \(one.figure ?? "nobody"), \(one.says ?? "nothing"), \(one.off ?? "nothing")"
    }
    check("and somebody is there on every stage", cases.stage.filter(\.stage).allSatisfy { $0.figure != nil } && cases.stage.filter { !$0.stage }.allSatisfy { $0.figure == nil })
    // The stage's room for what is said, on an iPhone 17's stage and on a small phone's.
    let quiet = StageFit(.board, tall: 350, top: 118, said: 0), idle = StageFit(.picture, tall: 350, top: 118, art: 134, said: 0)
    check("a stage with nothing said on it is as tall as it always is, and its art stands on the panel", quiet.height == 350 && quiet.lift == 0 && idle == quiet)
    let small = StageFit(.board, tall: 267, top: 76, said: 233)
    check("Quad's board runs on behind what is said, and the stage grows only when that is taller than it",
          StageFit(.board, tall: 350, top: 118, said: 153) == quiet && small.height == 309 && small.lift == 0)
    let low = StageFit(.picture, tall: 350, top: 118, art: 100, said: 113)
    check("a scene stands on what is said, in the room there is over it", low.lift == 121 && low.height == 350)
    check("and the stage grows by what is missing, so nothing said covers it or pushes it under the bar's keys", [(350.0, 118.0, 134.0, 113.0), (267, 76, 120, 113), (267, 76, 200, 177), (350, 118, 256, 40)].allSatisfy { tall, top, art, said in
        let fit = StageFit(.picture, tall: tall, top: top, art: art, said: said)
        let over = fit.height - fit.lift - art
        return fit.lift == said + StageFit.gap && fit.height > tall && over == top
    })
    check("and says it with the same face", cases.faces.count == 2 && cases.faces.allSatisfy { kind, face in
        guard let kind = Note.Kind(rawValue: kind) else { return false }
        return Dictionary(uniqueKeysWithValues: Note(kind: kind).face.map { ("\($0.key)", $0.value) }) == face
    })
    check("a next step in a game says where it is played", cases.notes.filter { $0.card.kind == .game }.allSatisfy { $0.card.href?.hasPrefix("/") == true && $0.card.game != nil })
    check("the end of a round is offered what the site is", cases.after.count == 4 && cases.after.last?.next == nil && cases.after.dropLast().allSatisfy { $0.next?.href.hasPrefix("/") == true })
    hold("a slot's line is labeled as on the site", cases.slots, atLeast: 2) { $0.line.tag == $0.tag && $0.line.key == $0.key ? nil : $0.tag }
    hold("the Daily's key says what today holds", cases.daily, atLeast: 7) { one in
        DailyKey(status: one.status, refused: one.http) == DailyKey(text: one.text, key: one.key) ? nil : one.text
    }
    hold("a countdown counts as on the site", cases.countdowns, atLeast: 8) { one in
        let left = Times.Left(until: Times.date(one.until)!, now: now)
        return [left.days, left.hours, left.minutes, left.seconds] == one.left ? nil : one.until
    }
    hold("the covers take the same turns", cases.turns, atLeast: 12) { one in
        Turns.next(one.on, after: one.last) == one.next && abs(Turns.beat(one.on.count) - one.beat) < 0.001 ? nil : "\(one.on) after \(one.last ?? "none")"
    }
    check("a move is given the time it takes", Turns.play == cases.play)
    hold("the campus standing reads as on the site", cases.rivalries, atLeast: 2) { one in
        let bars = zip(one.rivalry.shares, one.shares).allSatisfy { abs($0 - $1) < 0.001 } && one.shares.count == one.rivalry.shares.count
        let off = one.resets.filter { one.rivalry.resets(TimeZone(identifier: $0.zone)!) != $0.text }
        return bars && off.isEmpty ? nil : off.map(\.text).joined(separator: ", ")
    }

    // The answer the page is drawn from.
    let answer = Data("""
    {"now":1798228800000,"daily":true,"top":{"key":"rps","cover":"rps","name":"RPS","tagline":"t","when":null,"endsAt":null,"url":"https://rps.example"},
     "shelf":[{"key":"quad","cover":"quad","name":"Quad","tagline":"t","when":"Still open","url":"https://quad.example"},{"key":"button","cover":"button","name":"B","tagline":"t","when":"Later"}]}
    """.utf8)
    let page = try? JSONDecoder().decode(Arcade.self, from: answer)
    check("the arcade's answer is read, with what a cover leaves out", page?.shelf.count == 2 && page?.top?.when == nil && page?.shelf[1].url == nil)
    let grown = try? JSONDecoder().decode(Arcade.Grown.self, from: Data(#"{"shelf":[{"key":"deadline","cover":"deadline","name":"DEADLINE","tagline":"t","when":"Play anytime","url":"/deadline"}]}"#.utf8))
    check("a cover for players of 18 or over stands after what can be played and before what is for later", page?.shelf(with: grown?.shelf ?? []).map(\.key) == ["quad", "deadline", "button"])
    check("and a player who is sent none has the shelf everybody has", page?.shelf(with: []) == page?.shelf)
    check("Quad is found wherever it stands", page?.quad == "https://quad.example")
    let played = try? JSONDecoder().decode(TopPlayed.self, from: Data(#"{"games":[{"id":"rps","players":52},{"id":"button","players":41},{"id":"daily","players":24},{"id":"gone","players":20}],"whatsOn":true}"#.utf8))
    let row = page.flatMap { played?.row(on: $0) } ?? []
    check("the row of most played games is named and opened as the page over it does", row.map(\.id) == ["rps", "button", "daily"] && row.map(\.url) == ["https://rps.example", nil, "/daily"] && played?.whatsOn == true)
    var slot = SlotTurn()
    let before = slot.take(true)
    slot.up()
    // No game yet, then a game, then a pull on the page; and the page left and come back to.
    let asks = [slot.take(false), slot.take(true), slot.take(true)]
    slot.up()
    check("the slot is asked once each time the page comes up", !before && asks == [false, true, false] && slot.take(true))
    // The page's load starts over while the one before is still on its way out.
    slot.up()
    check("a load that was left never takes the slot's one request from the next", !slot.take(true, left: true) && slot.take(true))
    let offers = [("shop-a", "ana"), ("shop-b", "ana"), ("shop-a", "bo"), ("shop-a", nil)].map { id, player in
        SlotLine(kind: .sponsor, id: id, text: "t", href: "").claim(by: player)
    }
    check("a deal belongs to one offer and one player", Set(offers).count == 4)
    check("a picture of what was lost never shows all nine gone", Note.taken(0).isEmpty && Note.taken(5).count == 5 && Note.taken(5000).count == 8)
}
