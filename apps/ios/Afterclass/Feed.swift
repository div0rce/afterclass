// The feed, in Swift: one card to a screen, and every swipe stops on the next (docs/IOS.md §1k). The cards
// come from the server finished, words and all; `FeedDesk` asks for them and tells what was done with them.
import SwiftUI

struct FeedFront: View {
    let account: Account
    @StateObject private var desk: FeedDesk
    @StateObject private var deals = Deals()
    @EnvironmentObject private var router: Router
    @Environment(\.scenePhase) private var phase
    @State private var reported: Reported?

    /// The top of the next card shows under the one that is up: there is always more, and it can be seen.
    private static let peek: CGFloat = 28
    private struct Reported: Identifiable {
        let player: Card
        var id: String { player.handle }
    }

    init(account: Account) {
        self.account = account
        _desk = StateObject(wrappedValue: FeedDesk(calm: account.minor))
    }

    /// The reader has the feed in front of them, with nothing over it.
    private var up: Bool { phase == .active && router.tab == .feed && router.trails[.feed]?.isEmpty != false && deals.open == nil }

    var body: some View {
        VStack(spacing: 8) {
            BarEnd().frame(maxWidth: .infinity, minHeight: 40, alignment: .trailing).padding(.horizontal, 16)
            GeometryReader { room in
                let tall = max(0, room.size.height - Self.peek)
                if let reel = desk.reel {
                    cards(reel, tall: tall)
                } else if desk.refused {
                    plain("The feed did not load.") { Task { await desk.start() } }.frame(height: tall)
                } else {
                    Ghost().frame(height: tall)
                }
            }
        }
        .padding(.top, 4)
        .background(Look.night.ignoresSafeArea())
        .task { if desk.reel == nil { await desk.start() } }
        // The bus out of a room drives off once there is something to see (docs/IOS.md §1d).
        .onChange(of: desk.reel != nil || desk.refused, initial: true) { _, there in
            if there { router.arrived(.feed) }
        }
        .onAppear { desk.ready(site: router.site) { router.open($0) } }
        .onChange(of: up, initial: true) {
            desk.up = up
            if up { Task { await desk.woke() } } else { desk.stay() }
        }
        .onChange(of: desk.at) { old, _ in desk.moved(turned: old != nil && up) }
        .onChange(of: router.tops[.feed]) { desk.top() }
        .onChange(of: deals.list) { desk.stands(deals.list) }
        .fullScreenCover(item: $deals.open) { DealCover(deal: $0, handle: account.card?.handle ?? "", deals: deals) }
        .sheet(item: $reported) { ReportSheet(type: "player", target: $0.player.handle, label: "@\($0.player.handle)") }
    }

    private func cards(_ reel: Reel, tall: CGFloat) -> some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(reel.stops) { stop in
                    view(stop)
                        .frame(height: tall)
                        .onGeometryChange(for: Bool.self) { abs($0.frame(in: .scrollView).minY) > 8 } action: { away in
                            // The reader turned the reel themselves: it does not move on by itself after that.
                            if away, desk.going == stop.id { desk.stay() }
                        }
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned(limitBehavior: .always))
        .scrollPosition(id: $desk.at, anchor: .top)
        .contentMargins(.bottom, Self.peek, for: .scrollContent)
        .scrollIndicators(.hidden)
        .scrollDisabled(desk.playing)
        .refreshable { await desk.start() }
        .clipped()
        .overlay(alignment: .topLeading) {
            if desk.run.count > 0, !desk.playing { RunBadge(run: desk.run).padding(12) }
        }
    }

    @ViewBuilder
    private func view(_ stop: Reel.Stop) -> some View {
        switch stop {
        case .card(let card, _, let tag): one(stop.id, card, tag: tag)
        case .retry: plain("The rest did not load.") { Task { await desk.again() } }
        case .end(let face): one(stop.id, ReelCard(id: "end", kind: "end", face: face))
        }
    }

    private func one(_ stop: String, _ card: ReelCard, tag: String? = nil, again: (() -> Void)? = nil) -> some View {
        ReelCardView(stop: stop, card: card, tag: tag, again: again, me: account.card, report: { reported = Reported(player: $0) }, desk: desk, deals: deals)
    }

    /// Something went wrong, in one line, with the way to try again.
    private func plain(_ line: String, again: @escaping () -> Void) -> some View {
        let face = ReelFace(room: "feed", color: "#2a3070", ink: "#f7f4ea", line: line, people: [], scene: ReelScene(art: "quiet"))
        return one("retry", ReelCard(id: "retry", kind: "retry", face: face), again: again)
    }
}

/// The first card while the feed loads. Which game it will be is not known yet, so it is the night and nothing else.
private struct Ghost: View {
    private static let night = ReelCard(id: "ghost", kind: "ghost", face: ReelFace(room: "feed", color: "#2a3070", ink: "#f7f4ea", line: "", people: [], scene: ReelScene(art: "")))

    var body: some View {
        VStack(spacing: 0) {
            ReelStage(card: Self.night, face: Self.night.face, play: ReelPlay(), paint: ReelPaint(Self.night.face), me: nil, live: false) { _ in } vote: { _ in }
            VStack(alignment: .leading, spacing: 8) {
                RoundedRectangle(cornerRadius: 8).fill(Look.deck2).frame(height: 28).padding(.trailing, 100)
                RoundedRectangle(cornerRadius: 6).fill(Look.deck2).frame(height: 16).padding(.trailing, 160)
            }
            .padding(EdgeInsets(top: 20, leading: 20, bottom: 24, trailing: 20))
            .frame(minHeight: ReelCardView.roundTall, alignment: .top)
            .background(Look.ink)
        }
        .clipShape(RoundedRectangle(cornerRadius: 24))
        .accessibilityElement()
        .accessibilityLabel("Loading the feed")
    }
}
