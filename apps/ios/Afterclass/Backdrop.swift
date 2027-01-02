// What stands behind a room (docs/IOS.md §1f): the hall the player lives in, the block it is on and the sky
// over the campus as it is now; and what the weather sends down in front of it all. `World.swift` works the
// drawing out and `Sky.swift` where things hang. This keeps the squares and puts them on the glass, in
// layers, so a drag or a pinch only moves what is already there. Nothing here decides anything, and nothing
// here can be tapped.
import SwiftUI
import UIKit

/// Everything behind and under the room, edge to edge, for a SwiftUI screen.
struct Backdrop: UIViewRepresentable {
    /// The hall, or nil for the made-up building.
    let look: HallLook?
    /// How deep the room is, in cells.
    let depth: Int
    /// Storeys of the building under the room.
    let under: Int
    /// Storeys down from the room that friends live on: the room draws their windows.
    var homes: Set<Int> = []
    /// The campus board stands by the bus stop.
    var post = false
    let sky: Sky
    /// Where the room's back corner is in this space, and how many points an art cell takes.
    var corner: CGPoint
    var scale: CGFloat
    @Environment(\.accessibilityReduceMotion) private var still

    func makeUIView(context: Context) -> BackdropView { BackdropView() }

    func updateUIView(_ view: BackdropView, context: Context) {
        view.show(look: look, depth: depth, under: under, homes: homes, post: post, sky: sky, still: still)
        view.place(corner: corner, scale: scale)
    }
}

/// The same as a plain view, for a room that moves its own layers under the finger: `show` when something it
/// draws has changed, `place` as often as the room moves.
final class BackdropView: UIView {
    /// How the room glides from one place to the next: seconds, and the curve.
    struct Glide {
        var seconds: TimeInterval = 0.7
        var curve = CAMediaTimingFunction(controlPoints: 0.2, 0.8, 0.2, 1)
    }

    private let heavens = Heavens()
    private let base = CALayer()
    private let ground = Ground()
    private let life = BlockLife()
    private var shown: (scene: World.Scene, post: Bool, sky: Sky, still: Bool)?
    private var corner = CGPoint.zero
    private var scale: CGFloat = 1
    private var glide: Glide?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        accessibilityElementsHidden = true
        clipsToBounds = true
        [heavens.layer, base, ground.layer, life.layer].forEach(layer.addSublayer)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(look: HallLook?, depth: Int, under: Int, homes: Set<Int> = [], post: Bool = false, sky: Sky, still asked: Bool? = nil) {
        let still = asked ?? UIAccessibility.isReduceMotionEnabled
        let scene = World.Scene(
            look: look ?? SkyArt.kept.plain, depth: depth, under: under, homes: homes,
            season: sky.season, light: sky.light, weather: sky.air, white: sky.snowy
        )
        if let shown, shown.scene == scene, shown.post == post, shown.sky == sky, shown.still == still { return }
        shown = (scene, post, sky, still)
        quietly {
            // Ground that is not drawn yet is plain ground, not a hole.
            base.backgroundColor = UIColor(Color(hex: World.ground(sky.season, sky.light, sky.air, white: sky.snowy))).cgColor
            heavens.show(sky, still: still)
            life.show(scene, post: post, still: still)
        }
        setNeedsLayout()
    }

    /// When everything that is seen of the ground is there. For a picture of it: a screen shows each part as it comes.
    func drawn() async { await ground.drawn() }

    /// `corner` is where the room's back corner is in this view, in points, and `scale` how many points an art cell takes.
    func place(corner: CGPoint, scale: CGFloat, glide: Glide? = nil) {
        // Never so small that the whole campus is asked for, whatever comes in before the room is laid out.
        self.corner = corner
        self.scale = max(scale, 0.25)
        self.glide = glide
        settle()
        self.glide = nil
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        settle()
    }

    private func settle() {
        guard let shown, bounds.width > 0, bounds.height > 0 else { return }
        let seen = Seen(x0: -corner.x / scale, y0: -corner.y / scale, x1: (bounds.width - corner.x) / scale, y1: (bounds.height - corner.y) / scale)
        CATransaction.begin()
        if let glide, !shown.still {
            CATransaction.setAnimationDuration(glide.seconds)
            CATransaction.setAnimationTimingFunction(glide.curve)
        } else {
            CATransaction.setDisableActions(true)
        }
        let level = corner.y - CGFloat(World.horizon) * scale
        heavens.place(over: Far(seen), middle: CGPoint(x: corner.x, y: level), scale: scale)
        // Wide enough to glide under the glass without showing its ends.
        base.frame = CGRect(x: -bounds.width, y: level, width: bounds.width * 3, height: max(0, bounds.height - level) + bounds.height * 2)
        for part in [ground.layer, life.layer] { part.setAffineTransform(CGAffineTransform(a: scale, b: 0, c: 0, d: scale, tx: corner.x, ty: corner.y)) }
        CATransaction.commit()
        ground.want(shown.scene, seen.squares)
    }
}

