// The cover of Rock Paper Scissors, the same one the arcade shelf and the link card carry
// (`rpsCard` in apps/web/src/og/cards.tsx): three bands, a letter and a hand to each.
import SwiftUI
import UIKit

enum Ink {
    static let night = Color(red: 0.043, green: 0.055, blue: 0.141)
    static let ink = Color(red: 0.043, green: 0.051, blue: 0.110)
    static let paper = Color(red: 0.969, green: 0.957, blue: 0.918)
    static let ticket = Color(red: 1.0, green: 0.839, blue: 0.208)
    static let blue = Color(red: 0.153, green: 0.263, blue: 1.0)
    static let deep = Color(red: 0.039, green: 0.071, blue: 0.278)
}

extension Font {
    static func display(_ size: CGFloat) -> Font { .custom("DelaGothicOne-Regular", fixedSize: size) }
}

extension Throw {
    var name: String { ["Rock", "Paper", "Scissors"][rawValue] }
    var field: Color { [Ink.blue, Ink.paper, Ink.deep][rawValue] }
    var letterInk: Color { [Ink.paper, Ink.blue, Ink.ticket][rawValue] }
    /// A hand reads on its own field: yellow on the paper band, paper on the other two.
    var skin: Color { self == .paper ? Ink.ticket : Ink.paper }
    var tilt: Double { [-8, 4, -4][rawValue] }
}

/// A hand, drawn in a 200 by 250 box and scaled to whatever it is given.
struct Hand: View {
    let hand: Throw
    var skin: Color?

    var body: some View {
        Canvas { context, size in
            let scale = min(size.width / 200, size.height / 250)
            context.translateBy(x: (size.width - 200 * scale) / 2, y: (size.height - 250 * scale) / 2)
            context.scaleBy(x: scale, y: scale)
            let fill = skin ?? hand.skin

            func slab(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ radius: CGFloat, turn: Double = 0) {
                var layer = context
                layer.translateBy(x: x + w / 2, y: y + h / 2)
                layer.rotate(by: .degrees(turn))
                let shape = Path(roundedRect: CGRect(x: -w / 2 + 3.5, y: -h / 2 + 3.5, width: w - 7, height: h - 7), cornerRadius: radius - 3.5)
                layer.fill(shape, with: .color(fill))
                layer.stroke(shape, with: .color(Ink.ink), lineWidth: 7)
            }

            switch hand {
            case .rock:
                for finger in 0 ..< 4 { slab(22 + CGFloat(finger) * 36, 78, 38, 70, 19) }
            case .paper:
                for (finger, top) in [34, 12, 20, 44].enumerated() { slab(22 + CGFloat(finger) * 36, CGFloat(top), 38, 130, 19) }
            case .scissors:
                slab(40, 4, 38, 150, 19, turn: -12)
                slab(96, 4, 38, 150, 19, turn: 12)
            }
            slab(14, 118, 168, 124, 36)
            if hand != .paper { slab(4, 150, 118, 46, 23, turn: -8) }
        }
        .aspectRatio(200 / 250, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// One band of the cover. It fits its letter and its hand to the room it has: one above the other in
/// a tall band, side by side in a wide one.
struct Band: View {
    let hand: Throw

    var body: some View {
        GeometryReader { room in
            let (w, h) = (room.size.width, room.size.height)
            let wide = w > h
            let letter = wide ? min(h * 0.8, w * 0.42) : min(w * 0.62, h * 0.34)
            let tall = wide ? h * 0.86 : min(w * 0.98, h * 0.56)
            ZStack {
                hand.field
                Text(String(hand.name.prefix(1)))
                    .font(.display(letter))
                    .foregroundStyle(hand.letterInk)
                    .fixedSize()
                    .position(x: wide ? w * 0.27 : w * 0.36, y: wide ? h * 0.5 : letter * 0.72)
                Hand(hand: hand)
                    .frame(height: tall)
                    .rotationEffect(.degrees(hand.tilt))
                    .position(x: wide ? w * 0.72 : w * 0.56, y: wide ? h * 0.52 : h - tall * 0.5 - h * 0.03)
            }
            .clipped()
        }
        .accessibilityHidden(true)
    }
}

/// The picture on a card in the chat. Mid-game it is the cover, and never says what was thrown.
/// A finished game shows its last two hands, the winner's on yellow.
struct CardArt: View {
    static let size = CGSize(width: 300, height: 210)
    let duel: Duel

    var body: some View {
        Group {
            if let winner = duel.winner,
               let won = duel.hand(of: winner, inRound: duel.round),
               let lost = duel.hand(of: winner.other, inRound: duel.round) {
                ZStack {
                    Ink.deep
                    HStack(spacing: 0) {
                        Color.clear.frame(width: 178)
                        Hand(hand: lost, skin: Ink.paper)
                            .frame(height: 104)
                            .rotationEffect(.degrees(14))
                            .offset(y: 30)
                            .opacity(0.55)
                            .frame(maxWidth: .infinity)
                    }
                    Slant().fill(Ink.ticket)
                    Hand(hand: won, skin: Ink.paper)
                        .frame(height: 176)
                        .rotationEffect(.degrees(-6))
                        .position(x: 88, y: 106)
                }
            } else {
                HStack(spacing: 0) { ForEach(Throw.allCases, id: \.self) { Band(hand: $0) } }
            }
        }
        .frame(width: CardArt.size.width, height: CardArt.size.height)
        .clipped()
    }

    @MainActor
    func picture(scale: CGFloat = 3) -> UIImage? {
        let renderer = ImageRenderer(content: self)
        renderer.scale = scale
        renderer.isOpaque = true
        return renderer.uiImage
    }
}

/// The left field of a finished card, cut on a slant.
struct Slant: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.addLines([rect.origin, CGPoint(x: rect.width * 0.66, y: 0), CGPoint(x: rect.width * 0.54, y: rect.maxY), CGPoint(x: 0, y: rect.maxY)])
            path.closeSubpath()
        }
    }
}
