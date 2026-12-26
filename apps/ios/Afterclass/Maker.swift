// The character maker, in Swift (docs/IOS.md §1c): the player on a stage in their own color, and under it a
// sheet of paper with stickers, every one of them the player themselves with that one thing changed. The same
// groups, parts, words and steps as the site's /character; what is offered where is MakerRules.swift.
import SwiftUI
import UIKit

/// `/character`: the maker, once it is known who is playing.
struct CharacterScreen: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var refusal: Refusal?

    private let room = Art.room("character")

    var body: some View {
        switch session.who {
        case .player(let account):
            if let card = account.card, let look = card.look, Making.rules.who(look) != nil {
                Maker(handle: card.handle, saved: look, made: account.characterMade ?? false, title: "Your character", onDone: { dismiss() }) {
                    Cross(label: "Back") { dismiss() }
                }
                .id(card.handle)
            } else {
                // A character made with something this copy of the app has no art for yet.
                bare { Bare(icon: room.icon, title: "Update the app to change your character.", key: "Back") { dismiss() } }
            }
        case .nobody:
            bare { Bare(icon: room.icon, title: "Sign in to make yours.", key: "Sign in") { router.open("/signin?next=/character") } }
        case .unknown:
            bare {
                if let refusal {
                    Bare(icon: room.icon, title: refusal.message, key: "Again") { Task { await load() } }
                } else {
                    // The shape of the sheet while it is on the way.
                    RoundedRectangle(cornerRadius: 24).fill(Look.deck).frame(height: 420).accessibilityHidden(true)
                }
            }
            .task { await load() }
        }
    }

    private func bare<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        Screen(reload: load) { Marquee(room: room) { EmptyView() } } content: { content() }
    }

    private func load() async {
        refusal = nil
        await session.refresh()
        // Only a real answer changes who is playing, so still not knowing is no answer.
        if session.who == .unknown { refusal = .unreached }
    }
}

/// The rules, read once.
enum Making {
    static let rules: MakerRules = {
        guard let file = Bundle.main.url(forResource: "Maker", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let book = try? JSONDecoder().decode(MakerBook.self, from: data)
        else { fatalError("Maker.json is missing from the app") }
        return MakerRules(art: Cast.art, book: book)
    }()
}

/// The maker itself. `lead` is the way out without saving, bottom left, and `title` stands beside Save.
/// `onDone` runs once the character is saved, or at once when there was nothing to save.
struct Maker<Lead: View>: View {
    private struct Saved: Encodable { let look: String }

    let handle: String
    /// The character on the server, which everyone sees.
    let saved: String
    /// False until the player has made one of their own.
    let made: Bool
    let title: String
    let onDone: () -> Void
    private let lead: Lead

    @EnvironmentObject private var session: Session
    @Environment(\.accessibilityReduceMotion) private var calm
    @State private var steps: MakerSteps
    @State private var at: String
    /// The part each group was left on, so going back to a group goes back to it.
    @State private var left: [String: Field] = [:]
    @State private var busy = false
    @State private var cheering = false
    @State private var problem: String?
    @State private var posing = false
    @State private var gone = false

    private let rules = Making.rules
    private var book: MakerBook { rules.book }

    init(handle: String, saved: String, made: Bool, title: String, onDone: @escaping () -> Void, @ViewBuilder lead: () -> Lead) {
        self.handle = handle
        self.saved = saved
        self.made = made
        self.title = title
        self.onDone = onDone
        self.lead = lead()
        _steps = State(initialValue: Self.opened(handle, saved))
        _at = State(initialValue: made ? "hair" : "start")
    }

    /// From what is saved, with what was changed last time and not saved yet on top.
    private static func opened(_ handle: String, _ saved: String) -> MakerSteps {
        let draft = MakerDraft.read(handle).flatMap { Making.rules.who($0) }?.look
        return MakerSteps(from: saved, to: draft ?? saved, kept: Making.rules.book.kept)
    }

