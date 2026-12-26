// A throw is final. An answer shows how the round went, so without this a player could close the
// card, open it again and pick the hand that wins. Kept on this phone only, for the last few games.
import Foundation

struct Ledger {
    private static let key = "throws"
    private static let kept = 200
    let store: UserDefaults

    init(store: UserDefaults = .standard) { self.store = store }

    private func name(_ duel: Duel) -> String { "\(duel.id):\(duel.guest):\(duel.made.count)" }

    private var lines: [String] { store.stringArray(forKey: Ledger.key) ?? [] }

    /// The throw this phone already made at this point of this game.
    func made(in duel: Duel) -> Throw? {
        let start = name(duel) + "="
        return lines.first { $0.hasPrefix(start) }.flatMap { Int($0.dropFirst(start.count)) }.flatMap(Throw.init)
    }

    /// Writes a throw down and returns the one that counts: the first one made here.
    func settle(_ hand: Throw, in duel: Duel) -> Throw {
        if let first = made(in: duel) { return first }
        write("\(name(duel))=\(hand.rawValue)")
        return hand
    }

    /// The seat this phone has in a game: zero for the opener, the guest's mark for the guest, nil for neither.
    func seat(in duel: Duel) -> UInt16? {
        let start = "seat:\(duel.id)="
        return lines.last { $0.hasPrefix(start) }.flatMap { UInt16($0.dropFirst(start.count)) }
    }

    func sit(_ seat: UInt16, in duel: Duel) {
        if self.seat(in: duel) != seat { write("seat:\(duel.id)=\(seat)") }
    }

    private func write(_ line: String) {
        store.set(Array((lines + [line]).suffix(Ledger.kept)), forKey: Ledger.key)
    }
}
