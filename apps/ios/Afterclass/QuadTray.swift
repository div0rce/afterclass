// What lies under the thumb on Quad's screen: the paint box, the mixer that takes its place, the one key with the
// battery on it, and the power-ups in hand. The site's are in apps/web/src/canvas (color-mixer.tsx, game-hud.tsx).
import SwiftUI

extension Look {
    static let pit = Color(hex: 0x05071A)

    /// The game's own words and numbers, in its own face. A fixed size: they stand on keys that have one.
    static func pixel(_ size: CGFloat) -> Font { .custom("PressStart2P-Regular", fixedSize: size) }
}

/// The given colors, laid edge to edge like the board's own cells, and the key to any other.
struct QuadPaints: View {
    static let tall: CGFloat = 44

    let palette: String
    let width: CGFloat
    let color: Int?
    /// One is enough to practise with, and has no key to the mixer.
    var rows = 2
    let pick: (Int) -> Void
    let mix: () -> Void

    var body: some View {
        let given = Array(Quad.shades(palette).prefix(rows * 8 - (rows > 1 ? 1 : 0)))
        // Any color that isn't in the box: the mixer's key wears it.
        let mixed = color.flatMap { value in given.contains { $0.index == value } ? nil : value }
        VStack(spacing: 0) {
            ForEach(0 ..< rows, id: \.self) { row in
                HStack(spacing: 0) {
                    ForEach(row * 8 ..< row * 8 + 8, id: \.self) { i in
                        if i < given.count {
                            let on = given[i].index == color
                            Button { pick(given[i].index) } label: { Swatch(place: i, last: rows * 8 - 1, face: Color(hex: given[i].rgb), on: on) }
                                .accessibilityLabel(given[i].name)
                                .accessibilityAddTraits(on ? .isSelected : [])
                                .zIndex(on ? 1 : 0)
                        } else if i == 15 {
                            Button(action: mix) {
                                Swatch(place: i, last: 15, face: mixed.map { Color(hex: Quad.rgb($0, palette: palette)) } ?? Look.deck2, on: mixed != nil)
                                    .overlay {
                                        Pixels("plus", size: 18)
                                            .foregroundStyle(Look.paper)
                                            .padding(4)
                                            .background(mixed == nil ? .clear : Look.ink, in: RoundedRectangle(cornerRadius: 6))
                                    }
                            }
                            .accessibilityLabel("Mix a color")
                            .accessibilityValue(mixed.map { Quad.name($0, palette: palette) } ?? "")
                            .zIndex(mixed == nil ? 0 : 1)
                        } else {
                            Color.clear
                        }
                    }
                    .frame(width: width / 8, height: Self.tall)
                }
                // The one in hand stands proud of the row under it too.
                .zIndex(given.firstIndex { $0.index == color }.map { $0 / 8 == row } ?? (mixed != nil && row == 1) ? 1 : 0)
            }
        }
        .buttonStyle(Pressed())
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Choose a color")
    }

    private struct Swatch: View {
        let place: Int
        let last: Int
        let face: Color
        let on: Bool

        var body: some View {
            if on {
                RoundedRectangle(cornerRadius: 8).fill(face)
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(.black.opacity(0.24), lineWidth: 2))
                    .background(RoundedRectangle(cornerRadius: 11).fill(Look.paper).padding(-3))
                    .background(RoundedRectangle(cornerRadius: 14).fill(Look.ink).padding(-6))
            } else {
                UnevenRoundedRectangle(topLeadingRadius: place == 0 ? 12 : 0, bottomLeadingRadius: place == last - 7 ? 12 : 0, bottomTrailingRadius: place == last ? 12 : 0, topTrailingRadius: place == 7 ? 12 : 0)
                    .fill(face)
            }
        }
    }
}

/// Goes a shade darker under the finger, and stays where it is.
private struct Pressed: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .overlay(.black.opacity(configuration.isPressed ? 0.2 : 0))
    }
}

/// The field of shades and the strip of hues, exactly where the paint box stood: "+" becomes the way back under the
/// same thumb.
struct QuadMixer: View {
    /// How much more room it takes than the paint box.
    static let more: CGFloat = 36

