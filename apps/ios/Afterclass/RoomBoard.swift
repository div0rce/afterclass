// The room on the glass (docs/IOS.md §1g): the hall and the sky behind it, friends' floors under it, the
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
    /// A page of the app: a door on the street.
    let open: (String) -> Void
    /// The first picture is on the screen.
    let ready: () -> Void

    func makeUIView(context: Context) -> RoomBoardView { RoomBoardView() }

    func updateUIView(_ view: RoomBoardView, context: Context) {
        view.visit = visit
        view.open = open
        view.ready = ready
        view.stepped = { away = $0 }
        view.show(play, scene, home, waiting: play.waits, away: away)
    }

    static func dismantleUIView(_ view: RoomBoardView, coordinator: ()) { view.stop() }
}

final class RoomBoardView: UIView {
    var visit: (String) -> Void = { _ in }
    var open: (String) -> Void = { _ in }
    var ready: () -> Void = {}
    /// The view stepped back, or came home by itself.
    var stepped: (Bool) -> Void = { _ in }

    private let backdrop = BackdropView()
    /// The drawing: a point to a cell, from the room's back corner. The camera moves and sizes it.
    private let world = CALayer()
    private let floors = CALayer()
    private let room = CALayer()
    private let falling = CALayer()
    private let above = CALayer()
    /// Each thing that opens something, catching the light in its turn.
    private let glints = CALayer()
    private let counts = CALayer()

    private var play: Room.Play?
    private var home: Room.Home?
    /// The last shot asked for, and the one on the glass.
    private var wanted: Room.Shot?
    private var shown: Room.Shot?
    private var painting = false
    private var waiting = Room.Waiting()
    /// The room the glints were painted for.
    private var glinting: Room.Scene?
    private let painter = RoomPainter()

    private var board: Room.Board?
    private var camera = Room.Camera(k: 1, x: 0, y: 0)
    private var drift: (way: Room.Drift, since: CFTimeInterval)?
    private var clock: CADisplayLink?
    /// The view as it opens, not moved by a finger yet: it follows the screen's size.
    private var resting = true
    private var away = false

    private var hand = Room.Hand()
    private var names: [UITouch: Int] = [:]
    private var fingers = 0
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
        for part in [world, floors, room, falling, above, glints, counts] { part.actions = Self.sudden }
        [floors, room, falling, glints, counts, above].forEach(world.addSublayer)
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

    func show(_ play: Room.Play, _ scene: Room.Scene, _ home: Room.Home, waiting: Room.Waiting, away: Bool) {
        if play !== self.play { letGo() }
        self.play = play
        self.home = home
        // Locked, turned, stepped or put away with a finger still on it: that finger has let go of it.
        if let sliding, play.slider != sliding.from { letGo() }
        ask(sliding == nil ? scene : slid(play) ?? scene, home)
        if waiting != self.waiting {
            self.waiting = waiting
            count()
        }
        if away != self.away { step(back: away) }
    }

    private func slid(_ play: Room.Play) -> Room.Scene? {
        guard let home else { return nil }
        return play.scene(person: RoomCast.whole(home.owner.look), icons: Art.sprites, flyer: RoomCast.flyer, sliding: sliding.map { ($0.at, $0.fits) })
    }

    private func ask(_ scene: Room.Scene, _ home: Room.Home) {
        let shot = Room.Shot(home, scene, Room.Around(home, plain: SkyArt.kept.plain, person: RoomCast.whole))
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
        // What is asked for while the glints are painted starts nothing of its own, so it is looked for again after them.
        repeat {
            while let shot = wanted, shot != shown {
                // The sun and the moon are not in the picture, so nothing is painted for them.
                if shown?.painted(as: shot) == true {
                    shown = shot
                    outside(shot)
                    continue
                }
                let grain = grain(shot)
                let made = await painter.paint(shot.scene, shot.around, grain: grain, heads: RoomCast.heads(shot.around))
                put(shot, made)
            }
            await glint()
        } while wanted != shown
    }

