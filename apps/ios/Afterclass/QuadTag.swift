// The tag of a picked pixel: what color it is, which one it is, and everyone who painted it, newest first. It
// stands on the board beside its pixel, and nothing in it waits for another press (the site's pixel-tag.tsx).
import SwiftUI

struct QuadTag: View {
    @ObservedObject var sight: QuadSight
    let cell: Quad.Cell
    /// The pixel, or the block a power-up in hand would cover.
    let around: Quad.Block
    let board: Quad.Ledger
    let palette: String
    let pads: Quad.Pads
    let me: String?
    let story: (Quad.Cell) async -> [Quad.Story.Entry]?
    let report: () -> Void
    let close: () -> Void

    private enum Told {
        case waiting
        case lost
        case entries([Quad.Story.Entry])
    }

    @State private var told = Told.waiting

    private struct Ask: Hashable {
        let cell: Quad.Cell
        let color: Int?
    }

    var body: some View {
        let color = board.color(at: cell)
        if let spot = spot {
            VStack(alignment: .leading, spacing: 0) {
                head(color)
                if !spot.brief { tale(spot.tallest - 44) }
            }
            .frame(width: spot.width)
            .background(Look.deck, in: RoundedRectangle(cornerRadius: 12))
            .background(RoundedRectangle(cornerRadius: 14).fill(Look.ink).padding(-2))
            .background(RoundedRectangle(cornerRadius: 14).fill(Look.pit).padding(-2).offset(x: 4, y: 4))
            .overlay(alignment: spot.above ? .bottomLeading : .topLeading) {
                Stair().fill(Look.deck)
                    .frame(width: 20, height: 10)
                    .scaleEffect(y: spot.above ? 1 : -1)
                    .offset(x: spot.tail - 10, y: spot.above ? 10 : -10)
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Pixel \(cell.x), \(cell.y)")
            .frame(height: spot.above ? spot.edge : nil, alignment: .bottom)
            .offset(x: spot.left, y: spot.above ? 0 : spot.edge)
            // Asked again when the pixel changes color under the tag: somebody else just painted it.
            .task(id: Ask(cell: cell, color: color)) {
                let entries = await story(cell)
                if !Task.isCancelled { told = entries.map(Told.entries) ?? .lost }
            }
        }
    }

    private var spot: Quad.Spot? {
        let size = sight.board.width / CGFloat(max(1, board.width))
        guard size > 0 else { return nil }
        return Quad.spot(
            middle: sight.board.minX + (CGFloat(cell.x) + 0.5) * size, top: sight.board.minY + CGFloat(around.y) * size, height: CGFloat(around.h) * size,
            stageWidth: sight.stage.width, stageHeight: sight.stage.height, pads: pads
        )
    }

    private func head(_ color: Int?) -> some View {
        HStack(spacing: 8) {
            if let color { Dab(rgb: Quad.rgb(color, palette: palette), size: 20) }
            Text(color.map { Quad.name($0, palette: palette) } ?? "Empty")
                .font(.system(size: 16, weight: .heavy, design: .rounded))
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text("\(cell.x), \(cell.y)")
                .font(Look.pixel(10))
                .foregroundStyle(Color(hex: 0xD9DBEA))
                .fixedSize()
            Button(action: close) {
                Pixels("cross", size: 14)
                    .foregroundStyle(Look.dim)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Let go of this pixel")
        }
        .foregroundStyle(Look.paper)
        .padding(.leading, 12)
        .frame(height: 44)
    }

    @ViewBuilder
    private func tale(_ room: CGFloat) -> some View {
        switch told {
        case .waiting: EmptyView()
        case .lost:
            Text("Could not load who painted it.")
                .font(.system(size: 14, design: .rounded))
                .foregroundStyle(Color(hex: 0xD9DBEA))
                .padding([.horizontal, .bottom], 12)
        case .entries(let entries) where entries.isEmpty: EmptyView()
        case .entries(let entries):
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(entries) { entry in
                        HStack(spacing: 12) {
                            Dab(rgb: Quad.rgb(entry.color, palette: palette), size: 16)
                            Text(Quad.painter(entry.owner?.handle, me: me)).lineLimit(1)
                            Spacer(minLength: 0)
                            Text(When.ago(entry.placedAt)).font(.system(size: 12, design: .rounded)).foregroundStyle(Look.dim).fixedSize()
                        }
                        .font(.system(size: 14, design: .rounded))
                        .foregroundStyle(Color(hex: 0xD9DBEA))
                        .frame(height: 28)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("\(Quad.painter(entry.owner?.handle, me: me)), \(Quad.name(entry.color, palette: palette)), \(When.ago(entry.placedAt))")
                    }
                    Button("Report", action: report)
                        .font(.system(size: 12, design: .rounded))
                        .foregroundStyle(Look.dim)
                        .frame(minHeight: 44)
                        .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
            }
            // As tall as what is in it. A longer story stops half-way through a row, so it reads as one that scrolls.
            .frame(height: min(room, CGFloat(entries.count) * 28 + 44))
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    private struct Dab: View {
        let rgb: UInt32
        let size: CGFloat

        var body: some View {
            Color(hex: rgb).frame(width: size, height: size).background(Look.pit.padding(-2)).accessibilityHidden(true)
        }
    }

    /// The pointer: a stair of pixels down to the one it names.
    private struct Stair: Shape {
        func path(in rect: CGRect) -> Path {
            var path = Path()
            for (i, wide) in [20.0, 12, 4].enumerated() {
                path.addRect(CGRect(x: rect.midX - wide / 2, y: rect.minY + CGFloat(i) * rect.height / 3, width: wide, height: rect.height / 3))
            }
            return path
        }
    }
}
