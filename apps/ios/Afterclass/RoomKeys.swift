// What a player presses in the room (docs/ROOM.md §12): the dock of keys along the bottom, five places wide
// with the way out always in the first one, the one-row strips that open in its place, and the four keys
// that slide a picked piece a step. They only draw and report a press: what is on them and what a press does
// is `RoomPlay.swift`'s, and what it may do is the server's.
import SwiftUI
import UIKit

/// Everything that floats over the room.
struct RoomKeys: View {
    let play: Room.Play
    let home: Room.Home
    /// The loft is looked through now, by the key or because of what is in hand.
    let seen: Bool
    /// On the way to this player's room.
    let going: String?
    let edge: EdgeInsets
    @Binding var away: Bool
    let go: (Room.Act) -> Void
    /// A page of the app: a player's profile.
    let open: (String) -> Void
    let askHall: () -> Void
    @Environment(\.accessibilityReduceMotion) private var still

    /// The gap to the screen's edge, where the phone itself leaves none.
    static func gap(_ least: CGFloat, _ inset: CGFloat) -> CGFloat { max(0, least - inset) }

    var body: some View {
        ZStack {
            top.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            side.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            bottom.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        }
        .padding(.horizontal, 12)
        .padding(.top, Self.gap(12, edge.top))
        .padding(.bottom, Self.gap(16, edge.bottom))
        .foregroundStyle(Look.paper)
        // The room is a board, not a page: its keys grow with the player's text only as far as five of them still fit.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    // MARK: The corners

    @ViewBuilder
    private var top: some View {
        if home.keptOn != nil {
            HStack { Text(home.term).font(Look.display(16)).padding(.horizontal, 16).frame(minHeight: 48).background(Look.ink, in: Capsule()).background(Capsule().fill(RoomLook.shade).offset(y: 4)); Spacer(minLength: 0) }
                .accessibilityAddTraits(.isHeader)
        } else if home.mine {
            HStack {
                Spacer(minLength: 0)
                Button { Native.feel("tap"); play.toShelf() } label: {
                    Tickets(amount: play.tickets, icon: Look.ink).font(Look.text(.callout, .heavy)).padding(.horizontal, 16).frame(minHeight: 48)
                }
                .buttonStyle(Press(cut: Capsule(), face: Look.ticket, ink: Look.ink))
                .accessibilityLabel("\(play.tickets.said) tickets. See what is for sale")
            }
        } else {
            HStack {
                Button { Native.feel("tap"); open("/u/\(home.owner.handle.escaped)") } label: {
                    HStack(spacing: 12) {
                        Avatar(card: home.owner, size: 32)
                        Text("@\(home.owner.handle)").font(Look.display(16)).lineLimit(1)
                    }
                    .padding(.leading, 8)
                    .padding(.trailing, 16)
                    .frame(minHeight: 48)
                }
                .buttonStyle(Press(cut: Capsule()))
                .accessibilityLabel("@\(home.owner.handle)")
                .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 64)
            }
        }
    }

    /// Down the right edge: everything there is, a party's shelf, the kept rooms, one to see under the loft, and one for the whole building.
    private var side: some View {
        VStack(spacing: 12) {
            if play.opens { small("list", "What's here", on: play.row == .here) { play.toggle(.here) } }
            if let own = home.own {
                if let party = own.party {
                    small("snow", "\(party.name) party, to \(Room.day(party.until)). See what is for sale", face: Look.paper, ink: Look.ink) { play.toShelf() }
                }
                if !own.kept.isEmpty { small("clock", "Look back at a kept room", on: play.row == .kept) { play.toggle(.kept) } }
            }
            if home.layout.loft { small("eye", "See under the loft", on: seen) { play.under.toggle() } }
            small("home", "See the whole building", on: away) { away.toggle() }
        }
        // In your own room they start under the tickets.
        .padding(.top, home.mine && home.keptOn == nil ? 64 : 0)
    }

    private func small(_ icon: String, _ says: String, on: Bool = false, face: Color = Look.ink, ink: Color = Look.paper, press: @escaping () -> Void) -> some View {
        Button { Native.feel("tap"); press() } label: { Pixels(icon, size: 18).frame(width: 44, height: 44) }
            .buttonStyle(Press(cut: Circle(), face: on ? RoomLook.color : face, ink: on ? RoomLook.ink : ink))
            .accessibilityLabel(says)
            .accessibilityAddTraits(on ? .isSelected : [])
    }

    // MARK: Along the bottom

