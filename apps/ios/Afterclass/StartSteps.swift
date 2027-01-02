// The steps of first run (docs/IOS.md §1l): under the scene, one thing to do at a time, with the way on lowest,
// at the thumb. Their words are the site's, word for word; native-start.test.tsx holds the two together.
import SwiftUI
import UIKit

// MARK: - Keys, fields and lines

extension Start {
    /// A key: a slab that goes down when it is pressed, felt as it does.
    struct Slab: ButtonStyle {
        var quiet = false
        /// The way back is a round one.
        var round = false
        @Environment(\.isEnabled) private var enabled

        func makeBody(configuration: Configuration) -> some View {
            let shape = RoundedRectangle(cornerRadius: round ? 28 : 16)
            let down = configuration.isPressed
            configuration.label
                .font(Look.display(16.8))
                .foregroundStyle(quiet ? Look.ink : .white)
                .multilineTextAlignment(.center)
                .padding(.horizontal, round ? 0 : 20)
                .frame(maxWidth: round ? nil : .infinity, minHeight: 56)
                .frame(width: round ? 56 : nil)
                .background(quiet ? Hue.deck2 : Hue.red, in: shape)
                .offset(y: down ? 8 : 0)
                .background { shape.fill(quiet ? Color(hex: 0xB3AA92) : Hue.edge).offset(y: 8) }
                .animation(.easeOut(duration: 0.08), value: down)
                .padding(.bottom, 8)
                .opacity(enabled ? 1 : 0.6)
                .contentShape(Rectangle())
                .onChange(of: down) { _, now in if now { Native.feel("tap") } }
        }
    }

    /// Words to tap, for what is not the way on.
    struct Link: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .underline()
                .foregroundStyle(configuration.isPressed ? Look.ink : Hue.dim)
                .padding(.horizontal, 4)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
    }
}

private extension Start {
    /// The row at the thumb: back at the left, the way on beside it.
    struct Keys<On: View>: View {
        var back: (() -> Void)?
        @ViewBuilder let on: On

        var body: some View {
            HStack(spacing: 12) {
                if let back {
                    Button(action: back) { Pixels("undo", size: 22) }
                        .buttonStyle(Slab(quiet: true, round: true))
                        .accessibilityLabel("Back")
                }
                on
            }
        }
    }

    /// One short line under what there is to do.
    struct Hint: View {
        enum Tone { case plain, good, bad }
        let text: String
        var tone = Tone.plain

