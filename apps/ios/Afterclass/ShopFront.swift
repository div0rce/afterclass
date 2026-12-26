// A shop's own front, drawn from the site's art (`ShopScene.json`, docs/SPONSORS.md §15): the food it sells, its
// color on the awning and the apron, its name on the sign, and its logo on the awning once it has given us one.
import SwiftUI
import UIKit
import WebKit

struct ShopFront: View {
    let look: Deal.Front
    let name: String

    private static let art: ShopScene = {
        guard let file = Bundle.main.url(forResource: "ShopScene", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let art = try? JSONDecoder().decode(ShopScene.self, from: data)
        else { fatalError("ShopScene.json is missing from the app") }
        return art
    }()

    var body: some View {
        let art = Self.art
        Canvas { drawing, size in
            let scale = size.width / art.width
            drawing.clip(to: Path(CGRect(origin: .zero, size: size)))
            drawing.scaleBy(x: scale, y: scale)
            for outline in art.outlines(look.kind) { paint(outline, in: drawing) }
            sign(in: drawing)
            if look.logo != nil { paint(art.patch, in: drawing) }
        }
        .overlay {
            if let logo = look.logo {
                GeometryReader { room in
                    let scale = room.size.width / art.width
                    Logo(path: logo)
                        .frame(width: art.logo[2] * scale, height: art.logo[3] * scale)
                        .position(x: (art.logo[0] + art.logo[2] / 2) * scale, y: (art.logo[1] + art.logo[3] / 2) * scale)
                }
            }
        }
        .aspectRatio(art.width / art.height, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private func color(_ name: String) -> Color { Color(hex: Paint.hex(name == "shop" ? look.color : name)) }

    private func paint(_ outline: ShopScene.Outline, in drawing: GraphicsContext) {
        var path = Path()
        func at(_ p: ShopScene.Point) -> CGPoint { CGPoint(x: p.x, y: p.y) }
        for step in outline.steps {
            switch step {
            case .move(let to): path.move(to: at(to))
            case .line(let to): path.addLine(to: at(to))
            case .curve(let a, let b, let to): path.addCurve(to: at(to), control1: at(a), control2: at(b))
            case .close: path.closeSubpath()
            }
        }
        if let fill = outline.fill {
            drawing.fill(path, with: .color(color(fill).opacity(outline.opacity)), style: FillStyle(eoFill: outline.evenOdd))
        }
        if let stroke = outline.stroke {
            let style = StrokeStyle(lineWidth: outline.width, lineCap: outline.round ? .round : .butt, lineJoin: outline.round ? .round : .miter)
            drawing.stroke(path, with: .color(color(stroke).opacity(outline.opacity)), style: style)
        }
    }

    /// The name in the middle of its board, narrower when it would run off it.
    private func sign(in drawing: GraphicsContext) {
        let lines = ShopScene.sign(name)
        for (i, line) in lines.enumerated() {
            let words = drawing.resolve(
                Text(line.uppercased()).font(.system(size: lines.count == 2 ? 24 : 38, weight: .heavy).width(.compressed)).foregroundColor(Look.ink)
            )
            let wide = words.measure(in: CGSize(width: 4000, height: 200)).width
            var here = drawing
            here.translateBy(x: 196, y: lines.count == 2 ? 20 + CGFloat(i) * 26 : 33)
            here.scaleBy(x: min(1, 288 / max(wide, 1)), y: 1)
            here.draw(words, at: .zero, anchor: .center)
        }
    }
}

/// A shop's logo: a file of ours, which may be an SVG, so WebKit draws it. No script runs and nothing else loads.
private struct Logo: UIViewRepresentable {
    let path: String

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        let view = WKWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.isUserInteractionEnabled = false
        // The server only sends paths of this shape; anything else is no logo.
        if path.range(of: #"^/sponsors/[a-z0-9][a-z0-9_-]{0,63}\.(png|jpe?g|webp|svg)$"#, options: .regularExpression) != nil {
            view.loadHTMLString(
                "<meta name=viewport content='width=device-width'><style>body{margin:0}img{width:100vw;height:100vh;object-fit:contain}</style><img src='\(path)' alt=''>",
                baseURL: URL(string: "https://\(Site.current.root)")
            )
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}
