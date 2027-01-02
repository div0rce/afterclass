// First run's rules, the same as the site's (apps/web/src/platform/setup.ts, apps/web/src/auth/auth-client.ts):
// who still has it ahead of them, which steps they are asked, where they left off, and what to say when the
// server refuses. CI holds each answer to the site's (docs/IOS.md §1l). Only what the player is shown is decided
// here: what an unfinished account may do is up to the server.
import Foundation

enum Setup {
    /// A new account's steps, in order, after the opening and the sign-in that every first run begins with. `line` is for
    /// an account from before the 18 and over line: a new one went past it at the email, and says so with its class.
    enum Step: String, CaseIterable {
        case line, name
        case year = "class"
        case look, phone, room

        fileprivate var place: Int { Self.allCases.firstIndex(of: self)! }
    }

    // MARK: Who

    /// The name an account is created with, before anybody picked one: "user_" and six to ten hex digits.
    static func placeholder(_ handle: String) -> Bool {
        let name = handle.lowercased()
        guard name.hasPrefix("user_") else { return false }
        let rest = name.dropFirst(5).utf8
        return (6 ... 10).contains(rest.count) && rest.allSatisfy { (48 ... 57).contains($0) || (97 ... 102).contains($0) }
    }

    /// Not through first run, still under the name it was made with, or not yet past the line that Afterclass is 18 and over.
    static func unfinished(onboarded: Bool, handle: String, ageLine: Bool) -> Bool { !onboarded || !ageLine || placeholder(handle) }

    // MARK: Which step

    /// The steps an account is asked. One that finished first run before a name was asked for comes back for what it is missing and nothing else.
    static func steps(onboarded: Bool, named: Bool, ageLine: Bool, phone: Bool) -> [Step] {
        if onboarded { return Step.allCases.filter { ($0 == .line && !ageLine) || ($0 == .name && !named) || ($0 == .phone && phone) } }
        return Step.allCases.filter { $0 != .line && ($0 != .phone || phone) }
    }

    /// The step to show. `at` is where this phone says the player left off. Without a name there is only the name;
    /// nothing after the phone opens until the number is verified, and nothing after the class until it is answered.
    static func step(_ steps: [Step], at: String?, ageLine: Bool, named: Bool, phoneVerified: Bool, answered: Bool) -> Step {
        let first = steps.first ?? .name
        if !ageLine, steps.contains(.line) { return .line }
        if !named, steps.contains(.name) { return .name }
        let next = (steps.firstIndex(of: .name) ?? -1) + 1
        let afterName = next < steps.count ? steps[next] : first
        func place(_ step: Step) -> Int { steps.firstIndex(of: step) ?? -1 }
        // Left on the phone step, and the number is verified since, so that step is gone: go on from it. So does a phone
        // left on the friends step or the daily's, which first run used to have after it.
        let past = [Step.phone.rawValue, "friends", "daily"].contains(at) ? steps.first { $0.place > Step.phone.place } : nil
        let resumed = steps.first { $0.rawValue == at } ?? past ?? afterName
        let verified = steps.contains(.phone) && !phoneVerified && place(resumed) > place(.phone) ? .phone : resumed
        return steps.contains(.year) && !answered && place(verified) > place(.year) ? .year : verified
    }

    // MARK: What is typed

    /// A name anybody may pick.
    static func fits(name: String) -> Bool {
        (3 ... 24).contains(name.utf8.count) && name.utf8.allSatisfy {
            (48 ... 57).contains($0) || (65 ... 90).contains($0) || (97 ... 122).contains($0) || $0 == UInt8(ascii: "_") || $0 == UInt8(ascii: "-")
        }
    }

    /// Shaped like an address. Whether it is a university's is the server's to say.
    static func fits(email: String) -> Bool {
        let text = email.trimmingCharacters(in: .whitespacesAndNewlines)
        let sides = text.split(separator: "@", omittingEmptySubsequences: false)
        guard sides.count == 2, !sides[0].isEmpty, !text.contains(where: \.isWhitespace) else { return false }
        // A dot with something on both sides of it.
        return sides[1].dropFirst().dropLast().contains(".")
    }