    /// Pixels to a cell: as many as the screen has for one when the room is at rest, in pairs, since a piece is drawn twice as fine as the room.
    private func grain(_ shot: Room.Shot) -> Int {
        let k = Room.fit(Room.Size(w: bounds.width, h: bounds.height), Room.World(shot.scene.layout))
        return min(6, max(4, Int((k * traitCollection.displayScale / 2).rounded()) * 2))
    }

    private func put(_ shot: Room.Shot, _ made: RoomPainter.Made) {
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
        outside(shot)
        // A glint is of the room it was painted over.
        var bare = shot.scene
        bare.things?.lit = nil
        if bare != glinting {
            glints.sublayers?.forEach { $0.removeFromSuperlayer() }
            glinting = nil
        }
        calm()
        count()
        CATransaction.commit()
        settle(was)
        if was == nil { ready() }
        if was?.scene.standing.map(\.itemId) != shot.scene.standing.map(\.itemId) { UIAccessibility.post(notification: .layoutChanged, argument: nil) }
    }

    // MARK: The things that open something

    /// Painted once the room is up and nothing newer is asked for: the picture of each with a line round it, shown
    /// over the room for a moment in its turn.
    private func glint() async {
        guard var scene = shown?.scene, let shot = shown, shot == wanted else { return }
        scene.things?.lit = nil
        guard scene != glinting else { return }
        let made: [(Door.Place, RoomPainter.Picture)] = still ? [] : await painter.glints(scene, grain: grain(shot))
        // The room went on meanwhile: the loop that called this paints it, and comes back here.
        guard shot == wanted else { return }
        glinting = scene
        glints.sublayers?.forEach { $0.removeFromSuperlayer() }
        for (place, picture) in made {
            let part = CALayer()
            part.actions = Self.sudden
            part.name = place.rawValue
            part.opacity = 0
            lay(picture, on: part)
            let turn = CAKeyframeAnimation(keyPath: "opacity")
            (turn.values, turn.keyTimes) = ([0, 1, 0], [0, 0.01, 0.04, 1])
            turn.calculationMode = .discrete
            turn.duration = 10
            turn.timeOffset = 10 - Double(Room.things.firstIndex(of: place) ?? 0)
            turn.repeatCount = .infinity
            turn.isRemovedOnCompletion = false
            part.add(turn, forKey: "turn")
            glints.addSublayer(part)
        }
        calm()
    }

    /// The one whose row is open keeps its line, and waits for no turn. None has one while a piece is in hand.
    private func calm() {
        let things = shown?.scene.things
        glints.isHidden = things == nil || things?.busy == true
        glints.sublayers?.forEach { $0.isHidden = $0.name == things?.lit?.rawValue }
    }

    /// What waits at the laptop and the window, over the hour's light: the same color all day.
    private func count() {
        counts.sublayers?.forEach { $0.removeFromSuperlayer() }
        guard let scene = shown?.scene, let things = scene.things, !things.busy else { return }
        for place in Room.things {
            let n = waiting.at(place)
            guard n > 0, let at = Room.count(place, scene) else { continue }
            let picture = Self.pill(Room.Waiting.many(n)), part = CALayer()
            part.actions = Self.sudden
            part.contents = picture.cgImage
            part.frame = CGRect(x: at.x - picture.size.width / 2, y: at.y - picture.size.height / 2, width: picture.size.width, height: picture.size.height)
            counts.addSublayer(part)
        }
    }

    /// A count in a pill, in cells of the room, fine enough for the nearest view.
    private static func pill(_ text: String) -> UIImage {
        let words = NSAttributedString(string: text, attributes: [.font: UIFont.systemFont(ofSize: 7, weight: .heavy), .foregroundColor: UIColor(Look.ink)])
        let size = words.size(), whole = CGSize(width: max(11, size.width.rounded(.up) + 6), height: 11)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 12
        return UIGraphicsImageRenderer(size: whole, format: format).image { _ in
            UIColor(Look.ink).setFill()
            UIBezierPath(roundedRect: CGRect(origin: .zero, size: whole), cornerRadius: 5.5).fill()
            UIColor(Look.paper).setFill()
            UIBezierPath(roundedRect: CGRect(x: 1, y: 1, width: whole.width - 2, height: 9), cornerRadius: 4.5).fill()
            words.draw(at: CGPoint(x: (whole.width - size.width) / 2, y: (whole.height - size.height) / 2))
        }
    }

