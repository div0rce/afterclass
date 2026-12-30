// Quad's board on the glass: iOS's own pinch, pan and bounce over a picture with one pixel to a cell, and the
// marks (cell lines, the reticle, shields, a landing) drawn straight onto the screen's own pixels, so nothing is
// ever soft. The site's board is apps/web/src/canvas/canvas-view.tsx; where things stand is `Quad` (Rules).
import SwiftUI
import UIKit

/// Where the board stands, for what is drawn beside it, and the few things a screen asks of it.
@MainActor
final class QuadSight: ObservableObject {
    @Published fileprivate(set) var stage = CGSize.zero
    /// The board's place on the stage. During a glide, where the glide ends.
    @Published fileprivate(set) var board = CGRect.zero
    @Published fileprivate(set) var zoomed = false
    fileprivate weak var view: QuadStage?

    /// The curve and the time of a glide, for whatever moves along with one.
    static let glide = Animation.timingCurve(0.2, 0.7, 0.2, 1, duration: QuadStage.glide)

    /// The whole board again.
    func fit() { view?.fit() }
    /// In to cells a thumb can press, around the picked one.
    func closer(around cell: Quad.Cell?) { view?.closer(around: cell) }
    /// A region in the middle of the stage. `least` is the fewest cells that stay in view around it.
    func show(_ block: Quad.Block, least: Int = 1, outlined: Bool = false) { view?.show(block, least: least, outlined: outlined) }
    /// A pixel lands. True when it falls first, so its thud is due `Quad.Landing.drop` later.
    @discardableResult
    func land(_ block: Quad.Block, _ color: UInt32) -> Bool { view?.land(block, color) ?? false }
}

struct QuadBoard: UIViewRepresentable {
    /// What is drawn over the cells.
    struct Marks: Equatable {
        var picked: Quad.Cell?
        /// The color in hand: it blinks in the picked cell, a preview and never mistaken for a placed pixel.
        var color: UInt32?
        var placing = false
        /// What a power-up in hand would cover.
        var reach: Quad.Block?
        var shields: [Quad.Block] = []
        var zone: Quad.Block?
    }

    let sight: QuadSight
    let board: Quad.Ledger
    let palette: String
    let pads: Quad.Pads
    let marks: Marks
    /// The board can be read but not pressed: a pixel is on its way.
    var held = false
    /// A cell was pressed, or the table beside the board (nothing). `far`: too small to be sure of, so the board came
    /// closer first.
    let pick: (_ cell: Quad.Cell?, _ far: Bool) -> Void

    func makeUIView(context: Context) -> QuadStage {
        let view = QuadStage()
        view.sight = sight
        sight.view = view
        return view
    }

    func updateUIView(_ view: QuadStage, context: Context) {
        view.pick = pick
        view.held = held
        view.still = context.environment.accessibilityReduceMotion
        view.show(board, palette: palette, pads: pads, marks: marks)
    }
}

