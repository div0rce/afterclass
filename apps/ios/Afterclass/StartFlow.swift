// Where a player is in first run, and what each step asks the server (docs/IOS.md §1l). The rules are
// Rules/Setup.swift, held to the site's. Nothing is decided here: the API checks every answer again, says when
// first run is over, and pays for it once.
import SwiftUI

extension Start {
    @MainActor
    final class Flow: ObservableObject {
        /// What first run offers this account, asked once, so a step does not vanish the moment it is answered.
        struct Offer {
            let years: [Int]
            let steps: [Setup.Step]
            /// Been through it before, and back for something it is missing.
            let back: Bool
        }

        /// What the server said when first run ended.
        struct Ended: Decodable {
            let granted: Int
            let next: String
        }

        // Before there is an account.

        /// Somebody has been through first run on this phone, so it opens on signing in, with no line of steps.
        let known: Bool
        /// On to the email, from the opening.
        @Published private var asked: Bool
        @Published var email = "" { didSet { if email != oldValue { problem = nil } } }
        /// Where the code went, while the app still knows.
        @Published private(set) var sentTo = ""
        @Published private(set) var again = false
        @Published private var waiting: Bool
        /// The code was right. Its screen stays up, busy, until everything the next one needs is here.
        @Published private var entered = false
        /// They signed in just now, past the line that Afterclass is 18 and over. It is not said twice in one sitting.
        private(set) var told = false

        // With one.

        @Published private(set) var offer: Offer?
        @Published var draft: String?
        @Published private var at: String?
        @Published private(set) var pieces: [String] = []
        /// Each one gets a laugh out of everybody.
        @Published private(set) var cheer = 0
        @Published private(set) var done: Ended?

        @Published private(set) var busy = false
        @Published var problem: String?

        private let router: Router
        private var session: Session { router.session }
        private var soon: Task<Void, Never>?
        private var loading = false
        /// Where the server sends a player who has just signed in.
        private var headed: String?
        #if DEBUG
        /// The one screen to stand on, for a photograph, and whether its field is being typed in.
        private var forced: Screen?
        fileprivate var posed = false
        #endif

        init(router: Router) {
            self.router = router
            known = router.session.finished
            asked = router.session.finished
            waiting = Setup.pending(since: Kept.sent, now: Date())
            at = Kept.step
            #if DEBUG
            rehearse()
            #endif
        }

        // MARK: Which screen

        var account: Account? { if case .player(let account) = session.who { account } else { nil } }
        private var named: Bool { account?.card.map { !Setup.placeholder($0.handle) } ?? false }
        /// Past the line that Afterclass is 18 and over. A server that does not say knows no such line.
        private var lined: Bool { account?.details?.ageLine ?? true }
        /// The class step says the line for whoever got that far before there was one.
        var owed: Bool { !told && !lined }
        /// They said once that they are under 18, and stay so.
        var minor: Bool { account?.minor ?? false }
        /// Before the account is known it is taken to be a new one with every step but the phone's.
        private var steps: [Setup.Step] { offer?.steps ?? Setup.steps(onboarded: false, named: false, ageLine: true, phone: false) }

        private var step: Setup.Step {
            let answered = account?.details?.graduationYear != nil && lined
            return Setup.step(steps, at: at, ageLine: lined, named: named, phoneVerified: account?.phoneVerified ?? false, answered: answered)
        }

        var screen: Screen {
            #if DEBUG
            if let forced, forced.rawValue <= Screen.code.rawValue || offer != nil { return forced }
            #endif
            if done != nil { return .done }
            guard account != nil else {
                if session.who == .unknown { return .wait }
                return waiting || entered ? .code : asked ? .email : .welcome
            }
            guard offer != nil else { return entered ? .code : .wait }
            switch step {
            case .line: return .line
            case .name: return .name
            case .year: return .year
            case .look: return .look
            case .phone: return .phone
            case .room: return .room
            }
        }

        func title(_ screen: Screen) -> String? {
            switch screen {
            case .wait: problem == nil ? nil : "Almost there."
            case .email: "Your seat is open."
            case .code: "Check your email."
            case .line: minor ? "Afterclass is now 18 and over." : "Afterclass is 18 and over."
            case .name: "Pick your name"
            case .year: "Pick your class"
            // The opening says a line in each place, and the maker has a title of its own.
            case .welcome, .look: nil
            case .phone: "Verify your phone"
            case .room: "This room is yours."
            case .done: "You're in, @\(account?.card?.handle ?? "")."
            }
        }