        var body: some View {
            Text(text)
                .font(Look.text(.subheadline))
                .foregroundStyle(tone == .good ? Hue.good : tone == .bad ? Hue.bad : Hue.dim)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// What went wrong, or else the line that belongs there.
    struct Say: View {
        let problem: String?
        var hint: String?
        var tone = Hint.Tone.plain

        var body: some View {
            if let problem { Notice(text: problem, tone: .bad, cream: true).id(problem) } else if let hint { Hint(text: hint, tone: tone) }
        }
    }

    /// Small words under the keys.
    struct Fine<Content: View>: View {
        @ViewBuilder let content: Content

        var body: some View {
            HStack(spacing: 4) { content }
                .font(Look.text(.footnote, .bold))
                .foregroundStyle(Hue.dim)
                .frame(maxWidth: .infinity)
        }
    }

    /// The frame round a field.
    struct Box: ViewModifier {
        let border: Color
        var fill = Hue.deck

        func body(content: Content) -> some View {
            content
                .padding(.horizontal, 16)
                .frame(minHeight: 60)
                .background(fill, in: RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(border, lineWidth: 3))
        }
    }

    /// Something to type in, touched anywhere on it. A field that is touched takes the keyboard by itself and iOS may
    /// hold everything still for that, so the touch that wakes it is taken here, and the panel goes up first.
    struct Field: ViewModifier {
        @FocusState<Bool>.Binding var typing: Bool
        let keyboard: Keyboard
        /// It takes the keyboard by itself, as its step comes up.
        var takes = false

        func body(content: Content) -> some View {
            content
                .overlay {
                    if !typing { Color.clear.contentShape(Rectangle()).onTapGesture(perform: touch).accessibilityHidden(true) }
                }
                // It can be reached without a touch too, by VoiceOver or from a real keyboard.
                .onChange(of: typing) { _, now in
                    if now { Task { await keyboard.ask() } } else { keyboard.leave() }
                }
                .task { if takes { touch() } }
        }

        private func touch() {
            Task {
                await keyboard.ask()
                typing = true
            }
        }
    }

    static func prompt(_ words: String) -> Text { Text(words).foregroundStyle(Color(hex: 0x767A94)) }

    /// Six digits: one real field, so the phone can fill it in from the mail or the text, drawn as six boxes. The
    /// sixth digit is the last thing to say, so there is nothing left to press.
    struct Digits: View {
        let label: String
        let busy: Bool
        @Binding var code: String
        let keyboard: Keyboard
        let onFull: (String) -> Void
        @FocusState private var typing: Bool

        var body: some View {
            HStack(spacing: 8) {
                let digits = Array(code)
                ForEach(0 ..< 6, id: \.self) { i in
                    let here = typing && i == min(digits.count, 5)
                    Text(i < digits.count ? String(digits[i]) : " ")
                        .font(.custom("DelaGothicOne-Regular", fixedSize: 27))
                        .foregroundStyle(Look.ink)
                        .frame(maxWidth: .infinity)
                        .frame(height: 64)
                        .background(here ? Hue.deck2 : Hue.deck, in: RoundedRectangle(cornerRadius: 14))
                        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(here ? Hue.red : typing ? Hue.dim : Look.ink, lineWidth: 3))
                }
            }
            .accessibilityHidden(true)
            .overlay {
                TextField("", text: $code)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .focused($typing)
                    .foregroundStyle(.clear)
                    .tint(.clear)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                    // Seen by the phone, which offers no code to a field that is hidden, and by nobody else.
                    .opacity(0.02)
                    .accessibilityLabel(label)
            }
            .modifier(Field(typing: $typing, keyboard: keyboard, takes: true))
            .onChange(of: code) { was, now in
                let digits = String(now.filter { $0.isASCII && $0.isNumber }.prefix(6))
                // One digit too many changes nothing; a whole new code, pasted or filled in, is a new answer.
                if digits != now { code = digits } else if digits.count == 6, was.count < 6 || (was.count == 6 && was != digits) { onFull(digits) }
            }
            .allowsHitTesting(!busy)
        }
    }
}

// MARK: - The opening

extension Start {
    /// One way on, for somebody new and for somebody coming back: the email after it knows which.
    struct WelcomeStep: View {
        @ObservedObject var flow: Flow

        var body: some View {
            Keys { Button("Hop on") { flow.sit() }.buttonStyle(Slab()) }
                // The lines are in the scene, one at a time; VoiceOver is told all of them here.
                .accessibilityElement(children: .contain)
                .accessibilityLabel(Firsts.rules.book.places.flatMap(\.line).joined(separator: " "))
            // Over the scene itself, where the floor is anything from brick to boards.
            Text("Been here before? Same way in.")
                .font(Look.text(.footnote, .bold))
                .foregroundStyle(Hue.night)
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(Look.ink, in: Capsule())
                .frame(maxWidth: .infinity)
        }
    }
}

// MARK: - Signing in

extension Start {
    struct EmailStep: View {
        @ObservedObject var flow: Flow
        let keyboard: Keyboard
        @FocusState private var typing: Bool