    var body: some View {
        let look = steps.now
        let who = Cast.person(look)
        let group = book.groups.first { $0.key == at } ?? book.groups[0]
        let part = rules.opened(group, on: who, asked: left[at])
        let near = part?.near ?? false
        let tile = Color(hex: who.tile)
        let shade = Color(hex: Paint.mix(who.tile, Paint.hex("#0b0d1c"), 0.38))

        GeometryReader { space in
            let safe = space.safeAreaInsets
            let whole = CGSize(width: space.size.width, height: space.size.height + safe.top + safe.bottom)
            let stage = (whole.height * 0.41).rounded()
            VStack(spacing: 0) {
                Podium(who: who, look: look, near: near && !cheering, cheering: cheering, size: CGSize(width: whole.width, height: stage), top: safe.top)
                    .overlay(alignment: .top) { top(near: near).padding(.top, max(12, safe.top)) }
                    .overlay(alignment: .bottom) { tools(who, part?.nudge) }
                panel(group, part, who, look, width: whole.width, foot: safe.bottom)
                    // What is being saved is what is on the screen: nothing can be picked until the answer is back,
                    // by VoiceOver either, which does not go by hit testing.
                    .disabled(busy)
                    .background(Look.paper, in: sheet)
                    .background(shade, in: sheet.offset(y: -4))
            }
            .frame(width: whole.width, height: whole.height)
            .ignoresSafeArea()
        }
        .background(tile.ignoresSafeArea())
        .environment(\.shade, shade)
        .animation(calm ? nil : .easeOut(duration: 0.2), value: who.tile)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .statusBarHidden()
        .toolbar(.hidden, for: .navigationBar)
        .background(SwipeBack())
        .sensoryFeedback(.selection, trigger: look)
        .sensoryFeedback(.selection, trigger: part?.field)
        .sensoryFeedback(.success, trigger: cheering) { _, now in now }
        .onChange(of: saved) { was, now in
            // Changed somewhere else while this was open and untouched: go on from there.
            if !busy, steps.now == was { steps = MakerSteps(from: now, to: now, kept: book.kept) }
        }
        .fullScreenCover(isPresented: $posing) {
            Selfie(who: who) { next in
                // Their colors are on; the hair was a guess, so that is the part to go on with.
                go { $0.step(to: next) }
                left["hair"] = .hair
                at = "hair"
                posing = false
            }
            .environment(\.shade, shade)
        }
        .task { await session.refresh() }
        .onAppear { gone = false }
        .onDisappear { gone = true }
        #if DEBUG
        .onAppear(perform: rehearse)
        #endif
    }

    private var sheet: UnevenRoundedRectangle { UnevenRoundedRectangle(topLeadingRadius: 24, topTrailingRadius: 24) }

    // MARK: Over the stage

