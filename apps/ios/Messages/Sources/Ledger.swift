// A throw is final. An answer shows how the round went, so without this a player could close the
// card, open it again and pick the hand that wins. Kept on this phone only, for the last few games.
import Foundation

struct Ledger {
    private static let key = "throws"
    private static let kept = 200
    let store: UserDefaults

    init(store: UserDefaults = .standard) { self.store = store }

    private func name(_ duel: Duel) -> String { "\(duel.id):\(duel.made.count)" }

    private var lines: [String] { store.stringArray(forKey: Ledger.key) ?? [] }

    /// The throw this phone already made at this point of this game.
    func made(in duel: Duel) -> Throw? {
        let start = name(duel) + "="
        return lines.first { $0.hasPrefix(start) }.flatMap { Int($0.dropFirst(start.count)) }.flatMap(Throw.init)
    }

    /// Writes a throw down and returns the one that counts: the first one made here.
    func settle(_ hand: Throw, in duel: Duel) -> Throw {
        if let first = made(in: duel) { return first }
        store.set(Array((lines + ["\(name(duel))=\(hand.rawValue)"]).suffix(Ledger.kept)), forKey: Ledger.key)
        return hand
    }
}