        var body: some View {
            TextField("", text: $flow.email, prompt: prompt("you@school.edu"))
                .font(Look.text(.title3))
                .foregroundStyle(Look.ink)
                .keyboardType(.emailAddress)
                .textContentType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.send)
                .focused($typing)
                .onSubmit { send() }
                .accessibilityLabel("University email")
                .modifier(Box(border: typing ? Look.ink : Look.ink))
                .modifier(Field(typing: $typing, keyboard: keyboard, takes: flow.posing))
            Say(problem: flow.problem)
            Keys(back: { flow.backToOpening() }) {
                Button(flow.busy ? "Sending…" : "Email me a code") { send() }
                    .buttonStyle(Slab())
                    .disabled(flow.busy)
            }
            Agreed(words: "By going on you confirm you’re 18 or older and agree to the [Terms](/terms) and [Privacy Policy](/privacy).")
        }

        private func send() { Task { await flow.request() } }
    }

    /// What is agreed to by going on, with the pages it names to read first.
    struct Agreed: View {
        let words: String
        @State private var paper: Paper?

        private struct Paper: Identifiable {
            let url: URL
            var id: URL { url }
        }

        var body: some View {
            Text(text)
                .font(Look.text(.footnote, .bold))
                .foregroundStyle(Hue.dim)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .fixedSize(horizontal: false, vertical: true)
                .environment(\.openURL, OpenURLAction { url in
                    paper = URL(string: "https://\(Site.current.root)\(url.path)").map(Paper.init)
                    return .handled
                })
                .fullScreenCover(item: $paper) { WebPage(url: $0.url) }
        }

        private var text: AttributedString {
            guard var text = try? AttributedString(markdown: words) else { return AttributedString(words) }
            for run in text.runs where run.link != nil {
                text[run.range].underlineStyle = .single
                text[run.range].foregroundColor = Look.ink
            }
            return text
        }

        /// For a screen that does not have the email's.
        static let line = "By going on you confirm you’re 18 or older and agree to the [Terms](/terms)."
    }

    struct CodeStep: View {
        @ObservedObject var flow: Flow
        let keyboard: Keyboard
        @State private var code = ""

        var body: some View {
            if !flow.sentTo.isEmpty {
                // Whole, however long it is: a letter wrong in it is why no mail comes.
                Text(flow.sentTo)
                    .font(Look.text(.subheadline))
                    .foregroundStyle(Look.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Digits(label: "Six-digit code from the email", busy: flow.busy, code: $code, keyboard: keyboard) { enter($0) }
            Say(problem: flow.problem)
            Keys(back: { flow.otherEmail() }) {
                Button(flow.busy ? "One moment…" : "Sign in") { enter(code) }
                    .buttonStyle(Slab())
                    .disabled(flow.busy)
            }
            Fine {
                Text(flow.again ? "Sent again." : "Nothing yet?")
                if flow.sentTo.isEmpty {
                    Button("Use a different email") { flow.otherEmail() }.buttonStyle(Link())
                } else {
                    Button("Send it again") {
                        code = ""
                        Task { await flow.request(again: true) }
                    }
                    .buttonStyle(Link())
                    .disabled(flow.busy)
                }
            }
        }

        private func enter(_ typed: String) {
            guard !flow.busy else { return }
            Task { if await !flow.enter(typed) { code = "" } }
        }
    }
}

// MARK: - Who you are

extension Start {
    struct NameStep: View {
        @ObservedObject var flow: Flow
        let fit: Fit
        let keyboard: Keyboard
        @State private var typed = ""
        /// The last name the server was asked about, and whether somebody has it.
        @State private var seen: (name: String, taken: Bool)?
        @FocusState private var typing: Bool

        private var mine: Bool { typed == flow.account?.card?.handle }

        /// One short line under the field, changing as they type: what is missing, then whether the name is free.
        private var hint: (text: String, tone: Hint.Tone) {
            if typed.isEmpty { return ("Everyone sees this. You can change it later.", .plain) }
            if !Setup.fits(name: typed) { return (typed.count < 3 ? "Three characters or more." : "Letters, numbers, _ and - only.", .plain) }
            if mine { return ("It's yours.", .good) }
            guard let seen, seen.name == typed else { return ("Checking…", .plain) }
            return seen.taken ? ("Taken. Try another.", .bad) : ("It's yours.", .good)
        }

