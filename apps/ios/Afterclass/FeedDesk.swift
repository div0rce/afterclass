// What the feed asks the server and tells it, and what the reader has done with each card. The order of the
// cards, the run and how long a card was looked at are worked out in `Reel.swift` (docs/IOS.md §1k). The
// server judges every play: a card only shows what came back.
import AVFAudio
import SwiftUI

@MainActor
final class FeedDesk: ObservableObject {
    @Published private(set) var reel: Reel?
    /// The first cards did not come.
    @Published private(set) var refused = false
    /// The stop the reel rests on. Setting it turns the reel there.
    @Published var at: String?
    @Published private(set) var run = ReelRun()
    /// The played card the reel is about to move on from.
    @Published private(set) var going: String?
    @Published var sound: Bool { didSet { UserDefaults.standard.set(sound, forKey: Self.soundKey) } }
    @Published var auto: Bool {
        didSet {
            UserDefaults.standard.set(auto, forKey: Self.autoKey)
            if !auto { stay() }
        }
    }
    @Published private var plays: [String: ReelPlay] = [:]

    /// A reader who said they are under 18: no run is counted, and the next card waits unless they ask for it.
    let calm: Bool
    private let voice = ReelVoice()
    /// The games played in the cards.
    let hall = RoundHall()
    private var site: Site?
    private var read = Date.distantPast
    private var asking = false
    /// Counts the reels begun, so an answer for an older one is dropped.
    private var turn = 0
    private var told = false

    /// The feed is in front of the reader, with nothing over it.
    var up = false {
        didSet {
            guard up != oldValue else { return }
            watch(up ? at : nil)
            stage()
        }
    }
    private var clocks: [String: Dwell] = [:]
    private var watched: String?
    private var presented: Set<String> = []
    private var timer: Task<Void, Never>?
    private var advance: Task<Void, Never>?
    private var since = 0.0
    private var settle: Task<Void, Never>?

    private static let soundKey = "ac.feed.sound"
    private static let autoKey = "ac.feed.auto"

    init(calm: Bool) {
        self.calm = calm
        let kept = UserDefaults.standard
        sound = kept.object(forKey: Self.soundKey) as? Bool ?? true
        auto = kept.object(forKey: Self.autoKey) as? Bool ?? !calm
    }

    private var now: Double { ProcessInfo.processInfo.systemUptime * 1000 }
    func play(_ stop: String) -> ReelPlay { plays[stop] ?? ReelPlay() }

    // MARK: Cards

    /// The reel from its first card. What is up stays until the new one is here.
    func start() async {
        turn += 1
        let mine = turn
        refused = false
        #if DEBUG
        if let cards = Rehearsal.cards { return rehearse(cards) }
        #endif
        do {
            let news: ReelNews = try await API.shared.get("/api/v1/feed?as=reel")
            guard mine == turn else { return }
            let fresh = Reel(news)
            watch(nil)
            stay()
            (reel, plays, clocks, asking, told) = (fresh, [:], [:], false, false)
            read = .now
            at = fresh.stops.first?.id
            watch(up ? at : nil)
            hall.rest()
            stage()
            await more()
        } catch is CancellationError {
        } catch {
            if mine == turn, reel == nil { refused = true }
        }
    }

    /// The feed is up again. Its cards say what is true now and stay where they are; after an hour it starts afresh.
    func woke() async {
        if reel == nil {
            if refused { await start() }
            return
        }
        let away = -read.timeIntervalSinceNow
        if away > 3600 { return await start() }
        guard away > 5 else { return }
        // Written down before the answer is here: a tab that says twice that it is up asks once.
        let (mine, before) = (turn, read)
        read = .now
        let news: ReelNews? = try? await API.shared.get("/api/v1/feed?as=reel")
        guard mine == turn else { return }
        guard let news else { return read = before }
        reel?.freshen(news)
    }

