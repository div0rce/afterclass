// The feed's own rules in the app are the site's (docs/IOS.md §1k). The cards and the numbers are written by
// apps/web/src/platform/native-reel.test.tsx from what the server sends and what the site counts with.
import Foundation

private struct Sent: Decodable {
    struct Site: Decodable {
        struct Run: Decodable {
            let run, last, next: Int
            let mark: Bool
        }
        struct Span: Decodable {
            let name: String
            let span: Int
        }
        let sounds: [String: [Sound.Note]]
        let feel: [String: String]
        let auto: Int
        let flick: Double
        let runs: [Run]
        struct Lights: Decodable {
            let hall: ReelHall
            let panes: [[Int]]
        }
        let spans: [Span]
        let lights: [Lights]
    }
    let feed: ReelNews
    let mix: ReelPage
    let site: Site
}

private func json<T: Decodable>(_ text: String) -> T { try! JSONDecoder().decode(T.self, from: Data(text.utf8)) }
private func plain(_ id: String, match: Bool = false) -> ReelCard {
    let face = ReelFace(room: "rps", line: "", people: [], scene: ReelScene(art: ""))
    var card = ReelCard(id: id, kind: match ? "match" : "room", mix: true, face: face)
    if match { card.match = ReelCard.Match(left: 3) }
    return card
}

/// A game played in the card (docs/FEED.md §7.17).
private func rounds(_ all: [ReelCard]) {
    let sent = all.filter { $0.round != nil }
    check("the app is sent rounds to play, and a round of somebody's to beat", sent.count > 4 && sent.contains { $0.round?.moment != nil } && sent.contains { $0.round?.moment == nil })
    check("each opens our own page for its game", sent.allSatisfy { $0.round!.href.hasPrefix("/feed/round/\($0.round!.game)") && $0.face.scene.art == "cover.\($0.round!.game)" })
    let card = sent.first { $0.round?.moment == nil }!, met = sent.first { $0.round?.moment != nil }!
    func said(_ more: [String: Any]) -> ReelPlay {
        var play = ReelPlay()
        play.round = RoundWord(["id": "x", "drawn": true].merging(more) { $1 })
        return play
    }
    check("at rest it says what to do and which game it is", card.shown(said(["phase": "rest"])) == card.face && !said(["phase": "rest"]).round!.playing)
    let live = said(["phase": "live"])
    check("while it is played the reel holds, and only the game's name stays under it", live.round!.playing && card.shown(live).line == card.face.sub && card.shown(live).sub == nil)
    check("or whose round it is", met.shown(live).line == met.face.line)
    let over = said(["phase": "over", "line": "Your best yet.", "sub": NSNull(), "mood": "right", "settled": true])
    check("then what came of it", card.shown(over).line == "Your best yet." && card.shown(over).sub == nil && over.round!.scored == .right && over.round!.settled && !over.round!.playing)
    check("a round that is over stays on its card and can be had again", !over.over)
    check("anything else a page says is no word of a round", RoundWord(["phase": "live"]) == nil && RoundWord(["id": "x", "phase": "won"]) == nil && RoundWord([:]) == nil)
}

func reelChecks() {
    let sent: Sent = read("apps/ios/Checks/reel.json")
    let all = sent.feed.cards + sent.mix.cards
    check("the app reads every card the server sends", all.count > 50 && Set(all.map(\.kind)).count > 20)
    check("each has a line and a room", all.allSatisfy { !$0.face.line.isEmpty && !$0.face.room.isEmpty })
    check("the mix ends on tomorrow", sent.mix.next == nil && sent.mix.end?.scene.art == "quiet.tomorrow")
    order()
    rounds(all)
    check("the reel moves on when the site's does", Poster.advance == sent.site.auto)
    looks(sent.site.flick)
    runs(sent.site)
    sounds(sent.site)
    played(sent.mix.cards, shop: sent.feed.cards.first { $0.sponsor?.coupon != nil }!)
    check("a shop's name is sized as on the site", sent.site.spans.allSatisfy { Poster.span($0.name) == $0.span })
    let halls: [String: HallDrawn] = read("apps/ios/Afterclass/Blackout.json")
    check("a hall on a Blackout night has the site's own windows lit", sent.site.lights.count > 3 && sent.site.lights.allSatisfy { halls[$0.hall.art]?.lit($0.hall) == $0.panes })
    let stands = halls["busch"]!.frame(on: CGSize(width: 390, height: 480))
    check("a hall stands in the middle with its foot just under the scene", abs(stands.minX + stands.width / 2 - 195) < 0.01 && stands.minX <= 0 && stands.maxX >= 390 && stands.maxY > 480)
    let wide: (String) -> Double = { Double($0.count) }
    check("a poster word breaks between words", Poster.lines("CORNER SLICE", width: 8, measure: wide) == ["CORNER", "SLICE"])
    check("five letters of it fill the width, and a longer word is set smaller", Poster.fit("DAILY") == 1 && Poster.fit("CALL IT") == 1 && Poster.fit("ARCADE") == 5.0 / 6)
    check("a line is set as narrow as it stays as short", Poster.narrowest(360) { $0 >= 212 } == 212 && Poster.narrowest(360) { $0 >= 360 } == 360 && Poster.narrowest(1) { _ in true } == 1)
    check("and inside one that is too wide", Poster.lines("MATCH TOMORROW", width: 5, measure: wide) == ["MATCH", "TOMOR", "ROW"])
}

