// Tells the server which Swift screen is in front (`Rules/Showing.swift`): one place for every screen, so
// a new one is counted without a line of its own. A count that fails is dropped.
import Foundation

@MainActor
final class Views {
    private var showing = Showing()

    func turn(to path: String?, awake: Bool) {
        for said in showing.turn(to: path, awake: awake, now: Date()) {
            switch said {
            case .shown(let surface): Self.count(surface)
            case .left(let surface, let ms): Self.tell("/api/v1/views/left", Left(surface: surface, ms: ms))
            }
        }
    }

    /// A screen, or a card that counts its own showing.
    static func count(_ surface: String) { tell("/api/v1/views", Shown(surface: surface)) }

    private static func tell(_ path: String, _ body: any Encodable) {
        Task { _ = try? await API.shared.send("POST", path, body: body) as Nothing }
    }

    private struct Shown: Encodable { let surface: String }
    private struct Left: Encodable { let surface: String; let ms: Int }
}