        var body: some View {
            let hint = hint
            HStack(spacing: 4) {
                Text("@").foregroundStyle(hint.tone == .good ? Hue.good : Hue.dim).accessibilityHidden(true)
                TextField("", text: $typed, prompt: prompt("yourname"))
                    .foregroundStyle(Look.ink)
                    .textContentType(.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.asciiCapable)
                    .submitLabel(.go)
                    .focused($typing)
                    .onSubmit { save() }
                    .accessibilityLabel("Username")
                    .accessibilityHint(hint.text)
                if hint.tone == .good { Pixels("check", size: 22).foregroundStyle(Hue.good) }
            }
            .font(Look.display(20))
            .modifier(Box(border: hint.tone == .good ? Hue.good : hint.tone == .bad ? Hue.bad : typing ? Look.ink : Look.ink))
            .modifier(Field(typing: $typing, keyboard: keyboard, takes: flow.posing))
            .onAppear { typed = flow.typed }
            .onChange(of: typed) { _, now in
                let name = Self.clean(now)
                if name != now { typed = name }
                if name != flow.typed { flow.draft = name }
                flow.problem = nil
            }
            // Asked a beat after the typing stops. Saving is still what decides.
            .task(id: typed) { await look(for: typed) }
            Say(problem: flow.problem, hint: hint.text, tone: hint.tone)
            Keys {
                Button(flow.busy ? "Saving…" : "Continue") { save() }
                    .buttonStyle(Slab())
                    .disabled(flow.busy)
            }
            // There is time for that when nobody is typing.
            if !fit.typing { Fine { Button("Sign out") { Task { await flow.signOut() } }.buttonStyle(Link()) } }
        }

        private static func clean(_ typed: String) -> String {
            let name = typed.trimmingCharacters(in: .whitespacesAndNewlines)
            return String((name.hasPrefix("@") ? name.dropFirst() : name[...]).prefix(24))
        }

        private func save() { Task { await flow.save(name: typed) } }

        private func look(for name: String) async {
            struct Profile: Decodable { let relation: String? }
            guard Setup.fits(name: name), !mine else { return }
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            do {
                let who: Profile = try await API.shared.get("/api/v1/players/\(name.escaped)")
                seen = (name, who.relation != "self")
            } catch {
                if (error as? Refusal)?.status == 404 { seen = (name, false) }
            }
        }
    }

    /// For an account from before Afterclass was 18 and over, once, the next time it opens the app. One that had said it
    /// is under 18 is told, and keeps everything as it is: going on does not change what it said.
    struct LineStep: View {
        @ObservedObject var flow: Flow

        var body: some View {
            if flow.minor { Hint(text: "You told us you’re under 18. Your account stays just as it is.") }
            Say(problem: flow.problem)
            Keys {
                Button(flow.busy ? "One moment…" : flow.minor ? "OK" : "I’m 18 or older") { Task { await flow.passLine() } }
                    .buttonStyle(Slab())
                    .disabled(flow.busy)
            }
            if !flow.minor { Agreed(words: Agreed.line) }
            Fine { Button("Sign out") { Task { await flow.signOut() } }.buttonStyle(Link()) }
        }
    }

    /// Graduation year. The server will not end first run without it, so there is no Skip here. They went past the 18
    /// and over line at the email, and that is recorded with it; somebody back at this step in a later sitting may have
    /// signed in before there was one, and is shown it here.
    struct YearStep: View {
        @ObservedObject var flow: Flow
        @State private var year: Int?
        /// Four fit a phone's width at a size worth tapping; the later classes come up when they are asked for.
        @State private var all = false

