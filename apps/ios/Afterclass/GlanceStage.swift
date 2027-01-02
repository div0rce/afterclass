// Only in a debug build: the room's pictures as the widgets hang them, drawn by the app from this player's own room, to
// be photographed (`-rehearse-glance YES`, scripts/ios/pictures.mjs). What they are hung from is read back off the shelf
// the widgets read, so the picture is there only when the app group and the Keychain between the two really work.
#if DEBUG
import SwiftUI
import UIKit

struct GlanceStage: View {
    @StateObject private var session = Session()
    @State private var hung: [String: UIImage] = [:]

    var body: some View {
        VStack(spacing: 20) {
            ForEach(Glance.Hour.allCases, id: \.self) { hour in
                place(.square, hour).frame(width: 158, height: 158)
                place(.wide, hour).frame(width: 338, height: 158)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Look.deck)
        .task(id: session.who) { await hang() }
    }

    private func place(_ shape: Glance.Shape, _ hour: Glance.Hour) -> some View {
        Color.black.overlay {
            if let picture = hung[Glance.roomFile(shape, hour)] { Image(uiImage: picture).interpolation(.high).resizable().scaledToFill() }
        }
        .clipShape(RoundedRectangle(cornerRadius: 24))
    }

    private func hang() async {
        guard case .player(let account) = session.who, let card = account.card else { return }
        Shelf.drop("room.json")
        let new = await RoomPicture.renew(card)
        for shape in Glance.Shape.allCases {
            for hour in Glance.Hour.allCases {
                let name = Glance.roomFile(shape, hour)
                hung[name] = Shelf.read(name).flatMap(UIImage.init(data:))
            }
        }
        // No picture can be held to what is shared, so the app says it. The names of the cookies and never what is in them.
        let words = "\(Shelf.crumbs().map(\.name).joined(separator: " ")), \(new ? "drew" : "kept") \(hung.count) pictures"
        try? words.write(to: URL.documentsDirectory.appending(path: "glance.txt"), atomically: true, encoding: .utf8)
    }
}
#endif
