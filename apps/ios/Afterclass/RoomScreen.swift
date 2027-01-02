// The room (docs/ROOM.md, docs/IOS.md §1g): the whole screen, seen corner-on against the campus and its sky.
// This puts the parts together: `RoomBoard.swift` is the room on the glass, `RoomKeys.swift` what floats
// over it, `RoomPlay.swift` what a press does and `RoomStay.swift` whose room is up. What is left here is a
// door that is shut, the wait before one opens, and where the app goes from a room.
import SwiftUI

/// The Room tab, or another player's room opened from a link anywhere in the app.
struct RoomScreen: View {
    /// Whose: nothing is the player's own.
    var handle: String?
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack {
            switch session.who {
            case .unknown: Unread(leave: leave, there: there)
            case .nobody: Knock(handle: handle, leave: leave).onAppear(perform: there)
            case .player(let account):
                // Somebody else on this phone starts over.
                Inside(handle: handle, tickets: account.tickets ?? 0, unread: account.unread ?? 0, session: session, leave: leave, there: there).id(account.card?.handle)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
    }

    /// The tab bar is away while a room is up (`MainTab.fills`), so it carries its own way out: to the tab the player came from.
    private func leave() {
        if handle == nil { router.select(router.before ?? .feed) } else { dismiss() }
    }

    /// The tab has something to show, a room or a shut door, so the bus that brought the player drives off (`Motion.swift`).
    private func there() {
        if handle == nil { router.arrived(.room) }
    }
}

extension API: RoomLine {}

extension RoomScreen {
    private struct Inside: View {
        let handle: String?
        let tickets: Int
        let unread: Int
        let leave: () -> Void
        let there: () -> Void
        @State private var stay: Room.Stay
        /// The view stands across the street.
        @State private var away = false
        /// The first picture is up.
        @State private var up = false
        @State private var asksHall = false
        /// The sky was looked at again since the room opened.
        @State private var looked = false
        @EnvironmentObject private var router: Router
        @Environment(\.openURL) private var openURL
        @Environment(\.scenePhase) private var phase

        init(handle: String?, tickets: Int, unread: Int, session: Session, leave: @escaping () -> Void, there: @escaping () -> Void) {
            (self.handle, self.tickets, self.unread, self.leave, self.there) = (handle, tickets, unread, leave, there)
            _stay = State(initialValue: Room.Stay(handle) { whose in
                Room.Play(handle: whose, line: API.shared, feel: { Native.feel($0) }, spent: { await session.refresh() })
            })
        }

        var body: some View {
            let play = stay.play
            GeometryReader { space in
                ZStack {
                    if let home = play.view, let scene = play.scene(person: RoomCast.whole(home.owner.look), icons: Art.sprites, flyer: RoomCast.flyer) {
                        RoomBoard(play: play, scene: scene, home: home, away: $away, visit: { go(.visit($0)) }, open: router.open, ready: { up = true; there() })
                            .ignoresSafeArea()
                        Falling(sky: home.sky).ignoresSafeArea()
                        if up {
                            RoomKeys(play: play, home: home, seen: scene.see, going: stay.going, edge: space.safeAreaInsets, away: $away, go: go, open: router.open, askHall: { asksHall = true })
                        } else {
                            Opening()
                        }
                    } else if let door = door(play) {
                        door.onAppear(perform: there)
                    } else {
                        Opening()
                    }
                }
            }
            .background(Opening.night.ignoresSafeArea())
            .sheet(isPresented: $asksHall) { halls(play) }
            .onChange(of: tickets, initial: true) { stay.play.tickets = tickets }
            .onChange(of: unread, initial: true) { stay.play.unread = unread }
            // The shop sends something to be seen here.
            .onChange(of: router.asked[.room], initial: true) { _, address in
                guard handle == nil, let id = Room.tried(address) else { return }
                _ = stay.home()
                stay.play.want(id)
            }
            // A second tap on the tab is the way back to the player's own room, as it stands on every other tab.
            .onChange(of: router.tops[.room]) { if handle == nil { away = false; _ = stay.home() } }
            .task(id: handle == nil ? router.wakes[.room] : nil) { await stay.play.again() }
            .task(id: phase) { await watch() }
            #if DEBUG
            .task(id: up) { if up, let shot = Rehearsal.room { pose(shot) } }
            #endif
        }

        #if DEBUG
        /// For a picture of it (`Rehearsal`).
        private func pose(_ shot: String) {
            switch shot {
            case "pieces": stay.play.toggle(.pieces)
            case "paint": stay.play.toggle(.paint)
            case "door": stay.play.toggle(.door)
            case "hold": if let first = stay.play.view?.standing.first { stay.play.pick(first.itemId) }
            case "back": away = true
            case "here": stay.play.toggle(.here)
            case "laptop": stay.play.toggle(.place(.laptop))
            case "board": stay.play.toggle(.place(.board))
            case "window": stay.play.toggle(.place(.window))
            case "you": stay.play.toggle(.place(.you))
            default: break
            }
        }
        #endif

