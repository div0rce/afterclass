// The games played in the feed's cards (docs/IOS.md §1k, docs/FEED.md §7.17). A round is drawn by one page of ours
// with nothing round it, and one web view holds that page for the whole reel: it goes from card to card with the
// reader, because a page takes a moment to start and its games are then already there. The card, its words, the
// score and the turn to the next card are Swift's. The page says what happens in it (`RoundWord`).
import Combine
import SwiftUI
import WebKit

@MainActor
final class RoundHall: ObservableObject {
    @Published private(set) var browser: Browser?
    /// The stop whose picture the page is.
    @Published private(set) var stop: String?
    /// The page did not load.
    @Published private(set) var lost = false

    /// What the page said of the card it is on.
    var heard: (RoundWord) -> Void = { _ in }
    /// A link in the picture leads out of it: a phone that cannot draw the game is sent to the game's own page.
    var leave: (String) -> Void = { _ in }

    private var round: ReelCard.Round?
    private var sound = true
    private var last: RoundWord?
    private var watch: AnyCancellable?

    /// The reel came to rest on a round.
    func show(_ stop: String, _ round: ReelCard.Round, sound: Bool, site: Site) {
        (self.round, self.sound) = (round, sound)
        guard self.stop != stop || browser == nil else { return tell() }
        self.stop = stop
        last = nil
        if browser != nil { return tell() }
        guard let url = URL(string: "https://\(site.root)\(round.href)") else { return }
        let made = Browser(site: site, tab: .feed, over: url, picture: true)
        made.route = { [weak self] to in
            if to.path.hasPrefix(Self.home) { return false }
            self?.leave(to.path)
            return true
        }
        made.says = { [weak self] in self?.hear($0) }
        watch = made.$lost.sink { [weak self] in self?.lost = $0 }
        browser = made
    }

    /// The reel left for a card that is no round. One that was being played is dropped; a page at rest stays as it is.
    func rest() {
        guard stop != nil else { return }
        stop = nil
        round = nil
        if last?.playing == true { tell() }
        last = nil
    }

    func again() { browser?.again() }

    /// Where the pages of the rounds are.
    private static let home = "/feed/round/"

    private func hear(_ ask: [String: Any]) {
        guard let word = RoundWord(ask), let stop else { return }
        // The page opened, or started over, on some other round than the one that is up now.
        guard word.id == stop else { return tell() }
        last = word
        heard(word)
    }

    /// Tells the page which round to show, or none. Before the page listens this is lost, and its first word brings us back here.
    private func tell() {
        var detail: [String: Any] = ["sound": sound]
        if let stop, let round {
            detail["id"] = stop
            detail["game"] = round.game
            if let moment = round.moment { detail["moment"] = moment }
        }
        let view = browser?.view
        Task {
            _ = try? await view?.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('afterclass:round', { detail: detail }));", arguments: ["detail": detail], contentWorld: .page)
        }
    }
}

/// The page in the card that is up. The other cards of the reel have the game's cover.
struct RoundPicture: View {
    let stop: String
    let drawn: Bool
    @ObservedObject var hall: RoundHall

    var body: some View {
        if hall.stop == stop, !hall.lost, let browser = hall.browser {
            Held(view: browser.view)
                .opacity(drawn ? 1 : 0)
                .animation(.easeOut(duration: 0.16), value: drawn)
        }
    }

    /// The one web view, in whichever card asks for it last.
    private struct Held: UIViewRepresentable {
        let view: WKWebView
        func makeUIView(context: Context) -> UIView { UIView() }
        func updateUIView(_ card: UIView, context: Context) {
            guard view.superview !== card else { return }
            view.frame = card.bounds
            view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            card.addSubview(view)
        }
    }
}

/// The way on while a round is played: the reel itself takes no swipe then.
struct RoundSkip: View {
    let next: () -> Void
    var body: some View {
        Button(action: next) {
            Pixels("down", size: 20)
                .foregroundStyle(Look.paper)
                .frame(width: 52, height: 52)
                .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Look.dim, lineWidth: 4))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Skip to the next card")
    }
}

/// The page of a round did not load: the way to try again, and nothing otherwise.
struct RoundLost<Key: View>: View {
    let stop: String
    @ObservedObject var hall: RoundHall
    @ViewBuilder let key: () -> Key
    var body: some View { if hall.lost, hall.stop == stop { key() } }
}