    /// What was typed, as the six digits it should be. Spaces and dashes are how a phone shows a code.
    static func code(_ typed: String) -> String? {
        let digits = typed.filter { !$0.isWhitespace && $0 != "-" }
        return digits.utf8.count == 6 && digits.utf8.allSatisfy { (48 ... 57).contains($0) } ? digits : nil
    }

    /// As long as a mailed code can still work, and so as long as the app waits for one.
    static let codeLasts: TimeInterval = 15 * 60

    static func pending(since: Date?, now: Date) -> Bool {
        guard let since else { return false }
        return since <= now && now.timeIntervalSince(since) < codeLasts
    }

    // MARK: What is said

    /// After asking for a code. 0 is no answer at all.
    static func requested(_ status: Int) -> String {
        switch status {
        case 202: "Check your email for your sign-in code."
        case 422: "Enter a valid email address."
        case 403: "That address isn't from a university on Afterclass yet. Use your university email."
        case 429: "Too many tries. Wait a minute, then ask again."
        case 503: "Sign-in email isn't working right now, so no code was sent. Try again later."
        case 0: "Can't reach Afterclass. Check your connection and try again."
        default: "We couldn't send the code. Try again."
        }
    }

    /// After typing one.
    static func entered(_ status: Int) -> String {
        switch status {
        case 409: "That code didn't work. Check the newest email, or send a new one."
        case 422: "Type the six digits from the email."
        case 429: "Too many tries. Wait a minute, then try again."
        case 0: "Can't reach Afterclass. Check your connection and try again."
        default: "We couldn't sign you in. Send a new code."
        }
    }

    // MARK: Which door

    /// Where first run is on the site, which is what the app counts it as.
    static let path = "/start"

    /// Whether a page of the site is one that Swift draws instead: first run, and the sign-in that is a step of it.
    /// A link from a mail (/signin/confirm) stays the site's own, since only a page can spend it.
    static func leads(to path: String) -> Bool { path == Self.path || path == "/signin" }

    /// What is left to open after first run of an address asked for before the tabs were up. First run and sign-in are
    /// what is up already, so of those it is what they were to lead on to; the front door leads nowhere in particular.
    static func after(_ address: String) -> String? {
        guard address.hasPrefix("/"), let parts = URLComponents(string: address) else { return address }
        if leads(to: MainTab.trimmed(parts.path)) { return parts.queryItems?.first { $0.name == "next" }?.value }
        return parts.path == "/" ? nil : address
    }

    /// What the app opens on.
    enum Door: Equatable {
        /// Not known yet: the mark.
        case wait
        /// Not known, and the server could not be asked.
        case lost
        case start
        /// The tabs.
        case app
    }

    enum Who: Equatable {
        case unknown
        case nobody
        case player(finished: Bool)
    }

    /// `finished` is whether somebody has been through first run on this phone. A returning player goes straight to
    /// the tabs without waiting to hear who they are. `walled` is a site behind a sign-in wall that has not let the
    /// app through yet: only the web view can pass one, so it is up until the server has answered.
    static func door(_ who: Who, finished: Bool, walled: Bool, unreached: Bool) -> Door {
        switch who {
        case .player(let done): done ? .app : .start
        case .nobody: walled ? .app : .start
        case .unknown: finished || walled ? .app : unreached ? .lost : .wait
        }
    }
}

extension CharacterArt {
    /// The character a name gets, for a player who has not made one: the site's `called`
    /// (packages/core/src/character/look.ts). Every letter typed is somebody else.
    func called(_ name: String, from starters: [String]) -> String {
        var hash: UInt32 = 0x811C_9DC5
        var at = 0
        for mark in name.lowercased().utf16 {
            hash = (hash ^ UInt32(mark)) &* 0x0100_0193
            at = (at + 1 + Int(hash) % (starters.count - 1)) % starters.count
        }
        guard let who = Figure(look: starters[at], art: self) else { return fallback }
        return who
            .with(.tile, Int(hash >> 8) % tiles.count)
            .with(.topColor, (who[.topColor] + Int(hash >> 16) % 3) % cloth.count)
            .look
    }
}