private func order() {
    var reel = Reel(ReelNews(cards: [plain("today")], until: "now", tag: "Caught up"))
    check("more is asked for at once", reel.wantsMore(at: "news today"))
    let first = ReelPage(cards: [plain("a"), plain("m1", match: true), plain("m2", match: true)], next: 1, end: nil)
    check("a page with cards is a page", reel.take(first))
    check("the catch-up stands before the mix", reel.stops.map(\.id) == ["news today", "mix a", "mix m1"])
    check("two empty matches never stand together", reel.held && !reel.wantsMore(at: "mix m1"))
    reel.threw("m1")
    check("the second comes once the first is thrown", reel.stops.last?.id == "mix m2" && reel.held == false)
    check("the sticker is on the first card after the catch-up", reel.stops.filter { if case .card(_, _, let tag) = $0 { return tag != nil } else { return false } }.map(\.id) == ["mix a"])
    check("more is asked for two cards early", reel.wantsMore(at: "mix a") && !reel.wantsMore(at: "news today"))
    check("an empty page is not the end", !reel.take(ReelPage(cards: [], next: 2, end: nil)))
    _ = reel.take(ReelPage(cards: [plain("a"), plain("b")], next: 3, end: nil))
    check("a card sent twice is shown once", reel.stops.filter { $0.id == "mix a" }.count == 1)
    reel.failed = true
    check("a page that failed says so and is not asked for again by itself", reel.stops.last?.id == "retry" && !reel.wantsMore(at: "retry"))
    let end = plain("end").face
    check("the last page is told from an empty one", reel.take(ReelPage(cards: [], next: nil, end: end)))
    check("the reel ends once", reel.stops.last?.id == "end" && !reel.wantsMore(at: "end"))
    check("next and back stop at the ends", reel.beside("end", by: 1) == nil && reel.beside("news today", by: -1) == nil && reel.beside("news today", by: 1) == "mix a")
    reel.drop("a")
    check("a card the reader wants less of is gone", !reel.stops.contains { $0.id == "mix a" })
    check("the reader has caught up below the news and not before", reel.caughtUp(at: "mix b") && !reel.caughtUp(at: "news today"))
    var now = plain("today")
    now.face.line = "Done."
    reel.freshen(ReelNews(cards: [now, plain("new")], until: "later", tag: ""))
    check("read again, the news says what is true now and stays in place", reel.news.map(\.face.line) == ["Done."] && reel.until == "now")
}

private func looks(_ flick: Double) {
    check("the shortest look worth telling is the site's", Dwell.flick == flick)
    var look = Dwell()
    look.begin(0)
    check("a flick is not told", look.due(100) == nil)
    check("a second is waited for", look.wait(300) == 720)
    check("then told", look.due(1020) == 1020 && look.wait(1020) == nil)
    look.pause(1500)
    check("time away does not count", look.length(9000) == 1500)
    look.begin(9000)
    check("coming back adds to it", look.due(9500) == 2000 && look.due(9500) == nil)
}

private func runs(_ site: Sent.Site) {
    var run = ReelRun()
    var same = true
    for one in site.runs {
        let sound = run.score(.right, calm: false)
        same = same && run.count == one.run && run.next == one.next && run.last == one.last && run.marked == one.mark && sound == (one.mark ? .mark : .right)
    }
    check("a run of \(site.runs.count) counts its marks as the site does", same)
    check("a level hand keeps the run", run.score(.level, calm: false) == .tap && run.count == site.runs.count)
    check("a miss ends it", run.score(.wrong, calm: false) == .wrong && run.count == 0)
    check("no run is counted on the calm reel", run.score(.right, calm: true) == .right && run.count == 0)
}

