// The pieces every Swift screen is built from, in the site's look (apps/web/src/platform/ui.tsx): a room's
// marquee, its keys, a price, a line that says what happened.
import SwiftUI

extension Look {
    static let ticket = Color(hex: 0xFFD635)
    static let good = Color(hex: 0x3DDC84)
    static let bad = Color(hex: 0xFF6B6B)

    /// Words. Grows with the player's own text size.
    static func text(_ style: Font.TextStyle = .body, _ weight: Font.Weight = .bold) -> Font {
        .system(style, design: .rounded).weight(weight)
    }
}

extension Art {
    static func room(_ key: String) -> Room { rooms[key] ?? rooms["feed"]! }
}

/// The room's name on its own color, with the icon poster-sized and half sunk into it. The color runs on
/// up behind the clock, and stays there when the page is pulled down.
struct Marquee<Aside: View>: View {
    let room: Art.Room
    @ViewBuilder let aside: Aside

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(room.label.uppercased())
                .font(Look.display(40))
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityLabel(room.label)
                .accessibilityAddTraits(.isHeader)
            aside
        }
        .foregroundStyle(Color(hex: room.ink))
        .frame(maxWidth: .infinity, minHeight: 116, alignment: .bottomLeading)
        .padding(.horizontal, 16)
        .padding(.bottom, 20)
        .background(alignment: .trailing) {
            Pixels(room.icon, size: 170)
                .foregroundStyle(Color(hex: room.ink).opacity(0.14))
                .rotationEffect(.degrees(9))
                .offset(x: 12)
        }
        .background(alignment: .bottom) { Color(hex: room.color).frame(height: 1200) }
        .clipShape(Tall())
    }

    /// Cut at the sides and the foot, open at the top.
    private struct Tall: Shape {
        func path(in rect: CGRect) -> Path {
            Path(CGRect(x: rect.minX, y: rect.minY - 1200, width: rect.width, height: rect.height + 1200))
        }
    }
}

/// A key: a pill with a hard shadow that goes down when pressed.
struct Pill: ButtonStyle {
    var face = Look.ticket
    var ink = Look.ink
    var wide = false
    var small = false
    @Environment(\.isEnabled) private var enabled

    static func quiet(wide: Bool = false, small: Bool = false) -> Pill { Pill(face: Look.deck2, ink: Look.paper, wide: wide, small: small) }

    func makeBody(configuration: Configuration) -> some View {
        let down = configuration.isPressed
        let depth: CGFloat = small ? 3 : 5
        configuration.label
            .font(Look.text(small ? .subheadline : .body, .heavy))
            .foregroundStyle(ink)
            .padding(.horizontal, small ? 14 : 20)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: small ? 40 : 48)
            .background(face, in: Capsule())
            .offset(y: down ? depth : 0)
            .background {
                Capsule().fill(face)
                    .overlay(Capsule().fill(.black.opacity(0.45)))
                    .offset(y: depth)
            }
            .padding(.bottom, depth)
            .opacity(enabled ? 1 : 0.5)
            .contentShape(Rectangle())
    }
}

/// An amount of tickets.
struct Tickets: View {
    let amount: Int
    var sign = false
    var icon = Look.ticket

    var body: some View {
        HStack(spacing: 6) {
            Pixels("ticket", size: 16).foregroundStyle(icon)
            Text((sign && amount > 0 ? "+" : "") + amount.said).monospacedDigit()
        }
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(amount.said) tickets")
    }
}

extension Int {
    /// "1,250", as the site writes it.
    var said: String { formatted(.number.locale(Locale(identifier: "en_US"))) }
}

/// A line that reports what just happened, read out by VoiceOver.
struct Notice: View {
    enum Tone { case info, good, bad }
    let text: String
    var tone: Tone = .info

    var body: some View {
        Text(text)
            .font(Look.text())
            .foregroundStyle(Look.paper)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Look.deck2)
            .overlay(alignment: .leading) { edge.frame(width: 4) }
            .clipShape(UnevenRoundedRectangle(bottomTrailingRadius: 10, topTrailingRadius: 10))
            .onAppear { AccessibilityNotification.Announcement(text).post() }
    }

    private var edge: Color {
        switch tone {
        case .info: Look.dim
        case .good: Look.good
        case .bad: Look.bad
        }
    }
}

/// A heading over a part of a screen, with an optional key at its end.
struct Part<Action: View, Content: View>: View {
    let title: String
    @ViewBuilder let action: Action
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(title).font(Look.display(22)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 12)
                action
            }
            content
        }
    }
}

extension Part where Action == EmptyView {
    init(title: String, @ViewBuilder content: () -> Content) {
        self.init(title: title, action: { EmptyView() }, content: content)
    }
}

/// One choice out of a few, in a strip that slides.
struct Choices: View {
    let options: [Art.Named]
    let room: Art.Room
    @Binding var value: String

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(options) { option in
                    let on = option.key == value
                    Button { value = option.key } label: {
                        Text(option.label)
                            .font(Look.text(.subheadline, .heavy))
                            .foregroundStyle(on ? Color(hex: room.ink) : Look.dim)
                            .padding(.horizontal, 16)
                            .frame(minHeight: 44)
                            .background(on ? Color(hex: room.color) : .clear, in: Capsule())
                            .overlay(Capsule().strokeBorder(on ? Color(hex: room.color) : Look.line, lineWidth: 2))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .padding(.horizontal, 16)
        }
        .padding(.horizontal, -16)
        .sensoryFeedback(.selection, trigger: value)
    }
}

extension String {
    /// Safe as one step of an address.
    var escaped: String {
        addingPercentEncoding(withAllowedCharacters: CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? self
    }
}