        /// Out of the window again: soon after the room opens, since the first answer may come before the weather is known, then now and then.
        private func watch() async {
            guard phase == .active else { return }
            var wait = looked ? 1.0 : 20.0
            while true {
                do { try await Task.sleep(for: .seconds(wait)) } catch { return }
                looked = true
                await stay.play.lookOut()
                wait = 300
            }
        }

        // MARK: Going somewhere

        private func go(_ act: Room.Act) {
            switch act {
            case .leave: leave()
            case .home: if !stay.home() { router.open("/room") }
            case .visit(let who):
                // It is counted as the screen it is on the site, though this one never left.
                Views.count("room.visit")
                Task { await stay.visit(who) }
            case .insta(let name): if let url = URL(string: "https://www.instagram.com/\(name.escaped)/") { openURL(url) }
            default: break
            }
        }

        private func halls(_ play: Room.Play) -> some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Where do you live?").font(Look.display(22)).foregroundStyle(Look.paper).accessibilityAddTraits(.isHeader)
                    HallPicker(own: play.view?.own?.hall, seenBy: play.view?.own?.hallSeenBy, season: play.view?.sky.season ?? .fall, busy: play.busy) { hall in
                        asksHall = false
                        play.live(in: hall)
                    }
                }
                .padding(16)
                .padding(.top, 12)
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationBackground(Look.night)
            // The room it is about stays in view and can be moved behind it.
            .presentationBackgroundInteraction(.enabled(upThrough: .medium))
        }

        // MARK: Shut

