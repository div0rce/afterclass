// The room on the glass (docs/IOS.md §1d): the hall and the sky behind it, friends' floors under it, the
// room, and over a friend's room the floors between seen through. Every part is painted once off the main
// thread and kept as a picture; a drag, a pinch or a glide only moves the pictures. What the fingers mean is
// `RoomHand.swift`'s, and what a tap does is `RoomPlay.swift`'s.
import SwiftUI
import UIKit

/// The board for a SwiftUI screen.
struct RoomBoard: UIViewRepresentable {
    let play: Room.Play
    /// The room as it is to be drawn: read where the screen reads it, so a change in it comes here.
    let scene: Room.Scene
    let home: Room.Home
    /// The view stands across the street, with the whole hall in it.
    @Binding var away: Bool
    let visit: (String) -> Void
    /// The first picture is on the screen.
    let ready: () -> Void

    func makeUIView(context: Context) -> RoomBoardView { RoomBoardView() }

    func updateUIView(_ view: RoomBoardView, context: Context) {
        view.visit = visit
        view.ready = ready
        view.stepped = { away = $0 }
        view.show(play, scene, home, away: away)
    }

    static func dismantleUIView(_ view: RoomBoardView, coordinator: ()) { view.stop() }
}

final class RoomBoardView: UIView {
    var visit: (String) -> Void = { _ in }
    var ready: () -> Void = {}
    /// The view stepped back, or came home by itself.
    var stepped: (Bool) -> Void = { _ in }

    /// Everything a picture of the board is made of.
    private struct Shot: Equatable {
        /// Whose room, and which term's.
        let room: String
        let scene: Room.Scene
        let around: Room.Around
        let sky: Sky
    }

    private let backdrop = BackdropView()
    /// The drawing: a point to a cell, from the room's back corner. The camera moves and sizes it.
    private let world = CALayer()
    private let floors = CALayer()
    private let room = CALayer()
    private let falling = CALayer()
    private let above = CALayer()

    private var play: Room.Play?
    private var home: Room.Home?
    /// The last shot asked for, and the one on the glass.
    private var wanted: Shot?
    private var shown: Shot?
    private var painting = false
    private let painter = Painter()

    private var board: Room.Board?
    private var camera = Room.Camera(k: 1, x: 0, y: 0)
    private var drift: (way: Room.Drift, since: CFTimeInterval)?
    private var clock: CADisplayLink?
    /// The view as it opens, not moved by a finger yet: it follows the screen's size.
    private var resting = true
    private var away = false

    private var hand = Room.Hand()
    private var names: [UITouch: Int] = [:]
    private var next = 0
    private var holding: Task<Void, Never>?
    /// Where a finger holds the picked piece now.
    private var sliding: (from: Room.Standing, at: Room.Dot, fits: Bool)?

    private var still: Bool { UIAccessibility.isReduceMotionEnabled }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isMultipleTouchEnabled = true
        clipsToBounds = true
        addSubview(backdrop)
        world.anchorPoint = .zero
        for part in [world, floors, room, falling, above] { part.actions = Self.sudden }
        [floors, room, falling, above].forEach(world.addSublayer)
        layer.addSublayer(world)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    /// Nothing on the board fades or slides unless it is told to.
    private static let sudden: [String: any CAAction] = ["position", "bounds", "transform", "contents", "sublayers", "hidden", "opacity"].reduce(into: [:]) { $0[$1] = NSNull() }

    func stop() {
        clock?.invalidate()
        clock = nil
        holding?.cancel()
    }

    // MARK: What is shown

    func show(_ play: Room.Play, _ scene: Room.Scene, _ home: Room.Home, away: Bool) {
        if play !== self.play { letGo() }
        self.play = play
        self.home = home
        // Locked, turned, stepped or put away with a finger still on it: that finger has let go of it.
        if let sliding, play.slider != sliding.from { letGo() }
        ask(sliding == nil ? scene : slid(play) ?? scene, home)
        if away != self.away { step(back: away) }
    }