    private var bottom: some View {
        VStack(spacing: 12) {
            if let on = play.stepping, going == nil {
                Steps(on: on) { play.nudge($0, $1) }.frame(maxWidth: .infinity, alignment: .trailing)
            }
            Line(say: going.map { Room.Say(text: "@\($0)") } ?? play.say)
            if play.choosingStamp { marks }
            if play.asksHall, going == nil {
                Button { Native.feel("tap"); askHall() } label: {
                    HStack(spacing: 8) { Pixels("home", size: 18); Text("Where do you live?").font(Look.text(.callout, .heavy)) }.padding(.horizontal, 16).frame(minHeight: 44)
                }
                .buttonStyle(Press(cut: RoundedRectangle(cornerRadius: 12), face: RoomLook.color, ink: RoomLook.ink))
            }
            if let row = play.row, going == nil {
                strip(row)
                    .frame(maxWidth: 560)
                    .transition(still ? .opacity : .offset(y: 24).combined(with: .opacity))
            } else {
                Dock(keys: play.dock, open: play.choosingStamp ? .stamp : nil) { act in
                    // The ones that move a piece are felt by what they do.
                    if ![.turn, .lift, .lock].contains(act) { Native.feel("tap") }
                    if let away = play.press(act) { go(away) }
                }
            }
        }
        .animation(.easeOut(duration: 0.14), value: play.row)
    }

    private var marks: some View {
        HStack(spacing: 8) {
            ForEach(Room.marks, id: \.self) { mark in
                Button { play.leave(stamp: mark) } label: { Pixels(mark, size: 24).frame(width: 48, height: 48) }
                    .buttonStyle(Press(cut: RoundedRectangle(cornerRadius: 12), ink: RoomLook.ink(of: mark)))
                    .accessibilityLabel("Stamp: \(mark)")
            }
        }
        .disabled(play.busy)
    }

    // MARK: The rows

    @ViewBuilder
    private func strip(_ row: Room.Row) -> some View {
        switch row {
        case .pieces: pieces
        case .paint: paint
        case .door: if let own = home.own { door(own) }
        case .grow: if let own = home.own { grow(own) }
        case .kept:
            Strip(name: "Kept rooms", close: play.reset) {
                ForEach(home.own?.kept ?? [], id: \.term) { kept in
                    Chip(says: kept.name) { Task { await play.openKept(kept.term) } } label: { Pixels("bed", size: 24); Text(kept.name) }
                }
            }
        case .stamps:
            Strip(name: "Stamps", close: play.reset) {
                ForEach(home.stamps, id: \.by.handle) { left in
                    Chip(says: "Stamp from @\(left.by.handle)") { play.openStamp(left.by.handle) } label: {
                        Pixels(left.stamp, size: 24).foregroundStyle(RoomLook.ink(of: left.stamp))
                        Text("@\(left.by.handle)")
                    }
                }
            }
        case .pins:
            if play.pins.isEmpty { Strip(name: "Corkboard", close: play.reset, whole: "No pins yet.") } else { Strip(name: "Corkboard", close: play.reset) { pins } }
        case .here:
            Here(doors: Door.list(play.on), waiting: play.waits, open: open, close: play.reset)
        case .place(let place):
            Strip(name: Door.names[place] ?? "", close: play.reset, wraps: true) {
                ForEach(Door.at(place, play.on)) { door in DoorKey(door: door, waits: play.waits.behind(door), open: open) }
                // What else the thing holds: its pins, or the key that moves it.
                if place == .board { pins }
                if place == .laptop, play.desk { Face(icon: "corner", label: "Move", face: Look.deck2, ink: Look.paper) { play.pick(Door.laptop) } }
            }
        }
    }

    private var pins: some View {
        ForEach(play.pins) { pin in Slot(says: pin.name) { play.pick(pin.id) } label: { Shelved(item: pin) } }
    }

