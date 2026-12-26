// The inbox, in Swift: the same list, words and order as the site's /notifications. The server words
// each line (`inboxLine` in @quad/core); this draws it. Seeing the list is reading it.
import SwiftUI

struct InboxAnswer: Decodable {
    struct Entry: Decodable, Identifiable {
        struct Line: Decodable {
            let room: String
            let icon: String?
            let text: String
            let href: String
            let action: String?
        }
        let id: String
        let at: String
        let read: Bool
        let line: Line
    }
    let items: [Entry]
    let unread: Int
}

struct Inbox: View {
    @EnvironmentObject private var router: Router
    @State private var items: [InboxAnswer.Entry]?
    @State private var refusal: Refusal?

    var body: some View {
        Screen(title: "Notifications", reload: load) {
            if let refusal, refusal.status == 401 {
                Bare(icon: "bell", title: "Sign in to see yours.", key: "Sign in") { router.open("/signin") }
            } else if let refusal {
                Bare(icon: "bell", title: refusal.message, key: "Again") { Task { await load() } }
            } else if let items, items.isEmpty {
                Bare(icon: "bell", title: "Nothing yet", key: "Find your friends") { router.open("/friends") }
            } else {
                VStack(spacing: 2) {
                    if let items {
                        ForEach(items) { entry in
                            Button { router.open(entry.line.href) } label: { Row(entry: entry) }
                                .buttonStyle(.plain)
                        }
                    } else {
                        // The shape of the list while it is on the way.
                        ForEach(0 ..< 6, id: \.self) { _ in Look.deck.frame(height: 72) }
                            .accessibilityHidden(true)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 18))
            }
        }
        .task { await load() }
    }

    private func load() async {
        do {
            let answer: InboxAnswer = try await API.shared.get("/api/v1/notifications")
            items = answer.items
            refusal = nil
            guard answer.unread > 0 else { return }
            // The rows keep their "New" until the next visit; the bell clears now.
            let _: Nothing = try await API.shared.send("POST", "/api/v1/notifications/read")
            router.browser(router.tab).wake()
        } catch let said as Refusal {
            // A list already on screen stays: only an empty screen gives way to the reason.
            if items == nil || said.status == 401 { refusal = said }
        } catch {}
    }
}

private struct Row: View {
    let entry: InboxAnswer.Entry

    var body: some View {
        let room = Art.rooms[entry.line.room] ?? Art.rooms["notifications"]!
        HStack(spacing: 14) {
            Pixels(entry.line.icon ?? room.icon, size: 21)
                .foregroundStyle(Color(hex: room.ink))
                .frame(width: 40, height: 40)
                .background(Color(hex: room.color), in: RoundedRectangle(cornerRadius: 12))
            VStack(alignment: .leading, spacing: 3) {
                Text(entry.line.text)
                    .font(.system(.body, design: .rounded).weight(.bold))
                    .foregroundStyle(Look.paper)
                (Text(When.ago(entry.at)).foregroundStyle(Look.dim) + Text(entry.read ? "" : " · New").foregroundStyle(Look.paper).bold())
                    .font(.system(.footnote, design: .rounded))
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if let action = entry.line.action {
                Text(action)
                    .font(.system(.subheadline, design: .rounded).weight(.heavy))
                    .foregroundStyle(Color(hex: room.ink))
                    .padding(.horizontal, 14)
                    .frame(minHeight: 36)
                    .background(Color(hex: room.color), in: RoundedRectangle(cornerRadius: 10))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(minHeight: 64)
        .background(entry.read ? Look.deck : Look.deck2)
        .overlay(alignment: .leading) {
            if !entry.read { Color(hex: room.color).frame(width: 4) }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// Times as the server sends them, in words.
enum When {
    private static let reader: ISO8601DateFormatter = {
        let made = ISO8601DateFormatter()
        made.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return made
    }()

    /// "Ends in 2 days", from the closing time the server sent.
    static func endsIn(_ iso: String, now: Date = Date()) -> String? {
        guard let then = reader.date(from: iso) else { return nil }
        let left = then.timeIntervalSince(now)
        let days = Int(left / 86_400)
        if days >= 1 { return "Ends in \(days) \(days == 1 ? "day" : "days")" }
        let hours = max(1, Int((left / 3_600).rounded(.up)))
        return "Ends in \(hours) \(hours == 1 ? "hour" : "hours")"
    }

    /// "Dec 25".
    static func day(_ iso: String) -> String {
        reader.date(from: iso)?.formatted(.dateTime.month(.abbreviated).day()) ?? ""
    }

    /// "Dec 25, 3:04 PM".
    static func moment(_ iso: String) -> String {
        reader.date(from: iso)?.formatted(.dateTime.month(.abbreviated).day().hour().minute()) ?? ""
    }

    static func ago(_ iso: String, now: Date = Date()) -> String {
        guard let then = reader.date(from: iso) else { return "" }
        let past = now.timeIntervalSince(then)
        if past < 60 { return "just now" }
        if past >= 7 * 86_400 { return then.formatted(.dateTime.month(.abbreviated).day().year()) }
        let words = RelativeDateTimeFormatter()
        words.dateTimeStyle = .named
        return words.localizedString(for: then, relativeTo: now)
    }
}