    private func outside(_ shot: Room.Shot) {
        backdrop.show(look: shot.around.hall, depth: Int(shot.around.depth * Room.tile), under: shot.around.under, homes: Set(shot.around.below.keys), post: shot.post, sky: shot.sky, still: still)
    }

    private func lay(_ sheet: RoomPainter.Picture, on layer: CALayer) {
        layer.contents = sheet.image
        layer.anchorPoint = .zero
        layer.frame = sheet.frame
        layer.magnificationFilter = .nearest
        layer.minificationFilter = .linear
    }

    private func fill(_ layer: CALayer, _ sheets: [RoomPainter.Picture]) {
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        for sheet in sheets {
            let part = CALayer()
            part.actions = Self.sudden
            lay(sheet, on: part)
            layer.addSublayer(part)
        }
    }

    /// Snow, rain or leaves past the window, in four hard steps.
    private func fall(_ frames: [RoomPainter.Picture]) {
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
    private func settle(_ was: Room.Shot?) {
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
            fingers += 1
            names[touch] = fingers
            let at = dot(touch), on = away ? nil : under(at)
            hand.down(fingers, at, onPiece: play?.slider.map { on == .piece($0.itemId) } ?? false, caught: caught)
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
            camera = board.pulled(camera, dx: dx, dy: dy, by: by, at: at)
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

    private func tap(_ point: Room.Dot) {
        let on = under(point)
        if away {
            if let door = street(point) {
                Native.feel("tap")
                return open(door.path)
            }
            // From across the street a friend's windows are a door, and anything else is the way back in.
            if let on, case .floor = on, let friend = play?.tap(on) { return visit(friend) }
            stepped(false)
            return step(back: false)
        }
        guard let on, let play else { return }
        if let friend = play.tap(on) { visit(friend) }
    }

    /// The bus stop or the campus board, from the player's own room.
    private func street(_ point: Room.Dot) -> Door? {
        guard let board, let shown, let play, play.opens else { return nil }
        return Room.street(at: camera.under(point, board.world), shown.around.hall.lot, depth: shown.around.depth, under: shown.around.under, play.on, scale: camera.k)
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
        func part(_ says: String, _ at: Room.Dot, _ w: Double, _ h: Double, _ touch: Room.Touch, on: Bool = false, door: Door? = nil) -> UIAccessibilityElement {
            let part = RoomPart(accessibilityContainer: self)
            part.accessibilityLabel = says
            part.accessibilityTraits = on ? [.button, .selected] : .button
            part.accessibilityFrameInContainerSpace = CGRect(x: camera.x + (board.world.ox + at.x) * camera.k, y: camera.y + (board.world.oy + at.y) * camera.k, width: w * camera.k, height: h * camera.k)
            part.press = { [weak self] in
                guard let self else { return }
                if let door { return self.open(door.path) }
                if let friend = play.tap(touch) { self.visit(friend) }
            }
            return part
        }
        let wall = Room.Plane.long(Room.Dot(x: 0, y: -Room.wallH))
        // From across the street: its two doors, and the friends' floors. Everything in the room is too small to press.
        let street = away && play.opens ? Room.street(shown.around.hall.lot, depth: shown.around.depth, under: shown.around.under, play.on, scale: camera.k) : []
        let doors = street.map { door, box in part("\(Door.names[door.place] ?? ""): \(door.label)", Room.Dot(x: box.left, y: box.top), box.w, box.h, .thing(door.place), door: door) }
        let things = scene.things.map { !$0.busy } ?? false
        func thing(_ place: Door.Place, _ at: Room.Dot, _ w: Double, _ h: Double) -> UIAccessibilityElement {
            part(Room.says(place, play.on, play.waits), at, w, h, .thing(place), on: play.openPlace == place)
        }
        var parts = doors + scene.standing.compactMap { one -> UIAccessibilityElement? in
            guard one.surface != .board, let item = view.item(one.itemId), let art = scene.art[one.itemId] else { return nil }
            let on = scene.picked == one.itemId
            if one.surface == .wall {
                let at = wall.on(one.x * Room.tile, one.y * Room.tile)
                return part(item.name, at, one.w * Room.tile, one.h * Room.tile + one.w * Room.halfH, .piece(one.itemId), on: on)
            }
            let box = Room.box(one, art)
            if things, one.itemId == Door.laptop { return thing(.laptop, Room.Dot(x: box.left, y: box.top), box.w, box.h) }
            return part(item.name, Room.Dot(x: box.left, y: box.top), box.w, box.h, .piece(one.itemId), on: on)
        }
        let cork = wall.on(Room.board.x * Room.tile, Room.board.y * Room.tile)
        if things {
            let spots = Room.stands(scene)
            parts.append(thing(.board, cork, Room.board.w * Room.tile, 40))
            parts.append(thing(.window, wall.on(Room.window.x * Room.tile, Room.window.y * Room.tile), Room.window.w * Room.tile, 48))
            if let at = spots.laptop.map(Room.laptopBox) { parts.append(thing(.laptop, Room.Dot(x: at.left, y: at.top), at.w, at.h)) }
            if scene.person != nil, let at = spots.person.map(Room.personBox) { parts.append(thing(.you, Room.Dot(x: at.left, y: at.top), at.w, at.h)) }
        } else {
            parts.append(part("Corkboard", cork, Room.board.w * Room.tile, 40, .corkboard))
        }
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
private actor RoomPainter {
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

    /// Each thing that opens something, as it looks while it catches the light.
    func glints(_ scene: Room.Scene, grain: Int) -> [(Door.Place, Picture)] {
        if walls?.of != scene.bare || walls?.grain != grain { walls = (scene.bare, grain, Room.shell(scene, scale: grain)) }
        let under = Room.paint(scene, scale: grain, shell: walls?.sheet).sheet
        return Room.glints(scene, over: under, scale: grain, shell: walls?.sheet).compactMap { place, sheet in Self.picture(sheet).map { (place, $0) } }
    }

    private static func picture(_ sheet: Room.Sheet) -> Picture? {
        guard let image = CGImage.dots(sheet.dots, w: sheet.w, h: sheet.h) else { return nil }
        let scale = Double(sheet.scale)
        return Picture(image: image, frame: CGRect(x: sheet.from.x, y: sheet.from.y, width: Double(sheet.w) / scale, height: Double(sheet.h) / scale))
    }

    private static let nothing: Picture = picture(Room.Sheet(from: Room.Dot(x: 0, y: 0), w: 1, h: 1, scale: 1))!
}

extension CGImage {
    /// Dots as `Room.Sheet` keeps them: 0xAARRGGBB, multiplied already.
    static func dots(_ dots: [UInt32], w: Int, h: Int) -> CGImage? {
        guard w > 0, h > 0, dots.count == w * h, let data = CGDataProvider(data: dots.withUnsafeBytes { Data($0) } as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return CGImage(
            width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
            provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
        )
    }
}

/// The people of the rooms, worked out once each: whoever lives there on the room's own pixels, and a friend's head at a window.
@MainActor
enum RoomCast {
    private static var people: [String?: Room.Cells] = [:]
    private static var faces: [String?: Room.Cells] = [:]

    private static var shelf: [String: UIImage] = [:]

    /// A piece by itself, from the side it is sold with.
    static func shelved(_ id: String, _ drawing: Room.Drawing) -> UIImage {
        if let known = shelf[id] { return known }
        let cells = drawing.side(0).cells
        let dots = cells.at.map { Int($0) < cells.palette.count ? 0xFF00_0000 | cells.palette[Int($0)] : 0 }
        let made = CGImage.dots(dots, w: cells.w, h: cells.h).map { UIImage(cgImage: $0) } ?? UIImage()
        shelf[id] = made
        return made
    }

    /// Something on campus, as its flyer on the corkboard has it.
    static func flyer(_ door: Door) -> Room.Things.Flyer? {
        let wears = Art.room(door.room)
        return Room.Things.Flyer(icon: Art.sprites[wears.icon] ?? [], color: wears.color, ink: wears.ink)
    }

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