        private func door(_ play: Room.Play) -> Door? {
            if play.term != nil, let why = play.keptRefusal {
                return Door(title: "Kept room", line: why.message, mark: .sign("!"), leave: leave) {
                    Button("Try again") { if let term = play.term { Task { await play.openKept(term) } } }.buttonStyle(RoomKeys.Slab(shade: RoomLook.shade))
                    Button("Now") { play.closeKept() }.buttonStyle(RoomKeys.Slab.quiet)
                }
            }
            if case .shut(let theirs) = play.answer {
                let friends = theirs.closed == "friends"
                let line = theirs.closed == "empty" ? "Has not moved in yet." : friends ? "Friends only." : "Not taking visitors."
                return Door(title: "@\(theirs.owner.handle)", line: line, mark: .player(theirs.owner), leave: leave) {
                    Button(friends ? "See profile" : "Profile") { router.open("/u/\(theirs.owner.handle.escaped)") }.buttonStyle(RoomKeys.Slab.quiet)
                    Button("My room") { go(.home) }.buttonStyle(RoomKeys.Slab(shade: RoomLook.shade))
                }
            }
            guard play.answer == nil, let why = play.refusal else { return nil }
            if why.status == 404 {
                return Door(title: "No such room", line: "Nobody by that name lives here.", mark: .sign("?"), leave: leave) {
                    Button("Your room") { go(.home) }.buttonStyle(RoomKeys.Slab.quiet)
                }
            }
            return Door(title: "Room", line: why.message, mark: .sign("!"), leave: leave) {
                Button("Try again") { Task { await play.load() } }.buttonStyle(RoomKeys.Slab(shade: RoomLook.shade))
            }
        }
    }

    /// Who is playing is not known yet: the app has only just started, or there was no signal when it did.
    private struct Unread: View {
        let leave: () -> Void
        let there: () -> Void
        @EnvironmentObject private var session: Session
        @State private var lost = false

        var body: some View {
            if lost {
                Door(title: "Room", line: "No signal.", mark: .sign("!"), leave: leave) {
                    Button("Try again") { lost = false }.buttonStyle(RoomKeys.Slab(shade: RoomLook.shade))
                }
                .onAppear(perform: there)
            } else {
                Opening().task {
                    await session.refresh()
                    lost = session.who == .unknown
                }
            }
        }
    }

    /// A room's door to somebody who is not signed in. A friend's link is how a new player arrives, so it says
    /// whose room this is. Whether anyone lives there is not said until they sign in.
    private struct Knock: View {
        let handle: String?
        let leave: () -> Void
        @EnvironmentObject private var router: Router

        var body: some View {
            Door(
                title: handle.map { "@\($0)'s room" } ?? "Your room",
                line: handle == nil ? "A dorm room that is yours for four years." : "Sign in to see how they set it up.",
                mark: .icon("person"), leave: leave
            ) {
                Button("Sign in") { router.open("/signin?next=/room\(handle.map { "/\($0.escaped)" } ?? "")") }.buttonStyle(RoomKeys.Slab(shade: RoomLook.shade))
            }
        }
    }

    /// The hall outside a room, the same one the picture on its link shows: whoever taps that picture lands where it was drawn.
    private struct Door: View {
        enum Mark {
            case sign(String), icon(String), player(Card)
        }

        let title: String
        let line: String
        let mark: Mark
        let leave: () -> Void
        private let keys: AnyView

        init(title: String, line: String, mark: Mark, leave: @escaping () -> Void, @ViewBuilder keys: () -> some View) {
            (self.title, self.line, self.mark, self.leave) = (title, line, mark, leave)
            self.keys = AnyView(keys())
        }

        var body: some View {
            ZStack {
                VStack(spacing: 16) {
                    picture.padding(.bottom, 56)
                    Text(title).font(Look.display(title.count > 14 ? 24 : 32)).multilineTextAlignment(.center).minimumScaleFactor(0.6).accessibilityAddTraits(.isHeader)
                    Text(line).font(Look.text(.callout)).multilineTextAlignment(.center)
                    VStack(spacing: 16) { keys }.padding(.top, 4)
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 96)
                RoomKeys.Dock(keys: [Room.DockKey(label: "Leave", icon: "undo", at: 1, act: .leave, says: "Leave the room")], face: Look.line) { _ in
                    Native.feel("tap")
                    leave()
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 8)
                .frame(maxHeight: .infinity, alignment: .bottom)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .foregroundStyle(Look.paper)
            .background(Color(hex: 0x1B2052).ignoresSafeArea())
        }

        private var picture: some View {
            ZStack {
                // The frame, and the leaf in it with its light side and its dark one.
                UnevenRoundedRectangle(topLeadingRadius: 16, topTrailingRadius: 16).fill(Look.ink).frame(width: 160, height: 200)
                    .background(UnevenRoundedRectangle(topLeadingRadius: 16, topTrailingRadius: 16).fill(Look.ink).offset(x: 8))
                UnevenRoundedRectangle(topLeadingRadius: 8, topTrailingRadius: 8).fill(Color(hex: 0x19C2A0))
                    .overlay(alignment: .top) { Color.white.opacity(0.25).frame(height: 8) }
                    .overlay(alignment: .leading) { Color.white.opacity(0.25).frame(width: 8).padding(.top, 8) }
                    .overlay(alignment: .trailing) { Look.ink.opacity(0.2).frame(width: 8) }
                    .clipShape(UnevenRoundedRectangle(topLeadingRadius: 8, topTrailingRadius: 8))
                    .overlay { plate }
                    .overlay(alignment: .topTrailing) {
                        Circle().fill(Look.ticket).frame(width: 16, height: 16).overlay(Circle().strokeBorder(Look.ink, lineWidth: 3)).offset(x: -16, y: 106)
                    }
                    .frame(width: 136, height: 188)
                    .offset(y: 6)
            }
            .frame(width: 160, height: 200)
            // The skirting board and the floor from wall to wall and down behind the words, the mat, and the light under the door.
            .background(alignment: .top) {
                ZStack(alignment: .top) {
                    VStack(spacing: 0) { Color(hex: 0x2A3070).frame(height: 16); Color(hex: 0x0B0E24) }.frame(width: 1200, height: 1200).offset(y: 184)
                    Path { path in
                        path.addLines([CGPoint(x: 0, y: 0), CGPoint(x: 168, y: 0), CGPoint(x: 160, y: 20), CGPoint(x: -8, y: 20)])
                        path.closeSubpath()
                    }
                    .fill(Look.ticket)
                    .frame(width: 168, height: 20)
                    .offset(y: 200)
                    RoundedRectangle(cornerRadius: 6).fill(Color(hex: 0xFF4D8F)).overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Look.ink, lineWidth: 4)).frame(width: 120, height: 20).offset(y: 208)
                }
            }
            .accessibilityHidden(true)
        }

        @ViewBuilder
        private var plate: some View {
            switch mark {
            case .sign(let sign): Text(sign).font(.custom("DelaGothicOne-Regular", fixedSize: 40)).foregroundStyle(Look.ink)
            case .icon(let name): Pixels(name, size: 40).foregroundStyle(Look.ink)
            case .player(let card): Avatar(card: card, size: 56)
            }
        }
    }

    /// A room on its way: the night the building stands in and the floor's outline, so going there is a blink of sky and not of color.
    private struct Opening: View {
        /// The first moment, before the sky is on the screen.
        static let night = Color(hex: 0x101845)

        var body: some View {
            ZStack {
                Self.night
                RoomKeys.Stepped(seconds: 0.4) { dim in
                    Diamond().fill(Look.line).frame(width: 280, height: 140).opacity(dim ? 0.55 : 1)
                }
            }
            .ignoresSafeArea()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Opening the room")
        }

        private struct Diamond: Shape {
            func path(in rect: CGRect) -> Path {
                var path = Path()
                path.addLines([CGPoint(x: rect.midX, y: rect.minY), CGPoint(x: rect.maxX, y: rect.midY), CGPoint(x: rect.midX, y: rect.maxY), CGPoint(x: rect.minX, y: rect.midY)])
                path.closeSubpath()
                return path
            }
        }
    }
}