        /// The segment this screen is, and how many there are. Somebody who came to sign in, or is back for one thing,
        /// has no way to go.
        var along: (at: Int, of: Int)? {
            switch screen {
            case .wait, .look, .done: return nil
            case .welcome: return known ? nil : (0, 2 + steps.count)
            case .email, .code: return known ? nil : (1, 2 + steps.count)
            default:
                guard let index = steps.firstIndex(of: step) else { return nil }
                if offer?.back == true { return steps.count < 2 ? nil : (index, steps.count) }
                return (2 + index, 2 + steps.count)
            }
        }

        // MARK: What the scene does

        /// Where it happens. The opening goes from one place to the next by itself.
        var place: FirstBook.Place? {
            switch screen {
            case .welcome: nil
            case .room, .done: .room
            default: .bus
            }
        }

        /// What is in the room: what they put in it, and everything once they are in.
        var inside: [String] { screen == .done ? Firsts.rules.book.pieces.map(\.key) : pieces }

        /// What is in the name field: what was typed, or the name they have.
        var typed: String { draft ?? (named ? account?.card?.handle : nil) ?? "" }

        var seat: FirstScene.Seat {
            switch screen {
            case .wait, .welcome, .email: return .open
            case .code: return .nobody
            case .name:
                return typed.isEmpty ? .nobody : aboard
            default: return place == .bus ? aboard : account?.card?.look.map { .taken(look: $0) } ?? .nobody
            }
        }

        /// Who has the seat on the bus: the player as they made themselves, and the fourth friend until they have.
        private var aboard: FirstScene.Seat {
            if account?.characterMade == true, let look = account?.card?.look { return .taken(look: look) }
            return .taken(look: Firsts.rules.book.fourth)
        }

        /// The name on the sticker by the seat.
        var tag: String? {
            switch screen {
            case .name: typed.isEmpty ? nil : typed
            case .year: account?.card?.handle
            default: nil
            }
        }

        // MARK: Going on and back

        /// On to this step. Where the player is stays on this phone until first run ends, so closing the app halfway
        /// comes back to it.
        private func go(_ step: Setup.Step) {
            soon?.cancel()
            problem = nil
            Kept.step = step.rawValue
            at = step.rawValue
        }

        func next() {
            soon?.cancel()
            guard let index = steps.firstIndex(of: step), index + 1 < steps.count else { return finish() }
            go(steps[index + 1])
        }

        /// The step before this one, if there is one to go back to.
        var back: (() -> Void)? {
            guard let index = steps.firstIndex(of: step), index > 0 else { return nil }
            let before = steps[index - 1]
            return { [weak self] in self?.go(before) }
        }

        /// Everybody laughs along for a moment, and the next step comes by itself.
        private func cheerThen(_ what: @escaping @MainActor () -> Void) {
            cheer += 1
            soon?.cancel()
            soon = Task {
                try? await Task.sleep(for: .milliseconds(1500))
                if !Task.isCancelled { what() }
            }
        }

        /// First run is over: the API marks it, and pays for it once however often this runs.
        func finish() {
            guard !busy, done == nil else { return }
            busy = true
            problem = nil
            Task {
                defer { busy = false }
                do {
                    let ended: Ended = try await API.shared.send("POST", "/api/v1/account/onboarding/complete", body: ["next": router.wanted ?? MainTab.feed.path])
                    Kept.step = nil
                    if offer?.back == true {
                        // They had their welcome the first time: straight on.
                        session.finish()
                        router.begin(at: ended.next)
                    } else {
                        done = ended
                        How.startOver()
                        session.finish()
                        Native.feel("win")
                    }
                } catch { say(error) }
            }
        }

        func leave() {
            if let done { router.begin(at: done.next) }
        }

        /// What went wrong, in the server's words when it had any.
        private func say(_ error: Error) {
            if let said = error as? Refusal { problem = said.message }
        }

        // MARK: The opening

        /// The app was opened, tagged like the Home Screen app, so an account made from here is known to come from it.
        func arrive() async {
            guard session.who == .nobody, !Kept.arrived else { return }
            Kept.arrived = true
            let start = Site.current.start
            _ = try? await API.shared.get("/?\(start.query ?? "")") as Nothing
            _ = try? await API.shared.send("POST", "/api/v1/visits", body: ["source": "app", "medium": "ios"]) as Nothing
        }

