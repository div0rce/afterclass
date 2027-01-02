// The app's side of its widgets (docs/IOS.md §6): who is playing goes over to them, they are asked to look again when
// the player leaves the app, and their room is drawn here, because a room is more than a widget may hold in memory.
// A build without the app group, such as an unsigned one, has no shelf, and all of this does nothing.
import CoreGraphics
import SwiftUI
import UIKit
import WidgetKit

@MainActor
enum Glances {
    /// What the widgets were last given. Read once: the Keychain is not asked at every cookie.
    private static var handed: [Glance.Crumb]?
    private static var leaving: Task<Void, Never>?
    private static var hold = UIBackgroundTaskIdentifier.invalid

    /// The cookies changed. The widgets hear of it only when it is the session that did, or what opens the wall before it.
    static func take(_ cookies: [HTTPCookie]) {
        guard !Shelf.group.isEmpty else { return }
        let before = handed ?? Shelf.crumbs()
        let now = Glance.crumbs(cookies, root: Site.current.root, walled: !Site.current.gates.isEmpty)
        handed = now
        guard now != before else { return }
        let turned = Glance.turned(from: before, to: now)
        // What is on the shelf is the last player's: it goes before the next one's session is there to read with.
        if turned { Shelf.clear() }
        Shelf.hand(now)
        if turned { WidgetCenter.shared.reloadAllTimelines() }
    }

    /// The app is being put away. Asked now, while it is still in front, the widgets' look does not count against the
    /// few iOS gives them in a day.
    static func left(_ session: Session) {
        guard !Shelf.group.isEmpty, leaving == nil else { return }
        var card: Card?
        if case .player(let account) = session.who { card = account.card }
        hold = UIApplication.shared.beginBackgroundTask {
            leaving?.cancel()
            release()
        }
        leaving = Task {
            let hung = await kinds()
            for kind in hung where kind != "room" { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
            // Drawn once for everybody, so the room is there to be chosen; after that only for who has it hung up.
            if let card, hung.contains("room") || !Shelf.has(Glance.roomFile(.square, .day)), await RoomPicture.renew(card) {
                WidgetCenter.shared.reloadTimelines(ofKind: "room")
            }
            leaving = nil
            release()
        }
    }

    private static func release() {
        guard hold != .invalid else { return }
        UIApplication.shared.endBackgroundTask(hold)
        hold = .invalid
    }

    private static func kinds() async -> Set<String> {
        await withCheckedContinuation { done in
            WidgetCenter.shared.getCurrentConfigurations { found in done.resume(returning: Set(((try? found.get()) ?? []).map(\.kind))) }
        }
    }
}

/// A room in its hall, as the profile shows it, in a widget's shapes.
@MainActor
enum RoomPicture {
    private static let last = "room.json"
    /// How near: the room's walls run past the edges, as on a profile.
    private static let close = 1.5
    /// Dots to an art cell.
    private static let fine = 4

    /// True when there are new pictures. The same room as last time is not drawn again.
    static func renew(_ card: Card) async -> Bool {
        let held = Shelf.crumbs(), worn = Data((card.look ?? "").utf8)
        guard let data: Data = try? await API.shared.get("/api/v1/rooms/\(card.handle.escaped)/picture"),
              let shot = try? JSONDecoder().decode(RoomShot.self, from: data) else { return false }
        if let before = Shelf.read(last).flatMap({ try? JSONDecoder().decode(RoomShot.self, from: $0) }),
           before.room == shot.room, before.hall == shot.hall, before.sky.season == shot.sky.season, before.sky.snowy == shot.sky.snowy,
           Shelf.read("room-look") == worn { return false }
        var drawn: [String: Data] = [:]
        for hour in Glance.Hour.allCases {
            for shape in Glance.Shape.allCases {
                guard !Task.isCancelled, let picture = await draw(shot, look: card.look, hour, shape)?.pngData() else { return false }
                drawn[Glance.roomFile(shape, hour)] = picture
            }
        }
        // Somebody else may have signed in meanwhile.
        guard !Task.isCancelled, Shelf.crumbs() == held else { return false }
        drawn.forEach { Shelf.keep($1, $0) }
        Shelf.keep(Data(shot.sky.season.rawValue.utf8), "room-season")
        Shelf.keep(worn, "room-look")
        Shelf.keep(data, last)
        return true
    }

    static func draw(_ shot: RoomShot, look: String?, _ hour: Glance.Hour, _ shape: Glance.Shape) async -> UIImage? {
        let sky = shot.sky.settled(night: hour == .night)
        let world = Room.World(shot.room.layout)
        // The box in art cells, and the room's back corner in it.
        let tall = (1 / close / min(shape.ratio / world.w, 1 / world.h)).rounded()
        let box = CGSize(width: (tall * shape.ratio).rounded(), height: tall)
        let corner = CGPoint(x: ((box.width - world.w) / 2 + world.ox).rounded(), y: ((box.height - world.h) / 2 + world.oy).rounded())

        let hall = shot.hall?.look ?? SkyArt.kept.plain
        let outside = BackdropView(frame: CGRect(origin: .zero, size: box))
        outside.show(look: hall, depth: Int(world.depth * Room.tile), under: Room.below(0, [], storeys: hall.floors).count, sky: sky, still: true)
        outside.place(corner: corner, scale: 1)
        outside.layoutIfNeeded()
        await outside.drawn()

        var scene = shot.room.scene(person: RoomCast.whole(look), sky: sky)
        scene.still = false
        let sheet = await Task.detached(priority: .utility) { [scene] in Room.paint(scene, scale: fine).sheet }.value
        guard !Task.isCancelled, let room = CGImage.dots(sheet.dots, w: sheet.w, h: sheet.h) else { return nil }

        // A dot to a cell first, then larger with hard edges, and the room over it on its own finer dots.
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let back = UIGraphicsImageRenderer(size: box, format: format).image { outside.layer.render(in: $0.cgContext) }
        let scale = CGFloat(fine)
        return UIGraphicsImageRenderer(size: CGSize(width: box.width * scale, height: box.height * scale), format: format).image { context in
            context.cgContext.interpolationQuality = .none
            back.draw(in: context.format.bounds)
            UIImage(cgImage: room).draw(in: CGRect(
                x: (corner.x + sheet.from.x) * scale, y: (corner.y + sheet.from.y) * scale,
                width: CGFloat(sheet.w) / CGFloat(sheet.scale) * scale, height: CGFloat(sheet.h) / CGFloat(sheet.scale) * scale
            ))
        }
    }
}
