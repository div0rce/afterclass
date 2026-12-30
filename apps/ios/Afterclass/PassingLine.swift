// Passing's line between this phone and the server (docs/PASSING.md §2): codes come down, what was heard
// goes up, and either side being off turns the other off. `PassingPlan` decides; this does it.
import SwiftUI

struct PassingState: Decodable {
    let on: Bool
    /// "age": the player has not said they are 18 or older.
    let needs: String?
}

@MainActor
final class PassingLine {
    static let shared = PassingLine()

    private struct Issued: Decodable {
        struct Code: Decodable {
            let code: String
            let from: String
            let until: String
        }
        let codes: [Code]
    }
    private struct Report: Encodable {
        struct Heard: Encodable {
            let code: String
            let at: String
        }
        let heard: [Heard]
    }

    private let phone = Passing.shared
    private var session = PassingSession()
    private var running: Task<Void, Never>?
    /// A tap on "Turn it on" or "Turn off" is being carried out: the timer keeps out of its way.
    private var turning = false
    private var codesAt: Date?

    /// Who said no on this phone while the server could not be reached. Kept until it has heard.
    private var refused: String? {
        get { UserDefaults.standard.string(forKey: "passing.refused") }
        set { UserDefaults.standard.set(newValue, forKey: "passing.refused") }
    }

    /// Called by Session itself. The tabs and their periodic task can disappear on sign-out.
    func signedIn(as player: String?) {
        let before = session
        if session.change(to: player, owner: phone.owner) { quiet() }
        guard before != session else { return }
        running?.cancel()
        running = nil
        turning = false
    }

    /// Bring the phone and the server together. Calls made while one is under way share it.
    func carry() async {
        guard !turning, session.player != nil else { return }
        if running == nil {
            running = Task {
                guard !Task.isCancelled else { return }
                // No signal, or a server in trouble, says nothing about the player: the phone carries on as it is.
                try? await meet()
                if !Task.isCancelled { running = nil }
            }
        }
        await running?.value
    }

    private func meet() async throws {
        phone.refresh()
        guard PassingPlan.asks(phone: phone.phone, refused: refused != nil) else { return }
        // Asked here and not read off a screen: the session may have changed a moment ago.
        let account: Account = try await API.shared.get("/api/v1/account")
        try Task.checkCancellation()
        let player = account.authenticated ? account.card?.handle : nil
        guard player == session.player else { return quiet() }
        var serverOn = false
        if player != nil { serverOn = try await state().on }
        try Task.checkCancellation()
        // The server has it off already, so there is no "no" left to deliver.
        if !serverOn, refused == player { refused = nil }
        let age = codesAt.map { Date().timeIntervalSince($0) }
        for act in PassingPlan.acts(player: player, owner: phone.owner, refused: refused, serverOn: serverOn, phone: phone.phone, codesAge: age) {
            // The player turned it on or off meanwhile, and that is the newer word.
            guard !turning, !Task.isCancelled else { return }
            switch act {
            case .stop: quiet()
            case .refuse: try await tellOff()
            case .report: try await report()
            case .codes: if let player { try await fetchCodes(for: player, unlessTurning: true) }
            }
        }
    }

    func state() async throws -> PassingState { try await API.shared.get("/api/v1/passing") }

    /// The player said yes: on at the server, then on this phone, where iOS asks its own question.
    func turnOn(_ player: String) async throws {
        try await turn(player) {
            let asked = self.session
            let _: PassingState = try await API.shared.send("POST", "/api/v1/passing")
            guard asked == self.session else { return }
            self.refused = nil
            try await self.fetchCodes(for: player)
        }
    }

    /// The player said no. The phone goes quiet first, whatever the server answers.
    func turnOff(_ player: String) async throws {
        try await turn(player) {
            self.quiet()
            self.refused = player
            try await self.tellOff()
        }
    }

    private func turn(_ player: String, _ work: @MainActor () async throws -> Void) async throws {
        guard session.player == player, !turning else { return }
        let asked = session
        turning = true
        defer { if asked == session { turning = false } }
        // One already under way stops at its next step.
        await running?.value
        guard asked == session else { return }
        try await work()
    }

    private func quiet() {
        phone.stop()
        codesAt = nil
    }

    private func tellOff() async throws {
        let asked = session
        let _: PassingState = try await API.shared.send("DELETE", "/api/v1/passing")
        if asked == session { refused = nil }
    }

    private func report() async throws {
        let heard = phone.heard
        guard !heard.isEmpty else { return }
        let _: Nothing = try await API.shared.send("POST", "/api/v1/passing/heard", body: Report(heard: heard.map { .init(code: $0.code, at: Self.iso.string(from: $0.at)) }))
        try Task.checkCancellation()
        phone.forget(Set(heard.map(\.code)))
    }

    private func fetchCodes(for player: String, unlessTurning: Bool = false) async throws {
        let asked = session
        let issued: Issued = try await API.shared.send("POST", "/api/v1/passing/codes")
        guard asked == session, session.player == player else { return }
        if unlessTurning, turning { return }
        let codes = issued.codes.compactMap { item -> PassingBook.Code? in
            guard PassingBook.bytes(item.code) != nil, let from = Self.iso.date(from: item.from), let until = Self.iso.date(from: item.until) else { return nil }
            return PassingBook.Code(code: item.code, from: from, until: until)
        }
        phone.start(codes, for: player)
        codesAt = Date()
    }

    private static let iso: ISO8601DateFormatter = {
        let made = ISO8601DateFormatter()
        made.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return made
    }()
}

/// Runs the line while the app is open: at once, when the app comes back, when the player changes, and every five minutes.
struct PassingCarried: ViewModifier {
    @EnvironmentObject private var session: Session
    @Environment(\.scenePhase) private var phase

    private struct Moment: Equatable {
        let open: Bool
        let who: Session.Who
    }

    func body(content: Content) -> some View {
        content.task(id: Moment(open: phase == .active, who: session.who)) {
            guard phase == .active, session.who != .unknown else { return }
            while !Task.isCancelled {
                await PassingLine.shared.carry()
                try? await Task.sleep(for: .seconds(300))
            }
        }
    }
}
