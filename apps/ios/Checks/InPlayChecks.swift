// A round in play cannot be left by accident, and a page cannot hold a player (Rules/InPlay.swift, docs/IOS.md §1a).
import Foundation

func inPlayChecks() {
    let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    let at = { (seconds: TimeInterval) in t0.addingTimeInterval(seconds) }

    var play = InPlay()
    check("no round is in play until a page says so", !play.on(at: t0) && play.left(at: t0) == nil)
    play.say(true, at: t0)
    check("a round is in play once it does", play.on(at: t0) && play.on(at: at(5.9)))
    check("the page is believed for three beats", InPlay.trust == InPlay.beat * 3 && play.left(at: at(2)) == 4)
    check("a page that goes quiet is no longer believed", !play.on(at: at(6)) && !play.on(at: at(600)))
    play.say(true, at: at(2))
    play.say(true, at: at(4))
    check("each time it says so again the wait starts over", play.on(at: at(9.9)) && !play.on(at: at(10)))
    play.say(false, at: at(5))
    check("the round is over the moment the page says so", !play.on(at: at(5)))

    // Out of sight the page cannot speak, so the wait stands still and goes on where it was.
    var held = InPlay()
    held.say(true, at: t0)
    held.slept(at: at(1))
    check("the wait stands still while the app is away", held.on(at: at(1)) && held.on(at: at(3600)) && held.left(at: at(3600)) == 5)
    held.slept(at: at(30))
    held.woke(at: at(3600))
    check("and goes on from where it was when the app is back", held.left(at: at(3600)) == 5 && held.on(at: at(3604.9)) && !held.on(at: at(3605)))
    held.woke(at: at(3601))
    check("waking twice adds nothing", held.left(at: at(3601)) == 4)
    var lapsed = InPlay()
    lapsed.say(true, at: t0)
    lapsed.slept(at: at(60))
    lapsed.woke(at: at(120))
    check("a page that had gone quiet before the app left is not believed again when it is back", !lapsed.on(at: at(120)))
    var never = InPlay()
    never.slept(at: t0)
    never.woke(at: at(10))
    check("away and back with no round on is still no round", !never.on(at: at(10)))

    var gone = InPlay()
    gone.say(true, at: t0)
    gone.forget()
    check("a page that is gone holds nothing", !gone.on(at: t0))

    check("the app's way back is there over a page of the site", InPlay.wayBack(lost: false, passing: false, inPlay: false))
    check("never over a round in play", !InPlay.wayBack(lost: false, passing: false, inPlay: true))
    check("nor over signing in or first run, which draw their own", !InPlay.wayBack(lost: false, passing: true, inPlay: false))
    check("a page that is lost always has it", InPlay.wayBack(lost: true, passing: true, inPlay: true))
    check("a reminder tapped mid-round opens nothing", !InPlay.opens(inPlay: true) && InPlay.opens(inPlay: false))

    // A round on a Swift screen takes the bar away like any screen that asks for the whole glass.
    let game = Page(path: "/daily")
    check("a Swift game in play has no bar, and has it back when the round is over", MainTab.bare(.arcade, top: game, drawn: true, asked: ["/daily"]) && !MainTab.bare(.arcade, top: game, drawn: true, asked: []))
}
