// A Swift screen is counted as the site's pages are (docs/ANALYTICS.md §13.1 and §13.9).
import Foundation

func showingChecks() {
    let start = Date(timeIntervalSince1970: 1_800_000_000)
    func at(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }

    check("a path has the site's own id", Surfaces.of("/shop") == "shop" && Surfaces.of("/") == "home")
    check("a part of an address is any word", Surfaces.of("/room/night-owl") == "room.visit" && Surfaces.of("/room") == "room")
    check("a whole word wins over a part", Surfaces.of("/schools/confirm") == "schools.confirm" && Surfaces.of("/schools/rutgers") == "school")
    check("an address no page serves has none", Surfaces.of("/nowhere/at/all") == nil)

    var one = Showing()
    check("a screen counts once when it comes up", one.turn(to: "/shop", awake: true, now: at(0)) == [.shown("shop")])
    check("and not again while it stands", one.turn(to: "/shop", awake: true, now: at(3)).isEmpty)
    check("the next one also says how long it was up", one.turn(to: "/locker", awake: true, now: at(5)) == [.left("shop", 5000), .shown("locker")])
    check("a page of the site counts itself", one.turn(to: nil, awake: true, now: at(7)) == [.left("locker", 2000)])
    check("nothing is said about it", one.turn(to: nil, awake: false, now: at(8)).isEmpty && one.turn(to: nil, awake: true, now: at(9)).isEmpty)

    var away = Showing()
    _ = away.turn(to: "/you", awake: true, now: at(0))
    check("leaving the app ends the time in front", away.turn(to: "/you", awake: false, now: at(10)) == [.left("you", 10000)])
    check("a short absence is the same visit", away.turn(to: "/you", awake: true, now: at(60)).isEmpty)
    check("and the time starts over", away.turn(to: "/you", awake: false, now: at(62)) == [.left("you", 2000)])
    check("a long one is a new visit", away.turn(to: "/you", awake: true, now: at(62 + Surfaces.idle)) == [.shown("you")])
    check("a glance is no time at all", away.turn(to: nil, awake: true, now: at(62.5 + Surfaces.idle)).isEmpty)

    var early = Showing()
    check("a screen up before the app is awake waits", early.turn(to: "/you", awake: false, now: at(0)).isEmpty)
    check("and counts when it is", early.turn(to: "/you", awake: true, now: at(1)) == [.shown("you")])
}