final class QuadStage: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
    static let glide = 0.22
    /// The least of the table left beside a board at rest: its frame and the shadow it throws.
    private static let table: CGFloat = 12
    /// How far past the controls a board that was come close to can be dragged, so no cell is ever stuck under one.
    private static let slack: CGFloat = 56
    /// A cell smaller than this is no target for a thumb: a press comes closer first, to cells this big.
    private static let (target, close): (CGFloat, CGFloat) = (16, 28)
    /// Cell lines show from here on.
    private static let lined: CGFloat = 10

    fileprivate weak var sight: QuadSight?
    fileprivate var pick: (Quad.Cell?, Bool) -> Void = { _, _ in }
    fileprivate var held = false
    /// The player asked iOS for less motion: the board jumps, nothing falls or blinks.
    fileprivate var still = false

    private let scroll = UIScrollView()
    private let sheet = UIView()
    private let over = UIView()
    private let shade = CALayer()
    private let edge = CALayer()
    private let lines = CAShapeLayer()
    private let zone = CAShapeLayer()
    private let reach = CALayer()
    private let reachRing = Ring()
    private let pickRing = Ring()
    private let blink = CALayer()
    private let jumpRing = Ring()
    private let splash = CALayer()
    private var hatches: [Hatch] = []
    private var shards: [CALayer] = []

    private var ledger = Quad.Ledger(width: 0, height: 0)
    private var palette = ""
    private var pads = Quad.Pads(top: 0, right: 0, bottom: 0)
    private var marks = QuadBoard.Marks()
    private var pixels: [UInt32] = []
    private var tones: [Int: UInt32] = [:]
    /// The size of one cell with the whole board in view.
    private var cell: CGFloat = 0

    /// What the board was last fitted to.
    private struct Fitted: Equatable {
        let stage: CGSize
        let pads: Quad.Pads
        let cols: Int
        let rows: Int
        let glass: CGFloat
    }

    private var fitted: Fitted?

    /// Where the board is looked at from: how close, and what stands in the stage's corner.
    private struct Stand {
        var zoom: CGFloat
        var at: CGPoint
    }

    private var ride: (from: Stand, to: Stand, began: CFTimeInterval)?
    private var fall: (block: Quad.Block, color: UInt32, began: CFTimeInterval)?
    private var jump: (block: Quad.Block, began: CFTimeInterval)?
    private var pumping: CFTimeInterval?
    private var bouncing = false
    private var link: CADisplayLink?
    /// This file is moving the scroll view itself: what it reports back is no news.
    private var quiet = false
    /// SwiftUI is in the middle of a pass: what it draws from may only change after it.
    private var passing = false
    private var cursor = Quad.Cell(x: 0, y: 0)

    override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        for layer in [shade, edge] {
            layer.backgroundColor = Self.paint(0x05071A)
            self.layer.addSublayer(layer)
        }

        scroll.delegate = self
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.showsVerticalScrollIndicator = false
        scroll.showsHorizontalScrollIndicator = false
        scroll.decelerationRate = .fast
        scroll.scrollsToTop = false
        addSubview(scroll)
        sheet.layer.magnificationFilter = .nearest
        sheet.layer.minificationFilter = .linear
        sheet.isUserInteractionEnabled = false
        scroll.addSubview(sheet)

        over.isUserInteractionEnabled = false
        over.clipsToBounds = true
        addSubview(over)
        lines.fillColor = Self.paint(0x000000, 0.18)
        zone.fillColor = Self.paint(0xFF9F45, 0.12)
        zone.strokeColor = Self.paint(0xFFB35C)
        zone.lineWidth = 3
        zone.lineDashPattern = [9, 6]
        reach.backgroundColor = Self.paint(0xFFFFFF, 0.3)
        for layer in [lines, zone, reach, reachRing, blink, pickRing, jumpRing, splash] { over.layer.addSublayer(layer) }
        for layer in [zone, reach, reachRing, blink, pickRing, jumpRing] { layer.isHidden = true }

        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.delegate = self
        scroll.addGestureRecognizer(tap)

        isAccessibilityElement = true
        accessibilityTraits = .button
        accessibilityHint = "Picks the pixel. The actions move to another one."
        accessibilityCustomActions = [("Right", 1, 0), ("Left", -1, 0), ("Down", 0, 1), ("Up", 0, -1)].map { name, x, y in
            UIAccessibilityCustomAction(name: name) { [weak self] _ in self?.step(x, y) ?? false }
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code only") }

    override func willMove(toWindow window: UIWindow?) {
        super.willMove(toWindow: window)
        if window == nil { rest() }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        passing = true
        defer { passing = false }
        refit()
    }

    // MARK: What the screen hands over

    fileprivate func show(_ board: Quad.Ledger, palette: String, pads: Quad.Pads, marks: QuadBoard.Marks) {
        passing = true
        defer { passing = false }
        let sized = board.width != ledger.width || board.height != ledger.height
        paint(board, palette)
        let moved = sized || pads != self.pads
        let was = self.marks
        self.pads = pads
        self.marks = marks
        if moved { refit() }
        if was == marks, !moved { return }
        if marks.placing != was.placing {
            pumping = marks.placing && !still ? CACurrentMediaTime() : nil
            if marks.placing { wake() }
        }
        draw()
        if let picked = marks.picked, picked != was.picked {
            cursor = picked
            // The cell in play is never left off the glass.
            if !bounds.contains(box(Quad.Block(picked), on: place)), ride == nil { go(to: middle(on: Quad.Block(picked), zoom: scroll.zoomScale)) }
        }
    }

    /// The cells as a picture, one pixel to a cell. Only what changed is worked out again.
    private func paint(_ board: Quad.Ledger, _ palette: String) {
        let whole = palette != self.palette || board.cells.count != ledger.cells.count || board.width != ledger.width
        if !whole, board.cells == ledger.cells {
            ledger = board
            return
        }
        if palette != self.palette { tones = [:] }
        self.palette = palette
        func tone(_ value: Int) -> UInt32 {
            if let known = tones[value] { return known }
            let made = Quad.rgb(value, palette: palette)
            tones[value] = made
            return made
        }
        if whole { pixels = board.cells.map(tone) } else {
            for i in board.cells.indices where board.cells[i] != ledger.cells[i] { pixels[i] = tone(board.cells[i]) }
        }
        ledger = board
        guard board.width > 0, board.height > 0,
              let data = CGDataProvider(data: pixels.withUnsafeBytes { Data($0) } as CFData),
              let space = CGColorSpace(name: CGColorSpace.sRGB)
        else { return }
        let order = CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        sheet.layer.contents = CGImage(
            width: board.width, height: board.height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: board.width * 4,
            space: space, bitmapInfo: order, provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
        )
    }

    // MARK: Where the board stands

    private var glass: CGFloat { max(1, traitCollection.displayScale) }
    private func snap(_ value: CGFloat) -> CGFloat { (value * glass).rounded() / glass }
    private var spot: Stand { Stand(zoom: scroll.zoomScale, at: scroll.contentOffset) }

    private func size(_ zoom: CGFloat) -> CGSize {
        CGSize(width: CGFloat(ledger.width) * cell * zoom, height: CGFloat(ledger.height) * cell * zoom)
    }

    /// The board's rectangle on the stage.
    private var place: CGRect { rect(spot) }
    private func rect(_ stand: Stand) -> CGRect { CGRect(origin: CGPoint(x: -stand.at.x, y: -stand.at.y), size: size(stand.zoom)) }

    /// A board that fits rests clear of the controls; a bigger one can be dragged clear of them, and no further.
    private func insets(_ zoom: CGFloat) -> UIEdgeInsets {
        func along(_ stage: CGFloat, _ size: CGFloat, _ lead: Double, _ trail: Double) -> (CGFloat, CGFloat) {
            let spare = stage - size
            if spare >= 0 {
                let at = snap(Quad.rest(stage, size, lead: lead, trail: trail))
                return (at, spare - at)
            }
            return (min(lead + Self.slack, -spare), min(trail + Self.slack, -spare))
        }
        let size = size(zoom)
        let (left, right) = along(bounds.width, size.width, 0, pads.right)
        let (top, bottom) = along(bounds.height, size.height, pads.top, pads.bottom)
        return UIEdgeInsets(top: top, left: left, bottom: bottom, right: right)
    }

    private func settled(_ stand: Stand) -> Stand {
        let zoom = max(1, min(Quad.closest(cell), stand.zoom))
        let (size, edge) = (size(zoom), insets(zoom))
        let far = CGPoint(x: size.width - bounds.width + edge.right, y: size.height - bounds.height + edge.bottom)
        return Stand(zoom: zoom, at: CGPoint(x: max(-edge.left, min(far.x, stand.at.x)), y: max(-edge.top, min(far.y, stand.at.y))))
    }

    /// `x`, `y` in cells, in the middle of the part of the stage no control stands on.
    private func middle(x: CGFloat, y: CGFloat, zoom: CGFloat) -> Stand {
        let near = max(1, min(Quad.closest(cell), zoom))
        let size = cell * near
        return settled(Stand(zoom: near, at: CGPoint(x: x * size - (bounds.width - pads.right) / 2, y: y * size - (pads.top + bounds.height - pads.bottom) / 2)))
    }

    private func middle(on block: Quad.Block, zoom: CGFloat) -> Stand {
        middle(x: CGFloat(block.x) + CGFloat(block.w) / 2, y: CGFloat(block.y) + CGFloat(block.h) / 2, zoom: zoom)
    }

    /// The stage, its controls or the board changed size. A board at rest is fitted again; one that was come close to
    /// keeps its cells the size they were and the same spot in the middle.
    private func refit() {
        let next = Fitted(stage: bounds.size, pads: pads, cols: ledger.width, rows: ledger.height, glass: glass)
        guard next != fitted, bounds.width > 0, bounds.height > 0, ledger.width > 0, ledger.height > 0 else { return }
        fitted = next
        let was = (cell: cell, stand: spot, stage: scroll.bounds.size, near: scroll.zoomScale > 1.001)
        let least = Quad.crisp(Quad.fit(width: bounds.width - 2 * Self.table, height: bounds.height - 2 * Self.table, cols: ledger.width, rows: ledger.height, pads: pads), scale: glass)
        ride = nil
        quiet = true
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 1
        scroll.zoomScale = 1
        scroll.frame = bounds
        over.frame = bounds
        cell = least
        sheet.frame = CGRect(origin: .zero, size: size(1))
        scroll.contentSize = sheet.frame.size
        scroll.maximumZoomScale = Quad.closest(cell)
        quiet = false
        guard was.near, was.cell > 0 else { return put(settled(Stand(zoom: 1, at: .zero))) }
        let size = was.cell * was.stand.zoom
        let zoom = max(1, min(Quad.closest(cell), size / cell))
        let (x, y) = ((was.stand.at.x + was.stage.width / 2) / size, (was.stand.at.y + was.stage.height / 2) / size)
        put(settled(Stand(zoom: zoom, at: CGPoint(x: x * cell * zoom - bounds.width / 2, y: y * cell * zoom - bounds.height / 2))))
    }

    private func aim(_ stand: Stand) {
        quiet = true
        scroll.zoomScale = stand.zoom
        scroll.contentInset = insets(stand.zoom)
        scroll.contentOffset = stand.at
        quiet = false
    }

    private func put(_ stand: Stand) {
        aim(stand)
        draw()
    }

    // MARK: Moving

    fileprivate func fit() { go(to: settled(Stand(zoom: 1, at: .zero))) }

    fileprivate func closer(around cell: Quad.Cell?) {
        guard self.cell > 0 else { return }
        let from = spot
        let zoom = max(1, min(Quad.closest(self.cell), from.zoom * max(2, Self.close / self.cell)))
        // The picked cell stays where it is under the eye; without one, the middle does.
        let anchor = cell.map { box(Quad.Block($0), on: place) }.map { CGPoint(x: $0.midX, y: $0.midY) } ?? CGPoint(x: bounds.midX, y: bounds.midY)
        let grown = zoom / from.zoom
        go(to: settled(Stand(zoom: zoom, at: CGPoint(x: (from.at.x + anchor.x) * grown - anchor.x, y: (from.at.y + anchor.y) * grown - anchor.y))))
    }

    fileprivate func show(_ block: Quad.Block, least: Int, outlined: Bool) {
        guard cell > 0 else { return }
        let across = CGFloat(max(block.w, block.h, least))
        go(to: middle(on: block, zoom: min(bounds.width, bounds.height) / (cell * across * 1.5)))
        if outlined {
            jump = (block, CACurrentMediaTime())
            wake()
        }
    }

    private func go(to stand: Stand) {
        if still {
            ride = nil
            put(stand)
            return
        }
        scroll.setContentOffset(scroll.contentOffset, animated: false) // a slide under way ends here
        ride = (spot, stand, CACurrentMediaTime())
        let place = rect(stand)
        tell { sight in
            withAnimation(QuadSight.glide) {
                sight.board = place
                sight.zoomed = stand.zoom > 1.001
            }
        }
        wake()
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { sheet }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if !quiet { draw() }
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        if quiet { return }
        scroll.contentInset = insets(scroll.zoomScale)
        // Past the last of it iOS brings the board back by itself: the marks go along, frame by frame.
        if scroll.isZoomBouncing { wake() }
        draw()
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { grabbed() }
    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) { grabbed() }

    /// A finger on the board takes over from any glide.
    private func grabbed() {
        guard ride != nil else { return }
        ride = nil
        draw()
    }

    // MARK: Pressing

    /// The touch that stops a board sliding only stops it.
    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        !held && !scroll.isDecelerating && !scroll.isZoomBouncing
    }

    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        let (at, on) = (tap.location(in: self), place)
        guard cell > 0 else { return }
        guard on.contains(at) else { return pick(nil, false) }
        let size = on.width / CGFloat(ledger.width)
        press(Quad.Cell(x: min(ledger.width - 1, Int((at.x - on.minX) / size)), y: min(ledger.height - 1, Int((at.y - on.minY) / size))))
    }

    private func press(_ cell: Quad.Cell) {
        let far = self.cell * scroll.zoomScale < Self.target
        if far { go(to: middle(on: Quad.Block(cell), zoom: Self.close / self.cell)) }
        cursor = cell
        pick(cell, far)
    }

    private func step(_ x: Int, _ y: Int) -> Bool {
        let next = Quad.Cell(x: cursor.x + x, y: cursor.y + y)
        guard ledger.holds(next) else { return false }
        cursor = next
        UIAccessibility.post(notification: .announcement, argument: accessibilityValue)
        return true
    }

    override func accessibilityActivate() -> Bool {
        guard !held, ledger.holds(cursor) else { return false }
        pick(cursor, false)
        return true
    }

    override var accessibilityLabel: String? {
        get { "The board, \(ledger.width) by \(ledger.height)" }
        set {}
    }

    override var accessibilityValue: String? {
        get { "\(cursor.x), \(cursor.y), " + (ledger.color(at: cursor).map { Quad.name($0, palette: palette) } ?? "Empty") }
        set {}
    }

    // MARK: Landing

    fileprivate func land(_ block: Quad.Block, _ color: UInt32) -> Bool {
        if still { return false }
        fall = (block, color, CACurrentMediaTime())
        wake()
        return true
    }

    // MARK: Every frame, while something moves by itself

    private func wake() {
        guard link == nil, window != nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    private func rest() {
        link?.invalidate()
        link = nil
    }

    @objc private func tick(_ link: CADisplayLink) {
        let now = CACurrentMediaTime()
        if let ride {
            let t = (now - ride.began) / Self.glide
            let e = CGFloat(Quad.eased(t))
            func between(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * e }
            if t >= 1 { self.ride = nil }
            aim(t >= 1 ? ride.to : Stand(zoom: between(ride.from.zoom, ride.to.zoom), at: CGPoint(x: between(ride.from.at.x, ride.to.at.x), y: between(ride.from.at.y, ride.to.at.y))))
        }
        if let fall, (now - fall.began) * 1000 > Quad.Landing.whole { self.fall = nil }
        if let jump, now - jump.began > 6 { self.jump = nil }
        bouncing = scroll.isZoomBouncing
        draw()
        if ride == nil, fall == nil, jump == nil, pumping == nil, !bouncing { rest() }
    }

    // MARK: The marks

    private func box(_ block: Quad.Block, on board: CGRect) -> CGRect {
        let size = board.width / CGFloat(max(1, ledger.width))
        let (left, top) = (snap(board.minX + CGFloat(block.x) * size), snap(board.minY + CGFloat(block.y) * size))
        return CGRect(x: left, y: top, width: snap(board.minX + CGFloat(block.x + block.w) * size) - left, height: snap(board.minY + CGFloat(block.y + block.h) * size) - top)
    }

    private func draw() {
        guard cell > 0 else { return }
        var board = place
        if bouncing, let shown = sheet.layer.presentation()?.frame, let seen = scroll.layer.presentation()?.bounds.origin {
            board = shown.offsetBy(dx: -seen.x, dy: -seen.y)
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }

        let whole = box(Quad.Block(x: 0, y: 0, w: ledger.width, h: ledger.height), on: board)
        edge.frame = whole.insetBy(dx: -4, dy: -4)
        shade.frame = edge.frame.offsetBy(dx: 8, dy: 8)
        rule(board, whole)

        zone.isHidden = marks.zone == nil
        if let block = marks.zone { zone.path = CGPath(rect: box(block, on: board).insetBy(dx: -0.5, dy: -0.5), transform: nil) }
        while hatches.count < marks.shields.count {
            let made = Hatch()
            hatches.append(made)
            over.layer.insertSublayer(made, below: reach)
        }
        for (i, hatch) in hatches.enumerated() {
            hatch.isHidden = i >= marks.shields.count
            if i < marks.shields.count { hatch.stand(on: box(marks.shields[i], on: board)) }
        }

        reach.isHidden = marks.reach == nil
        reachRing.isHidden = marks.reach == nil
        if let block = marks.reach {
            reach.frame = box(block, on: board)
            reachRing.stand(around: reach.frame, 2, 2)
        }

        pickRing.isHidden = marks.picked == nil
        blink.isHidden = marks.picked == nil || marks.color == nil
        if let picked = marks.picked {
            let spot = box(Quad.Block(picked), on: board)
            pickRing.stand(around: spot, 2 + pump, 2)
            blink.frame = spot
            blink.backgroundColor = marks.color.map { Self.paint($0) }
            beat(!marks.placing && !still)
        }

        jumpRing.isHidden = jump == nil
        if let jump {
            jumpRing.stand(around: box(jump.block, on: board), 3, 3)
            let t = (CACurrentMediaTime() - jump.began) / 6
            jumpRing.opacity = Float(max(0, min(1, (1 - t) / 0.3)))
        }
        burst(board)

        if ride == nil {
            let (stage, zoomed) = (bounds.size, scroll.zoomScale > 1.001)
            tell { sight in
                if sight.stage != stage { sight.stage = stage }
                if sight.board != board { sight.board = board }
                if sight.zoomed != zoomed { sight.zoomed = zoomed }
            }
        }
    }

    /// The lines between the cells, each a hair of the screen's own pixels. They step aside while the board glides.
    private func rule(_ board: CGRect, _ whole: CGRect) {
        let size = board.width / CGFloat(ledger.width)
        lines.isHidden = size < Self.lined || ride != nil
        if lines.isHidden { return }
        let seen = whole.intersection(bounds)
        guard !seen.isNull, !seen.isEmpty else { return lines.path = nil }
        let hair = max(1, (glass / 1.5).rounded()) / glass
        let path = CGMutablePath() // one path, so a crossing is no darker than the lines
        for x in max(0, Int((-board.minX / size).rounded(.up))) ... ledger.width {
            let at = snap(board.minX + CGFloat(x) * size)
            if at > bounds.width { break }
            path.addRect(CGRect(x: at, y: seen.minY, width: hair, height: seen.height))
        }
        for y in max(0, Int((-board.minY / size).rounded(.up))) ... ledger.height {
            let at = snap(board.minY + CGFloat(y) * size)
            if at > bounds.height { break }
            path.addRect(CGRect(x: seen.minX, y: at, width: seen.width, height: hair))
        }
        lines.path = path
    }

    /// While the server is asked, the ring pumps around a solid color: the press was heard.
    private var pump: CGFloat {
        guard let pumping else { return 0 }
        let turn = ((CACurrentMediaTime() - pumping) / 0.4).truncatingRemainder(dividingBy: 2)
        return 4 * CGFloat(((turn < 1 ? turn : 2 - turn) * 3).rounded(.down)) / 3
    }

    private func beat(_ on: Bool) {
        if !on { return blink.removeAnimation(forKey: "beat") }
        if blink.animation(forKey: "beat") != nil { return }
        let beat = CAKeyframeAnimation(keyPath: "opacity")
        beat.values = [1, 0]
        beat.keyTimes = [0, 0.5, 1]
        beat.calculationMode = .discrete
        beat.duration = 1.06
        beat.repeatCount = .infinity
        beat.isRemovedOnCompletion = false
        blink.add(beat, forKey: "beat")
    }

    /// One moment of a landing, painted in flat blocks.
    private func burst(_ board: CGRect) {
        var used = 0
        func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: CGColor) {
            if used == shards.count {
                shards.append(CALayer())
                splash.addSublayer(shards[used])
            }
            let (left, top) = (snap(x), snap(y))
            shards[used].frame = CGRect(x: left, y: top, width: snap(x + w) - left, height: snap(y + h) - top)
            shards[used].backgroundColor = color
            shards[used].isHidden = false
            used += 1
        }
        if let fall, let now = Quad.Landing(at: (CACurrentMediaTime() - fall.began) * 1000) {
            let (ink, white, color) = (Self.paint(0x0B0E20), Self.paint(0xFFFFFF), Self.paint(fall.color))
            let spot = box(fall.block, on: board)
            let size = board.width / CGFloat(ledger.width)
            // On a board too small to see one cell, the landing keeps a size an eye can follow.
            let unit = max(size, 14)
            if let grow = now.grow.map({ $0 * unit }) {
                let lift = now.lift * unit
                block(spot.minX - grow / 2 + lift, spot.minY - grow / 2 + lift, spot.width + grow, spot.height + grow, Self.paint(0x0B0E20, 0.4))
                block(spot.minX - grow - 2, spot.minY - grow - 2, spot.width + 2 * grow + 4, spot.height + 2 * grow + 4, ink)
                block(spot.minX - grow, spot.minY - grow, spot.width + 2 * grow, spot.height + 2 * grow, color)
            }
            if let ring = now.ring {
                for (out, thick, paint) in [(ring.out * unit + 2, ring.thick * unit + 4, ink), (ring.out * unit, ring.thick * unit, white)] {
                    let around = spot.insetBy(dx: -out, dy: -out)
                    block(around.minX, around.minY, around.width, thick, paint)
                    block(around.minX, around.maxY - thick, around.width, thick, paint)
                    block(around.minX, around.minY + thick, thick, around.height - 2 * thick, paint)
                    block(around.maxX - thick, around.minY + thick, thick, around.height - 2 * thick, paint)
                }
            }
            if now.flash { block(spot.minX, spot.minY, spot.width, spot.height, white) }
            for chip in now.chips {
                let side = chip.size * unit
                let from: CGFloat = chip.x > 0 ? 1 : chip.x < 0 ? -1 : 0
                let x = spot.midX + chip.x * unit + from * (spot.width - size) / 2 - side / 2
                let y = spot.midY + chip.y * unit - side / 2
                block(x - 1, y - 1, side + 2, side + 2, ink)
                block(x, y, side, side, chip.tone == .color ? color : chip.tone == .light ? white : ink)
            }
        }
        for shard in shards.dropFirst(used) where !shard.isHidden { shard.isHidden = true }
    }

    private func tell(_ change: @escaping (QuadSight) -> Void) {
        guard let sight else { return }
        if passing { DispatchQueue.main.async { change(sight) } } else { change(sight) }
    }

    fileprivate nonisolated static func paint(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
        CGColor(srgbRed: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
    }
}