        init(flow: Flow) {
            self.flow = flow
            let details = flow.account?.details
            _year = State(initialValue: details?.graduationYear)
            _all = State(initialValue: (details?.graduationYear).flatMap { flow.offer?.years.firstIndex(of: $0) }.map { $0 > 3 } ?? false)
        }

        var body: some View {
            let years = flow.offer?.years ?? []
            let shown = all ? years : Array(years.prefix(4))
            // Pennants on a string.
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 4), spacing: 8) {
                ForEach(shown, id: \.self) { one in
                    Button { year = one } label: { Pennant(year: one, on: year == one) }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Class of \(String(one))")
                        .accessibilityAddTraits(year == one ? .isSelected : [])
                }
            }
            .padding(.top, 8)
            .overlay(alignment: .top) { Look.ink.frame(height: 4) }
            if !all, let last = shown.last, years.count > shown.count {
                Button("Later than \(String(last))") { all = true }
                    .buttonStyle(Link())
                    .font(Look.text(.body, .heavy))
                    .padding(.vertical, -6)
            }
            Say(problem: flow.problem)
            Keys(back: flow.back) {
                Button(flow.busy ? "Saving…" : "Continue") { Task { await flow.save(year: year) } }
                    .buttonStyle(Slab())
                    .disabled(flow.busy)
            }
            .sensoryFeedback(.selection, trigger: year)
            if flow.owed { Agreed(words: Agreed.line) }
        }
    }

    /// One class year as a felt pennant: the year is the artwork. The picked one is lit, and swings forward.
    private struct Pennant: View {
        let year: Int
        let on: Bool
        @Environment(\.accessibilityReduceMotion) private var calm

        var body: some View {
            Color.clear
                .aspectRatio(72.0 / 88.0, contentMode: .fit)
                .frame(maxWidth: 96)
                .overlay {
                    GeometryReader { space in
                        let one = space.size.width / 72
                        ZStack(alignment: .topLeading) {
                            Felt().fill(Look.ink).offset(x: 4 * one, y: 4 * one)
                            Felt().fill(on ? Hue.red : Hue.deck2)
                            Felt().stroke(Look.ink, style: StrokeStyle(lineWidth: 4 * one, lineJoin: .round))
                            (Look.ink).frame(width: 60 * one, height: 10 * one).offset(x: 6 * one, y: 10 * one)
                            Text("’" + String(String(year).suffix(2)))
                                .font(.custom("DelaGothicOne-Regular", fixedSize: 26 * one))
                                .foregroundStyle(on ? Color.white : Hue.dim)
                                .frame(width: 72 * one, height: 34 * one)
                                .offset(y: 23 * one)
                        }
                    }
                }
                .rotationEffect(.degrees(on ? -3 : 0))
                .offset(y: on ? 4 : 0)
                .animation(calm ? nil : .easeOut(duration: 0.12), value: on)
                .contentShape(Rectangle())
        }

        private struct Felt: Shape {
            func path(in rect: CGRect) -> Path {
                let one = rect.width / 72
                var path = Path()
                path.addLines([(6, 10), (66, 10), (66, 54), (36, 80), (6, 54)].map { CGPoint(x: rect.minX + $0.0 * one, y: rect.minY + $0.1 * one) })
                path.closeSubpath()
                return path
            }
        }
    }

    /// A number, then the code we text it. There is no way past it but a verified number: the server refuses to end
    /// first run without one.
    struct PhoneStep: View {
        @ObservedObject var flow: Flow
        let keyboard: Keyboard
        @State private var number = ""
        @State private var code = ""
        @FocusState private var typing: Bool

