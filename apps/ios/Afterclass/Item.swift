// Things a player wears or keeps, drawn from the same tokens as on the site (`ItemArt` in
// apps/web/src/platform/pixels.tsx): a small grid of colors, a pattern, a frame, a title or a reticle.
import SwiftUI

enum ItemArt: Decodable, Hashable {
    struct Grid: Hashable {
        let palette: [String]
        let rows: [String]
        /// How many of its cells stand in one cell of a room.
        var fine = 1
    }
    struct Frame: Hashable {
        let style: String
        let color: UInt32
        let accent: UInt32
    }

    case pixels(Grid)
    case pattern(String, [UInt32])
    case frame(Frame)
    case title(String, UInt32?)
    case reticle(String, UInt32)
    /// A kind newer than this copy of the app: an empty tile, never a crash.
    case unknown

    private enum Part: String, CodingKey { case type, palette, rows, fine, pattern, colors, style, color, accent, text }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Part.self)
        func color(_ part: Part) throws -> UInt32? { try box.decodeIfPresent(String.self, forKey: part).map(Paint.hex) }
        switch try box.decode(String.self, forKey: .type) {
        case "pixels":
            self = .pixels(Grid(palette: try box.decode([String].self, forKey: .palette), rows: try box.decode([String].self, forKey: .rows), fine: max(1, try box.decodeIfPresent(Int.self, forKey: .fine) ?? 1)))
        case "pattern":
            self = .pattern(try box.decode(String.self, forKey: .pattern), try box.decode([String].self, forKey: .colors).map(Paint.hex))
        case "frame":
            let main = try color(.color) ?? 0
            self = .frame(Frame(style: try box.decode(String.self, forKey: .style), color: main, accent: try color(.accent) ?? main))
        case "title":
            self = .title(try box.decode(String.self, forKey: .text), try color(.color))
        case "reticle":
            self = .reticle(try box.decode(String.self, forKey: .style), try color(.color) ?? 0)
        default:
            self = .unknown
        }
    }
}

/// Any item, drawn to fill its box.
struct ItemView: View {
    let art: ItemArt
    /// Fill the box and crop what runs over (a banner), instead of fitting inside it.
    var cover = false

    var body: some View {
        switch art {
        case .pixels(let grid):
            Image(uiImage: Cast.image(grid))
                .interpolation(.none)
                .resizable()
                .aspectRatio(contentMode: cover ? .fill : .fit)
                .accessibilityHidden(true)
        case .pattern(let name, let colors):
            PatternView(name: name, colors: colors)
        case .frame(let frame):
            RoundedRectangle(cornerRadius: 14)
                .fill(Look.deck2)
                .aspectRatio(1, contentMode: .fit)
                .background(FrameView(frame: frame, radius: 14))
                .padding(8)
                .accessibilityHidden(true)
        case .title(let text, let color):
            Text(text)
                .font(Look.display(17))
                .foregroundStyle(color.map { Color(hex: $0) } ?? Look.ticket)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityHidden(true)
        case .reticle(let style, let color):
            ReticleView(style: style, color: Color(hex: color))
        case .unknown:
            Color.clear
        }
    }
}

/// The line round an avatar, outside its edge.
struct FrameView: View {
    let frame: ItemArt.Frame
    let radius: CGFloat

    var body: some View {
        let color = Color(hex: frame.color)
        let accent = Color(hex: frame.accent)
        switch frame.style {
        case "double":
            ZStack { slab(accent, 6); slab(Color(hex: 0x0B0E24), 4); slab(color, 2) }
        case "dashed":
            RoundedRectangle(cornerRadius: radius + 3.5)
                .stroke(color, style: StrokeStyle(lineWidth: 3, dash: [7, 5]))
                .padding(-3.5)
        case "notched":
            ZStack { slab(accent, 0).offset(x: 6, y: 6); slab(color, 3) }
        case "glow":
            slab(color, 2).shadow(color: accent, radius: 8)
        default:
            slab(color, 3)
        }
    }

    private func slab(_ color: Color, _ out: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: radius + out).fill(color).padding(-out)
    }
}

/// A banner's pattern, tile for tile as the site's CSS paints it.
struct PatternView: View {
    let name: String
    let colors: [UInt32]