    let mix: Quad.Mix
    /// The eyedropper is out: the next painted pixel pressed on the board gives its color.
    let dropping: Bool
    let turn: (Quad.Mix) -> Void
    let drop: () -> Void
    let close: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                field
                VStack(spacing: 0) {
                    Button(action: drop) { dropper }
                        .accessibilityLabel("Eyedropper: take a color from the board")
                        .accessibilityAddTraits(dropping ? .isSelected : [])
                    Look.deck.frame(height: 2)
                    Button(action: close) {
                        Pixels("cross", size: 18)
                            .foregroundStyle(Look.paper)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .background(Look.deck2)
                    }
                    .accessibilityLabel("Back to the given colors")
                }
                .buttonStyle(Pressed())
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .frame(width: 48)
            }
            .frame(height: 2 * QuadPaints.tall)
            strip.frame(height: 28)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Mix a color")
    }

    private var field: some View {
        GeometryReader { room in
            let (w, h) = (room.size.width, room.size.height)
            let inset = Quad.Mix.inset
            let (across, down) = (inset / max(1, w), inset / max(1, h))
            ZStack {
                Color(hex: Quad.Mix(h: mix.h, s: 100, v: 100).rgb)
                LinearGradient(stops: [.init(color: .white, location: across), .init(color: .white.opacity(0), location: 1 - across)], startPoint: .leading, endPoint: .trailing)
                LinearGradient(stops: [.init(color: .black, location: down), .init(color: .black.opacity(0), location: 1 - down)], startPoint: .bottom, endPoint: .top)
            }
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay {
                Thumb(face: Color(hex: mix.rgb)).position(x: inset + (w - 2 * inset) * mix.s / 100, y: inset + (h - 2 * inset) * (1 - mix.v / 100))
            }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { finger in
                turn(mix.shaded(x: Quad.Mix.along(finger.location.x, w), y: Quad.Mix.along(finger.location.y, h)))
            })
        }
        .accessibilityElement()
        .accessibilityLabel("Shade")
        .accessibilityValue("\(Int(mix.s.rounded()))% color, \(Int(mix.v.rounded()))% light")
        .accessibilityAdjustableAction { way in
            turn(mix.shaded(x: mix.s / 100, y: 1 - (mix.v + (way == .increment ? 5 : -5)) / 100))
        }
        .accessibilityAction(named: "More color") { turn(mix.shaded(x: (mix.s + 5) / 100, y: 1 - mix.v / 100)) }
        .accessibilityAction(named: "Less color") { turn(mix.shaded(x: (mix.s - 5) / 100, y: 1 - mix.v / 100)) }
    }

    /// Every hue, from the same arithmetic that reads it, so the color under the thumb is the color you get.
    private static let hues: [Gradient.Stop] = [0, 60, 120, 180, 240, 300, Quad.Mix.lastHue].map { hue in
        .init(color: Color(hex: Quad.Mix(h: hue, s: 100, v: 100).rgb), location: hue / Quad.Mix.lastHue)
    }

    private var strip: some View {
        GeometryReader { room in
            let (end, w) = (14.0, room.size.width)
            ZStack {
                HStack(spacing: 0) {
                    Color(hex: 0xFF0000).frame(width: end)
                    LinearGradient(stops: Self.hues, startPoint: .leading, endPoint: .trailing)
                    Color(hex: 0xFF0004).frame(width: end)
                }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .padding(.vertical, 6)
                Thumb(face: Color(hex: Quad.Mix(h: mix.h, s: 100, v: 100).rgb))
                    .position(x: end + (w - 2 * end) * min(1, mix.h / Quad.Mix.lastHue), y: room.size.height / 2)
            }
            .background(Look.night, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { finger in
                turn(mix.turned(to: max(0, min(1, (finger.location.x - end) / max(1, w - 2 * end))) * Quad.Mix.lastHue))
            })
        }
        .accessibilityElement()
        .accessibilityLabel("Hue")
        .accessibilityValue("\(Int(mix.h.rounded()))")
        .accessibilityAdjustableAction { way in turn(mix.turned(to: mix.h + (way == .increment ? 10 : -10))) }
    }

    private var dropper: some View {
        let rows = { (mark: Character) in QuadArt.dropper.map { row in String(row.map { $0 == mark ? "#" : "." }) } }
        return ZStack {
            PixelShape(rows: rows("c")).fill(Color(hex: mix.rgb))
            PixelShape(rows: rows("#")).fill(dropping ? Look.ink : Look.paper)
        }
        .frame(width: 30, height: 30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(dropping ? Look.paper : Look.deck2)
    }

    private struct Thumb: View {
        let face: Color

        var body: some View {
            RoundedRectangle(cornerRadius: 8).fill(face)
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(.white, lineWidth: 4))
                .background(RoundedRectangle(cornerRadius: 11).fill(Look.ink).padding(-3))
                .frame(width: 28, height: 28)
        }
    }
}

/// A key as tall as a thumb, on the hard shadow it goes down to.
private struct Chunk: ButtonStyle {
    let face: AnyShapeStyle
    let shade: Color
    /// Held down for as long as it is armed.
    var down = false

    func makeBody(configuration: Configuration) -> some View {
        let low = down || configuration.isPressed
        configuration.label
            .frame(height: 56)
            .background(face, in: RoundedRectangle(cornerRadius: 12))
            .offset(y: low ? 4 : 0)
            .background(RoundedRectangle(cornerRadius: 12).fill(low ? .clear : shade).offset(y: 4))
            .padding(.bottom, 4)
            .contentShape(Rectangle())
            .animation(.easeOut(duration: 0.08), value: low)
    }
}