        var body: some View {
            if flow.phone?.phone.verified == true {
                Hint(text: flow.phone?.rewarded.map { "Number verified. You earned \($0.said) tickets." } ?? "Number verified.", tone: .good)
                // The last step of an account that is back for its number: first run may not end at the first try.
                Say(problem: flow.problem)
                Keys(back: flow.back) {
                    Button(flow.busy ? "One moment…" : "Continue") { flow.next() }.buttonStyle(Slab()).disabled(flow.busy)
                }
            } else if let pending = flow.phone?.phone.pending, !flow.renumbering {
                Hint(text: "Code we texted to \(pending.masked)")
                Digits(label: "Code we texted to \(pending.masked)", busy: flow.busy, code: $code, keyboard: keyboard) { enter($0) }
                Say(problem: flow.problem, hint: "It works for 10 minutes. Never share it with anyone.")
                Keys(back: flow.back) {
                    Button(flow.busy ? "Checking…" : "Verify number") { enter(code) }.buttonStyle(Slab()).disabled(flow.busy)
                }
                Fine {
                    if !number.isEmpty { again }
                    Button("Use a different number") {
                        flow.problem = nil
                        flow.renumbering = true
                    }
                    .buttonStyle(Link())
                }
            } else {
                Hint(text: "One account per player. No texts unless you switch them on.")
                TextField("", text: $number, prompt: prompt("(201) 555-0123"))
                    .font(Look.text(.title3))
                    .foregroundStyle(Look.ink)
                    .keyboardType(.phonePad)
                    .textContentType(.telephoneNumber)
                    .focused($typing)
                    .accessibilityLabel("Mobile number")
                    .modifier(Box(border: typing ? Look.ink : Look.ink))
                    .modifier(Field(typing: $typing, keyboard: keyboard))
                    .onChange(of: number) { flow.problem = nil }
                Say(problem: flow.problem, hint: "US numbers only. We text a 6-digit code to check the number is yours.")
                waiting { left in
                    Keys(back: flow.back) {
                        Button(flow.busy ? "Sending…" : left > 0 ? "Text me a code (\(left)s)" : "Text me a code") { Task { await flow.text(number) } }
                            .buttonStyle(Slab())
                            .disabled(flow.busy || left > 0)
                    }
                }
                if flow.phone?.phone.pending != nil {
                    Fine { Button("I have a code") { flow.renumbering = false }.buttonStyle(Link()) }
                }
            }
        }

        private var again: some View {
            waiting { left in
                Button(left > 0 ? "Send a new code in \(left)s" : "Send a new code") {
                    code = ""
                    Task { await flow.text(number) }
                }
                .buttonStyle(Link())
                .disabled(flow.busy || left > 0)
            }
        }

        /// The seconds until another code can be asked for. The server has its own, stricter limits.
        private func waiting<Content: View>(@ViewBuilder _ content: @escaping (Int) -> Content) -> some View {
            TimelineView(.periodic(from: flow.texted ?? .now, by: 1)) { tick in
                content(flow.texted.map { max(0, 60 - Int(tick.date.timeIntervalSince($0))) } ?? 0)
            }
        }

        private func enter(_ typed: String) {
            guard !flow.busy else { return }
            Task { if await !flow.verify(typed) { code = "" } }
        }
    }
}

// MARK: - Your room

extension Start {
    /// A paper key with a drawing on it. The one that was picked stays down, in the room's color.
    private struct Pick: ButtonStyle {
        let on: Bool
        let tall: CGFloat

        func makeBody(configuration: Configuration) -> some View {
            let shape = RoundedRectangle(cornerRadius: 16)
            let down = on || configuration.isPressed
            configuration.label
                .frame(maxWidth: .infinity)
                .frame(height: tall)
                .background(on ? Hue.red : Color(hex: 0x3D5AA8), in: shape)
                .offset(y: down ? 6 : 0)
                .background { shape.fill(Color(hex: 0x26396F)).offset(y: 6) }
                .animation(.easeOut(duration: 0.08), value: down)
                .padding(.bottom, 6)
                .contentShape(Rectangle())
        }
    }

