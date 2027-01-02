// What a player does in a room, without a screen (docs/ROOM.md, apps/web/src/platform/room.tsx): what is
// picked, what is being tried, which row is open, which keys the dock holds and what each of them asks the
// server. A move shows at once and is asked for after, one at a time in the order they were made; the
// server still decides, and one it refuses is undone here with its reason. Only Foundation, so the checks
// play a whole evening of decorating against a made-up server.
import Foundation
import Observation

/// The app's line to the server, as a room uses it. `API` is the real one.
@MainActor
protocol RoomLine: AnyObject {
    func get<Answer: Decodable>(_ path: String) async throws -> Answer
    func send<Answer: Decodable>(_ method: String, _ path: String, body: (any Encodable)?, headers: [String: String]) async throws -> Answer
}

extension Room {
    static let marks = ["star", "heart", "bolt", "crown", "flame", "snow"]
    static let inks: [String: UInt32] = ["star": 0xFFD635, "heart": 0xFF4D8F, "bolt": 0x51E9F4, "crown": 0xFF7A1A, "flame": 0xF0384C, "snow": 0xC2FBFF]
    static let doors: [Entry: (label: String, icon: String)] = [.friends: ("Friends", "heart"), .campus: ("Campus", "eye"), .nobody: ("Nobody", "lock")]
    static let growths: [Expansion: String] = [.loft: "Loft", .nook: "Desk nook"]

    /// The one row that opens where the dock was.
    enum Row: Hashable { case pieces, paint, door, grow, pins, stamps, kept, here, place(Door.Place) }

    /// What a key does.
    enum Act: Hashable {
        case leave, open(Row), turn, lift, away, lock, buy, spend, back, done, takeDown, stamp, now
        /// Another room: a friend's, or the player's own.
        case visit(String), home
        case insta(String)
    }

    /// A key of the dock. The dock is five places wide on every screen of the room, so a key does not move
    /// when the keys beside it change.
    struct DockKey: Hashable {
        enum Way: Hashable { case ne, se, sw, down }

        let label: String
        let icon: String
        /// Its place, 1 to 5, and how many it takes up.
        let at: Int
        var span = 1
        let act: Act
        /// The one key the dock is for.
        var go = false
        /// Which way the arrow points.
        var way: Way?
        var count = 0
        /// The very first key a new player should press.
        var first = false
        var ink: UInt32?
        var off = false
        /// Drawn as this many tickets in place of the icon; 0 is "Free".
        var price: Int?
        /// Read out in place of the label, where the label is too short to say it.
        var says: String?
    }

    /// The line over the keys.
    struct Say: Equatable {
        var text = ""
        var small = ""
        var bad = false
    }

    @MainActor @Observable
    final class Play {
        /// Whose room: nil is the player's own.
        let handle: String?
        /// The same for the server and the player: how many tickets they hold.
        var tickets = 0
        /// And their mail that is not read yet.
        var unread = 0

        // What the server said.
        private(set) var answer: Answer?
        private(set) var refusal: Refusal?
        private(set) var shelf: [Item]?
        private(set) var shelfRefusal: Refusal?
        /// A term's kept room, looked at in place of the room as it is now.
        private(set) var term: String?
        private(set) var kept: Home?
        private(set) var keptRefusal: Refusal?
        /// The kept room on its way.
        private(set) var opening: String?

        // What is in hand.
        private(set) var picked: String?
        private(set) var trying: Trial?
        /// Asked once whether to spend: the second key does.
        private(set) var sure = false
        private(set) var stampOf: String?
        private(set) var stamping = false
        private(set) var row: Row?
        /// The row of pieces starts at what is for sale.
        private(set) var atShelf = false
        private(set) var target: Dot?
        /// "Put everything away?"
        var asking = false
        private(set) var note = ""
        private(set) var busy = false
        /// The loft is looked under, by the key or a tap on its deck.
        var under = false
        private var touched = false
        private var sky: Sky?

