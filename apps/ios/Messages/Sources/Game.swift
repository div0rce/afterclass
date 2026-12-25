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
        /// A group chat, and two other people hold the seats.
        case watching
        /// Messages did not take the card.
        case stuck(Duel)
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
    /// Between two people the one who did not send a card answers it. In a group that is not enough: the
    /// first to answer takes the guest's seat, and after that only the two phones with a seat play.
    func open(link: URL?, mine: Bool, group: Bool = false) {
        guard let link else { return start() }
        guard let duel = Duel(link: link) else { return stage = .unreadable }
        fresh = false
        guard let side = mine || !group ? (mine ? duel.sender : duel.sender.other) : seat(in: duel) else { return stage = .watching }
        me = side
        if duel.isOver {
            stage = .over(duel)
        } else if duel.next != me {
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
            ledger.sit(0, in: duel)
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
        if duel.isOver { handOver(duel) } else { stage = .leading(duel) }
    }

    func sent() {
        guard case .ready(let duel) = stage else { return }
        stage = duel.isOver ? .over(duel) : .waiting(duel)
    }

    /// The card never reached the text field. The news can come late, so it counts only for the card still on screen.
    func failed(_ duel: Duel) {
        guard stage == .ready(duel) else { return }
        stage = .stuck(duel)
    }

    func retry() {
        guard case .stuck(let duel) = stage else { return }
        handOver(duel)
    }

    private func seat(in duel: Duel) -> Side? {
        switch ledger.seat(in: duel) {
        case 0: return .opener
        case duel.guest: return .guest
        default: return duel.guest == 0 ? .guest : nil
        }
    }

    private func answer(_ duel: Duel, with hand: Throw) {
        var duel = duel
        if duel.guest == 0 {
            let seat = ledger.seat(in: duel) ?? .random(in: 1 ... .max)
            ledger.sit(seat, in: duel)
            duel.play(hand, as: seat)
        } else {
            duel.play(hand)
        }
        stage = .reveal(duel)
    }

    private func handOver(_ duel: Duel) {
        stage = .ready(duel)
        deliver(duel, fresh)
    }
}