/// Changes to layers that nobody should see happen.
@MainActor
private func quietly(_ change: () -> Void) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    change()
    CATransaction.commit()
}

extension SkyArt {
    static let kept: SkyArt = {
        guard let file = Bundle.main.url(forResource: "World", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let art = try? JSONDecoder().decode(SkyArt.self, from: data)
        else { fatalError("World.json is missing from the app") }
        return art
    }()
}

extension Painting {
    /// One point to a cell: the view scales it up with hard edges.
    var picture: CGImage? {
        guard let data = CGDataProvider(data: Data(bytes) as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return CGImage(
            width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
            provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
        )
    }
}

// MARK: The squares

/// Keeps the squares of the picture, one layer each, a point to a cell. They are drawn off the main thread,
/// nearest the middle first, so the room can be moved and tapped the whole while. A new scene is drawn over
/// the old one, which goes when all that is seen of the new one is there.
@MainActor
private final class Ground {
    let layer = CALayer()

    private struct Sheet {
        let scene: World.Scene
        let layer = CALayer()
        var squares: [Seen.Square: CALayer] = [:]
    }

    /// The one being drawn is last.
    private var sheets: [Sheet] = []
    /// Everything the squares of the last sheet share.
    private var world: World?
    private var work: Task<Void, Never>?
    private var asked: Set<Seen.Square> = []
    /// More than any screen shows at once. Past it, what is out of sight is let go.
    private static let most = 90

    init() { layer.anchorPoint = .zero }

    deinit { work?.cancel() }

    func drawn() async { await work?.value }

    func want(_ scene: World.Scene, _ squares: [Seen.Square]) {
        let wanted = Set(squares)
        let same = sheets.last?.scene == scene
        // Most of a drag stays within the squares it started in.
        if same, wanted == asked { return }
        asked = wanted
        if !same {
            // A sheet that never got anything on it is not worth keeping under the next.
            for sheet in sheets where sheet.squares.isEmpty { sheet.layer.removeFromSuperlayer() }
            sheets.removeAll { $0.squares.isEmpty }
            let sheet = Sheet(scene: scene)
            sheet.layer.anchorPoint = .zero
            quietly { layer.addSublayer(sheet.layer) }
            sheets.append(sheet)
            world = nil
        }
        work?.cancel()
        let top = sheets.count - 1
        if sheets[top].squares.count > Self.most {
            for (at, square) in sheets[top].squares where !wanted.contains(at) {
                quietly { square.removeFromSuperlayer() }
                sheets[top].squares[at] = nil
            }
        }
        let missing = squares.filter { sheets[top].squares[$0] == nil }
        guard !missing.isEmpty else { return settle() }
        let known = world
        work = Task { [weak self] in
            let world = if let known { known } else { await Self.away { World(scene) } }
            if Task.isCancelled { return }
            self?.world = world
            await withTaskGroup(of: (Seen.Square, CGImage?).self) { group in
                var rest = missing[...]
                func next() {
                    guard let at = rest.popFirst(), !Task.isCancelled else { return }
                    group.addTask(priority: .userInitiated) { (at, world.square(at.x, at.y).picture) }
                }
                // Three at a time leaves the phone a hand free for the room itself.
                for _ in 0 ..< 3 { next() }
                for await (at, picture) in group {
                    if Task.isCancelled { return }
                    self?.lay(picture, at)
                    next()
                }
            }
            if !Task.isCancelled { self?.settle() }
        }
    }

    private func lay(_ picture: CGImage?, _ at: Seen.Square) {
        guard let picture, let top = sheets.indices.last else { return }
        quietly {
            let square = CALayer()
            square.contents = picture
            square.magnificationFilter = .nearest
            square.minificationFilter = .nearest
            let side = CGFloat(World.square + World.lap)
            square.frame = CGRect(x: CGFloat(at.x * World.square), y: CGFloat(at.y * World.square), width: side, height: side)
            sheets[top].layer.addSublayer(square)
            sheets[top].squares[at] = square
        }
    }

    private func settle() {
        guard sheets.count > 1 else { return }
        quietly { sheets.dropLast().forEach { $0.layer.removeFromSuperlayer() } }
        sheets.removeFirst(sheets.count - 1)
    }

    private static func away<Answer: Sendable>(_ work: @escaping @Sendable () -> Answer) async -> Answer {
        await Task.detached(priority: .userInitiated, operation: work).value
    }
}

// MARK: The sky

/// The sky up from the horizon: four flat bands, with stars, the sun or the moon, and clouds. Everything is
/// laid out once in cells, and the phone's own animator does the drifting and the twinkling.
@MainActor
private final class Heavens {
    let layer = CALayer()
    /// The sun or the moon, and where it is on its way.
    private var body: (layer: CALayer, at: Double, half: Double)?
    private var span = 0.0

