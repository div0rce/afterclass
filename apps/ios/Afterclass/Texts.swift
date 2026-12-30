// Phone and texts, a part of Settings: add a number, type the code texted to it, then pick which texts to get.
// A number signs nobody up for anything: each kind is its own switch, off until turned on under the words of
// `TextWords.disclosure` (docs/NOTIFICATIONS.md). The server sends back only a number's last four digits.
import SwiftUI

struct Texts: View {
    private struct Prefs: Decodable {
        struct Phone: Decodable {
            struct Pending: Decodable { let masked: String }
            let verified: Bool
            let masked: String?
            let pending: Pending?
        }
        let available: Bool
        let phone: Phone
        let stopped: Bool
        var texts: [String: Bool]
        let rewarded: Int?
    }

    /// Seconds before another code can be asked for from here (the server has its own, stricter limits).
    private static let again: TimeInterval = 60

    @ObservedObject var doing: Doing
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @State private var prefs: Prefs?
    @State private var number = ""
    @State private var code = ""
    @State private var editing = false
    @State private var sent: Date?
    @State private var removing = false

    var body: some View {
        Group {
            // Without a way to send texts there is nothing to offer, except to somebody who has a number here.
            if let prefs, prefs.available || prefs.phone.verified {
                Part(title: "Phone and texts") {
                    if prefs.phone.verified { switches(prefs) } else if let pending = prefs.phone.pending, !editing { check(pending.masked) } else { add(prefs) }
                }
                .onAppear { Views.count("panel.texts") }
            }
        }
        .task { prefs = try? await API.shared.get("/api/v1/notifications/preferences") }
        .confirmationDialog("Remove your number?", isPresented: $removing, titleVisibility: .visible) {
            Button("Remove number", role: .destructive) { Task { if await ask("DELETE", "/api/v1/account/phone", said: { _ in "Number removed. Every text is off." }) { await session.refresh() } } }
        } message: {
            Text("Every text is off then.")
        }
    }

    // MARK: The number

    private func add(_ prefs: Prefs) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Line(title: "Mobile number", hint: "US numbers only. We text a 6-digit code to check the number is yours.", text: $number, limit: 32)
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
            HStack(spacing: 10) {
                wait { left in
                    Button(left > 0 ? "Text me a code (\(left)s)" : "Text me a code") { Task { await send() } }
                        .buttonStyle(Pill())
                        .disabled(left > 0 || number.isEmpty)
                }
                if prefs.phone.pending != nil { Button("I have a code") { editing = false }.buttonStyle(Pill.quiet()) }
            }
        }
        .modifier(Deck())
    }

    private func check(_ masked: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Line(title: "Code we texted to \(masked)", hint: "It works for 10 minutes. Never share it with anyone.", text: $code, limit: 8)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
            Button("Verify number") { Task { await verify() } }.buttonStyle(Pill(wide: true)).disabled(Typed.code(code).count < 6)
            HStack(spacing: 10) {
                if !number.isEmpty {
                    wait { left in
                        Button(left > 0 ? "New code in \(left)s" : "Send a new code") { Task { await send() } }.buttonStyle(Pill.quiet(small: true)).disabled(left > 0)
                    }
                }
                Button("Use a different number") { editing = true }.buttonStyle(Pill.quiet(small: true))
            }
        }
        .modifier(Deck())
    }

    private func wait<Key: View>(@ViewBuilder _ key: @escaping (Int) -> Key) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            key(sent.map { max(0, Int((Self.again - time.date.timeIntervalSince($0)).rounded(.up))) } ?? 0)
        }
    }

    // MARK: The switches

    private func switches(_ prefs: Prefs) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Lines {
                Button { removing = true } label: {
                    HStack {
                        Text(prefs.phone.masked ?? "").font(Look.text(.body, .heavy)).foregroundStyle(Look.paper)
                        Spacer(minLength: 8)
                        Text("Remove").font(Look.text(.body, .heavy)).foregroundStyle(Look.bad)
                    }
                    .settingsRow()
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Remove number \(prefs.phone.masked ?? "")")
            }
            if prefs.stopped { Notice(text: "This number replied STOP, so every text is off. Text START to our number to allow texts again.") }
            // Read before the switches: turning one on agrees to it.
            Text(TextWords.disclosure).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim)
            HStack(spacing: 18) {
                Button("Terms") { router.open("/terms") }
                Button("Privacy") { router.open("/privacy") }
            }
            .buttonStyle(.plain)
            .font(Look.text(.footnote, .heavy))
            .foregroundStyle(Look.ticket)
            .frame(minHeight: 44)
            Lines {
                ForEach(TextWords.kinds, id: \.key) { kind in
                    let on = prefs.texts[kind.key] ?? false
                    Flip(title: kind.label, detail: kind.about, on: on) { flip(kind.key, kind.label, $0) }
                        .disabled(!on && (prefs.stopped || !prefs.available))
                }
            }
        }
    }

    // MARK: Asking

    private func send() async {
        guard await ask("POST", "/api/v1/account/phone", body: ["phone": .text(number)], said: { "We texted a code to \($0.phone.pending?.masked ?? "your phone")." }) else { return }
        (editing, code, sent) = (false, "", Date())
    }

    private func verify() async {
        let done = await ask("POST", "/api/v1/account/phone/verify", body: ["code": .text(Typed.code(code))]) { now in
            (now.rewarded.map { $0 > 0 ? "Number verified. You earned \($0) tickets." : nil } ?? nil) ?? "Number verified."
        }
        guard done else { return }
        (number, code) = ("", "")
        await session.refresh()
    }

    private func flip(_ key: String, _ label: String, _ on: Bool) {
        prefs?.texts[key] = on
        var change: [String: Json] = ["texts": .box([key: .flag(on)])]
        if on { (change["consent"], change["disclosure"]) = (true, .number(TextWords.version)) }
        Task {
            if await !ask("PUT", "/api/v1/notifications/preferences", body: .box(change), said: { _ in "\(label): \(on ? "on" : "off")." }) { prefs?.texts[key] = !on }
        }
    }

    private func ask(_ method: String, _ path: String, body: Json? = nil, said: (Prefs) -> String) async -> Bool {
        await doing.act("texts", method, path, body: body) { (now: Prefs) in
            prefs = now
            return said(now)
        }
    }
}