    private func top(near: Bool) -> some View {
        HStack(spacing: 12) {
            // Close up, the hair needs the room.
            Text(title)
                .font(Look.display(20))
                .foregroundStyle(Look.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityAddTraits(.isHeader)
                .opacity(near ? 0 : 1)
                .animation(calm ? nil : .easeOut(duration: 0.16), value: near)
            Spacer(minLength: 0)
            Button(finished ? "Done" : "Save") { Task { await save() } }
                .buttonStyle(Knob(word: true, fades: false))
                .disabled(busy)
        }
        .padding(.leading, 16)
        .padding(.trailing, 12)
    }

    /// The way out at the bottom left, under the thumb, and across from it what changes the person on the stage.
    private func tools(_ who: Figure, _ nudge: MakerBook.Nudge?) -> some View {
        HStack(alignment: .bottom, spacing: 8) {
            lead
            Spacer(minLength: 0)
            Button { go { $0.back() } } label: { Pixels("undo", size: 20) }
                .buttonStyle(Knob())
                .accessibilityLabel("Undo")
                .disabled(busy || !steps.canUndo)
            VStack(spacing: 12) {
                if let nudge, !busy { Move(nudge: nudge, who: who) { next in go { $0.step(to: next.look) } } }
                Button { go { $0.step(to: rules.shuffle { .random(in: 0 ..< 1) }.look) } } label: { Pixels("dice", size: 20) }
                    .buttonStyle(Knob())
                    .accessibilityLabel("Shuffle")
                    .disabled(busy)
            }
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 16)
    }

    // MARK: The sheet

    private func panel(_ group: MakerBook.Group, _ part: MakerBook.Part?, _ who: Figure, _ look: String, width: CGFloat, foot: CGFloat) -> some View {
        VStack(spacing: 0) {
            if let problem {
                Notice(text: problem, tone: .bad).padding(.horizontal, 16).padding(.top, 12)
            }
            Groups(rules: rules, who: who, look: look, width: width, at: $at)
            if let part {
                Parts(parts: rules.parts(group, on: who), group: group.label, at: part.field) { left[at] = $0 }
                    .id(group.key)
                Options(rules: rules, part: part, who: who, look: look, foot: foot, pick: { field, option in go { $0.step(to: who.with(field, option).look) } }) { left[at] = .hat }
                    // Each part opens with what is worn now in view.
                    .id(part.field)
            } else {
                Starters(people: book.starters, look: look, foot: foot, onPhoto: { posing = true }) { person in go { $0.step(to: person) } }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    // MARK: What happens

    private var finished: Bool { made && steps.now == saved }

    private func go(_ change: (inout MakerSteps) -> Void) {
        guard !busy else { return }
        problem = nil
        change(&steps)
        MakerDraft.keep(handle, steps.now == saved ? nil : steps.now)
    }

    private func save() async {
        guard !busy else { return }
        guard !finished else { return onDone() }
        busy = true
        problem = nil
        let sent = steps.now
        do {
            let _: Nothing = try await API.shared.send("PUT", "/api/v1/account/character", body: Saved(look: sent))
        } catch {
            busy = false
            problem = (error as? Refusal ?? .unread).message
            return
        }
        MakerDraft.settle(handle, sent)
        // Happy about it for a moment.
        cheering = true
        let happy = Task { try? await Task.sleep(for: .milliseconds(calm ? 0 : 700)) }
        await session.refresh()
        await happy.value
        // The way out works during a save, and a reminder can open its page over this one. Whoever is somewhere
        // else by now stays there, and finds the maker ready if they come back to it.
        guard !gone else {
            busy = false
            cheering = false
            return
        }
        onDone()
    }

    #if DEBUG
    private func rehearse() {
        guard let part = Rehearsal.part else { return }
        if let group = book.groups.first(where: { $0.parts.contains { $0.field.name == part } }) {
            at = group.key
            left[group.key] = group.parts.first { $0.field.name == part }?.field
        } else if book.groups.contains(where: { $0.key == part }) {
            at = part
        } else {
            posing = true
        }
    }
    #endif
}

// MARK: - The stage

private struct Podium: View {
    let who: Figure
    let look: String
    let near: Bool
    let cheering: Bool
    let size: CGSize
    let top: CGFloat

    @Environment(\.accessibilityReduceMotion) private var calm
    @Environment(\.displayScale) private var scale
    @State private var blinking = false

    var body: some View {
        // The head stays under the island, close up too. Whole screen pixels to a cell, so every cell is as wide as the next.
        let room = size.height - max(56, top + 36)
        let cell = max(1, (room / 54 * scale).rounded(.down)) / scale
        let tall = cell * 54
        ZStack {
            Floor().fill(Look.ink.opacity(0.22))
            Whole(look: look, over: face)
                .keyframeAnimator(initialValue: 0.0, trigger: calm ? "" : "\(look) \(cheering)") { person, up in
                    person.offset(y: -tall * 0.03 * up)
                } keyframes: { _ in
                    // One small hop for every change, and two for being saved.
                    let beat = cheering ? 0.28 : 0.2
                    LinearKeyframe(1, duration: beat * 0.4, timingCurve: .easeOut)
                    LinearKeyframe(0, duration: beat * 0.6, timingCurve: .easeOut)
                    LinearKeyframe(cheering ? 1 : 0, duration: beat * 0.4, timingCurve: .easeOut)
                    LinearKeyframe(0, duration: beat * 0.6, timingCurve: .easeOut)
                }
        }
        .frame(width: cell * 40, height: tall)
        // Closer, so the face fills the stage and the shoulders go down behind the sheet.
        .scaleEffect(near ? 1.42 : 1, anchor: UnitPoint(x: 0.5, y: 0.4))
        .offset(y: near ? tall * 0.08 : 0)
        .animation(calm ? nil : .timingCurve(0.2, 0.9, 0.3, 1.15, duration: 0.26), value: near)
        .padding(.bottom, 8)
        .frame(width: size.width, height: size.height, alignment: .bottom)
        .clipped()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Your character")
        .accessibilityAddTraits(.isImage)
        .task(id: calm) {
            while !calm, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(4.4))
                blinking = true
                try? await Task.sleep(for: .milliseconds(140))
                blinking = false
            }
        }
    }

    private var face: [Field: Int] {
        if cheering { return Making.rules.book.cheering }
        return blinking ? Making.rules.book.blinking(who) : [:]
    }

    /// The floor under them, stepped like everything else here: rows of [down, half width].
    private struct Floor: Shape {
        func path(in rect: CGRect) -> Path {
            let cell = rect.width / 40
            var path = Path()
            for (down, half) in [(-3, 9), (-2, 13), (-1, 15), (0, 16), (1, 15), (2, 13), (3, 9)] {
                path.addRect(CGRect(x: rect.minX + CGFloat(20 - half) * cell, y: rect.minY + CGFloat(50 + down) * cell, width: CGFloat(half * 2) * cell, height: cell))
            }
            return path
        }
    }
}

// MARK: - Keys

private struct KeyShade: EnvironmentKey {
    static let defaultValue = Look.ink.opacity(0.38)
}

extension EnvironmentValues {
    /// The hard shadow under a key: the backdrop's own color, darker.
    var shade: Color {
        get { self[KeyShade.self] }
        set { self[KeyShade.self] = newValue }
    }
}

/// The way out of a screen that is one color.
struct Cross: View {
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) { Pixels("cross", size: 20) }
            .buttonStyle(Knob())
            .accessibilityLabel(label)
    }
}

/// A key on the stage: round for a picture, a pill for a word, with a hard shadow in the backdrop's own color.
struct Knob: ButtonStyle {
    var word = false
    var face = Look.ink
    var ink = Look.paper
    /// Off for a key that only waits for a save, which is over in a moment.
    var fades = true
    @Environment(\.shade) private var shade
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Look.text(.body, .heavy))
            .foregroundStyle(ink)
            .padding(.horizontal, word ? 20 : 0)
            .frame(minWidth: 44, minHeight: 44)
            .background(face, in: Capsule())
            .offset(y: configuration.isPressed ? 4 : 0)
            .background { Capsule().fill(shade).offset(y: 4) }
            .compositingGroup()
            .opacity(enabled || !fades ? 1 : 0.35)
            .contentShape(Rectangle())
    }
}