    /// The next cards of the mix, when the reader is near the last one.
    func more() async {
        guard !asking, reel?.wantsMore(at: at) == true else { return }
        asking = true
        let mine = turn
        defer { if mine == turn { asking = false } }
        var empty = 0
        // A page can come back empty with more behind it: every card on it was seen on an earlier visit.
        while empty < Reel.emptyPages, reel?.wantsMore(at: at) == true {
            let from = reel?.next.map { "&from=\($0)" } ?? ""
            do {
                let page: ReelPage = try await API.shared.get("/api/v1/feed/mix?as=reel\(from)")
                guard mine == turn else { return }
                empty = reel?.take(page) == true ? 0 : empty + 1
            } catch is CancellationError {
                return
            } catch {
                if mine == turn { reel?.failed = true }
                return
            }
        }
    }

    #if DEBUG
    /// The feed with these cards and no others, for a picture.
    private func rehearse(_ cards: [ReelCard]) {
        var fresh = Reel(ReelNews(cards: [], until: "", tag: "Caught up"))
        _ = fresh.take(ReelPage(cards: cards, next: nil, end: nil))
        reel = fresh
        at = fresh.stops.first?.id
        guard Rehearsal.plays, let stop = at, let card = cards.first else { return }
        auto = false
        if card.round != nil, let word = RoundWord(["id": stop, "phase": "over", "line": "Beat that.", "mood": "right"]) { plays[stop, default: ReelPlay()].round = word }
        if let side = card.call?.sides.first { call(side, stop, card) }
        for move in Throw.allCases.prefix(max(0, card.asks - 1)) { put(move, stop, card) }
    }
    #endif

    func again() async {
        reel?.failed = false
        await more()
    }

    /// "Show less like this".
    func less(_ stop: String, _ card: ReelCard) {
        let next = reel?.beside(stop, by: 1) ?? reel?.beside(stop, by: -1)
        report(card, Seen(less: true))
        if watched == stop { (watched, clocks[stop]) = (nil, nil) }
        timer?.cancel()
        reel?.drop(card.id)
        at = next
        Task { await more() }
    }

    // MARK: Moving

    /// The reel came to another stop. `turned`: from one card to the next, not up from nothing.
    func moved(turned: Bool) {
        if going != at { stay() }
        watch(up ? at : nil)
        stage()
        guard let at else { return }
        if !told, let reel, reel.caughtUp(at: at) {
            told = true
            let until = reel.until
            Task { let _: Nothing? = try? await API.shared.send("POST", "/api/v1/feed/seen", body: ["until": until]) }
        }
        // One small sound, once the card has come to rest and not for each one passed.
        settle?.cancel()
        if turned { settle = Task {
            try? await Task.sleep(for: .milliseconds(140))
            if !Task.isCancelled { say(.turn) }
        } }
        Task { await more() }
    }