        /// A move shown before the server has answered it. `settled` is the reading of the room the page had
        /// when the server took it: the next one has the move in it, and this one stops being shown.
        private struct Shift {
            let spot: Spot
            var settled: Int?
        }

        private var shifts: [String: Shift] = [:]
        @ObservationIgnored private var waiting: [Move] = []
        /// True while a change that is not a move is being made: a piece on its way out of the room is not moved meanwhile.
        @ObservationIgnored private var acting = false
        @ObservationIgnored private var sending: Task<Void, Never>?
        @ObservationIgnored private var doing: Task<Void, Never>?
        /// The room on its way for a visit to its tab (`again`).
        @ObservationIgnored private var coming: Task<Void, Never>?
        /// Counts the answers, and the times the room was asked for.
        private var reading = 0
        @ObservationIgnored private var asked = 0
        /// Something the shop was asked to show here (`/room?try=<item>`).
        @ObservationIgnored private var wanted: String?

        @ObservationIgnored private let line: any RoomLine
        @ObservationIgnored private let feel: (String) -> Void
        /// Tickets may have changed.
        @ObservationIgnored private let spent: () async -> Void
        @ObservationIgnored private let newKey: () -> String

        init(handle: String? = nil, line: any RoomLine, feel: @escaping (String) -> Void = { _ in }, spent: @escaping () async -> Void = {}, newKey: @escaping () -> String = { UUID().uuidString.lowercased() }) {
            self.handle = handle
            self.line = line
            self.feel = feel
            self.spent = spent
            self.newKey = newKey
        }

        // MARK: Reading

        private var path: String { handle.map { "/api/v1/rooms/\(Self.step($0))" } ?? "/api/v1/room" }