    var body: some View {
        // Colors fall back along the list, so one color is always enough.
        let a = Color(hex: colors.first ?? 0x141838)
        let b = colors.count > 1 ? Color(hex: colors[1]) : a
        let c = colors.count > 2 ? Color(hex: colors[2]) : b
        Canvas { canvas, size in
            canvas.fill(Path(CGRect(origin: .zero, size: size)), with: .color(a))
            func tiles(_ w: CGFloat, _ h: CGFloat, from: CGFloat = 0, _ draw: (CGPoint) -> Void) {
                for y in stride(from: from - (from > 0 ? h : 0), to: size.height, by: h) {
                    for x in stride(from: from - (from > 0 ? w : 0), to: size.width, by: w) { draw(CGPoint(x: x, y: y)) }
                }
            }
            func dot(_ at: CGPoint, _ side: CGFloat, _ radius: CGFloat, _ color: Color) {
                canvas.fill(Path(ellipseIn: CGRect(x: at.x + side / 2 - radius, y: at.y + side / 2 - radius, width: radius * 2, height: radius * 2)), with: .color(color))
            }
            switch name {
            case "stripes":
                let step = 28 * CGFloat(2).squareRoot()
                for x in stride(from: -size.height, to: size.width + size.height, by: step) {
                    var band = Path()
                    band.addLines([
                        CGPoint(x: x + step / 2, y: 0), CGPoint(x: x + step, y: 0),
                        CGPoint(x: x + step - size.height, y: size.height), CGPoint(x: x + step / 2 - size.height, y: size.height),
                    ])
                    band.closeSubpath()
                    canvas.fill(band, with: .color(b))
                }
            case "checker":
                tiles(28, 28) { at in
                    canvas.fill(Path(CGRect(x: at.x + 14, y: at.y, width: 14, height: 14)), with: .color(b))
                    canvas.fill(Path(CGRect(x: at.x, y: at.y + 14, width: 14, height: 14)), with: .color(b))
                }
            case "grid":
                tiles(22, 22) { at in
                    canvas.fill(Path(CGRect(x: at.x, y: at.y, width: 22, height: 2)), with: .color(b))
                    canvas.fill(Path(CGRect(x: at.x, y: at.y, width: 2, height: 22)), with: .color(b))
                }
            case "rays":
                let middle = CGPoint(x: size.width / 2, y: size.height * 1.2)
                let reach = size.width + size.height * 2
                for turn in stride(from: 0.0, to: 360.0, by: 16.0) {
                    var ray = Path()
                    ray.move(to: middle)
                    ray.addArc(center: middle, radius: reach, startAngle: .degrees(turn - 90), endAngle: .degrees(turn - 82), clockwise: false)
                    ray.closeSubpath()
                    canvas.fill(ray, with: .color(b))
                }
            case "dots":
                tiles(20, 20) { dot($0, 20, 4.1, b) }
            case "waves":
                tiles(32, 18) { at in
                    var wave = Path()
                    wave.addArc(center: CGPoint(x: at.x + 16, y: at.y + 18), radius: 11, startAngle: .degrees(180), endAngle: .degrees(360), clockwise: false)
                    canvas.stroke(wave, with: .color(b), lineWidth: 3)
                }
            case "stars":
                tiles(34, 34) { dot($0, 34, 2.4, b) }
                tiles(34, 34, from: 17) { dot($0, 34, 1.7, c) }
            default:
                break
            }
        }
        .accessibilityHidden(true)
    }
}

/// Quad's reticle on a scrap of the board, sixteen cells across.
private struct ReticleView: View {
    let style: String
    let color: Color