private func sounds(_ site: Sent.Site) {
    check("the reel's sounds are the site's", site.sounds.count == Sound.allCases.count && Sound.allCases.allSatisfy { $0.notes == site.sounds[$0.rawValue] })
    check("and feel as they do in the site's own app", Sound.allCases.allSatisfy { $0.feel == site.feel[$0.rawValue] })
    check("a sound is as long as its notes, never loud, and ends in silence", Sound.allCases.allSatisfy { sound in
        let samples = sound.samples(rate: 44100)
        let long = sound.notes.map { $0.at + $0.length }.max() ?? 0
        let peak = samples.map(abs).max() ?? 0
        return abs(Double(samples.count) / 44100 - long) < 0.001 && peak > 0.02 && peak < 0.15 && abs(samples.last ?? 1) < 0.001
    })
}

private func played(_ mix: [ReelCard], shop: ReelCard) {
    guard let match = mix.first(where: { $0.match != nil }), let call = mix.first(where: { $0.call != nil }),
          let hand = mix.first(where: { $0.moment?.throwCount == 3 }), let away = mix.first(where: { $0.moment?.throwCount == 0 }) else {
        return check("there is a match, a call and two kinds of moment to play", false)
    }
    check("a match asks for three throws, a moment for its own", match.asks == 3 && hand.asks == 3 && away.asks == 0 && away.moment?.href != nil)
    check("an unplayed card says what the server said", match.shown(ReelPlay()) == match.face)

    var play = ReelPlay()
    play.quick = json(#"{"state":"played","mine":["rock","rock","rock"],"theirs":["paper","scissors","scissors"],"opponent":{"handle":"sam"},"score":{"outcome":"won","mine":2,"theirs":1},"left":2,"told":{"line":"You beat @sam, 2 to 1","sub":"2 hands left today"}}"#)
    var face = match.shown(play)
    check("a won match is told in the server's words", face.line == "You beat @sam, 2 to 1" && face.sub == "2 hands left today")
    check("with the other player on the card, beaten", face.people.map(\.handle) == ["sam"] && face.scene.people == face.people && face.scene.art == "match.out")
    check("it can be left, and carries the run", play.over && play.scored == .right && play.theirs.count == 3)

    play = ReelPlay()
    play.quick = json(#"{"state":"waiting","mine":["rock","rock","rock"],"left":0,"told":{"line":"Locked in. The next player meets it."}}"#)
    check("a hand that waits has no result", play.scored == .level && play.theirs.isEmpty && match.shown(play).scene.art == "match.open")

    play = ReelPlay(hand: [.rock, .paper, .rock])
    play.tried = json(#"{"outcome":"missed","told":{"line":"Not this time."},"reveal":{"theirs":0,"met":["paper","scissors"]}}"#)
    face = hand.shown(play)
    check("a lost try shows only the throws it reached", play.theirs == [.paper, .scissors] && play.mine == [.rock, .paper] && play.scored == .wrong)
    check("and the player it was against glad", face.scene.art == "moment.glad" && face.line == "Not this time.")

    play = ReelPlay()
    play.note = "That moment is over."
    play.gone = true
    check("a try refused for good says why and can be left", away.shown(play).line == "That moment is over." && play.over && play.scored == nil)

    play = ReelPlay()
    play.picked = call.call?.sides.first?.id
    face = call.shown(play)
    check("a call says how it went", face.word == call.call?.sides.first?.word && face.sub == call.call?.sides.first?.line && face.line == call.face.line)
    play = ReelPlay()
    var deal: Deal = json(##"{"id":"d","sponsor":"Corner Slice","offer":"20% off","minCents":1800,"look":{"kind":"pizza","color":"#e5484d","logo":null},"every":"week","state":"ready","redeemBy":"2027-01-30T17:00:00.000Z","activeMs":0,"againOn":null}"##)
    check("a shop's card says where its drop is until the deal is taken", shop.shown(play).sub == shop.face.sub)
    play.deal = deal
    check("then what the deal is good for, with the key to use it", shop.shown(play).sub == "Once a week." && deal.key == "Activate" && shop.shown(play).line == shop.face.line)
    deal.state = .used
    play.deal = deal
    check("and once used, that it was", shop.shown(play).sub == "Used." && deal.key == nil)
    check("each throw beats one and loses to one", Throw.allCases.allSatisfy { one in Throw.allCases.filter(one.beats).count == 1 && !one.beats(one) })
}
