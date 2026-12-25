// The door between Messages and the game: a tapped card goes in as a link, a throw comes out as a card.
import Messages
import SwiftUI

final class MessagesViewController: MSMessagesAppViewController {
    private let game = Game()
    /// The bubble the open game lives in. The next throw moves that bubble on instead of adding one.
    private var session: MSSession?

    override func viewDidLoad() {
        super.viewDidLoad()
        game.deliver = { [weak self] duel, fresh in self?.deliver(duel, fresh: fresh) }
        let host = UIHostingController(rootView: GameView(game: game))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
    }

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
        open(conversation.selectedMessage, in: conversation)
    }

    override func didSelect(_ message: MSMessage, conversation: MSConversation) {
        super.didSelect(message, conversation: conversation)
        open(message, in: conversation)
    }

    override func didStartSending(_ message: MSMessage, conversation: MSConversation) {
        super.didStartSending(message, conversation: conversation)
        game.sent()
    }

    /// The card was taken out of the text field: back to where the throw was picked. A throw that answered one still counts.
    override func didCancelSending(_ message: MSMessage, conversation: MSConversation) {
        super.didCancelSending(message, conversation: conversation)
        open(conversation.selectedMessage, in: conversation)
    }

    /// They answered while the game was still open here.
    override func didReceive(_ message: MSMessage, conversation: MSConversation) {
        super.didReceive(message, conversation: conversation)
        guard case .waiting(let mine) = game.stage, let link = message.url, Duel(link: link)?.id == mine.id else { return }
        open(message, in: conversation)
    }

    private func open(_ message: MSMessage?, in conversation: MSConversation) {
        session = message?.session
        game.open(link: message?.url, mine: message?.senderParticipantIdentifier == conversation.localParticipantIdentifier,
                  group: conversation.remoteParticipantIdentifiers.count > 1)
    }

    private func deliver(_ duel: Duel, fresh: Bool) {
        guard let conversation = activeConversation else { return game.failed(duel) }
        let bubble = fresh ? MSSession() : session ?? MSSession()
        session = bubble
        let me = conversation.localParticipantIdentifier
        let root = Bundle.main.object(forInfoDictionaryKey: "AfterclassRootHost") as? String ?? ""
        guard let card = Card.message(for: duel, sender: me, session: bubble, root: root) else { return game.failed(duel) }
        conversation.insert(card) { [weak self] error in
            guard error != nil else { return }
            DispatchQueue.main.async { self?.game.failed(duel) }
        }
        requestPresentationStyle(.compact)
    }
}

/// A game as a bubble in the chat.
enum Card {
    @MainActor
    static func message(for duel: Duel, sender: UUID, session: MSSession, root: String) -> MSMessage? {
        guard duel.canBeSent, let link = duel.link(root: root) else { return nil }
        let layout = MSMessageTemplateLayout()
        layout.image = CardArt(duel: duel).picture()
        layout.caption = caption(for: duel, sender: sender)
        let message = MSMessage(session: session)
        message.url = link
        message.layout = layout
        message.summaryText = "Rock Paper Scissors"
        message.accessibilityLabel = "Rock Paper Scissors. \(duel.isOver ? "Finished" : "Round \(duel.round)")."
        return message
    }

    /// Both players read the same words, so the card never says "you". Messages puts the sender's name where their id is.
    static func caption(for duel: Duel, sender: UUID) -> String {
        guard let winner = duel.winner else { return duel.isOver ? "A draw" : duel.round == 1 ? "Throw back" : "Round \(duel.round)" }
        return "$\(sender.uuidString) \(winner == duel.sender ? "won" : "lost") \(duel.wins(winner))–\(duel.wins(winner.other))"
    }
}
