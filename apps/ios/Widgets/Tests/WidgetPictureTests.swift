// Every widget, in every state, on the smallest and the largest phone, compared with the picture kept beside this
// file. A meant change is kept by copying the new pictures over: CI prints what it drew when this fails.
import CoreText
import SwiftUI
import WidgetKit
import XCTest

@MainActor
final class WidgetPictureTests: XCTestCase {
    private static let small = [("se", CGSize(width: 148, height: 148)), ("max", CGSize(width: 170, height: 170))]
    private static let wide = [("se", CGSize(width: 321, height: 148)), ("max", CGSize(width: 364, height: 170))]
    private static let large = [("se", CGSize(width: 321, height: 324)), ("max", CGSize(width: 364, height: 382))]
    private static let round = [("se", CGSize(width: 72, height: 72))]
    private static let row = [("se", CGSize(width: 157, height: 72))]
    private static let line = [("se", CGSize(width: 234, height: 26))]

    override class func setUp() {
        super.setUp()
        let font = Bundle(for: WidgetPictureTests.self).url(forResource: "DelaGothicOne-Latin", withExtension: "ttf")!
        CTFontManagerRegisterFontsForURL(font as CFURL, .process, nil)
    }

    func testTheFaceIsLoaded() {
        XCTAssertNotNil(UIFont(name: "DelaGothicOne-Regular", size: 20))
    }

    private static let late = Calendar.current.startOfDay(for: Date(timeIntervalSince1970: 1_798_909_200))

    private static let flames: [(String, StreakEntry.Face)] = [
        ("open", .flame(Glance.Flame(days: 12, done: false))), ("done", .flame(Glance.Flame(days: 31, done: true))),
        ("late", .flame(Glance.Flame(days: 5, done: false, ends: late))), ("long", .flame(Glance.Flame(days: 128, done: false))),
        ("none", .flame(Glance.Flame(days: 0, done: false))), ("nobody", .nobody),
    ]

    func testStreak() throws {
        for (name, face) in Self.flames {
            try each(Self.small, "streak-\(name)") { StreakHome(face: face).background(Ground.night) }
            try each(Self.round, "streak-round-\(name)") { lock(StreakRound(face: face), in: Circle()) }
            try each(Self.row, "streak-wide-\(name)") { lock(StreakWide(face: face)) }
            try each(Self.line, "streak-line-\(name)") { lock(StreakInline(face: face)) }
        }
    }

    /// A board with something on it, and cells that are not on it at all.
    private func board() throws -> CGImage {
        let hearts = Art.sprites["heart"]!.enumerated().flatMap { y, row in row.enumerated().filter { $0.element == "#" }.map { (x: $0.offset, y: y) } }
        var cells = (0 ..< 1600).map { "{\"x\":\($0 % 40),\"y\":\($0 / 40),\"color\":\(($0 % 40) / 10 + 2)}" }
        for at in 0 ..< 9 { cells += hearts.map { "{\"x\":\(at % 3 * 13 + 2 + $0.x),\"y\":\(at / 3 * 13 + 2 + $0.y),\"color\":0}" } }
        cells += ["{\"x\":900,\"y\":2,\"color\":1}", "{\"x\":-1,\"y\":2,\"color\":1}"]
        let meta = try JSONDecoder().decode(Quad.Meta.self, from: Data(#"{"id":"a","width":40,"height":40,"palette":"default"}"#.utf8))
        let snapshot = try JSONDecoder().decode(Quad.Snapshot.self, from: Data("{\"seq\":1,\"cells\":[\(cells.joined(separator: ","))]}".utf8))
        return try XCTUnwrap(CGImage.board(meta, snapshot))
    }

    func testQuad() throws {
        let board = try board()
        let some = Glance.Battery(charges: 3, cap: 5), many = Glance.Battery(charges: 9, cap: 12), none = Glance.Battery(charges: 0, cap: 5)
        try each(Self.small, "quad-some") { QuadHome(board: board, battery: some) }
        try each(Self.large, "quad-large") { QuadHome(board: board, battery: some) }
        try each(Self.small, "quad-many") { QuadHome(board: board, battery: many) }
        try each(Self.small, "quad-looking") { QuadHome(board: board, battery: nil) }
        try each(Self.small, "quad-first") { QuadHome(board: nil, battery: nil) }
        for (name, battery) in [("some", some), ("none", none), ("looking", nil)] {
            try each(Self.round, "quad-round-\(name)") { lock(QuadRound(battery: battery), in: Circle()) }
            try each(Self.row, "quad-wide-\(name)") { lock(QuadWide(battery: battery)) }
            try each(Self.line, "quad-line-\(name)") { lock(QuadInline(battery: battery)) }
        }
    }

    func testRoom() throws {
        // A stand-in for the app's picture, which scripts/ios photographs: an edge on every side shows what is cut off.
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 400, height: 400)).image { context in
            UIColor.brown.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 400, height: 400))
            UIColor.white.setFill()
            context.fill(CGRect(x: 150, y: 150, width: 100, height: 100))
            UIColor.orange.setStroke()
            context.cgContext.stroke(CGRect(x: 20, y: 20, width: 360, height: 360), width: 20)
        }
        for (name, hung) in [("hung", picture), ("first", nil)] {
            try each(Self.small, "room-\(name)") { RoomHome(picture: hung).background(Ground.night) }
            try each(Self.wide, "room-wide-\(name)") { RoomHome(picture: hung).background(Ground.night) }
            try each(Self.large, "room-large-\(name)") { RoomHome(picture: hung).background(Ground.night) }
        }
    }

    /// The lock screen: white on whatever the wallpaper is.
    private func lock(_ view: some View, in shape: some Shape = RoundedRectangle(cornerRadius: 8)) -> some View {
        view.frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(.white.opacity(0.14), in: shape)
            .foregroundStyle(.white)
            .tint(.white)
            .environment(\.colorScheme, .dark)
            .background(Color(hex: 0x21242F))
    }

    private func each(_ rooms: [(String, CGSize)], _ name: String, @ViewBuilder _ view: () -> some View) throws {
        for (phone, size) in rooms {
            let renderer = ImageRenderer(content: view().frame(width: size.width, height: size.height))
            renderer.scale = 2
            try check(XCTUnwrap(renderer.uiImage), "widget-\(name)-\(phone)")
        }
    }

    private func check(_ image: UIImage, _ name: String) throws {
        if let folder = ProcessInfo.processInfo.environment["PICTURES_OUT"] {
            try XCTUnwrap(image.pngData()).write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
        }
        guard let url = Bundle(for: WidgetPictureTests.self).url(forResource: name, withExtension: "png"),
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
