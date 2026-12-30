// The practice round: the real board, key, battery and power-ups on ten by ten squares that live on this phone alone.
// Four lessons, each over when the thing is done (`Quad.Practice`; the site's is apps/web/src/canvas/quad-tutorial.tsx).
import SwiftUI

struct QuadLessons: View {
    let live: QuadLive
    let sound: QuadSound
    let palette: String
    let accent: UInt32
    /// A visitor can practise too; only a player is paid for it.
    let signedIn: Bool

    @Environment(\.dismiss) private var dismiss
    @State private var sight = QuadSight()
    @State private var round = Quad.Practice()
    @State private var at = 0
    @State private var did = false
    @State private var picked: Quad.Cell?
    @State private var color: Int?
    @State private var armed: Int?
    @State private var now: Quad.Instant = QuadLessons.clock
    @State private var saving = false
    @State private var ending: Ending?

    private struct Ending { let title: String; let text: String }

    private static var clock: Quad.Instant { Date().timeIntervalSince1970 * 1000 }
    private var lesson: Quad.Practice.Lesson { QuadArt.practice[at] }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let ending { over(ending) } else { playing }
        }
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .foregroundStyle(Look.paper)
        .background(Look.night.ignoresSafeArea())
        .onAppear { Views.count("screen.tutorial") }
        .onDisappear { QuadLive.leave() }
        .task {
            while !Task.isCancelled {
                now = Self.clock
                try? await Task.sleep(for: .milliseconds(500))
            }
        }
    }

    // MARK: A lesson

    @ViewBuilder
    private var playing: some View {
        HStack(spacing: 4) {
            ForEach(QuadArt.practice.indices, id: \.self) { i in
                RoundedRectangle(cornerRadius: 2).fill(i < at ? Look.paper : i == at ? Look.ticket : Look.deck2).frame(width: 28, height: 8)
            }
            Spacer(minLength: 0)
            Button("Skip") { dismiss() }
                .font(Look.text(.subheadline, .heavy))
                .foregroundStyle(Look.dim)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
                .buttonStyle(.plain)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Step \(at + 1) of \(QuadArt.practice.count)")

        VStack(alignment: .leading, spacing: 8) {
            Text(lesson.title).font(Look.display(24)).accessibilityAddTraits(.isHeader)
            // Three lines are kept for the words, so the board under them never jumps.
            Text(did ? lesson.done : lesson.body)
                .font(Look.text(.subheadline, .medium))
                .foregroundStyle(did ? Look.good : Color(hex: 0xD9DBEA))
                .frame(maxWidth: .infinity, minHeight: 64, alignment: .topLeading)
        }

        board
        tray
    }

    private var board: some View {
        let banner = Quad.banner(round.events, now: now)
        return QuadBoard(
            sight: sight, board: round.board, palette: palette, pads: Quad.Pads(top: 48, right: 0, bottom: 0),
            marks: .init(picked: picked, color: picked == nil ? nil : color.map { Quad.rgb($0, palette: palette) }, reach: armed == nil ? nil : picked.map(block)), held: did
        ) { cell, _ in
            Native.feel("pick")
            picked = picked == cell ? nil : cell
        }
        .overlay(alignment: .top) {
            if let banner { QuadChip(name: banner.title, detail: banner.detail, clock: banner.countdown, lit: banner.running) }
        }
    }

    private var tray: some View {
        let me = round.me(at: now)
        return VStack(spacing: 8) {
            GeometryReader { room in
                QuadPaints(palette: palette, width: room.size.width, color: color, rows: 1, pick: { color = $0; Native.feel("pick"); sound.warm() }, mix: {})
            }
            .frame(height: QuadPaints.tall)
            HStack(alignment: .top, spacing: 8) {
                if did {
                    QuadKey(step: .ready, words: at + 1 < QuadArt.practice.count ? "Next" : "Finish", charge: 1, me: nil, now: now, accent: accent, narrow: false, press: next)
                        .disabled(saving)
                } else {
                    QuadKey(step: step, words: Quad.says(step, power: armed == nil ? nil : .burst, free: turn.free, wait: wait), charge: Quad.refill(me, now: now), me: me, now: now, accent: accent, narrow: false, press: play)
                    if !me.powerups.isEmpty {
                        QuadSlots(held: me.powerups, armed: armed, locked: false, width: 56) {
                            armed = $0
                            Native.feel("pick")
                        }
                    }
                }
            }
            .frame(height: 60, alignment: .top)
        }
        .padding(.bottom, 12)
    }

    private var turn: Quad.Turn { round.turn(at: picked, now: now, burst: armed != nil) }

    /// Before the Frenzy starts, the wait is for it and not for the next charge.
    private var wait: Double {
        if turn.can { return 0 }
        return min(turn.wait, round.events.first.map { $0.startsAt - now }.flatMap { $0 > 0 ? $0 : nil } ?? .infinity)
    }

    private var step: Quad.Step {
        Quad.step(loaded: true, signedOut: false, placing: false, wait: wait, hasCell: picked != nil, hasColor: color != nil, blocked: false)
    }

    private func block(_ cell: Quad.Cell) -> Quad.Block {
        Quad.block(around: cell, Quad.Practice.burst, width: Quad.Practice.side, height: Quad.Practice.side)
    }

    private func play() {
        guard let cell = picked, let color else { return }
        let burst = armed != nil
        now = Self.clock
        let outcome = round.place(at: cell, color: color, burst: burst, now: now)
        guard case .placed(_, _, let earned) = outcome else { return }
        let due = sight.land(burst ? block(cell) : Quad.Block(cell), Quad.rgb(color, palette: palette)) ? Quad.Landing.drop : 0
        sound.play(earned ? .earn : .place, after: due)
        DispatchQueue.main.asyncAfter(deadline: .now() + due / 1000) { Native.feel("thud") }
        (picked, armed) = (nil, nil)
        if Quad.Practice.done(lesson.id, outcome, burst: burst) {
            did = true
            AccessibilityNotification.Announcement(lesson.done).post()
        }
    }

    private func next() {
        Native.feel("tap")
        if at + 1 < QuadArt.practice.count {
            (at, did) = (at + 1, false)
            now = Self.clock
            round.prepare(lesson.id, now: now)
            return
        }
        saving = true
        Task {
            let paid = signedIn ? await live.practised() : (granted: 0, problem: nil)
            saving = false
            let more = paid.granted > 0 ? "+\(paid.granted) tickets for finishing." : "Play it again any time from the menu."
            ending = Ending(title: paid.problem == nil ? "You're ready" : "Practice done", text: paid.problem ?? more)
            Native.feel("win")
        }
    }

    // MARK: Done

    @ViewBuilder
    private func over(_ ending: Ending) -> some View {
        Spacer(minLength: 0)
        VStack(spacing: 24) {
            QuadMark(size: 96)
            VStack(spacing: 8) {
                Text(ending.title).font(Look.display(28)).accessibilityAddTraits(.isHeader)
                Text(ending.text).font(Look.text(.body, .medium)).foregroundStyle(Color(hex: 0xD9DBEA)).multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
        Spacer(minLength: 0)
        QuadKey(step: .ready, words: "Play", charge: 1, me: nil, now: now, accent: accent, narrow: false) { dismiss() }
            .padding(.bottom, 12)
    }
}

/// The game's mark: four pixels, two of them lit.
struct QuadMark: View {
    let size: CGFloat

    var body: some View {
        ZStack {
            PixelShape(rows: ["##", "##"]).fill(.white.opacity(0.35))
            PixelShape(rows: ["#.", ".#"]).fill(.white)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