    /// Your room, tried: tap a piece and it drops in. They are the ones a new room is given.
    struct RoomStep: View {
        @ObservedObject var flow: Flow
        let fit: Fit

        var body: some View {
            HStack(spacing: 10) {
                ForEach(Firsts.rules.book.pieces) { piece in
                    let on = flow.pieces.contains(piece.key)
                    Button { flow.place(piece.key) } label: { FirstThing(thing: piece, tall: fit.small ? 62 : 76, wide: (min(fit.wide, 480) - 60) / 3 - 16) }
                        .buttonStyle(Pick(on: on, tall: fit.small ? 80 : 96))
                        .accessibilityLabel(piece.name)
                        .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Put something in your room")
            Say(problem: flow.problem, hint: "These are yours. So is the bed.")
            Keys(back: flow.back) {
                Button(flow.busy ? "One moment…" : flow.pieces.isEmpty ? "Skip" : "Done") { flow.finish() }
                    .buttonStyle(Slab(quiet: flow.pieces.isEmpty))
                    .disabled(flow.busy)
            }
        }
    }
}

// MARK: - You are in

extension Start {
    /// The last screen. What was paid is the server's own count, so no ticket is shown that was not given. The way on
    /// is first and always works; the rest is an offer.
    struct DoneStep: View {
        @ObservedObject var flow: Flow
        @State private var invites: Invites?
        @State private var sharing = false
        @State private var news: Bool

        private struct Invites: Decodable {
            struct Links: Decodable { let platform: String; let game: String? }
            struct Lifetime: Decodable { let perFriend: Int }
            let links: Links
            let lifetime: Lifetime
        }

        init(flow: Flow) {
            self.flow = flow
            _news = State(initialValue: flow.account?.consents?.releaseEmail ?? false)
        }

        var body: some View {
            if let granted = flow.done?.granted, granted > 0 {
                HStack(spacing: 8) {
                    Tickets(amount: granted, sign: true).foregroundStyle(Look.ink)
                    Text("to spend in the shop")
                }
                .font(Look.text())
                .foregroundStyle(Hue.dim)
                .accessibilityElement(children: .combine)
            }
            Button("Start playing") { flow.leave() }.buttonStyle(Slab())
            if let invites, let link = URL(string: invites.links.game ?? invites.links.platform) {
                Button { sharing = true } label: {
                    HStack(spacing: 10) {
                        Text("Bring a friend")
                        Tickets(amount: invites.lifetime.perFriend, sign: true)
                    }
                }
                .buttonStyle(Slab(quiet: true))
                .sheet(isPresented: $sharing) {
                    Handing(items: ["Come play on Afterclass with me:", link]) { sent in
                        sharing = false
                        if sent { Task { _ = try? await API.shared.send("POST", "/api/v1/shares", body: ["surface": "start"]) as Nothing } }
                    }
                    .presentationDetents([.medium, .large])
                    .ignoresSafeArea()
                }
            }
            Toggle("Tell me when a new game comes out", isOn: Binding(get: { news }, set: { flip($0) }))
                .font(Look.text())
                .foregroundStyle(Look.ink)
                .tint(Hue.red)
                .frame(minHeight: 44)
                .task { invites = try? await API.shared.get("/api/v1/invites") }
            Say(problem: flow.problem)
        }

        /// Saved the moment it is switched, so what it shows is what is stored. A failed save switches it back.
        private func flip(_ wanted: Bool) {
            news = wanted
            Task { if await !flow.news(wanted) { news = !wanted } }
        }
    }

    /// The share sheet, which says whether anything was sent: a closed one is not a share.
    private struct Handing: UIViewControllerRepresentable {
        let items: [Any]
        let onEnd: (Bool) -> Void

        func makeUIViewController(context: Context) -> UIActivityViewController {
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, sent, _, _ in onEnd(sent) }
            return sheet
        }

        func updateUIViewController(_ sheet: UIActivityViewController, context: Context) {}
    }
}