/// A white line and an ink one around a cell or a block, outside it.
private final class Ring: CALayer {
    private let light = CALayer()

    override init() {
        super.init()
        borderColor = QuadStage.paint(0x0B0D1C)
        light.borderColor = QuadStage.paint(0xFFFFFF)
        addSublayer(light)
    }

    /// Core Animation copies a layer this way to show it.
    override init(layer: Any) { super.init(layer: layer) }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code only") }

    func stand(around box: CGRect, _ white: CGFloat, _ ink: CGFloat) {
        frame = box.insetBy(dx: -white - ink, dy: -white - ink)
        borderWidth = ink
        light.frame = bounds.insetBy(dx: ink, dy: ink)
        light.borderWidth = white
    }
}

/// A shield: a faint hatch inside a double line. The Place key says how long it stays up.
private final class Hatch: CALayer {
    private let strokes = CAShapeLayer()
    private let light = CALayer()

    override init() {
        super.init()
        masksToBounds = true
        backgroundColor = QuadStage.paint(0x2F6FE0, 0.24)
        strokes.strokeColor = QuadStage.paint(0xFFFFFF, 0.5)
        strokes.lineWidth = 3
        addSublayer(strokes)
        light.borderColor = QuadStage.paint(0xFFFFFF, 0.85)
        light.borderWidth = 2
        addSublayer(light)
        borderColor = QuadStage.paint(0x0B0D1C)
        borderWidth = 2
    }

    override init(layer: Any) { super.init(layer: layer) }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code only") }

    func stand(on box: CGRect) {
        let same = box.size == bounds.size
        frame = box
        if same { return }
        light.frame = bounds.insetBy(dx: 2, dy: 2)
        let path = CGMutablePath()
        // Strokes 9 points apart, measured across them.
        for x in stride(from: 0, to: bounds.width + bounds.height, by: 9 * 2.0.squareRoot()) {
            path.move(to: CGPoint(x: x, y: 0))
            path.addLine(to: CGPoint(x: x - bounds.height, y: bounds.height))
        }
        strokes.path = path
    }
}