    init() { layer.anchorPoint = .zero }

    /// `middle` is the horizon over the room's back corner.
    func place(over far: Far, middle: CGPoint, scale: CGFloat) {
        let cell = scale * far.scale
        layer.setAffineTransform(CGAffineTransform(a: cell, b: 0, c: 0, d: cell, tx: middle.x + far.x * scale, ty: middle.y))
        guard let body, far.span != span else { return }
        span = far.span
        let spot = far.spot(body.at)
        body.layer.position = CGPoint(x: Double(spot.x) - body.half, y: Double(spot.y) - body.half)
    }

    func show(_ sky: Sky, still: Bool) {
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        body = nil
        span = 0
        let art = SkyArt.kept
        let paint = art.paint
        let clear = sky.air == .clear

        // From the horizon up: how high each band goes. The last goes past anything the room can be dragged to.
        let bands = art.bands[sky.light.rawValue].map { clear ? $0.sky : $0.dull } ?? []
        var foot = 0.0
        for (band, top) in zip(bands.reversed(), [26.0, 58, 104, 1800]) {
            let strip = CALayer()
            strip.backgroundColor = band.cg
            strip.frame = CGRect(x: -1400, y: -top, width: 2800, height: top - foot)
            layer.addSublayer(strip)
            foot = top
        }

        if clear, sky.light == .night || sky.light == .dusk {
            let stars = CALayer()
            stars.opacity = sky.light == .dusk ? 0.45 : 1
            stars.addSublayer(Self.shape(art.stars, paint.star))
            let bright = Self.shape(art.bright, paint.bright)
            if !still { Self.blink(bright, [1, 0.725, 0.45, 0.45, 0.725, 1], seconds: 10) }
            stars.addSublayer(bright)
            layer.addSublayer(stars)
        }
        if clear, let sun = sky.sun {
            let low = sky.light != .day
            let face = low ? paint.lowSun : paint.sun
            // The rays reach six cells past the disc.
            let disc = Self.stamp(side: 32, inset: 6, [(Self.path(Far.disc(10)), face), (Self.path(art.glint), low ? paint.lowGlint : paint.glint)])
            let rays = Self.stamp(side: 32, inset: 6, [(Self.path(art.rays), face)])
            if !still { Self.blink(rays, [1, 0.45], seconds: 4) }
            disc.addSublayer(rays)
            hang(disc, at: sun, half: 16)
        }
        if clear, let moon = sky.moon {
            var marks = [(Self.path(Far.disc(9)), paint.dark), (Self.path(Far.moon(moon.phase, r: 9)), paint.moon)]
            if moon.phase > 0.3, moon.phase < 0.7 { marks.append((Self.path(art.seas), paint.seas)) }
            hang(Self.stamp(side: 18, inset: 0, marks), at: moon.at, half: 9)
        }
        let puff = art.puffs[sky.puff] ?? []
        guard puff.count == 2 else { return }
        for cloud in art.clouds.prefix(clear ? 3 : 5) {
            let puffs = CALayer()
            puffs.anchorPoint = .zero
            puffs.position = CGPoint(x: cloud.x, y: -cloud.y - 10)
            for (i, row) in cloud.rows.enumerated() where row.count == 2 {
                let strip = CALayer()
                strip.backgroundColor = puff[i >= cloud.rows.count - 2 ? 1 : 0].cg
                strip.frame = CGRect(x: row[0], y: Double(i * 3), width: row[1], height: 3)
                puffs.addSublayer(strip)
            }
            if !still {
                let drift = CABasicAnimation(keyPath: "transform.translation.x")
                drift.fromValue = 0
                drift.toValue = 170
                drift.duration = cloud.slow / 2
                drift.autoreverses = true
                Self.forever(drift, on: puffs)
            }
            layer.addSublayer(puffs)
        }
    }

    private func hang(_ layer: CALayer, at: Double, half: Double) {
        layer.anchorPoint = .zero
        self.layer.addSublayer(layer)
        body = (layer, at, half)
    }

    /// Goes through these strengths in hard steps, over and over.
    private static func blink(_ layer: CALayer, _ steps: [Double], seconds: TimeInterval) {
        let blink = CAKeyframeAnimation(keyPath: "opacity")
        blink.values = steps
        blink.keyTimes = (0 ... steps.count).map { NSNumber(value: Double($0) / Double(steps.count)) }
        blink.calculationMode = .discrete
        blink.duration = seconds
        forever(blink, on: layer)
    }