        func sit() {
            problem = nil
            asked = true
        }

        func backToOpening() {
            problem = nil
            asked = false
        }

        // MARK: Signing in

        func request(again: Bool = false) async {
            guard !busy else { return }
            let address = (again ? sentTo : email).trimmingCharacters(in: .whitespacesAndNewlines)
            guard Setup.fits(email: address) else { return problem = Setup.requested(422) }
            struct Asked: Encodable { let email: String; let next: String? }
            busy = true
            problem = nil
            defer { busy = false }
            do {
                let _: Nothing = try await API.shared.send("POST", "/api/v1/auth/verify/request", body: Asked(email: address, next: router.wanted))
            } catch {
                if let said = error as? Refusal { problem = Setup.requested(said.status) }
                return
            }
            sentTo = address
            self.again = again
            waiting = true
            Kept.sent = Date()
        }

        func otherEmail() {
            problem = nil
            sentTo = ""
            again = false
            waiting = false
            Kept.sent = nil
            asked = true
        }

        /// True when the code was right.
        func enter(_ typed: String) async -> Bool {
            guard !busy else { return false }
            guard let digits = Setup.code(typed) else {
                problem = Setup.entered(422)
                return false
            }
            struct Answer: Decodable { let next: String? }
            busy = true
            problem = nil
            do {
                let answer: Answer = try await API.shared.send("POST", "/api/v1/auth/verify/code", body: ["code": digits])
                headed = answer.next
            } catch {
                busy = false
                if let said = error as? Refusal { problem = Setup.entered(said.status) }
                return false
            }
            Native.feel("win")
            Kept.sent = nil
            waiting = false
            entered = true
            told = true
            await session.refresh()
            return true
        }

        /// Signed in, but the account did not load (the connection dropped at that moment).
        var stuck: Bool { entered && account == nil }

