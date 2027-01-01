// Quad's war on screen: `MuralStage()` fills whatever frame it is given, as the arcade's stage and the feed's
// week card. The war is made up in `Mural.swift`, or the campus's own, played again by `CampusWar.swift` (docs/IOS.md §1i).
import SwiftUI
import UIKit

/// Which war the stage has. Nothing is put up before that is known, so one never turns into the other.
enum War: Equatable {
    case asked, made, campus(CampusWar)
}

struct MuralStage: View {
    /// Off while it is scrolled away. Nothing is painted for nobody.
    var live = true
    /// The arcade says which war it is. Anywhere else it is a made-up one.
    var war = War.made
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Board(war: war, still: still, runs: live && phase == .active)
            // Quad's own red until the board is up, a moment after the page.
            .background(Drawing.color("cover.quad"))
            .accessibilityHidden(true)
    }
}

private struct Board: UIViewRepresentable {
    let war: War
    let still: Bool
    let runs: Bool

    func makeUIView(context: Context) -> BoardView { BoardView(frame: .zero) }
    func updateUIView(_ view: BoardView, context: Context) { view.show(war, still: still, runs: runs) }
    static func dismantleUIView(_ view: BoardView, coordinator: ()) { view.show(runs: false) }
}

/// Made on a thread of its own and handed to the screen once. Never on two at a time.
extension Mural: @unchecked Sendable {}

private final class BoardView: UIView {
    private let board = CALayer()
    private var mural: Mural?
    private var campus: CampusWar?
    private var war = War.asked
    /// How long the campus's war has been playing, in thousandths of a second.
    private var clock = 0.0
    /// The kind of board that is up, or on its way: one that stands still, or one that paints itself.
    private var still: Bool?
    private var runs = false
    private var link: CADisplayLink?
    private var last: CFTimeInterval?

    override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        isUserInteractionEnabled = false
        board.magnificationFilter = .nearest
        board.minificationFilter = .nearest
        layer.addSublayer(board)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code") }

    func show(_ war: War, still: Bool, runs: Bool) {
        if self.war != war || self.still != still {
            (self.war, self.still, mural, campus, clock) = (war, still, nil, nil, 0)
            switch war {
            case .asked: break
            case .made: open(still)
            case .campus(var board):
                if still { board.finish() }
                campus = board
                setNeedsLayout()
                paint()
            }
        }
        show(runs: runs)
    }

    func show(runs: Bool) {
        self.runs = runs
        play()
    }

    /// The opening takes a moment to work out, so the page never waits for it.
    private func open(_ still: Bool) {
        Task { [weak self] in
            let made = await Task.detached(priority: .userInitiated) { Mural.opened(still: still) }.value
            guard let self, self.war == .made, self.still == still else { return }
            self.mural = made
            self.setNeedsLayout()
            self.paint()
            self.play()
        }
    }

    // Another tab, or a page over this one, takes the view out of its window.
    override func didMoveToWindow() {
        super.didMoveToWindow()
        play()
    }

    private func play() {
        let moves = runs && still == false && (mural != nil || campus != nil) && window != nil
        if !moves {
            link?.invalidate()
            (link, last) = (nil, nil)
        } else if link == nil {
            let made = CADisplayLink(target: Beat { [weak self] in self?.beat($0) }, selector: #selector(Beat.tick))
            made.preferredFrameRateRange = CAFrameRateRange(minimum: 20, maximum: 30, preferred: 30)
            made.add(to: .main, forMode: .common)
            link = made
        }
    }

    private func beat(_ link: CADisplayLink) {
        // Time spent waiting is not caught up on: the board goes on from where it was.
        let passed = min(0.1, link.timestamp - (last ?? link.timestamp))
        last = link.timestamp
        mural?.step(passed * 1000)
        if campus != nil {
            clock += passed * 1000
            campus?.show(clock)
        }
        paint()
    }

    /// How many cells the board has across and down.
    private var size: (width: Int, height: Int) { campus.map { ($0.width, $0.height) } ?? (Mural.width, Mural.height) }

    private func paint() {
        guard let pixels = campus?.pixels ?? mural?.pixels else { return }
        let (width, height) = size
        // Red in the lowest byte, so the bytes already lie as red, green, blue and one to skip.
        let bytes = pixels.withUnsafeBytes { Data($0) }
        guard let data = CGDataProvider(data: bytes as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB),
              let picture = CGImage(
                  width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                  provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent
              )
        else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        board.contents = picture
        CATransaction.commit()
    }

    /// The board covers the frame. A pixel of it is a whole number of the glass's own, so each is as wide
    /// as the next, and where the board is cut the site's side of it is kept (`object-position: 62% 50%`).
    override func layoutSubviews() {
        super.layoutSubviews()
        let dots = max(1, traitCollection.displayScale)
        let (wide, tall) = (CGFloat(size.width), CGFloat(size.height))
        guard bounds.width > 0, bounds.height > 0 else { return }
        let cell = (max(bounds.width / wide, bounds.height / tall) * dots).rounded(.up) / dots
        let x = ((bounds.width - wide * cell) * 0.62 * dots).rounded() / dots
        let y = ((bounds.height - tall * cell) * 0.5 * dots).rounded() / dots
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        board.frame = CGRect(x: x, y: y, width: wide * cell, height: tall * cell)
        CATransaction.commit()
    }
}

/// A display link keeps hold of its target. This one does not hold the view.
private final class Beat: NSObject {
    private let run: (CADisplayLink) -> Void
    init(run: @escaping (CADisplayLink) -> Void) { self.run = run }
    @objc func tick(_ link: CADisplayLink) { run(link) }
}