    private func slid(_ play: Room.Play) -> Room.Scene? {
        guard let home else { return nil }
        return play.scene(person: RoomCast.whole(home.owner.look), icons: Art.sprites, sliding: sliding.map { ($0.at, $0.fits) })
    }

    private func ask(_ scene: Room.Scene, _ home: Room.Home) {
        let name = home.mine && home.keptOn == nil ? "" : "\(home.owner.handle) \(home.keptOn ?? "")"
        let shot = Shot(room: name, scene: scene, around: Room.Around(home, plain: SkyArt.kept.plain, person: RoomCast.whole), sky: home.sky)
        if shot == wanted { return }
        wanted = shot
        start()
    }

    /// Nothing is painted before the board has a size: that says how fine.
    private func start() {
        if !painting, bounds.width > 0, wanted != shown { Task { await paint() } }
    }

    /// One picture at a time, and always the newest: what a slide passed over meanwhile is not painted.
    private func paint() async {
        if painting { return }
        painting = true
        defer { painting = false }
        while let shot = wanted, shot != shown {
            let grain = grain(shot)
            let made = await painter.paint(shot.scene, shot.around, grain: grain, heads: RoomCast.heads(shot.around))
            put(shot, made)
        }
    }

    /// Pixels to a cell: as many as the screen has for one when the room is at rest, in pairs, since a piece is drawn twice as fine as the room.
    private func grain(_ shot: Shot) -> Int {
        let k = Room.fit(Room.Size(w: bounds.width, h: bounds.height), Room.World(shot.scene.layout))
        return min(6, max(4, Int((k * traitCollection.displayScale / 2).rounded()) * 2))
    }