    func next() {
        guard let next = reel?.beside(at, by: 1) else { return }
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .easeInOut(duration: 0.36)) { at = next }
    }

    func top() {
        guard let first = reel?.stops.first?.id else { return }
        if at == first { Task { await start() } } else { withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .easeInOut(duration: 0.36)) { at = first } }
    }

    /// Moves on a moment after a card is played, long enough to read what came of it.
    private func go(_ stop: String) {
        guard auto, at == stop, !UIAccessibility.isReduceMotionEnabled, !UIAccessibility.isVoiceOverRunning else { return }
        stay()
        going = stop
        since = now
        advance = Task {
            try? await Task.sleep(for: .milliseconds(Poster.advance))
            guard !Task.isCancelled, going == stop else { return }
            going = nil
            if auto, at == stop { next() }
        }
    }

    /// The reader took over: the reel waits. The touch that played the card is not one.
    func touched() { if going != nil, now - since > 150 { stay() } }
    func stay() {
        advance?.cancel()
        if going != nil { going = nil }
    }

    // MARK: Rounds

    /// Where the games' pages are, and the way out of one to another screen.
    func ready(site: Site, open: @escaping (String) -> Void) {
        self.site = site
        hall.heard = { [weak self] in self?.heard($0) }
        hall.leave = open
        stage()
    }

    /// A round on the card that is up is being played: the reel does not turn under the reader's fingers.
    var playing: Bool { at.map { play($0).round?.playing == true } ?? false }

    /// The card the reel rests on gets its game, if it has one.
    private func stage() {
        #if DEBUG
        if Rehearsal.cards != nil { return }
        #endif
        guard up, let site, let at, let round = card(at)?.round else {
            if let was = hall.stop { plays[was]?.round = nil }
            return hall.rest()
        }
        if let was = hall.stop, was != at { plays[was]?.round = nil }
        hall.show(at, round, sound: sound, site: site)
    }

    private func heard(_ word: RoundWord) {
        guard let card = card(word.id) else { return }
        let before = play(word.id).round
        plays[word.id, default: ReelPlay()].round = word
        if word.playing { stay() }
        guard word.settled, before?.settled != true else { return }
        done(word.id, card)
        // The page made the sounds of the game. What came of it is heard from here, with the run.
        if let scored = word.scored { score(scored) }
        go(word.id)
    }

    // MARK: Being looked at

    /// The card the reader is looking at now. Nil: the feed is not up.
    private func watch(_ stop: String?) {
        guard stop != watched else { return }
        timer?.cancel()
        if let watched {
            clocks[watched]?.pause(now)
            tell(watched)
        }
        watched = stop
        guard let stop, let card = card(stop) else { return }
        if card.sponsor != nil {
            guard !presented.contains(stop) else { return }
            timer = Task {
                try? await Task.sleep(for: .milliseconds(Dwell.seen))
                guard !Task.isCancelled else { return }
                presented.insert(stop)
                let _: Nothing? = try? await API.shared.send("POST", "/api/v1/feed/sponsor/\(card.id.escaped)/seen", body: [String: String]())
            }
        } else if card.mix == true {
            clocks[stop, default: Dwell()].begin(now)
            guard let wait = clocks[stop]?.wait(now) else { return }
            timer = Task {
                try? await Task.sleep(for: .milliseconds(wait))
                if !Task.isCancelled { tell(stop) }
            }
        }
    }

    private func card(_ stop: String) -> ReelCard? {
        for case .card(let card, _, _) in reel?.stops.filter({ $0.id == stop }) ?? [] { return card }
        return nil
    }

    private struct Seen: Encodable {
        var ms: Int?
        var done, less: Bool?
    }

    private func tell(_ stop: String) {
        guard let card = card(stop), let ms = clocks[stop]?.due(now) else { return }
        report(card, Seen(ms: ms))
    }

    private func report(_ card: ReelCard, _ seen: Seen) {
        guard card.mix == true else { return }
        Task { let _: Nothing? = try? await API.shared.send("POST", "/api/v1/feed/mix/\(card.id.escaped)", body: seen) }
    }

    /// The card's own thing was done.
    func done(_ stop: String, _ card: ReelCard) {
        report(card, Seen(ms: clocks[stop].map { Int($0.length(now).rounded()) }, done: true))
    }

    // MARK: Playing

    func put(_ move: Throw, _ stop: String, _ card: ReelCard) {
        guard play(stop).hand.count < card.asks else { return }
        plays[stop, default: ReelPlay()].hand.append(move)
    }

    func takeBack(_ index: Int, _ stop: String) { plays[stop]?.hand.removeSubrange(index...) }

    private struct Hand: Encodable { let moves: [Throw] }
    private struct Vote: Encodable { let day, answer: String }

    /// Sends the hand: a quick match, or a try at somebody's moment.
    func throwHand(_ stop: String, _ card: ReelCard) async {
        guard begin(stop) else { return }
        let hand = Hand(moves: play(stop).hand)
        do {
            if let moment = card.moment {
                let answer: TryAnswer = try await API.shared.send("POST", "/api/v1/moments/\(moment.id.escaped)/try?as=reel", body: hand)
                finish(stop) { $0.tried = answer }
            } else {
                let answer: QuickAnswer = try await API.shared.send("POST", "/api/v1/quick?as=reel", body: hand)
                finish(stop) { $0.quick = answer }
                reel?.threw(card.id)
            }
            done(stop, card)
            if let scored = play(stop).scored { score(scored) }
            go(stop)
            await more()
        } catch let refusal as Refusal {
            finish(stop) {
                $0.note = card.moment != nil || refusal.status == 409 ? refusal.message : "That did not go through. Try again."
                $0.gone = card.moment != nil && Self.refused(refusal)
            }
        } catch { finish(stop) { _ in } }
    }

    /// Takes the try, then opens the game that decides it. It opens only once the try is known to be stored:
    /// a player sent on without one would play for nothing.
    func leave(_ stop: String, _ card: ReelCard, open: (String) -> Void) async {
        guard let moment = card.moment, let href = moment.href else { return }
        if play(stop).taken { return open(href) }
        guard begin(stop) else { return }
        do {
            let _: Nothing = try await API.shared.send("POST", "/api/v1/moments/\(moment.id.escaped)/try?as=reel", body: [String: String]())
            finish(stop) { $0.taken = true }
            done(stop, card)
            open(href)
        } catch let refusal as Refusal {
            finish(stop) {
                $0.note = refusal.message
                $0.gone = Self.refused(refusal)
            }
        } catch { finish(stop) { _ in } }
    }

    /// Refused for good: the hand moved on, the day is over, or the try was had. Anything else can be sent again.
    private static func refused(_ refusal: Refusal) -> Bool { refusal.status == 404 || refusal.status == 409 }

    /// "Call it": the counts came with the card, so it answers at once.
    func call(_ side: ReelCard.Call.Side, _ stop: String, _ card: ReelCard) {
        guard play(stop).picked == nil else { return }
        plays[stop, default: ReelPlay()].picked = side.id
        done(stop, card)
        score(side.outcome == "right" ? .right : .wrong)
        go(stop)
    }

    func vote(_ row: SaidRow, _ stop: String, _ card: ReelCard) async {
        guard let said = card.said, said.mine == nil, play(stop).said == nil, begin(stop) else { return }
        done(stop, card)
        do {
            let answer: SaidAnswer = try await API.shared.send("POST", "/api/v1/feed/said?as=reel", body: Vote(day: said.day, answer: row.id))
            finish(stop) { $0.said = answer }
            guard card.mix == true else { return }
            say(.tap)
            go(stop)
        } catch { finish(stop) { $0.note = "That did not save. Tap again." } }
    }

    /// Takes the shop's deal. `deals` holds it from here: it is used, counted down and closed there, and `stands` hears of it.
    func claim(_ coupon: ReelCard.Sponsor.Coupon, _ stop: String, _ deals: Deals) async {
        guard begin(stop) else { return }
        do {
            let deal = try await deals.take(coupon.placementId)
            finish(stop) { $0.deal = deal }
        } catch { finish(stop) { $0.note = (error as? Refusal)?.message } }
    }

    /// Where every deal taken here stands now. One that is no longer the player's is over.
    func stands(_ list: [Deal]) {
        for (stop, play) in plays {
            guard var deal = play.deal else { continue }
            if let now = list.first(where: { $0.id == deal.id }) { deal = now } else { deal.state = .over }
            if deal != play.deal { plays[stop]?.deal = deal }
        }
    }

    private func begin(_ stop: String) -> Bool {
        guard !play(stop).busy else { return false }
        plays[stop, default: ReelPlay()].busy = true
        plays[stop]?.note = nil
        return true
    }

    private func finish(_ stop: String, _ change: (inout ReelPlay) -> Void) {
        var play = play(stop)
        play.busy = false
        change(&play)
        plays[stop] = play
    }

    private func score(_ how: Scored) { say(run.score(how, calm: calm)) }

    private func say(_ said: Sound) {
        guard sound else { return }
        voice.play(said)
        if let feel = said.feel { Native.feel(feel) }
    }
}

/// Plays the reel's sounds beside whatever the phone is playing, and never over its silent switch.
@MainActor
private final class ReelVoice {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1)
    private var made: [Sound: AVAudioPCMBuffer] = [:]
    private var ready = false

    func play(_ sound: Sound) {
        guard let buffer = buffer(sound), wake() else { return }
        player.scheduleBuffer(buffer, at: nil, options: .interrupts, completionHandler: nil)
        player.play()
    }

    private func wake() -> Bool {
        if engine.isRunning { return true }
        if !ready {
            try? AVAudioSession.sharedInstance().setCategory(.ambient)
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
            ready = true
        }
        return (try? engine.start()) != nil
    }

    private func buffer(_ sound: Sound) -> AVAudioPCMBuffer? {
        if let known = made[sound] { return known }
        guard let format else { return nil }
        let samples = sound.samples(rate: format.sampleRate)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)), let channel = buffer.floatChannelData?[0] else { return nil }
        for (i, sample) in samples.enumerated() { channel[i] = sample }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        made[sound] = buffer
        return buffer
    }
}