        func unstick() async {
            while stuck, !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(2500))
                if stuck, !Task.isCancelled { await session.refresh() }
            }
        }

        /// Who is playing is known, or changed.
        func met() {
            guard let account else {
                // Signed out: nothing of that account is left on the screen.
                (offer, draft, phone, pieces, done, entered, told) = (nil, nil, nil, [], nil, false, false)
                return
            }
            guard offer == nil, done == nil else { return }
            // Through it already, and missing nothing: on to where they were headed.
            if account.finished, !rehearsing { return router.begin(at: headed ?? router.wanted ?? MainTab.feed.path) }
            Task { await load() }
        }

        private func load() async {
            struct First: Decodable { let years: [Int] }
            guard !loading else { return }
            loading = true
            defer { loading = false }
            while account != nil, offer == nil {
                do {
                    async let asked: First = API.shared.get("/api/v1/account/onboarding")
                    async let phoned: Phone = API.shared.get("/api/v1/notifications/preferences")
                    let (first, phone) = try await (asked, phoned)
                    guard let account else { return }
                    let onboarded = (account.onboarded ?? false) && !rehearsing
                    var steps = Setup.steps(onboarded: onboarded, named: named, ageLine: lined, phone: phone.available && !phone.phone.verified)
                    // A character made with something this copy of the app has no art for is left as it is.
                    if account.card?.look.flatMap({ Making.rules.who($0) }) == nil { steps.removeAll { $0 == .look } }
                    self.phone = phone
                    problem = nil
                    offer = Offer(years: first.years, steps: steps, back: onboarded)
                    entered = false
                    busy = false
                } catch {
                    say(error)
                    try? await Task.sleep(for: .milliseconds(2500))
                }
            }
        }

        /// Out without finishing: the account keeps its place, and the next sign-in opens first run again.
        func signOut() async {
            busy = true
            problem = nil
            defer { busy = false }
            do {
                let _: Nothing = try await API.shared.send("POST", "/api/v1/auth/signout")
                (sentTo, asked) = ("", false)
                await session.refresh()
            } catch { say(error) }
        }

        // MARK: Who you are

        func save(name: String) async {
            guard !busy else { return }
            guard Setup.fits(name: name) else { return problem = "Use 3 to 24 letters, numbers, underscores or hyphens." }
            if name != account?.card?.handle {
                guard await change(["handle": name], taken: "@\(name) is taken. Try another.") else { return }
            }
            next()
        }

        func save(year: Int?) async {
            struct Details: Encodable { let graduationYear: Int; let ageLine = true }
            guard let year else { return problem = "Pick the year you graduate." }
            if await change(Details(graduationYear: year)) { next() }
        }

        /// Past the line that Afterclass is 18 and over. What somebody said of their age before it stands.
        func passLine() async {
            guard !busy else { return }
            if await change(["ageLine": true]) { next() }
        }

        /// True when it is stored.
        func news(_ wanted: Bool) async -> Bool {
            struct News: Encodable { struct Consents: Encodable { let releaseEmail: Bool }; let consents: Consents }
            return await change(News(consents: .init(releaseEmail: wanted)))
        }

        private func change(_ body: any Encodable, taken: String? = nil) async -> Bool {
            busy = true
            problem = nil
            defer { busy = false }
            do {
                let _: Nothing = try await API.shared.send("PATCH", "/api/v1/account", body: body)
                await session.refresh()
                return true
            } catch {
                say(error)
                if let taken, (error as? Refusal)?.status == 409 { problem = taken }
                return false
            }
        }

        // MARK: A phone

        struct Phone: Decodable {
            struct Number: Decodable {
                struct Pending: Decodable { let masked: String }
                let verified: Bool
                let pending: Pending?
            }

            let available: Bool
            let phone: Number
            let rewarded: Int?
        }

        @Published private(set) var phone: Phone?
        /// Typing the number, though a code for another is out.
        @Published var renumbering = false
        /// When the last code was texted: another can be asked for a minute later.
        @Published private(set) var texted: Date?

        func text(_ number: String) async {
            if await tell("/api/v1/account/phone", ["phone": number]) {
                renumbering = false
                texted = Date()
            }
        }

        func verify(_ code: String) async -> Bool {
            guard await tell("/api/v1/account/phone/verify", ["code": code]) else { return false }
            Native.feel("win")
            await session.refresh()
            cheerThen { [weak self] in self?.next() }
            return true
        }

        private func tell(_ path: String, _ body: [String: String]) async -> Bool {
            guard !busy else { return false }
            busy = true
            problem = nil
            defer { busy = false }
            do {
                phone = try await API.shared.send("POST", path, body: body)
                return true
            } catch {
                say(error)
                return false
            }
        }

        // MARK: Your room

        func place(_ key: String) {
            Native.feel("win")
            soon?.cancel()
            if let at = pieces.firstIndex(of: key) { pieces.remove(at: at) } else { pieces.append(key) }
            // Everything is in: that is a room.
            if pieces.count == Firsts.rules.book.pieces.count { cheerThen { [weak self] in self?.finish() } }
        }
    }

    /// What this phone keeps of first run until it ends: the step, and when a code was asked for. Never an address.
    private enum Kept {
        private static let store = UserDefaults.standard
        /// Counted once an opening.
        @MainActor static var arrived = false

        static var step: String? {
            get { store.string(forKey: "ac.start.step") }
            set { store.set(newValue, forKey: "ac.start.step") }
        }

        static var sent: Date? {
            get { store.object(forKey: "ac.start.sent") as? Date }
            set { store.set(newValue, forKey: "ac.start.sent") }
        }
    }
}

extension Start.Flow {
    /// Standing on one screen for a photograph, never outside a debug build.
    private var rehearsing: Bool {
        #if DEBUG
        forced != nil
        #else
        false
        #endif
    }

    /// The same, with a field already being typed in.
    var posing: Bool {
        #if DEBUG
        posed
        #else
        false
        #endif
    }

    #if DEBUG
    /// Opens on a screen no address leads to (`-rehearse-open /start -rehearse-part name`, docs/IOS.md §4), with
    /// what a player has done by then. `name.typing` has the keyboard up as well.
    private func rehearse() {
        let part = Rehearsal.part?.split(separator: ".") ?? []
        guard Rehearsal.open == Setup.path, let screen = Start.Screen.allCases.first(where: { "\($0)" == part.first ?? "" }) else { return }
        (forced, posed) = (screen, part.count > 1)
        if screen == .code { sentTo = "you@school.edu" }
        if screen == .room { pieces = Firsts.rules.book.pieces.prefix(2).map(\.key) }
        if screen == .done { done = Ended(granted: 100, next: MainTab.feed.path) }
    }
    #endif
}