        /// Safe as one step of an address.
        private static func step(_ text: String) -> String {
            text.addingPercentEncoding(withAllowedCharacters: CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? text
        }

        /// Ask for the room. The last one asked for wins, and a lost connection keeps what is on the screen.
        func load() async {
            asked += 1
            let mine = asked
            do {
                let got: Answer = try await line.get(path)
                guard mine == asked else { return }
                answer = got
                refusal = nil
                reading += 1
                sky = nil
            } catch let why as Refusal {
                guard mine == asked else { return }
                refusal = why
                if why.status != 0 { answer = nil }
            } catch { return }
            // What the shop has is asked for with the room, so the row of pieces opens whole.
            if shelf == nil, home?.mine == true { await stock() }
            show()
        }

        /// Ask for what the shop has for a room.
        func stock() async {
            do {
                let got: Shelf = try await line.get("/api/v1/room/shop")
                shelf = got.items
                shelfRefusal = nil
            } catch let why as Refusal {
                shelfRefusal = why
                if why.status != 0 { shelf = nil }
            } catch {}
        }

        /// The room and its shop again: its tab is up again, and the shop may have sold something meanwhile. Leaving the tab
        /// does not take the question back, so on a slow line the next visit finds the answer, and then asks for a newer one.
        func again() async {
            await coming?.value
            guard !Task.isCancelled else { return }
            let task = Task {
                let stocked = shelf != nil
                await load()
                if stocked, home?.mine == true { await stock() }
            }
            coming = task
            await task.value
            if coming == task { coming = nil }
        }

        /// Look out of the window: only the sky is taken, so nothing in hand moves.
        func lookOut() async {
            let of = reading
            guard answer != nil, let got: Answer = try? await line.get(path), of == reading, case .open(let now) = got else { return }
            sky = now.sky
        }

        /// Something the shop was asked to show here: in hand once the room and the shelf are both in.
        func want(_ id: String) {
            wanted = id
            show()
        }

        private func show() {
            guard let id = wanted, let mine = placed, mine.mine, term == nil, shelf != nil || shelfRefusal != nil else { return }
            wanted = nil
            reset()
            let at = Room.arriving(mine, forSale, id, key: newKey())
            if let open = at.open { row = open == .paint ? .paint : .pieces }
            picked = at.pick
            trying = at.trial
            note = at.note ?? ""
        }

        /// A term's kept room. The room as it is now stays on the screen until that one is read.
        func openKept(_ name: String) async {
            reset()
            opening = name
            do {
                let got: Home = try await line.get("/api/v1/room/kept/\(Self.step(name))")
                if opening == name { (opening, term, kept, keptRefusal) = (nil, name, got, nil) }
            } catch let why as Refusal {
                if opening == name { (opening, term, kept, keptRefusal) = (nil, name, nil, why) }
            } catch {}
        }

        func closeKept() {
            reset()
            (opening, term, kept, keptRefusal) = (nil, nil, nil, nil)
        }

        // MARK: What there is

        private var home: Home? { if case .open(let home) = answer { home } else { nil } }

        /// The room with the owner's own moves in it, under the sky as it is now. A kept room keeps the evening it was kept in.
        private var placed: Home? {
            if term != nil { return kept }
            guard var home else { return nil }
            if home.mine { home = home.with(shifts.filter { $0.value.settled == nil || $0.value.settled == reading }.mapValues(\.spot)) }
            if let sky { home.sky = sky }
            return home
        }

        /// What the shop has that is not theirs yet.
        var forSale: [Item] {
            guard let home = placed else { return [] }
            let has = Set(home.items.map(\.id))
            return (shelf ?? []).filter { !has.contains($0.id) }
        }

        private func state(_ mine: Home) -> Trying? { term == nil && mine.mine ? trying.flatMap { Room.state(mine, $0) } : nil }

        /// What is being tried, while it is still the shop's or still in hand. The shelf's own copy has the newest price.
        var trial: Trial? {
            guard let mine = placed, var trial = trying, state(mine) != nil else { return nil }
            trial.item = forSale.first { $0.id == trial.item.id } ?? trial.item
            return trial
        }

        /// The room as it is drawn, with what is being tried in it.
        var view: Home? {
            guard let mine = placed else { return nil }
            return trial.map(mine.with) ?? mine
        }

        /// A piece being tried is in hand whenever nothing else is: it is bought or put back, never left standing.
        var inHand: String? { picked ?? trial.flatMap { $0.spot == nil ? nil : $0.item.id } }
        var shown: Item? { inHand.flatMap { view?.item($0) } }
        private var tried: Trial? { trial.flatMap { $0.spot != nil && $0.item.id == shown?.id ? $0 : nil } }
        /// The same, while it can still be bought or put back.
        var offered: Trial? { placed.flatMap(state) == .sale ? tried : nil }
        /// The paint being tried.
        var painting: Trial? { trial.flatMap { $0.spot == nil ? $0 : nil } }
        /// The owner's pieces that are not in the room.
        var tray: [Item] { placed.map { $0.mine ? Room.tray($0) : [] } ?? [] }
        var canClear: Bool { placed?.standing.isEmpty == false }
        var stamp: Stamp? { stampOf.flatMap { who in view?.stamps.first { $0.by.handle == who } } }
        var pins: [Item] { view.map { view in view.standing.filter { $0.surface == .board }.compactMap { view.item($0.itemId) } } ?? [] }

        var firstVisit: Bool {
            guard let view else { return false }
            return view.mine && !touched && trial == nil && !tray.isEmpty && view.standing.count <= 4 && view.stamps.isEmpty
        }

        private var editing: Standing? { view.flatMap { view in view.mine && row == nil ? shown.flatMap { view.standing($0.id) } : nil } }
        /// The picked piece, when its owner can slide it where it is: anything but a pin.
        var slider: Standing? { editing.flatMap { $0.surface == .board ? nil : $0 } }
        /// The four step keys show.
        var stepping: Surface? { offered != nil && sure ? nil : slider?.surface }
        var choosingStamp: Bool { stamping && view?.mark == Mark.none && row == nil && stamp == nil }
        /// "Where do you live?", asked once, when nothing else is going on.
        var asksHall: Bool { view?.own.map { $0.hall == nil } == true && !firstVisit && row == nil && shown == nil && stamp == nil }

        /// The things here open the rest of Afterclass: in the player's own room as it is now.
        var opens: Bool { view?.own != nil && view?.keptOn == nil }
        /// A piece that stands here is in hand, or one is being tried. Tapped while it was being put away a piece is
        /// picked and gone, and a hand with nothing in it keeps no door shut.
        var full: Bool { trial != nil || inHand.map { id in view?.standing(id) != nil } == true }
        /// The doors that stand on this campus.
        var on: Set<Door.Switch> { view?.own?.doors?.on ?? [] }
        /// What waits behind the things.
        var waits: Waiting { Waiting(mail: unread, requests: view?.own?.doors?.requests ?? 0) }
        /// The thing whose row of doors is open.
        var openPlace: Door.Place? { if case .place(let place) = row { place } else { nil } }
        /// The laptop's desk, when it stands in the room: its row has a key that picks it up.
        var desk: Bool { view?.standing(Door.laptop) != nil }

        /// The room to paint. `sliding` is where a finger holds the picked piece now.
        func scene(person: Cells?, icons: [String: [String]], flyer: (Door) -> Things.Flyer? = { _ in nil }, sliding: (at: Dot, fits: Bool)? = nil) -> Scene? {
            guard let view else { return nil }
            var scene = view.scene(person: person, icons: icons)
            if let slider, let sliding, let i = scene.standing.firstIndex(where: { $0.itemId == slider.itemId }) {
                scene.standing[i].x = sliding.at.x
                scene.standing[i].y = sliding.at.y
            }
            scene.picked = inHand
            if slider != nil { scene.held = sliding?.fits ?? true }
            scene.target = row == .pieces ? target : nil
            scene.see = view.layout.loft && (under || Room.looksUnder(view.layout, scene.standing, picked: inHand, target: scene.target))
            scene.lit = view.mine && (inHand != nil || trial != nil || row == .paint)
            if opens { scene.things = Things(flyers: Door.at(.board, on).compactMap(flyer), lit: openPlace, busy: full) }
            if let stampOf, let i = view.stamps.firstIndex(where: { $0.by.handle == stampOf }), i < scene.stamps.count { scene.stamps[i].picked = true }
            return scene
        }

        // MARK: The keys

        /// The line over the keys, empty when there is nothing a player needs told.
        var say: Say {
            guard let view else { return Say() }
            if !note.isEmpty { return Say(text: note, bad: true) }
            if row == .pieces || row == .paint, shelf == nil, let shelfRefusal { return Say(text: shelfRefusal.message, bad: true) }
            if let stamp { return Say(text: "@\(stamp.by.handle) · \(Room.day(stamp.day))") }
            if let shown, row == nil { return Say(text: shown.name, small: view.mine ? offered.map { Room.line($0.item, tickets: tickets, sure: sure) } ?? Room.history(shown) : "") }
            if let own = view.own {
                if row == .door { return Say(text: own.weekly ? Room.line(weekly: own.week?.mine == true) : "") }
                if row == .grow { return Say(text: Room.line(growing: own)) }
            }
            return Say(text: row == nil ? Room.line(view, firstVisit: firstVisit) : "")
        }

        private static let leave = DockKey(label: "Leave", icon: "undo", at: 1, act: .leave, says: "Leave the room")

        /// The keys along the bottom, for what is going on. The first place is the way out; a dock that puts
        /// something down has none there, so a second tap on Lock, Put away or Buy never walks out of the room.
        var dock: [DockKey] {
            guard let view else { return [Self.leave] }
            if let stamp {
                let back = Act.visit(stamp.by.handle)
                return [Self.leave, DockKey(label: "Done", icon: "check", at: 2, act: .done)] + (view.mine
                    ? [DockKey(label: "Take down", icon: "eraser", at: 3, act: .takeDown, off: busy), DockKey(label: "Visit back", icon: "bed", at: 4, span: 2, act: back, go: true)]
                    : [DockKey(label: "Visit", icon: "bed", at: 3, span: 3, act: back, go: true)])
            }
            if let shown, let editing { return holding(shown, editing, loft: view.layout.loft) }
            if view.keptOn != nil { return [Self.leave, DockKey(label: "Now", icon: "clock", at: 4, span: 2, act: .now, go: true)] }
            if let own = view.own {
                return [
                    Self.leave,
                    DockKey(label: "Grow", icon: "plus", at: 2, act: .open(.grow)),
                    DockKey(label: "Door", icon: Room.doors[own.entry]?.icon ?? "lock", at: 3, act: .open(.door)),
                    DockKey(label: "Paint", icon: "bucket", at: 4, act: .open(.paint)),
                    DockKey(label: "Pieces", icon: "chest", at: 5, act: .open(.pieces), count: tray.count, first: firstVisit),
                ]
            }
            var keys = [Self.leave, DockKey(label: "My room", icon: "bed", at: 2, act: .home)]
            let (at, span) = view.instagram == nil ? (3, 3) : (4, 2)
            if let name = view.instagram { keys.append(DockKey(label: "Insta", icon: "camera", at: 3, act: .insta(name), says: "Instagram: @\(name)")) }
            switch view.mark {
            case .left(let mark): keys.append(DockKey(label: "Stamped", icon: mark, at: at, span: span, act: .stamp, ink: Room.inks[mark], off: true))
            case .none: keys.append(DockKey(label: "Stamp", icon: "star", at: at, span: span, act: .stamp, go: true, off: busy))
            case .unasked: break
            }
            return keys
        }

        private func holding(_ item: Item, _ standing: Standing, loft: Bool) -> [DockKey] {
            if let offered, sure {
                return [
                    DockKey(label: "Spend \(Room.n(offered.item.price ?? 0))", icon: "ticket", at: 2, span: 2, act: .spend, go: true, off: busy),
                    DockKey(label: "Back", icon: "undo", at: 4, span: 2, act: .back, off: busy),
                ]
            }
            let climbs = loft && item.kind == "furniture", up = standing.surface == .loft
            var keys: [DockKey] = []
            if standing.surface != .board, item.piece(1) != nil { keys.append(DockKey(label: "Turn", icon: "redo", at: 1, span: climbs ? 1 : 2, act: .turn, off: busy)) }
            if climbs { keys.append(DockKey(label: up ? "Floor" : "Loft", icon: "corner", at: 2, act: .lift, way: up ? .sw : .ne, off: busy)) }
            keys.append(DockKey(label: offered == nil ? "Put away" : "Put back", icon: offered == nil ? "chest" : "cross", at: 3, act: .away, off: busy))
            if let price = offered?.item.price ?? (offered == nil ? nil : 0) {
                keys.append(DockKey(label: price == 0 ? "Get it" : "Buy", icon: "ticket", at: 4, span: 2, act: .buy, go: true, off: busy || price > tickets, price: price))
            } else {
                keys.append(DockKey(label: "Lock", icon: "lock", at: 4, span: 2, act: .lock, go: true))
            }
            return keys
        }

        /// A key of the dock. Going somewhere is the screen's to do, so those come back.
        func press(_ act: Act) -> Act? {
            switch act {
            case .leave, .visit, .home, .insta: return act
            case .open(let row): toggle(row)
            case .turn: turn()
            case .lift: lift()
            case .away: putAway()
            case .lock: lock()
            case .buy: if let offered { ask(toBuy: offered) }
            case .spend: if let offered { buy(offered) }
            case .back: sure = false
            case .done: reset()
            case .takeDown: takeDown()
            case .stamp:
                let was = stamping
                reset()
                stamping = !was
            case .now: closeKept()
            }
            return nil
        }

        // MARK: Pressing

        /// Nothing in hand and nothing open.
        func reset() {
            picked = nil
            stampOf = nil
            stamping = false
            row = nil
            atShelf = false
            target = nil
            asking = false
            sure = false
            note = ""
            if trying?.spot == nil { trying = nil } // a paint is tried while its row is open
        }

        /// Open one of the rows, or close it when it is the one that is open.
        func toggle(_ next: Row) {
            let was = row
            reset()
            if was != next { row = next }
        }

        func toShelf() {
            reset()
            atShelf = true
            row = .pieces
        }

        /// A tap on the room. The friend on a floor below comes back: going there is the screen's to do.
        func tap(_ touch: Touch) -> String? {
            guard let view else { return nil }
            switch touch {
            case .piece(let id):
                if inHand == id { lock() } else { pick(id) }
            case .stamp(let n):
                guard view.stamps.indices.contains(n) else { return nil }
                let who = view.stamps[n].by.handle, was = stampOf
                reset()
                if was != who { stampOf = who }
            case .moreStamps: toggle(.stamps)
            case .corkboard: toggle(.pins)
            case .thing(let place):
                feel("tap")
                toggle(.place(place))
            case .deck: under.toggle()
            case .tile(let tile):
                guard view.mine, view.own != nil else { return nil }
                // With a piece picked, a tap on the floor locks it where it is. Otherwise the tile is where the next piece chosen will land.
                if shown != nil, row == nil { lock(); return nil }
                reset()
                target = tile
                row = .pieces
            case .floor(let down):
                return Room.below(view.storey, view.neighbors, storeys: 0).homes[down]?.card.handle
            }
            return nil
        }

        func pick(_ id: String) {
            reset()
            picked = id
        }

        func openStamp(_ who: String) {
            reset()
            stampOf = who
        }

        /// Leave the piece in hand where it is. One that was bought without the answer arriving is set down now.
        func lock() {
            feel("thud")
            let held = offered == nil ? tried : nil
            reset()
            guard let held, let spot = held.spot else { return }
            trying = nil
            move(held.item.id, spot)
        }

        // MARK: Moving

        /// Something to be told in the line over the keys.
        func tell(_ line: String) { note = line }

        /// It does not go: said in the line, and to the hand.
        private func noRoom(_ line: String) {
            feel("warn")
            note = line
        }

        /// Put a piece somewhere: one of theirs through the server, one they are trying in this room only.
        private func put(_ id: String, _ spot: Spot) {
            guard let trial, trial.spot != nil, trial.item.id == id else { return move(id, spot) }
            if acting { return }
            note = ""
            trying?.spot = spot
        }

        /// Shown at once, so a slide, a step or a turn is felt under the finger, and asked for after.
        private func move(_ id: String, _ spot: Spot) {
            if acting { return }
            note = ""
            touched = true
            shifts[id] = Shift(spot: spot)
            waiting = Room.lineUp(waiting, Move(id: id, spot: spot))
            if sending == nil { sending = Task { await self.sendAll() } }
        }

        private struct Put: Encodable {
            let surface: String, x: Double, y: Double, turn: Int
            init(_ spot: Spot) { (surface, x, y, turn) = (spot.surface.rawValue, spot.x, spot.y, spot.turn) }
        }

        private func set(_ id: String, _ spot: Spot) async throws {
            let _: Nothing = try await line.send("PUT", "/api/v1/room/placements/\(Self.step(id))", body: Put(spot), headers: [:])
        }

        private func sendAll() async {
            var refused: String?
            while !waiting.isEmpty {
                let next = waiting.removeFirst()
                do { try await set(next.id, next.spot) } catch {
                    refused = Self.words(error)
                    waiting = []
                }
            }
            sending = nil
            if let refused {
                shifts = [:]
                note = refused
            } else {
                for (id, shift) in shifts {
                    if shift.settled == nil { shifts[id]?.settled = reading } else if shift.settled != reading { shifts[id] = nil }
                }
            }
            await load()
            await spent()
        }

        private static func words(_ error: any Error) -> String { (error as? Refusal)?.message ?? "" }

        /// A change that is not a move: a move still on its way lands first.
        private func act(_ run: @escaping @MainActor () async throws -> Void) {
            if acting { return }
            acting = true
            busy = true
            doing = Task {
                await sending?.value
                var said = ""
                do { try await run() } catch { said = Self.words(error) }
                acting = false
                busy = false
                note = said
                touched = true
                await load()
                await spent()
            }
        }

        /// Everything on its way has landed.
        func quiet() async {
            await doing?.value
            await sending?.value
        }

        /// The picked piece let go by a finger: on the step it was over, or the nearest one where it fits. It
        /// goes back to where it was when nothing near is free.
        func drop(at: Dot) {
            guard let view, let from = slider else { return }
            let want = Spot(surface: from.surface, x: at.x, y: at.y, turn: from.turn)
            guard let spot = nearestFit(view.layout, view.others(from.itemId), Room.slides(from), want), spot.x != from.x || spot.y != from.y else { return }
            put(from.itemId, spot)
        }

        /// One step along the floor or the wall for the picked piece, when there is room for it.
        func nudge(_ dx: Int, _ dy: Int) {
            guard let view, let from = slider, let piece = shown?.piece(from.turn) else { return }
            let spot = Spot(surface: from.surface, x: from.x + Double(dx) * Room.step, y: from.y + Double(dy) * Room.step, turn: from.turn)
            if Room.problem(view.layout, view.others(from.itemId), piece, spot) == nil {
                feel("pick")
                put(from.itemId, spot)
            } else {
                noRoom("No room that way.")
            }
        }

        func turn() {
            guard let view, let shown, slider != nil, shown.piece(1) != nil else { return }
            guard let next = Room.turning(view.layout, view.standing, shown) else { return noRoom("No room to turn it here.") }
            feel("tap")
            put(shown.id, next.spot)
            if next.skipped { note = "No room for it sideways here." }
        }

        func lift() {
            guard let view, let shown, let from = slider else { return }
            guard let spot = Room.lifting(view.layout, view.standing, shown) else { return noRoom(from.surface == .loft ? "No room down there." : "No room up there.") }
            feel("tap")
            put(shown.id, spot)
        }

        private func putAway() {
            guard let shown else { return }
            if tried != nil {
                let more = offered != nil
                if more { toShelf() } else { reset() } // on to the next thing to try
                trying = nil
                return
            }
            let id = shown.id
            reset()
            act { let _: Nothing = try await self.line.send("DELETE", "/api/v1/room/placements/\(Self.step(id))", body: nil, headers: [:]) }
        }

        // MARK: Choosing, trying and buying

        /// A piece chosen from the row lands in the room at once, picked, by the tile that was tapped.
        func choose(_ item: Item) {
            guard let mine = placed, mine.mine else { return }
            let spot = Room.landing(mine.layout, mine.standing, item, by: target)
            reset()
            trying = nil
            guard let spot else { return noRoom(Room.full) }
            feel("tap")
            picked = item.id
            move(item.id, spot)
        }

        /// The same for something in the shop, except that it is only tried: a paint goes on while its row stays open.
        func tryOut(_ item: Item) {
            guard let mine = placed, mine.mine else { return }
            feel("tap")
            if item.paint != nil {
                note = ""
                sure = false
                trying = trying?.item.id == item.id ? nil : Trial(item: item, key: newKey())
                return
            }
            let spot = Room.landing(mine.layout, mine.standing, item, by: target)
            reset()
            trying = spot.map { Trial(item: item, spot: $0, key: newKey()) }
            if spot == nil { noRoom(Room.full) }
        }

        /// Buying takes two presses, unless it is free, and the second key is not where the first one was.
        func ask(toBuy trial: Trial) {
            if trial.item.price == 0 { buy(trial) } else { sure = true }
        }

        func notSure() { sure = false }

        private struct Pay: Encodable { let expectedPrice: Int }
        private struct Lay: Encodable {
            let itemId: String?
            private enum Part: CodingKey { case itemId }
            func encode(to encoder: Encoder) throws {
                // Said as null, not left out: that is what takes a paint off.
                var box = encoder.container(keyedBy: Part.self)
                try box.encode(itemId, forKey: .itemId)
            }
        }

        /// Buy what is being tried and leave it where it is. The shop takes its own price, and refuses if it is
        /// not the one shown here. The trial stays in the room until the room is read again with the piece in it.
        func buy(_ trial: Trial) {
            guard !acting else { return }
            sure = false
            if trying?.key == trial.key { trying?.buying = true }
            act {
                do {
                    let _: Nothing = try await self.line.send("POST", "/api/v1/shop/\(Self.step(trial.item.id))/buy", body: Pay(expectedPrice: trial.item.price ?? 0), headers: ["Idempotency-Key": trial.key])
                } catch {
                    self.feel("fail")
                    await self.stock()
                    throw error
                }
                self.feel("win")
                if let spot = trial.spot { try await self.set(trial.item.id, spot) } else { try await self.lay(trial.item, on: true) }
                if self.trying?.key == trial.key { self.trying?.buying = false }
            }
        }

        private func lay(_ item: Item, on: Bool) async throws {
            let _: Nothing = try await line.send("PUT", "/api/v1/room/\(item.kind)", body: Lay(itemId: on ? item.id : nil), headers: [:])
        }

        /// One of their own floors or wallpapers on, or off again.
        func paint(_ item: Item) {
            let on = isOn(item)
            trying = nil
            sure = false
            feel("tap")
            act { try await self.lay(item, on: !on) }
        }

        func isOn(_ item: Item) -> Bool {
            guard painting == nil, let own = placed?.own else { return false }
            return (item.kind == "floor" ? own.floorId : own.wallpaperId) == item.id
        }

        /// Their floors, then their wallpapers.
        var paints: [Item] { placed.map { Self.byKind($0.items) } ?? [] }
        var paintsForSale: [Item] { Self.byKind(forSale) }
        var piecesForSale: [Item] { forSale.filter { $0.paint == nil } }
        private static func byKind(_ items: [Item]) -> [Item] { ["floor", "wallpaper"].flatMap { kind in items.filter { $0.kind == kind } } }

        func clear() {
            reset()
            act { let _: Nothing = try await self.line.send("POST", "/api/v1/room/clear", body: [String: String](), headers: [:]) }
        }

        // MARK: The door, the walls and more room

        func open(to entry: Entry) {
            feel("tap")
            act { let _: Nothing = try await self.line.send("PUT", "/api/v1/room/entry", body: ["entry": entry.rawValue], headers: [:]) }
        }

        func live(in hall: String) {
            reset()
            feel("thud")
            act { let _: Nothing = try await self.line.send("PUT", "/api/v1/room/hall", body: ["hall": hall], headers: [:]) }
        }

        func grow(_ expansion: Expansion) {
            feel("tap")
            act { let _: Nothing = try await self.line.send("POST", "/api/v1/room/loans", body: ["expansion": expansion.rawValue], headers: [:]) }
        }

        func leave(stamp: String) {
            guard let owner = view?.owner.handle else { return }
            feel("thud")
            reset()
            act { let _: Nothing = try await self.line.send("POST", "/api/v1/rooms/\(Self.step(owner))/stamp", body: ["stamp": stamp], headers: [:]) }
        }

        private func takeDown() {
            guard let who = stamp?.by.handle else { return }
            reset()
            act { let _: Nothing = try await self.line.send("DELETE", "/api/v1/room/stamps/\(Self.step(who))", body: nil, headers: [:]) }
        }
    }
}