    private static func forever(_ move: CAAnimation, on layer: CALayer) {
        move.repeatCount = .infinity
        // It goes on when the app has been away.
        move.isRemovedOnCompletion = false
        layer.add(move, forKey: "sky")
    }

    private static func shape(_ runs: String, _ ink: Rgb) -> CAShapeLayer {
        let shape = CAShapeLayer()
        shape.path = path(runs)
        shape.fillColor = ink.cg
        return shape
    }

    /// Small pixel art as a picture of one point to a cell, shown with hard edges. `inset` cells stand clear before its own zero.
    private static func stamp(side: Int, inset: Int, _ marks: [(CGPath, Rgb)]) -> CALayer {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let made = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { context in
            let to = context.cgContext
            to.setShouldAntialias(false)
            to.translateBy(x: CGFloat(inset), y: CGFloat(inset))
            for (path, ink) in marks {
                to.addPath(path)
                to.setFillColor(ink.cg)
                to.fillPath()
            }
        }
        let layer = CALayer()
        layer.anchorPoint = .zero
        layer.bounds = CGRect(x: 0, y: 0, width: side, height: side)
        layer.contents = made.cgImage
        layer.magnificationFilter = .nearest
        return layer
    }

    private static func path(_ rows: [Far.Run]) -> CGPath {
        let path = CGMutablePath()
        for row in rows { path.addRect(CGRect(x: row.from, y: row.y, width: row.to - row.from, height: 1)) }
        return path
    }

    private static func path(_ runs: String) -> CGPath { Runs.path(runs) }
}

private extension Rgb {
    var cg: CGColor { CGColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: 1) }
}

private extension Runs {
    static func path(_ runs: String) -> CGPath {
        let path = CGMutablePath()
        for step in steps(runs) {
            switch step {
            case let .move(x, y): path.move(to: CGPoint(x: x, y: y))
            case let .line(x, y): path.addLine(to: CGPoint(x: x, y: y))
            case .close: path.closeSubpath()
            }
        }
        return path
    }
}

// MARK: In front of everything

/// The weather in front of the room: rain, snow, or a few petals or leaves. It goes over the room and under
/// its keys, and is nothing at all when nothing falls.
struct Falling: View {
    let sky: Sky
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        if let kind = sky.falling, let fall = SkyArt.kept.falls[kind] {
            Sheets(fall: fall, sideways: kind == "petals" || kind == "leaves", still: still)
                .id("\(kind) \(still)")
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }

    /// Two sheets of one tile, each a tile larger than the screen and slid down by just that much, over and
    /// over. The phone's own animator moves them, so they cost the app nothing while the room is dragged.
    private struct Sheets: UIViewRepresentable {
        let fall: SkyArt.Fall
        let sideways: Bool
        let still: Bool

        func makeUIView(context: Context) -> Board { Board(fall, sideways: sideways, still: still) }
        func updateUIView(_ board: Board, context: Context) {}
    }

    final class Board: UIView {
        private let tile: CGSize
        private let sheets: [CALayer]

        init(_ fall: SkyArt.Fall, sideways: Bool, still: Bool) {
            tile = CGSize(width: fall.w, height: fall.h)
            // The far sheet first, so the near one is over it.
            sheets = [(fall.far, 1), (fall.near, 0)].map { path, at in
                let sheet = CALayer()
                sheet.backgroundColor = UIColor(patternImage: Self.tile(fall, path, ink: fall.ink[at])).cgColor
                sheet.anchorPoint = .zero
                sheet.opacity = 0.75
                if !still {
                    let move = CABasicAnimation(keyPath: "transform.translation")
                    move.fromValue = CGSize.zero
                    move.toValue = CGSize(width: sideways ? -fall.w : 0, height: fall.h)
                    move.duration = fall.slow[at]
                    move.repeatCount = .infinity
                    // It goes on falling when the app has been away.
                    move.isRemovedOnCompletion = false
                    sheet.add(move, forKey: "fall")
                }
                return sheet
            }
            super.init(frame: .zero)
            isUserInteractionEnabled = false
            clipsToBounds = true
            sheets.forEach(layer.addSublayer)
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        override func layoutSubviews() {
            super.layoutSubviews()
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            for sheet in sheets {
                sheet.bounds = CGRect(x: 0, y: 0, width: bounds.width + tile.width, height: bounds.height + tile.height)
                sheet.position = CGPoint(x: 0, y: -tile.height)
            }
            CATransaction.commit()
        }

        private static func tile(_ fall: SkyArt.Fall, _ path: String, ink: Rgb) -> UIImage {
            UIGraphicsImageRenderer(size: CGSize(width: fall.w, height: fall.h)).image { context in
                let to = context.cgContext
                to.addPath(Runs.path(path))
                to.setFillColor(ink.cg)
                to.fillPath()
            }
        }
    }
}
