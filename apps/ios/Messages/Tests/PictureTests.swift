// Every screen and every card, drawn on the smallest and the largest phone and compared with the
// picture kept beside this file. A meant change is kept by copying the new pictures over: CI uploads
// what it drew as "messages-pictures".
import CoreText
import SwiftUI
import XCTest

@MainActor
final class PictureTests: XCTestCase {
    /// The small tray under the chat and the tall sheet, on an iPhone SE and a Pro Max.
    private static let rooms: [(name: String, size: CGSize)] = [
        ("se-tray", CGSize(width: 320, height: 216)), ("se-sheet", CGSize(width: 320, height: 480)),
        ("max-tray", CGSize(width: 440, height: 300)), ("max-sheet", CGSize(width: 440, height: 820)),
    ]

    override class func setUp() {
        super.setUp()
        let font = Bundle(for: PictureTests.self).url(forResource: "DelaGothicOne-Latin", withExtension: "ttf")!
        CTFontManagerRegisterFontsForURL(font as CFURL, .process, nil)
        Clash.settled = true
    }

    private func duel(_ hands: [Throw]) -> URL? {
        var duel = Duel(id: 5)
        hands.forEach { duel.play($0) }
        return duel.link(root: "example.test")
    }

    func testTheFaceIsLoaded() {
        XCTAssertNotNil(UIFont(name: "DelaGothicOne-Regular", size: 20))
    }

    func testCards() throws {
        for (name, hands) in [("card-open", [Throw.rock]), ("card-won", [.rock, .paper, .scissors, .paper])] {
            var duel = Duel(id: 5)
            hands.forEach { duel.play($0) }
            try check(XCTUnwrap(CardArt(duel: duel).picture(scale: 2)), name)
        }
        for hand in Throw.allCases {
            var duel = Duel(id: 5)
            duel.play(hand)
            let drawn = try XCTUnwrap(CardArt(duel: duel).picture(scale: 1)?.pngData())
            var other = Duel(id: 5)
            other.play(.rock)
            XCTAssertEqual(drawn, CardArt(duel: other).picture(scale: 1)?.pngData(), "a waiting throw never shows on the card")
        }
    }

    func testScreens() throws {
        let suite = UserDefaults(suiteName: "pictures")!
        let screens: [(String, (Game) -> Void)] = [
            ("opening", { $0.start() }),
            ("answering", { $0.open(link: self.duel([.rock, .paper, .rock]), mine: false) }),
            ("tie", { $0.open(link: self.duel([.rock]), mine: false); $0.pick(.rock) }),
            ("round-won", { $0.open(link: self.duel([.scissors]), mine: false); $0.pick(.rock) }),
            ("round-lost", { $0.open(link: self.duel([.paper]), mine: false); $0.pick(.rock) }),
            ("leading", { $0.open(link: self.duel([.paper]), mine: false); $0.pick(.rock); $0.goOn() }),
            ("ready", { $0.start(); $0.pick(.scissors) }),
            ("waiting", { $0.open(link: self.duel([.paper]), mine: true) }),
            ("game-won", { $0.open(link: self.duel([.rock, .paper, .scissors, .paper]), mine: false) }),
            ("game-lost", { $0.open(link: self.duel([.paper, .rock, .paper, .scissors, .rock, .scissors]), mine: false) }),
            ("draw", { $0.open(link: self.duel(Array(repeating: .rock, count: Duel.mostThrows)), mine: false) }),
            ("watching", { $0.open(link: self.duel([.rock, .paper, .rock]), mine: false, group: true) }),
            ("stuck", { $0.start(); $0.pick(.rock); if case .ready(let duel) = $0.stage { $0.failed(duel) } }),
            ("torn", { $0.open(link: URL(string: "https://example.test/rps"), mine: false) }),
        ]
        for (name, set) in screens {
            for room in Self.rooms {
                suite.removePersistentDomain(forName: "pictures")
                let game = Game(ledger: Ledger(store: suite))
                set(game)
                let renderer = ImageRenderer(content: GameView(game: game).frame(width: room.size.width, height: room.size.height))
                renderer.scale = 1
                try check(XCTUnwrap(renderer.uiImage), "\(name)-\(room.name)")
            }
        }
    }

    private func check(_ image: UIImage, _ name: String) throws {
        if let folder = ProcessInfo.processInfo.environment["PICTURES_OUT"] {
            try XCTUnwrap(image.pngData()).write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
        }
        guard let url = Bundle(for: PictureTests.self).url(forResource: name, withExtension: "png"),
              let kept = UIImage(contentsOfFile: url.path) else { return XCTFail("no picture is kept for \(name)") }
        let (now, before) = (try pixels(image), try pixels(kept))
        guard now.count == before.count else { return XCTFail("\(name) changed size") }
        // Counts pixels that are plainly another color, so smoothing at an edge is not a change.
        var changed = 0
        for at in stride(from: 0, to: now.count, by: 4) where (0 ..< 3).contains(where: { abs(Int(now[at + $0]) - Int(before[at + $0])) > 48 }) {
            changed += 1
        }
        XCTAssertLessThan(Double(changed) / Double(now.count / 4), 0.004, "\(name) no longer looks like its picture")
    }

    private func pixels(_ image: UIImage) throws -> [UInt8] {
        let cg = try XCTUnwrap(image.cgImage)
        var bytes = [UInt8](repeating: 0, count: cg.width * cg.height * 4)
        let space = try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB))
        let context = try XCTUnwrap(CGContext(data: &bytes, width: cg.width, height: cg.height, bitsPerComponent: 8, bytesPerRow: cg.width * 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        return bytes
    }
}