    private var pieces: some View {
        Strip(name: "Pieces", close: play.reset, start: play.atShelf && !play.piecesForSale.isEmpty ? Rule.sale : nil) {
            if play.asking {
                Asks {
                    Text("Put everything away?").font(Look.text(.callout)).frame(maxWidth: .infinity, alignment: .leading)
                    Button("Clear it") { Native.feel("tap"); play.clear() }.buttonStyle(Slab(face: Look.bad, ink: Look.ink)).disabled(play.busy)
                    Button("Keep it") { Native.feel("tap"); play.asking = false }.buttonStyle(Slab.quiet)
                }
            }
        } content: {
            unread(alone: play.tray.isEmpty && !play.canClear)
            ForEach(play.tray) { item in
                Slot(says: "Place \(item.name)") { play.choose(item) } label: { Shelved(item: item) }
            }
            .disabled(play.busy)
            if play.canClear {
                Slot(says: "Clear the room", face: .clear) { Native.feel("tap"); play.asking.toggle() } label: { Pixels("eraser", size: 24) }
                    .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Look.deck2, lineWidth: 2).allowsHitTesting(false) }
                    .disabled(play.busy)
            }
            if !play.piecesForSale.isEmpty { Rule().id(Rule.sale) }
            ForEach(play.piecesForSale) { item in sale(item, on: false) }
        }
    }

    private var paint: some View {
        Strip(name: "Paint", close: play.reset) {
            if let trial = play.painting { Asks { offer(trial) } }
        } content: {
            unread(alone: play.paints.isEmpty)
            ForEach(play.paints) { item in
                Slot(says: "\(item.name), \(item.kind)", on: play.isOn(item)) { play.paint(item) } label: { Shelved(item: item) }
            }
            .disabled(play.busy)
            if !play.paints.isEmpty, !play.paintsForSale.isEmpty { Rule() }
            ForEach(play.paintsForSale) { item in sale(item, on: play.painting?.item.id == item.id) }
        }
    }

    /// The paint being tried: its name, what buying it leaves, and the key that buys it.
    @ViewBuilder
    private func offer(_ trial: Room.Trial) -> some View {
        let price = trial.item.price ?? 0, line = Room.line(trial.item, tickets: play.tickets, sure: play.sure)
        VStack(alignment: .leading, spacing: 0) {
            Text(trial.item.name).font(Look.text(.callout))
            if !line.isEmpty { Text(line).font(Look.text(.footnote, .semibold)).foregroundStyle(Look.dim) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        if play.sure {
            Button("Spend \(price.said)") { play.buy(trial) }.buttonStyle(Slab()).disabled(play.busy)
            Button("Back") { Native.feel("tap"); play.notSure() }.buttonStyle(Slab.quiet).disabled(play.busy)
        } else {
            Button { Native.feel("tap"); play.ask(toBuy: trial) } label: {
                if price > 0 { HStack(spacing: 8) { Text("Buy"); Tickets(amount: price, icon: RoomLook.ink) } } else { Text("Get it") }
            }
            .buttonStyle(Slab())
            .disabled(play.busy || price > play.tickets)
        }
    }

    /// First in the row when the shop did not answer, where no length of row can hide it: a key that asks again.
    @ViewBuilder
    private func unread(alone: Bool) -> some View {
        if play.shelf == nil, play.shelfRefusal != nil {
            Slot(says: "Try again: the shop", name: "Try again") { Native.feel("tap"); Task { await play.stock() } } label: { Pixels("ticket", size: 24) }
            if !alone { Rule() }
        }
    }

    /// What the shop has for the room: a tap tries it where it would go.
    private func sale(_ item: Room.Item, on: Bool) -> some View {
        let price = item.price ?? 0
        let costs = price == 0 ? "free" : "\(price.said) \(price == 1 ? "ticket" : "tickets")"
        return Slot(says: "Try \(item.name), \(costs)", on: on) { play.tryOut(item) } label: { Shelved(item: item) }
            .overlay(alignment: .bottom) { Price(price: price, short: price > play.tickets).offset(y: 4) }
    }

    private func door(_ own: Room.Own) -> some View {
        let hall = home.hall?.name
        return Strip(name: "Who can visit", close: play.reset) {
            ForEach(Room.Entry.allCases, id: \.self) { entry in
                if let door = Room.doors[entry] {
                    Slot(says: door.label, name: door.label, on: own.entry == entry, face: own.entry == entry ? RoomLook.color : Look.deck2, ink: own.entry == entry ? RoomLook.ink : Look.paper) { play.open(to: entry) } label: { Pixels(door.icon, size: 24) }
                }
            }
            .disabled(play.busy)
            Rule()
            Slot(says: "Hall, where you live: \(hall ?? "pick your building")", name: "Hall") { Native.feel("tap"); askHall() } label: { Pixels("home", size: 24) }
            if own.week?.mine == false || !own.visitors.isEmpty { Rule() }
            if let week = own.week, !week.mine {
                Chip(says: "Room of the week: @\(week.card.handle)") { go(.visit(week.card.handle)) } label: {
                    Pixels("star", size: 24).foregroundStyle(Look.ticket)
                    Avatar(card: week.card, size: 32)
                    Text("@\(week.card.handle)")
                }
            }
            ForEach(own.visitors, id: \.card.handle) { visitor in
                Chip(says: "@\(visitor.card.handle)") { go(.visit(visitor.card.handle)) } label: { Avatar(card: visitor.card, size: 32); Text("@\(visitor.card.handle)") }
            }
        }
    }

    /// More room: the loan being paid, or the next one to take.
    @ViewBuilder
    private func grow(_ own: Room.Own) -> some View {
        if own.loan == nil, own.next == nil {
            Strip(name: "More room", close: play.reset, whole: "As big as it gets.")
        } else {
            Strip(name: "More room", close: play.reset, wide: VStack(spacing: 12) {
                if let loan = own.loan { Owed(loan: loan) }
                if let next = own.next, let name = Room.growths[next.expansion] {
                    Button { play.grow(next.expansion) } label: { HStack(spacing: 8) { Text("Add a \(name.lowercased())"); Tickets(amount: next.amount, icon: RoomLook.ink) }.frame(maxWidth: .infinity) }
                        .buttonStyle(Slab())
                        .disabled(play.busy)
                }
            })
        }
    }
}

// MARK: The look

enum RoomLook {
    static let color = Color(hex: Art.room("room").color)
    static let ink = Color(hex: Art.room("room").ink)
    /// The hard shadow of whatever floats over the room.
    static let shade = Color(hex: 0x05060F)
    static func ink(of mark: String) -> Color { Color(hex: Room.inks[mark] ?? 0xF7F4EA) }
}

// MARK: What they are made of

// Inside the type, so a plain name here never meets another screen's.
extension RoomKeys {
    /// Everything that is pressed in a room: a flat shape over a hard shadow, which it goes down onto.
    private struct Pressed<Cut: InsettableShape, Label: View>: View {
        let label: Label
        let down: Bool
        let cut: Cut
        let face: Color
        let ink: Color
        let shade: Color
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            label
                .foregroundStyle(ink)
                .background(face, in: cut)
                .offset(y: down ? 4 : 0)
                .background { if face != .clear { cut.fill(shade).offset(y: 4) } }
                .compositingGroup()
                .opacity(enabled ? 1 : 0.45)
                .contentShape(cut)
                .animation(.easeOut(duration: 0.08), value: down)
        }
    }

    private struct Press<Cut: InsettableShape>: ButtonStyle {
        let cut: Cut
        var face = Look.ink
        var ink = Look.paper
        var shade = RoomLook.shade

        func makeBody(configuration: Configuration) -> some View {
            Pressed(label: configuration.label, down: configuration.isPressed, cut: cut, face: face, ink: ink, shade: shade)
        }
    }

    /// A key with words on it, in the room's color.
    struct Slab: ButtonStyle {
        var face = RoomLook.color
        var ink = RoomLook.ink
        var shade = Color.black

        /// The one that changes nothing: a line and no face.
        static var quiet: Slab { Slab(face: .clear, ink: Look.paper) }

        func makeBody(configuration: Configuration) -> some View {
            let cut = RoundedRectangle(cornerRadius: 12)
            Pressed(
                label: configuration.label
                    .font(Look.display(16))
                    .lineLimit(1)
                    .padding(.horizontal, 16)
                    .frame(minHeight: 48)
                    .overlay { if face == .clear { cut.strokeBorder(ink, lineWidth: 2) } },
                down: configuration.isPressed, cut: cut, face: face, ink: ink, shade: shade
            )
        }
    }

    /// Between two states in hard steps, or the first of them for a player who asked for less motion.
    struct Stepped<Content: View>: View {
        let seconds: Double
        @ViewBuilder let content: (Bool) -> Content
        @Environment(\.accessibilityReduceMotion) private var still

        var body: some View {
            if still { content(false) } else {
                TimelineView(.periodic(from: .now, by: seconds)) { time in
                    content(Int(time.date.timeIntervalSinceReferenceDate / seconds) % 2 == 1)
                }
            }
        }
    }

    /// What the room has to say, over the keys. Nothing to say, nothing shown.
    private struct Line: View {
        let say: Room.Say

        var body: some View {
            if !say.text.isEmpty {
                VStack(spacing: 0) {
                    Text(say.text).font(Look.text(.callout))
                    if !say.small.isEmpty { Text(say.small).font(Look.text(.footnote, .semibold)).opacity(0.8) }
                }
                .multilineTextAlignment(.center)
                .foregroundStyle(say.bad ? Look.ink : Look.paper)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(say.bad ? Look.bad : Look.ink, in: RoundedRectangle(cornerRadius: 12))
                .background(RoundedRectangle(cornerRadius: 12).fill(RoomLook.shade).offset(x: 4, y: 4))
                .allowsHitTesting(false)
                .accessibilityElement(children: .combine)
                .onAppear { AccessibilityNotification.Announcement(said).post() }
                .onChange(of: said) { AccessibilityNotification.Announcement(said).post() }
            }
        }

        private var said: String { say.small.isEmpty ? say.text : "\(say.text). \(say.small)" }
    }

    /// A label that reads on a sunlit wall, on snow and on the night alike: outlined in ink.
    private struct Outlined: View {
        let text: String
        private static let round: [(x: CGFloat, y: CGFloat)] = [(2, 0), (-2, 0), (0, 2), (0, -2), (1.5, 1.5), (-1.5, 1.5), (1.5, -1.5), (-1.5, -1.5)]

        var body: some View {
            ZStack {
                ForEach(0 ..< Self.round.count, id: \.self) { i in
                    Text(text).foregroundStyle(Look.ink).offset(x: Self.round[i].x, y: Self.round[i].y).accessibilityHidden(true)
                }
                Text(text).foregroundStyle(Look.paper)
            }
            .font(Look.text(.footnote, .heavy))
            .lineLimit(1)
            .fixedSize()
        }
    }

    // MARK: The dock

    /// The keys along the bottom, each in its own of five places on every screen of the room.
    struct Dock: View {
        let keys: [Room.DockKey]
        /// The key whose row is open.
        var open: Room.Act?
        var face = Look.ink
        let press: (Room.Act) -> Void

        private static let gap: CGFloat = 4

        var body: some View {
            // As wide as the screen lets five places be, and never wider than a thumb likes.
            GeometryReader { space in
                let place = min(72, (space.size.width - Self.gap * 4) / 5)
                ZStack(alignment: .topLeading) {
                    ForEach(keys, id: \.self) { key in
                        let at = CGFloat(key.at - 1) * (place + Self.gap)
                        Button { press(key.act) } label: { inside(key) }
                            .buttonStyle(Place(key: key, face: face))
                            .frame(width: place * CGFloat(key.span) + Self.gap * CGFloat(key.span - 1))
                            .disabled(key.off)
                            .accessibilityLabel(key.says ?? key.label)
                            .accessibilityValue(key.price.map { $0 == 0 ? "Free" : "\($0.said) tickets" } ?? (key.count > 0 ? "\(key.count)" : ""))
                            .accessibilityAddTraits(open == key.act ? .isSelected : [])
                            .offset(x: at)
                    }
                }
                .frame(width: place * 5 + Self.gap * 4, alignment: .topLeading)
                .frame(maxWidth: .infinity)
            }
            .frame(height: 84)
            .accessibilityElement(children: .contain)
        }

        @ViewBuilder
        private func inside(_ key: Room.DockKey) -> some View {
            if let price = key.price {
                Group { if price == 0 { Text("Free") } else { Tickets(amount: price, icon: key.off ? Look.dim : RoomLook.ink) } }.font(Look.text(.callout, .heavy))
            } else {
                Pixels(key.icon, size: 24).rotationEffect(.degrees(Self.turn(key.way)))
            }
        }

        /// The arrow is drawn pointing up and to the left.
        static func turn(_ way: Room.DockKey.Way?) -> Double {
            switch way {
            case .ne: 90
            case .se, .down: 180
            case .sw: 270
            case nil: 0
            }
        }

        /// The round part goes down under the thumb; the word under it stays.
        private struct Place: ButtonStyle {
            let key: Room.DockKey
            let face: Color
            @Environment(\.isEnabled) private var enabled

            func makeBody(configuration: Configuration) -> some View {
                let go = key.go && enabled
                VStack(spacing: 8) {
                    if key.first { Stepped(seconds: 0.45) { up in round(configuration, go).offset(y: up ? -4 : 0) } } else { round(configuration, go) }
                    Outlined(text: key.label)
                }
                .frame(maxWidth: .infinity)
                .contentShape(Rectangle())
            }

            private func round(_ configuration: Configuration, _ go: Bool) -> some View {
                let down = configuration.isPressed
                return configuration.label
                    .foregroundStyle(ink(go))
                    .frame(minWidth: 56, maxWidth: key.span > 1 ? .infinity : 56, minHeight: 56, maxHeight: 56)
                    .background(go ? RoomLook.color : face, in: Capsule())
                    .overlay(alignment: .topTrailing) {
                        if key.count > 0 {
                            Count(text: "\(key.count)").offset(x: 4, y: -4)
                        }
                    }
                    .offset(y: down ? 4 : 0)
                    .background { Capsule().fill(RoomLook.shade).offset(y: 4) }
                    .animation(.easeOut(duration: 0.08), value: down)
            }

            private func ink(_ go: Bool) -> Color {
                if let ink = key.ink { return Color(hex: ink) }
                return go ? RoomLook.ink : enabled ? Look.paper : Look.dim
            }
        }
    }

    /// Four keys over the bottom right, where a thumb rests: one step of the picked piece along each side of the
    /// floor, or of the wall.
    private struct Steps: View {
        let on: Room.Surface
        let step: (Int, Int) -> Void

        private struct Way: Hashable {
            let says: String
            let dx: Int
            let dy: Int
            let icon: String
            var way: Room.DockKey.Way?
        }

        private static let floor = [
            Way(says: "Slide up and left", dx: -1, dy: 0, icon: "corner"),
            Way(says: "Slide up and right", dx: 0, dy: -1, icon: "corner", way: .ne),
            Way(says: "Slide down and left", dx: 0, dy: 1, icon: "corner", way: .sw),
            Way(says: "Slide down and right", dx: 1, dy: 0, icon: "corner", way: .se),
        ]
        private static let wall = [
            Way(says: "Slide left along the wall", dx: -1, dy: 0, icon: "corner"),
            Way(says: "Slide up", dx: 0, dy: -1, icon: "up"),
            Way(says: "Slide down", dx: 0, dy: 1, icon: "up", way: .down),
            Way(says: "Slide right along the wall", dx: 1, dy: 0, icon: "corner", way: .se),
        ]

        var body: some View {
            let ways = on == .wall ? Self.wall : Self.floor
            VStack(spacing: 12) {
                HStack(spacing: 8) { key(ways[0]); key(ways[1]) }
                HStack(spacing: 8) { key(ways[2]); key(ways[3]) }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Slide it a step")
        }

        private func key(_ way: Way) -> some View {
            Button { step(way.dx, way.dy) } label: {
                Pixels(way.icon, size: 18).rotationEffect(.degrees(Dock.turn(way.way))).frame(width: 44, height: 44)
            }
            .buttonStyle(Press(cut: Circle()))
            // Held down it goes on, a step at a time.
            .buttonRepeatBehavior(.enabled)
            .accessibilityLabel(way.says)
        }
    }

    // MARK: The doors

    /// A part of the app, behind a thing in the room (docs/ROOM.md §13): its icon on its own color, and its name.
    private struct DoorKey: View {
        let door: Door
        /// What waits behind it, a stored count or nothing.
        let waits: Int
        let open: (String) -> Void

        var body: some View {
            let wears = Art.room(door.room)
            Face(icon: wears.icon, label: door.label, face: Color(hex: wears.color), ink: Color(hex: wears.ink), waits: waits) { open(door.path) }
        }
    }

    private struct Face: View {
        let icon: String
        let label: String
        let face: Color
        let ink: Color
        var waits = 0
        let press: () -> Void

        var body: some View {
            Button { Native.feel("tap"); press() } label: { Text(label).font(Look.text(.footnote)).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.8).fixedSize(horizontal: false, vertical: true) }
                .buttonStyle(Sunk(icon: icon, face: face, ink: ink, waits: waits))
                .accessibilityLabel(waits > 0 ? "\(label), \(waits) waiting" : label)
        }
    }

    /// The square goes down under the thumb; the name under it stays.
    private struct Sunk: ButtonStyle {
        let icon: String
        let face: Color
        let ink: Color
        let waits: Int

        func makeBody(configuration: Configuration) -> some View {
            let down = configuration.isPressed, cut = RoundedRectangle(cornerRadius: 12)
            VStack(spacing: 6) {
                Pixels(icon, size: 24)
                    .foregroundStyle(ink)
                    .frame(width: 48, height: 48)
                    .background(face, in: cut)
                    .overlay(alignment: .topTrailing) { if waits > 0 { Count(text: Room.Waiting.many(waits)).offset(x: 6, y: -4) } }
                    .offset(y: down ? 4 : 0)
                    .background { cut.fill(.black).offset(y: 4) }
                    .animation(.easeOut(duration: 0.08), value: down)
                configuration.label
            }
            .frame(width: 72)
            .frame(minHeight: 76, alignment: .top)
            .contentShape(Rectangle())
        }
    }

    /// How many, on the corner of a key.
    private struct Count: View {
        let text: String

        var body: some View {
            Text(text)
                .font(Look.text(.footnote, .heavy))
                .foregroundStyle(Look.ink)
                .padding(.horizontal, 4)
                .frame(minWidth: 24, minHeight: 24)
                .background(Look.paper, in: Capsule())
                .overlay(Capsule().strokeBorder(Look.ink, lineWidth: 2))
        }
    }

    /// Every door there is, by name, for anyone who would sooner read than look.
    private struct Here: View {
        let doors: [Door]
        let waiting: Room.Waiting
        let open: (String) -> Void
        let close: () -> Void

        var body: some View {
            let cut = RoundedRectangle(cornerRadius: 20)
            AtMost(height: 620) {
                VStack(spacing: 12) {
                    HStack {
                        Text("What's here").font(Look.text(.body, .heavy)).accessibilityAddTraits(.isHeader)
                        Spacer(minLength: 0)
                        Button { Native.feel("tap"); close() } label: { Pixels("cross", size: 18).frame(width: 44, height: 44) }
                            .buttonStyle(Press(cut: Circle(), face: Look.deck2, shade: .black))
                            .accessibilityLabel("Close")
                    }
                    ViewThatFits(in: .vertical) {
                        grid
                        ScrollView { grid }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .background(Look.ink, in: cut)
            .background(cut.fill(RoomLook.shade).offset(x: 4, y: 4))
            .accessibilityElement(children: .contain)
            .accessibilityLabel("What's here")
            .accessibilityAction(.escape) { close() }
        }

        private var grid: some View {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 76), spacing: 0)], spacing: 12) {
                ForEach(doors) { door in DoorKey(door: door, waits: waiting.behind(door), open: open) }
            }
            .padding(.bottom, 4)
        }
    }

    // MARK: Two layouts

    /// Keys 72 wide, as many to a row as the strip has room for. It always takes the whole width it is offered: a
    /// lazy grid settled for the width of two keys here, and hid the rest under the edge.
    private struct Rows: Layout {
        private static let wide: CGFloat = 72, gap: CGFloat = 4

        private func rows(_ width: CGFloat?, _ keys: Subviews) -> (across: Int, tall: [CGFloat]) {
            let across = max(1, width.map { $0.isFinite ? Int($0 / Self.wide) : keys.count } ?? keys.count)
            let tall = stride(from: 0, to: keys.count, by: across).map { first in
                keys[first..<min(first + across, keys.count)].map { $0.sizeThatFits(ProposedViewSize(width: Self.wide, height: nil)).height }.max() ?? 0
            }
            return (across, tall)
        }

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            let (across, tall) = rows(proposal.width, subviews)
            return CGSize(width: proposal.width ?? CGFloat(across) * Self.wide, height: tall.reduce(0, +) + Self.gap * CGFloat(max(0, tall.count - 1)))
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            let (across, tall) = rows(bounds.width, subviews)
            for (i, key) in subviews.enumerated() {
                let (row, column) = (i / across, i % across)
                let y = bounds.minY + tall[..<row].reduce(0, +) + Self.gap * CGFloat(row)
                key.place(at: CGPoint(x: bounds.minX + CGFloat(column) * Self.wide, y: y), proposal: ProposedViewSize(width: Self.wide, height: nil))
            }
        }
    }

    /// As tall as what is in it, up to a height. A frame with a `maxHeight` is always that tall where there is room,
    /// and leaves a gap over and under what it holds.
    private struct AtMost: Layout {
        let height: CGFloat

        private func offer(_ asked: ProposedViewSize) -> ProposedViewSize { ProposedViewSize(width: asked.width, height: min(asked.height ?? height, height)) }

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { subviews.first?.sizeThatFits(offer(proposal)) ?? .zero }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
        }
    }

    // MARK: The strips

    /// One row where the dock was, slid sideways, so the room stays in view over it. `over` is a line of keys on
    /// top of the row. It closes on the right: on the left, a second tap would land on Leave.
    fileprivate struct Strip<Over: View, Content: View, Wide: View>: View {
        let name: String
        let close: () -> Void
        /// The part of the row to open at.
        let start: String?
        let over: Over
        let content: Content?
        /// The one thing in its row, as wide as the row.
        let wide: Wide?
        /// More than fits goes on a second row: nothing in it is out of sight.
        var wraps = false

        var body: some View {
            let cut = RoundedRectangle(cornerRadius: 20)
            VStack(spacing: 0) {
                over
                HStack(spacing: 8) {
                    if let content { if wraps { wrapped(content) } else { slid(content) } } else if let wide { wide.frame(maxWidth: .infinity, minHeight: 72).padding(.leading, 12) }
                    Button { Native.feel("tap"); close() } label: { Pixels("cross", size: 18).frame(width: 44, height: 44) }
                        .buttonStyle(Press(cut: Circle(), face: Look.deck2, shade: .black))
                        .accessibilityLabel("Close")
                }
                .padding(.trailing, 8)
            }
            .padding(.vertical, 8)
            .background(Look.ink, in: cut)
            .background(cut.fill(RoomLook.shade).offset(x: 4, y: 4))
            .accessibilityElement(children: .contain)
            .accessibilityLabel(name)
            .accessibilityAction(.escape) { close() }
        }

        private func wrapped(_ content: Content) -> some View {
            let rows = Rows { content }.padding(.leading, 8)
            return AtMost(height: 196) {
                ViewThatFits(in: .vertical) {
                    rows
                    ScrollView { rows }
                }
            }
        }

        private func slid(_ content: Content) -> some View {
            ScrollViewReader { row in
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: 8) { content }.padding(.leading, 8).padding(.trailing, 4)
                }
                .frame(height: 76)
                // What runs on under the closing key is cut off by the strip's own edge, not in the air.
                .clipShape(UnevenRoundedRectangle(topLeadingRadius: 16, bottomLeadingRadius: 16))
                .onChange(of: start, initial: true) { if let start { row.scrollTo(start, anchor: .leading) } }
            }
        }
    }

    /// A question or an offer over a row, and its keys.
    private struct Asks<Content: View>: View {
        @ViewBuilder let content: Content

        var body: some View {
            HStack(spacing: 8) { content }
                .padding(.leading, 12)
                .padding(.trailing, 8)
                .padding(.bottom, 8)
        }
    }

    /// One thing in a row: a piece, a paint, or who can come in, with its name under it.
    private struct Slot<Label: View>: View {
        let says: String
        var name: String?
        var on = false
        var face: Color?
        var ink = Look.paper
        let press: () -> Void
        @ViewBuilder let label: Label

        var body: some View {
            Button(action: press) {
                VStack(spacing: 4) {
                    label
                    if let name { Text(name).font(Look.text(.footnote)).lineLimit(1).minimumScaleFactor(0.8) }
                }
                .padding(name == nil ? 8 : 4)
                .frame(width: name == nil ? 64 : nil, height: 64)
                .frame(minWidth: 64)
            }
            .buttonStyle(Press(cut: RoundedRectangle(cornerRadius: 12), face: face ?? (on ? Look.paper : Look.deck2), ink: ink, shade: .black))
            .accessibilityLabel(says)
            .accessibilityAddTraits(on ? .isSelected : [])
        }
    }

    /// A name in the row: a friend, a kept room, whoever left a stamp.
    private struct Chip<Label: View>: View {
        let says: String
        let press: () -> Void
        @ViewBuilder let label: Label

        var body: some View {
            Button { Native.feel("tap"); press() } label: {
                HStack(spacing: 8) { label }
                    .font(Look.text(.callout))
                    .lineLimit(1)
                    .padding(.leading, 12)
                    .padding(.trailing, 16)
                    .frame(height: 64)
            }
            .buttonStyle(Press(cut: RoundedRectangle(cornerRadius: 12), face: Look.deck2, shade: .black))
            .accessibilityLabel(says)
        }
    }

    /// A break in the row: what is yours on one side, what is for sale on the other.
    private struct Rule: View {
        static let sale = "sale"

        var body: some View {
            Look.deck2.frame(width: 2, height: 48).padding(.horizontal, 4).accessibilityHidden(true)
        }
    }

    /// What it costs, on a yellow ticket; dim when the player does not have that many.
    private struct Price: View {
        let price: Int
        let short: Bool

        var body: some View {
            Text(price == 0 ? "Free" : price.said)
                .font(Look.text(.footnote, .heavy))
                .foregroundStyle(Look.ink)
                .padding(.horizontal, 8)
                .frame(height: 20)
                .background(short ? Look.dim : Look.ticket, in: Stub())
                .fixedSize()
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }

        /// Notched at the sides, like the ticket it is.
        private struct Stub: Shape {
            func path(in rect: CGRect) -> Path {
                let bite: CGFloat = 3
                var path = Path(CGRect(x: rect.minX + bite, y: rect.minY, width: rect.width - bite * 2, height: rect.height))
                for x in [rect.minX, rect.maxX - bite] {
                    path.addRect(CGRect(x: x, y: rect.minY, width: bite, height: rect.height * 0.3))
                    path.addRect(CGRect(x: x, y: rect.minY + rect.height * 0.7, width: bite, height: rect.height * 0.3))
                }
                return path
            }
        }
    }

    /// An item as the row shows it: a piece by itself, and paint the way it goes on, a floor as a diamond and a
    /// wall leaning back from the corner.
    private struct Shelved: View {
        let item: Room.Item

        var body: some View {
            switch item.art {
            case .drawing(let drawing):
                Image(uiImage: RoomCast.shelved(item.id, drawing)).interpolation(.none).resizable().aspectRatio(contentMode: .fit)
            case .paint(let paint):
                PatternView(name: paint.name, colors: paint.colors).frame(width: 48, height: 48).clipShape(Laid(floor: item.kind == "floor"))
            case .unknown:
                Color.clear
            }
        }

        private struct Laid: Shape {
            let floor: Bool

            func path(in rect: CGRect) -> Path {
                let corners: [(Double, Double)] = floor ? [(0.5, 0.12), (1, 0.5), (0.5, 0.88), (0, 0.5)] : [(0.08, 0), (0.92, 0.34), (0.92, 1), (0.08, 0.66)]
                var path = Path()
                path.addLines(corners.map { CGPoint(x: rect.minX + rect.width * $0.0, y: rect.minY + rect.height * $0.1) })
                path.closeSubpath()
                return path
            }
        }
    }

    /// The loan, as a bar that fills: its words are ink where it is paid and paper where it is not.
    private struct Owed: View {
        let loan: Room.Loan

        var body: some View {
            let name = Room.growths[loan.expansion] ?? ""
            let share = loan.amount > 0 ? min(1, Double(loan.paid) / Double(loan.amount)) : 0
            let words = Text("\(name) \(loan.paid.said) / \(loan.amount.said)").font(Look.text(.callout, .heavy)).monospacedDigit()
            GeometryReader { space in
                ZStack {
                    words.foregroundStyle(Look.paper)
                    words.foregroundStyle(RoomLook.ink)
                        .frame(width: space.size.width, height: space.size.height)
                        .background(RoomLook.color)
                        .mask(alignment: .leading) { Rectangle().frame(width: space.size.width * share) }
                }
                .frame(width: space.size.width, height: space.size.height)
            }
            .frame(height: 48)
            .background(Look.deck2)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(name) loan: \(loan.paid.said) of \(loan.amount.said) tickets paid")
        }
    }
}

extension RoomKeys.Strip where Wide == EmptyView {
    init(name: String, close: @escaping () -> Void, start: String? = nil, @ViewBuilder over: () -> Over, @ViewBuilder content: () -> Content) {
        (self.name, self.close, self.start, self.over, self.content, wide) = (name, close, start, over(), content(), nil)
    }
}

extension RoomKeys.Strip where Wide == EmptyView, Over == EmptyView {
    init(name: String, close: @escaping () -> Void, wraps: Bool = false, @ViewBuilder content: () -> Content) {
        self.init(name: name, close: close, over: { EmptyView() }, content: content)
        self.wraps = wraps
    }
}

extension RoomKeys.Strip where Content == EmptyView, Over == EmptyView {
    init(name: String, close: @escaping () -> Void, wide: Wide) {
        (self.name, self.close, start, over, content, self.wide) = (name, close, nil, EmptyView(), nil, wide)
    }
}

extension RoomKeys.Strip where Content == EmptyView, Over == EmptyView, Wide == Text {
    init(name: String, close: @escaping () -> Void, whole: String) {
        self.init(name: name, close: close, wide: Text(whole).font(Look.text(.callout)))
    }
}