    private func put(_ shot: Shot, _ made: Painter.Made) {
        let was = shown
        shown = shot
        if was?.scene.see != shot.scene.see, was?.room == shot.room, !still {
            // The loft fades out of the way and back.
            let fade = CATransition()
            fade.duration = 0.16
            room.add(fade, forKey: "see")
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        lay(made.room, on: room)
        falling.isHidden = made.falling.isEmpty
        if let first = made.falling.first {
            lay(first, on: falling)
            fall(made.falling)
        } else {
            falling.removeAnimation(forKey: "fall")
        }
        if was?.around != shot.around {
            fill(floors, made.floors)
            fill(above, made.above)
        }
        backdrop.show(look: shot.around.hall, depth: Int(shot.around.depth * Room.tile), under: shot.around.under, homes: Set(shot.around.below.keys), sky: shot.sky, still: still)
        CATransaction.commit()
        settle(was)
        if was == nil { ready() }
        if was?.scene.standing.map(\.itemId) != shot.scene.standing.map(\.itemId) { UIAccessibility.post(notification: .layoutChanged, argument: nil) }
    }

    private func lay(_ sheet: Painter.Picture, on layer: CALayer) {
        layer.contents = sheet.image
        layer.anchorPoint = .zero
        layer.frame = sheet.frame
        layer.magnificationFilter = .nearest
        layer.minificationFilter = .linear
    }

    private func fill(_ layer: CALayer, _ sheets: [Painter.Picture]) {
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        for sheet in sheets {
            let part = CALayer()
            part.actions = Self.sudden
            lay(sheet, on: part)
            layer.addSublayer(part)
        }
    }

    /// Snow, rain or leaves past the window, in four hard steps.
    private func fall(_ frames: [Painter.Picture]) {
        falling.removeAnimation(forKey: "fall")
        if still { return }
        let fall = CAKeyframeAnimation(keyPath: "contents")
        fall.values = frames.map(\.image)
        fall.calculationMode = .discrete
        fall.duration = 2.4
        fall.repeatCount = .infinity
        // It goes on when the app has been away, and starts where the picture before it was.
        fall.isRemovedOnCompletion = false
        fall.timeOffset = CACurrentMediaTime().truncatingRemainder(dividingBy: 2.4)
        falling.add(fall, forKey: "fall")
    }

    // MARK: The view

    override func layoutSubviews() {
        super.layoutSubviews()
        backdrop.frame = bounds
        if shown != nil { settle(shown) }
        start()
    }

    /// The board for the shot on the glass. A new size keeps the view where it was, a new room has it travel there.
    private func settle(_ was: Shot?) {
        guard let shown, bounds.width > 0 else { return }
        let around = shown.around
        let made = Room.Board(
            screen: Room.Size(w: bounds.width, h: bounds.height), layout: shown.scene.layout, floor: around.floor, under: around.under,
            bounds: World.bounds(around.hall, depth: Int(around.depth * Room.tile), under: around.under), horizon: Double(World.horizon)
        )
        let old = board
        board = made
        if old == made, was?.room == shown.room { return }
        guard let old, let was else {
            // Come from another floor of the building a moment ago, the view starts from there.
            let last = Room.Lately.floor(now: CACurrentMediaTime())
            Room.Lately.leave(around.floor, now: CACurrentMediaTime())
            camera = still ? made.home : made.start(from: last, to: around.floor)
            place()
            if camera != made.home { travel(to: made.home, 0.7) }
            return
        }
        if was.room != shown.room {
            Room.Lately.leave(around.floor, now: CACurrentMediaTime())
            let from = made.onward(camera.corner(old.world), camera.k, from: was.around.floor, to: around.floor)
            (away, resting) = (false, true)
            stepped(false)
            if still { land(made.home) } else {
                camera = from
                place()
                travel(to: made.home, 0.7)
            }
        } else if away {
            land(made.away)
        } else if resting {
            land(made.home)
        } else {
            // The same place in the room stays in the middle of the screen.
            let middle = camera.under(Room.Dot(x: old.screen.w / 2, y: old.screen.h / 2), old.world)
            land(made.clamped(Room.Camera(k: camera.k, x: made.screen.w / 2 - (middle.x + made.world.ox) * camera.k, y: made.screen.h / 2 - (middle.y + made.world.oy) * camera.k)))
        }
    }

    private func land(_ camera: Room.Camera) {
        drift = nil
        self.camera = camera
        place()
    }

    private func place() {
        guard let board else { return }
        let corner = camera.corner(board.world)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        world.setAffineTransform(CGAffineTransform(a: camera.k, b: 0, c: 0, d: camera.k, tx: corner.x, ty: corner.y))
        CATransaction.commit()
        backdrop.place(corner: CGPoint(x: corner.x, y: corner.y), scale: camera.k)
    }

    private func travel(to: Room.Camera, _ seconds: Double) {
        if still { land(to) } else { go(.travel(from: camera, to: to, seconds: seconds)) }
    }

    private func go(_ way: Room.Drift) {
        drift = (way, CACurrentMediaTime())
        if clock == nil {
            let made = CADisplayLink(target: Beat(self), selector: #selector(Beat.tick))
            made.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
            made.add(to: .main, forMode: .common)
            clock = made
        }
        clock?.isPaused = false
    }

    /// Holds the board loosely, so the clock does not keep it from going away.
    private final class Beat {
        weak var view: RoomBoardView?
        init(_ view: RoomBoardView) { self.view = view }
        @MainActor @objc func tick(_ clock: CADisplayLink) { if let view { view.tick(clock.targetTimestamp) } else { clock.invalidate() } }
    }

    private func tick(_ now: CFTimeInterval) {
        guard let drift, let board else {
            clock?.isPaused = true
            return
        }
        let at = drift.way.at(max(0, now - drift.since), board)
        camera = at.camera
        place()
        if at.done {
            self.drift = nil
            clock?.isPaused = true
        }
    }

    private func step(back: Bool) {
        away = back
        guard let board else { return }
        resting = true
        travel(to: back ? board.away : board.home, 0.5)
    }

    // MARK: Fingers

    private func dot(_ touch: UITouch) -> Room.Dot {
        let at = touch.location(in: self)
        return Room.Dot(x: at.x, y: at.y)
    }

    /// What is under a point of the screen.
    private func under(_ point: Room.Dot) -> Room.Touch? {
        guard let board, let shown else { return nil }
        // A thumb's worth of slack round a small piece, in cells: the same on the screen however near the view is.
        return Room.touch(camera.under(point, board.world), shown.scene, homes: Set(shown.around.below.keys), slack: min(8, 12 / camera.k))
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        // A finger stops a view that runs on. One on its way to a room gets there, unless the finger takes it along.
        var caught = false
        if case .flick? = drift?.way {
            drift = nil
            caught = true
        }
        for touch in touches {
            next += 1
            names[touch] = next
            let at = dot(touch), on = away ? nil : under(at)
            hand.down(next, at, onPiece: play?.slider.map { on == .piece($0.itemId) } ?? false, caught: caught)
            wait(on)
        }
    }

    /// Held a moment on a piece of their own that is not in hand yet, it is picked up and goes along.
    private func wait(_ on: Room.Touch?) {
        holding?.cancel()
        guard case .piece(let id)? = on, let play, play.view?.mine == true, play.view?.own != nil, hand.resting != nil else { return }
        holding = Task { [weak self] in
            try? await Task.sleep(for: .seconds(Room.Hand.hold))
            guard let self, !Task.isCancelled, self.hand.resting != nil else { return }
            play.pick(id)
            if play.slider != nil {
                self.hand.grab()
                Native.feel("thud")
            }
        }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        let moved = touches.compactMap { touch in names[touch].map { (id: $0, at: dot(touch)) } }
        guard let time = touches.first?.timestamp, let means = hand.move(moved, time) else { return }
        holding?.cancel()
        mean(means)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        holding?.cancel()
        for touch in touches { if let id = names.removeValue(forKey: touch), let means = hand.up(id, touch.timestamp) { mean(means) } }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        holding?.cancel()
        names = [:]
        if let means = hand.cancel() { mean(means) }
    }

    private func mean(_ means: Room.Hand.Means) {
        guard let board else { return }
        switch means {
        case .view(let dx, let dy, let by, let at):
            resting = false
            drift = nil
            camera = pulled(by == 1 ? camera : board.zoomed(camera, by: by, at: at), dx, dy)
            place()
            // Pinched nearer from across the street, the view is the player's own again.
            if away, camera.k > board.away.k * 1.15 {
                away = false
                stepped(false)
            }
        case .letGo(let dx, let dy):
            go(.flick(from: camera, dx: dx, dy: dy))
        case .tap(let point):
            tap(point)
        case .slide(let gone):
            slide(gone)
        case .drop(let gone):
            slide(gone)
            let at = sliding?.at
            sliding = nil
            if let at { play?.drop(at: at) }
            refresh()
        case .back:
            letGo()
        }
    }

    /// The view moved by a finger: past an edge it follows less and less.
    private func pulled(_ camera: Room.Camera, _ dx: Double, _ dy: Double) -> Room.Camera {
        guard let board else { return camera }
        let reach = board.reach(camera.k)
        func along(_ at: Double, _ by: Double, _ edge: ClosedRange<Double>, _ side: Double) -> Double {
            let over = at > edge.upperBound ? at - edge.upperBound : at < edge.lowerBound ? edge.lowerBound - at : 0
            let out = (at >= edge.upperBound && by > 0) || (at <= edge.lowerBound && by < 0)
            return at + by * (out ? 0.55 * pow(max(0, 1 - over / side), 2) : 1)
        }
        return Room.Camera(k: camera.k, x: along(camera.x, dx, reach.x, board.screen.w), y: along(camera.y, dy, reach.y, board.screen.h))
    }

    private func tap(_ point: Room.Dot) {
        let on = under(point)
        if away {
            // From across the street a friend's windows are a door, and anything else is the way back in.
            if let on, case .floor = on, let friend = play?.tap(on) { return visit(friend) }
            stepped(false)
            return step(back: false)
        }
        guard let on, let play else { return }
        if let friend = play.tap(on) { visit(friend) }
    }

    private func slide(_ gone: Room.Dot) {
        guard let play, let view = play.view, let from = sliding?.from ?? play.slider else { return }
        let next = Room.slide(view.layout, view.standing, from, by: Room.shift(from.surface, gone.x / camera.k, gone.y / camera.k))
        let was = sliding.map(\.at) ?? Room.Dot(x: from.x, y: from.y)
        // A tick for every step it passes.
        if next.at != was { Native.feel("pick") }
        if sliding != nil, next.at == was, next.fits == sliding?.fits { return }
        sliding = (from, next.at, next.fits)
        refresh()
    }

    /// Whatever a finger held is where it was again.
    private func letGo() {
        guard sliding != nil else { return }
        sliding = nil
        refresh()
    }

    private func refresh() {
        guard let play, let home = play.view, let scene = slid(play) else { return }
        ask(scene, home)
    }

    // MARK: Read out

    override var accessibilityElements: [Any]? {
        get { parts() }
        set {}
    }

    /// Everything on the board that can be tapped, for VoiceOver: the pieces, the corkboard, the stamps and the friends' floors.
    private func parts() -> [Any] {
        guard let board, let shown, let play, let view = play.view else { return [] }
        let scene = shown.scene
        func part(_ says: String, _ at: Room.Dot, _ w: Double, _ h: Double, _ touch: Room.Touch, on: Bool = false) -> UIAccessibilityElement {
            let part = RoomPart(accessibilityContainer: self)
            part.accessibilityLabel = says
            part.accessibilityTraits = on ? [.button, .selected] : .button
            part.accessibilityFrameInContainerSpace = CGRect(x: camera.x + (board.world.ox + at.x) * camera.k, y: camera.y + (board.world.oy + at.y) * camera.k, width: w * camera.k, height: h * camera.k)
            part.press = { [weak self] in
                guard let self else { return }
                if let friend = play.tap(touch) { self.visit(friend) }
            }
            return part
        }
        let wall = Room.Plane.long(Room.Dot(x: 0, y: -Room.wallH))
        var parts = scene.standing.compactMap { one -> UIAccessibilityElement? in
            guard one.surface != .board, let item = view.item(one.itemId), let art = scene.art[one.itemId] else { return nil }
            let on = scene.picked == one.itemId
            if one.surface == .wall {
                let at = wall.on(one.x * Room.tile, one.y * Room.tile)
                return part(item.name, at, one.w * Room.tile, one.h * Room.tile + one.w * Room.halfH, .piece(one.itemId), on: on)
            }
            let box = Room.box(one, art)
            return part(item.name, Room.Dot(x: box.left, y: box.top), box.w, box.h, .piece(one.itemId), on: on)
        }
        parts.append(part("Corkboard", wall.on(Room.board.x * Room.tile, Room.board.y * Room.tile), Room.board.w * Room.tile, 40, .corkboard))
        let short = Room.Plane.short(Room.Dot(x: 0, y: -Room.wallH))
        for (n, stamp) in view.stamps.prefix(scene.stamps.count).enumerated() {
            let box = Room.stampBox(n, scene.layout), at = short.on(box.x + box.w, box.y)
            parts.append(part("Stamp from @\(stamp.by.handle)", at, box.w, box.h + 7, .stamp(n), on: scene.stamps[n].picked))
        }
        for friend in view.neighbors where friend.floor > view.storey {
            let down = friend.floor - view.storey, left = Room.project(0, scene.layout.floorRows)
            let says = "@\(friend.card.handle)'s room, floor \(friend.floor) under yours" + (friend.lit ? ", played today" : "")
            parts.append(part(says, Room.Dot(x: left.x, y: left.y + Double(down - 1) * Room.storey), Room.cols * Room.tile, Room.storey, .floor(down)))
        }
        return parts
    }
}

/// One thing on the board, as VoiceOver finds it.
private final class RoomPart: UIAccessibilityElement {
    var press: () -> Void = {}

    override func accessibilityActivate() -> Bool {
        press()
        return true
    }
}

// MARK: Painting

/// Paints away from the main thread, and keeps what a slide does not change: the walls and the floor, and the building round the room.
private actor Painter {
    /// A sheet as a picture, and where it goes, in cells from the room's back corner.
    struct Picture: @unchecked Sendable {
        let image: CGImage
        let frame: CGRect
    }

    struct Made: Sendable {
        let room: Picture
        let falling: [Picture]
        let floors: [Picture]
        let above: [Picture]
    }

    private var walls: (of: Room.Scene, grain: Int, sheet: Room.Sheet)?
    private var building: (of: Room.Around, floors: [Picture], above: [Picture])?

    func paint(_ scene: Room.Scene, _ around: Room.Around, grain: Int, heads: [String?: Room.Cells]) -> Made {
        let bare = scene.bare
        if walls?.of != bare || walls?.grain != grain { walls = (bare, grain, Room.shell(scene, scale: grain)) }
        if building?.of != around {
            let made = Room.paint(around) { heads[$0] }
            building = (around, made.floors.compactMap(Self.picture), made.above.compactMap(Self.picture))
        }
        let made = Room.paint(scene, scale: grain, shell: walls?.sheet)
        return Made(room: Self.picture(made.sheet) ?? Self.nothing, falling: made.falling.compactMap(Self.picture), floors: building?.floors ?? [], above: building?.above ?? [])
    }

    private static func picture(_ sheet: Room.Sheet) -> Picture? {
        let bytes = sheet.dots.withUnsafeBytes { Data($0) }
        guard let data = CGDataProvider(data: bytes as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB), let image = CGImage(
            width: sheet.w, height: sheet.h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: sheet.w * 4, space: space,
            // 0xAARRGGBB as the phone keeps it in memory, multiplied already.
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
            provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
        ) else { return nil }
        let scale = Double(sheet.scale)
        return Picture(image: image, frame: CGRect(x: sheet.from.x, y: sheet.from.y, width: Double(sheet.w) / scale, height: Double(sheet.h) / scale))
    }

    private static let nothing: Picture = picture(Room.Sheet(from: Room.Dot(x: 0, y: 0), w: 1, h: 1, scale: 1))!
}

/// The people of the rooms, worked out once each: whoever lives there on the room's own pixels, and a friend's head at a window.
@MainActor
enum RoomCast {
    private static var people: [String?: Room.Cells] = [:]
    private static var faces: [String?: Room.Cells] = [:]

    static func whole(_ look: String?) -> Room.Cells? {
        if let known = people[look] { return known }
        let made = Room.Cells(Cast.person(look).picture(.room))
        people[look] = made
        return made
    }

    static func heads(_ around: Room.Around) -> [String?: Room.Cells] {
        for friend in [around.below, around.above].flatMap(\.values) where faces[friend.look] == nil { faces[friend.look] = Room.head(Cast.person(friend.look).picture(.room)) }
        return faces
    }
}

extension Room {
    /// The floor of the last room the player looked at, for a moment: a screen opened from a tap on a friend's
    /// floor, or on the way home, sets off from there.
    @MainActor
    enum Lately {
        private static var last: (floor: Int, at: Double)?

        static func floor(now: Double) -> Int? { last.flatMap { now - $0.at < 4 ? $0.floor : nil } }
        static func leave(_ floor: Int, now: Double) { last = (floor, now) }
    }
}