    var body: some View {
        Canvas { canvas, size in
            let cell = min(size.width, size.height) / 16
            canvas.translateBy(x: (size.width - cell * 16) / 2, y: (size.height - cell * 16) / 2)
            canvas.scaleBy(x: cell, y: cell)
            for y in [1, 6, 11] {
                for x in [1, 6, 11] {
                    let middle = x == 6 && y == 6
                    canvas.fill(Path(CGRect(x: x, y: y, width: 4, height: 4)), with: .color(middle ? Look.paper : Look.line))
                }
            }
            var line = Path()
            switch style {
            case "square":
                line.addRect(CGRect(x: 4.6, y: 4.6, width: 6.8, height: 6.8))
            case "corners":
                line.addLines([CGPoint(x: 4.6, y: 7), CGPoint(x: 4.6, y: 4.6), CGPoint(x: 7, y: 4.6)])
                line.addLines([CGPoint(x: 9, y: 4.6), CGPoint(x: 11.4, y: 4.6), CGPoint(x: 11.4, y: 7)])
                line.addLines([CGPoint(x: 11.4, y: 9), CGPoint(x: 11.4, y: 11.4), CGPoint(x: 9, y: 11.4)])
                line.addLines([CGPoint(x: 7, y: 11.4), CGPoint(x: 4.6, y: 11.4), CGPoint(x: 4.6, y: 9)])
            case "cross":
                line.addLines([CGPoint(x: 8, y: 2.5), CGPoint(x: 8, y: 5.5)])
                line.addLines([CGPoint(x: 8, y: 10.5), CGPoint(x: 8, y: 13.5)])
                line.addLines([CGPoint(x: 2.5, y: 8), CGPoint(x: 5.5, y: 8)])
                line.addLines([CGPoint(x: 10.5, y: 8), CGPoint(x: 13.5, y: 8)])
            case "ring":
                line.addEllipse(in: CGRect(x: 3.6, y: 3.6, width: 8.8, height: 8.8))
            default:
                break
            }
            canvas.stroke(line, with: .color(color), lineWidth: 1.4)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// How the server describes a player wherever one is mentioned (`PlayerCard` in @quad/core).
struct Card: Decodable, Hashable {
    let handle: String
    var displayName: String?
    var look: String?
    var frame: ItemArt?
    var title: String?
    var guildTag: String?

    var name: String { displayName ?? "@\(handle)" }
}

/// A player's face on its tile, in the frame they wear.
struct Avatar: View {
    let card: Card
    var size: CGFloat = 40

    var body: some View {
        Face(look: card.look, size: size)
            .background {
                if case .frame(let frame)? = card.frame { FrameView(frame: frame, radius: size * Face.round) }
            }
    }
}

/// A player's card at full size: banner, face in its frame, name, title and crew tag.
struct BigCard: View {
    let card: Card
    var banner: ItemArt?
    var caption: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.clear.overlay {
                if let banner { ItemView(art: banner, cover: true) } else { LinearGradient(colors: [Look.deck2, Look.line], startPoint: .topLeading, endPoint: .bottomTrailing) }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 76)
            .clipped()
            HStack(alignment: .top, spacing: 16) {
                Avatar(card: card, size: 84).padding(.top, -30)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 8) {
                        Text(card.name).font(Look.text(.title3, .heavy)).foregroundStyle(Look.paper)
                        if let tag = card.guildTag {
                            Text(tag).font(Look.text(.caption2, .heavy)).foregroundStyle(Look.paper)
                                .padding(.horizontal, 6).padding(.vertical, 2)
                                .background(Look.deck2, in: RoundedRectangle(cornerRadius: 6))
                                .accessibilityLabel("Crew tag: \(tag)")
                        }
                    }
                    if card.displayName != nil { Text("@\(card.handle)").font(Look.text(.subheadline, .semibold)).foregroundStyle(Look.dim) }
                    if let title = card.title { Text(title).font(Look.display(15)).foregroundStyle(Look.ticket) }
                }
                .padding(.top, 8)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 16)
            if let caption {
                Look.line.frame(height: 2)
                Text(caption).font(Look.text(.footnote)).foregroundStyle(Look.dim).padding(.horizontal, 16).padding(.vertical, 9)
            }
        }
        .background(Look.night)
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(Look.line, lineWidth: 2))
        .accessibilityElement(children: .combine)
    }
}

/// Something on a shelf: in the shop, or in a locker.
protocol Ware: Identifiable, Hashable {
    var kind: String { get }
    var name: String { get }
    var rarity: String { get }
    var art: ItemArt { get }
}

extension Ware {
    var tint: Color { Color(hex: Art.rarity(rarity).color) }
    /// "Rare frame".
    var says: String { "\(Art.rarity(rarity).label) \((Art.kinds[kind] ?? "").lowercased())" }
}

/// The item's art, lit from behind in its rarity's color.
struct Stage<Item: Ware>: View {
    let item: Item

    var body: some View {
        // An overlay, so art that fills its box is cut to it and never widens it.
        Color.clear
            .overlay { ItemView(art: item.art, cover: item.kind == "banner") }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: item.kind == "banner" ? 8 : 0))
            .background {
                GeometryReader { room in
                    RadialGradient(colors: [item.tint.opacity(0.28), .clear], center: .center, startRadius: 0, endRadius: max(room.size.width, room.size.height) * 0.75)
                        .padding(-40)
                }
            }
    }
}

/// An item on a tile; `line` is what stands under its name.
struct Tile<Item: Ware, Line: View>: View {
    let item: Item
    @ViewBuilder let line: Line

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.clear
                .aspectRatio(1, contentMode: .fit)
                .overlay {
                    GeometryReader { room in
                        let side = room.size.width
                        Stage(item: item)
                            .padding(.horizontal, side * (item.kind == "banner" ? 0.1 : item.kind == "title" ? 0.08 : 0.2))
                            .padding(.vertical, side * (item.kind == "banner" ? 0.27 : item.kind == "title" ? 0.08 : 0.2))
                    }
                }
                .clipped()
            VStack(alignment: .leading, spacing: 3) {
                Text(Art.rarity(item.rarity).label.uppercased()).font(Look.text(.caption2, .heavy)).foregroundStyle(item.tint)
                Text(item.name).font(Look.text(.body, .heavy)).foregroundStyle(Look.paper).multilineTextAlignment(.leading)
                HStack(spacing: 10) { line }.font(Look.text(.subheadline)).frame(minHeight: 24)
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)
            .padding(.bottom, 16)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Look.deck)
        .overlay(alignment: .bottom) { item.tint.frame(height: 5) }
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
