// A game introduces itself with the site's own cards (docs/IOS.md §1a), once to each new player.
import Foundation

private struct Case: Decodable {
    struct Card: Decodable { let id, word, line, sub, room, lamp: String }
    let day: Daily
    let due: Bool
    let cards: [Card]
}

func howChecks() {
    let site: [Case] = read("apps/ios/Checks/how.json")
    let sketches = pictures("apps/ios/Afterclass/Drawings.json")
    let hex = { (color: UInt32) in "#" + String(format: "%06x", color) }
    check("today's game says what the site's says", site.count > 3 && site.allSatisfy { one in
        let ours = HowCard.daily(one.day)
        return ours.count == one.cards.count && zip(ours, one.cards).allSatisfy { a, b in
            a.id == b.id && a.word == b.word && a.line == b.line && a.sub == b.sub && hex(a.room) == b.room && hex(a.lamp) == b.lamp
        }
    })
    check("every scene of it is in the app", site.allSatisfy { HowCard.daily($0.day).allSatisfy { sketches.contains($0.art) } })
    check("it says so before the game and never during one", site.allSatisfy { How.opens($0.day, seen: false) == $0.due && !How.opens($0.day, seen: true) } && !How.opens(nil, seen: false))

    let store = UserDefaults(suiteName: "how-checks")!
    How.startOver(in: store)
    let new = How.daily.seen(in: store)
    How.daily.saw(in: store)
    let after = How.daily.seen(in: store)
    How.startOver(in: store)
    check("once, and once more for whoever comes to this phone next", !new && after && !How.daily.seen(in: store))
}

/// The names of the drawings alone: what is in them is DrawingChecks' to read.
private func pictures(_ path: String) -> Set<String> {
    let all: [String: Name] = read(path)
    return Set(all.keys)
}
private struct Name: Decodable {}
