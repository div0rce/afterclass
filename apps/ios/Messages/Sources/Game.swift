// What the player is looking at, and what a tap does to it. No Messages types here, so the whole
// game can be played by a test.
import Foundation

@MainActor
final class Game: ObservableObject {
    enum Stage: Equatable {
        /// No game yet: the first throw starts one.
        case opening
        /// Their throw is waiting; the player answers it blind.
        case answering(Duel)
        /// The round just answered, both hands up.
        case reveal(Duel)
        /// The player leads the next round.
        case leading(Duel)
        /// The card is in the text field, not sent yet.
        case ready(Duel)
        /// Sent. It is their turn.
        case waiting(Duel)
        /// Finished and sent.
        case over(Duel)
        case unreadable
    }

    @Published private(set) var stage: Stage = .opening
    @Published private(set) var me: Side = .opener
    /// Puts a card in the text field. `fresh` starts a new bubble; otherwise the game's own bubble moves on.
    var deliver: (_ duel: Duel, _ fresh: Bool) -> Void = { _, _ in }
    private let ledger: Ledger
    private var fresh = true

    init(ledger: Ledger = Ledger()) { self.ledger = ledger }

    /// Opens a card from the chat, or a new game when none is selected.
    func open(link: URL?, mine: Bool) {
        guard let link else { return start() }
        guard let duel = Duel(link: link) else { return stage = .unreadable }
        fresh = false
        me = mine ? duel.sender : duel.sender.other
        if duel.winner != nil {
            stage = .over(duel)
        } else if mine {
            stage = .waiting(duel)
        } else if let first = ledger.made(in: duel) {
            answer(duel, with: first)
        } else {
            stage = .answering(duel)
        }
    }

    func start() {
        fresh = true
        me = .opener
        stage = .opening
    }

    func pick(_ hand: Throw) {
        switch stage {
        case .opening:
            var duel = Duel()
            duel.play(hand)
            handOver(duel)
        case .answering(let duel):
            answer(duel, with: ledger.settle(hand, in: duel))
        case .leading(var duel):
            duel.play(hand)
            handOver(duel)
        default:
            break
        }
    }

    /// The one key under a round that was just shown.
    func goOn() {
        guard case .reveal(let duel) = stage else { return }
        if duel.winner == nil { stage = .leading(duel) } else { handOver(duel) }
    }

    func sent() {
        guard case .ready(let duel) = stage else { return }
        stage = duel.winner == nil ? .waiting(duel) : .over(duel)
    }

    private func answer(_ duel: Duel, with hand: Throw) {
        var duel = duel
        duel.play(hand)
        stage = .reveal(duel)
    }

    private func handOver(_ duel: Duel) {
        stage = .ready(duel)
        deliver(duel, fresh)
    }
}