/// The one key. Its words are the state of play, and the battery rides on it: what it has is what it spends.
struct QuadKey: View {
    let step: Quad.Step
    let words: String
    /// How far along the next charge is, while the key waits for it.
    let charge: Double
    let me: Quad.Me?
    let now: Quad.Instant
    let accent: UInt32
    /// Little room, beside a full hand: smaller words, smaller charges.
    let narrow: Bool
    let press: () -> Void

    var body: some View {
        let lit = step == .ready || step == .signin
        // An empty battery is the key itself, filling.
        let held = step == .cooldown || now == 0 ? nil : me
        Button(action: press) {
            HStack(spacing: 8) {
                Text(words.uppercased())
                    .font(Look.pixel(narrow && held != nil ? 10 : 12))
                    .lineSpacing(3)
                    .lineLimit(3)
                    .minimumScaleFactor(0.7)
                    .multilineTextAlignment(held == nil ? .center : .leading)
                    .frame(maxWidth: .infinity, alignment: held == nil ? .center : .leading)
                if let held { QuadBattery(me: held, now: now, narrow: narrow) }
            }
            .foregroundStyle(lit ? .white : step == .cooldown ? Look.paper : Look.dim)
            .padding(.horizontal, 12)
        }
        .buttonStyle(Chunk(face: lit ? AnyShapeStyle(Color(hex: accent)) : step == .cooldown ? AnyShapeStyle(filling) : AnyShapeStyle(Look.deck2), shade: lit ? Color(hex: Quad.blend(accent, 0.55, over: 0x000000)) : Look.pit))
        .disabled(!lit)
        .accessibilityLabel(words)
        .accessibilityValue(me.map { now == 0 ? "" : Quad.battery($0, now: now) } ?? "")
        .accessibilityShowsLargeContentViewer { Text(words) }
    }

    private var filling: LinearGradient {
        let at = max(0, min(1, charge))
        return LinearGradient(stops: [.init(color: Color(hex: Quad.blend(accent, 0.34, over: 0x141838)), location: at), .init(color: Look.deck2, location: at)], startPoint: .leading, endPoint: .trailing)
    }
}

/// The charges you hold, each one on its way back filling on its own timer, and the clock on the next.
struct QuadBattery: View {
    let me: Quad.Me
    let now: Quad.Instant
    var narrow = false

    var body: some View {
        let clock = [me.rally ? "Rally" : "", Quad.wait(me, now: now)].filter { !$0.isEmpty }.joined(separator: " ")
        VStack(alignment: .trailing, spacing: 4) {
            HStack(spacing: narrow ? 2 : 4) {
                ForEach(Array(Quad.pips(me, now: now).enumerated()), id: \.offset) { _, fill in
                    ZStack(alignment: .leading) {
                        Color.black.opacity(0.35)
                        Color.white.opacity(fill >= 1 ? 0 : 0.55).frame(width: (narrow ? 8 : 12) * fill)
                        if fill >= 1 { Look.paper }
                    }
                    .frame(width: narrow ? 8 : 12, height: 16)
                    .clipShape(RoundedRectangle(cornerRadius: 2))
                }
            }
            if !narrow, !clock.isEmpty { Text(clock).font(Look.pixel(10)).fixedSize() }
        }
        .foregroundStyle(Look.paper)
        .accessibilityElement()
        .accessibilityLabel(Quad.battery(me, now: now))
    }
}

/// The power-ups in hand. Pressing one arms it; the key then does it, and says its name.
struct QuadSlots: View {
    let held: [Quad.Power]
    let armed: Int?
    let locked: Bool
    let width: CGFloat
    let arm: (Int?) -> Void

    var body: some View {
        HStack(spacing: 8) {
            ForEach(Array(held.enumerated()), id: \.offset) { slot, power in
                let on = armed == slot
                Button { arm(on ? nil : slot) } label: {
                    PixelShape(rows: QuadArt.slots[power.rawValue] ?? [])
                        .fill(locked ? Color(hex: 0x6F76A3) : on ? Look.ink : Look.ticket)
                        .frame(width: 33, height: 33)
                        .frame(width: width)
                }
                .buttonStyle(Chunk(face: AnyShapeStyle(on ? Look.paper : Look.deck2), shade: Look.pit, down: on))
                .disabled(locked)
                .accessibilityLabel(QuadArt.powers[power.rawValue] ?? "")
                .accessibilityHint(hint(power))
                .accessibilityAddTraits(on ? .isSelected : [])
                .transition(.offset(y: -12).combined(with: .opacity))
            }
        }
        .animation(.bouncy(duration: 0.4), value: held)
    }

    private func hint(_ power: Quad.Power) -> String {
        switch power {
        case .secondWind: "One charge back now"
        case .burst: "Paints a block in one go"
        case .shield: "Closes a block to everyone for a while"
        }
    }
}