/// A sticker gives a little under the finger.
private struct Sticker: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .animation(.easeOut(duration: 0.08), value: configuration.isPressed)
            .contentShape(Rectangle())
    }
}

/// Beside the face: moves the mouth up and down, or the eyes closer and wider, one step at a time.
private struct Move: View {
    let nudge: MakerBook.Nudge
    let who: Figure
    let onMove: (Figure) -> Void
    @Environment(\.shade) private var shade

    var body: some View {
        VStack(spacing: 0) {
            ForEach(nudge.keys.indices, id: \.self) { i in
                let next = Making.rules.nudged(who, nudge, by: i == 0 ? -1 : 1)
                Button { if let next { onMove(next) } } label: {
                    Pixels(nudge.keys[i].icon, size: 20)
                        .foregroundStyle(Look.paper.opacity(next == nil ? 0.35 : 1))
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(Sticker())
                .disabled(next == nil)
                .accessibilityLabel(nudge.keys[i].label)
                .accessibilityValue(Making.rules.book.name(nudge.field, who[nudge.field]))
            }
        }
        .background(Look.ink, in: Capsule())
        .background { Capsule().fill(shade).offset(y: 4) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(nudge.label)
    }
}

// MARK: - The two rows

/// The groups, each a picture of the player.
private struct Groups: View {
    let rules: MakerRules
    let who: Figure
    let look: String
    let width: CGFloat
    @Binding var at: String

    var body: some View {
        let groups = rules.book.groups
        let gaps = CGFloat(groups.count - 1) * 4
        // All of them across the screen, or as many as fit at a finger's width.
        let each = max(44, (width - 24 - gaps) / CGFloat(groups.count))
        Row(at: at) {
            HStack(spacing: 4) {
                ForEach(groups) { group in
                    Button { at = group.key } label: {
                        VStack(spacing: 4) {
                            art(group).frame(width: 44, height: 32)
                            Text(group.label)
                                .font(Look.text(.caption, .heavy))
                                .foregroundStyle(Look.ink)
                                .lineLimit(1)
                                .minimumScaleFactor(0.6)
                        }
                        .padding(.vertical, 4)
                        .frame(width: each)
                        .background(group.key == at ? Color(hex: who.tile) : .clear, in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(Sticker())
                    .accessibilityLabel(group.label)
                    .accessibilityAddTraits(group.key == at ? .isSelected : [])
                }
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
        }
        .accessibilityLabel("Your character")
    }

    @ViewBuilder
    private func art(_ group: MakerBook.Group) -> some View {
        if let crop = group.crop {
            Cut(look: look, crop: crop, over: rules.wearing(group, on: who)).clipShape(RoundedRectangle(cornerRadius: 8))
        } else {
            // A patch of their own skin.
            RoundedRectangle(cornerRadius: 12)
                .fill(Color(hex: rules.swatches(.skin, on: who)?[who[.skin]] ?? who.tile))
                .strokeBorder(Look.ink, lineWidth: 2)
                .frame(width: 32)
        }
    }
}

/// The parts of the group that is open, each a word.
private struct Parts: View {
    let parts: [MakerBook.Part]
    let group: String
    let at: Field
    let onOpen: (Field) -> Void

    var body: some View {
        Row(at: at) {
            HStack(spacing: 0) {
                ForEach(parts) { part in
                    let on = part.field == at
                    Button { onOpen(part.field) } label: {
                        // The word is a pill 28 tall in a key 44 tall.
                        Text(part.label)
                            .font(Look.text(.caption, .heavy))
                            .foregroundStyle(on ? Look.paper : Look.ink)
                            .padding(.horizontal, 12)
                            .frame(minHeight: 28)
                            .background(on ? Look.ink : .clear, in: Capsule())
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(Sticker())
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .padding(.horizontal, 8)
        }
        .accessibilityLabel(group)
    }
}

/// One line to swipe, with what is open in the middle of it.
private struct Row<At: Hashable, Content: View>: View {
    let at: At
    @ViewBuilder let content: Content
    @Environment(\.accessibilityReduceMotion) private var calm

    var body: some View {
        ScrollViewReader { line in
            ScrollView(.horizontal, showsIndicators: false) { content }
                .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                .fixedSize(horizontal: false, vertical: true)
                .onAppear { line.scrollTo(at, anchor: .center) }
                .onChange(of: at) { withAnimation(calm ? nil : .easeOut(duration: 0.2)) { line.scrollTo(at, anchor: .center) } }
        }
        .accessibilityElement(children: .contain)
    }
}

// MARK: - What can be picked

/// A cut of a player. The icon ends at the shoulders; anything lower comes from the whole picture.
private struct Cut: View {
    static let icon = [0, 0, 40, 40]

    let look: String
    let crop: [Int]
    var over: [Field: Int] = [:]

    var body: some View {
        let whole = Cast.image(Cast.person(look, over), crop[1] + crop[3] > 40 ? .big : .icon, key: Cast.key(look, over))
        let part = whole.cgImage?.cropping(to: CGRect(x: crop[0], y: crop[1], width: crop[2], height: crop[3]))
        Image(uiImage: part.map { UIImage(cgImage: $0) } ?? whole)
            .interpolation(.none)
            .resizable()
            .aspectRatio(CGFloat(crop[2]) / CGFloat(crop[3]), contentMode: .fit)
            .accessibilityHidden(true)
    }
}

/// Someone on a backdrop, edge to edge.
struct Portrait: View {
    let look: String
    let back: UInt32
    var ring: CGFloat = 0

    var body: some View {
        Cut(look: look, crop: Cut.icon)
            .background(Color(hex: back))
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .overlay { if ring > 0 { RoundedRectangle(cornerRadius: 16).strokeBorder(Look.ink, lineWidth: ring) } }
    }
}

private let faces = [GridItem(.adaptive(minimum: 100), spacing: 8)]

/// One part: its colors, which stay while its options scroll by, and the options.
private struct Options: View {
    let rules: MakerRules
    let part: MakerBook.Part
    let who: Figure
    let look: String
    let foot: CGFloat
    let pick: (Field, Int) -> Void
    let onHeadwear: () -> Void

    private var worn: Int { who[part.field] }
    private var names: [String] { rules.book.names[part.field.rawValue] }

    var body: some View {
        let colors = rules.colors(part.field, on: who)
        let gone = rules.gone(part.field, on: who)
        VStack(spacing: 0) {
            if let colors, let swatches = rules.swatches(colors.field, on: who) {
                Row(at: who[colors.field]) {
                    HStack(spacing: 8) {
                        ForEach(swatches.indices, id: \.self) { i in
                            swatch(colors.field, i, swatches[i]).frame(width: 44)
                        }
                    }
                    .padding(.horizontal, 16)
                }
                .padding(.top, 12)
                .padding(.bottom, 8)
                .opacity(colors.off ? 0.3 : 1)
                .disabled(colors.off)
                .accessibilityLabel(colors.label)
            }
            if gone {
                if part.field == .hair { covered }
                Spacer(minLength: 0)
            } else {
                ScrollViewReader { sheet in
                    ScrollView {
                        grid
                            .padding(.horizontal, 16)
                            .padding(.top, colors == nil ? 12 : 4)
                            .padding(.bottom, max(24, foot))
                    }
                    .onAppear { sheet.scrollTo(worn, anchor: .center) }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(part.label)
            }
        }
    }

    @ViewBuilder
    private var grid: some View {
        switch part.kind {
        case .colors:
            // Six to a row: two depths of skin, each in its three undertones.
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 6), spacing: 8) {
                ForEach(names.indices, id: \.self) { i in swatch(part.field, i, rules.swatches(part.field, on: who)?[i] ?? 0) }
            }
        case .backs:
            LazyVGrid(columns: faces, spacing: 8) {
                ForEach(names.indices, id: \.self) { i in
                    choice(part.field, i) { Portrait(look: look, back: rules.swatches(part.field, on: who)?[i] ?? 0, ring: i == worn ? 3 : 0) }
                }
            }
        case .pictures:
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 76), spacing: 8)], spacing: 8) {
                ForEach(names.indices, id: \.self) { i in
                    choice(part.field, i) {
                        // A cut that is face from edge to edge has the corners of the sticker it is on.
                        Cut(look: look, crop: part.crop ?? Cut.icon, over: part.over.merging([part.field: i]) { $1 })
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .padding(4)
                            .frame(maxWidth: .infinity, minHeight: 60)
                            .background(i == worn ? Color(hex: who.tile) : .clear, in: RoundedRectangle(cornerRadius: 16))
                            .overlay { if i == worn { RoundedRectangle(cornerRadius: 16).strokeBorder(Look.ink, lineWidth: 3) } }
                    }
                }
            }
        }
    }

    private func swatch(_ field: Field, _ i: Int, _ color: UInt32) -> some View {
        choice(field, i) {
            RoundedRectangle(cornerRadius: 12)
                .fill(Color(hex: color))
                .overlay {
                    if who[field] == i {
                        RoundedRectangle(cornerRadius: 9).inset(by: 3).strokeBorder(Look.paper, lineWidth: 4)
                        RoundedRectangle(cornerRadius: 12).strokeBorder(Look.ink, lineWidth: 3)
                    } else {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(Look.ink.opacity(0.22), lineWidth: 2)
                    }
                }
                .frame(height: 44)
        }
    }

    private func choice<Shown: View>(_ field: Field, _ i: Int, @ViewBuilder shown: () -> Shown) -> some View {
        Button { pick(field, i) } label: { shown() }
            .buttonStyle(Sticker())
            .accessibilityLabel(rules.book.name(field, i))
            .accessibilityAddTraits(who[field] == i ? .isSelected : [])
    }

    /// The hair of someone whose headwear covers it. It is still there to pick, one key away.
    private var covered: some View {
        HStack(spacing: 12) {
            Text("Your headwear covers your hair.")
                .font(Look.text())
                .foregroundStyle(Look.ink)
            Spacer(minLength: 0)
            Button("Headwear", action: onHeadwear).buttonStyle(Knob(word: true, fades: false))
        }
        .padding(.horizontal, 16)
        .padding(.top, 20)
    }
}

/// Start: people to start from, and the first of them is you.
private struct Starters: View {
    let people: [String]
    let look: String
    let foot: CGFloat
    let onPhoto: () -> Void
    let onPick: (String) -> Void

    var body: some View {
        ScrollView {
            LazyVGrid(columns: faces, spacing: 8) {
                Button(action: onPhoto) {
                    Look.ink
                        .aspectRatio(1, contentMode: .fit)
                        .overlay {
                            VStack(spacing: 8) {
                                Pixels("camera", size: 36)
                                Text("Your photo").font(Look.text(.caption, .heavy))
                            }
                            .foregroundStyle(Look.paper)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                }
                .buttonStyle(Sticker())
                ForEach(people.indices, id: \.self) { i in
                    let person = people[i]
                    Button { onPick(person) } label: { Portrait(look: person, back: Cast.person(person).tile, ring: person == look ? 3 : 0) }
                        .buttonStyle(Sticker())
                        .accessibilityLabel("Person \(i + 1)")
                        .accessibilityAddTraits(person == look ? .isSelected : [])
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, max(24, foot))
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Start from someone")
    }
}
