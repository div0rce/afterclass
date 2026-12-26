// Whose room is on the screen (docs/ROOM.md §2, docs/IOS.md §1e). Going to a friend's happens in place: the
// room that is up stays, and its building with it, until the other one is read, so the view travels from
// one floor to the other instead of starting over. Only Foundation, so the checks can go visiting.
import Foundation
import Observation

extension Room {
    /// The player a path visits: "/room/sam" is sam's room, and "/room" nobody's but the player's own.
    static func visited(_ path: String) -> String? {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        return parts.count == 3 && parts[0].isEmpty && parts[1] == "room" && !parts[2].isEmpty ? String(parts[2]) : nil
    }

    /// What an address asks the player's own room to show: "/room?try=<item>", from the shop.
    static func tried(_ address: URL?) -> String? {
        address.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) }?.queryItems?.first { $0.name == "try" }?.value.flatMap { $0.isEmpty ? nil : $0 }
    }

    @MainActor @Observable
    final class Stay {
        private(set) var play: Play
        /// The player on whose room this one waits.
        private(set) var going: String?
        /// The player's own room, kept as it was left. Nothing where the screen was opened on somebody else's.
        @ObservationIgnored private let own: Play?
        @ObservationIgnored private let make: (String?) -> Play
        /// Counts the times somewhere was gone to: the last one counts.
        @ObservationIgnored private var trip = 0

        init(_ handle: String?, make: @escaping (String?) -> Play) {
            let play = make(handle)
            self.play = play
            self.make = make
            own = handle == nil ? play : nil
        }

        /// To another player's room, or to their shut door. Without a connection it stays here and says so.
        func visit(_ handle: String) async {
            guard handle != play.handle else { return play.reset() }
            trip += 1
            let mine = trip
            play.reset()
            going = handle
            let next = make(handle)
            next.tickets = play.tickets
            await next.load()
            guard mine == trip else { return }
            going = nil
            if let why = next.refusal, why.status == 0 { return play.tell(why.message) }
            if next.answer != nil || next.refusal != nil { play = next }
        }

        /// Back to the player's own room, as it was left. False where the app has to open it.
        func home() -> Bool {
            guard let own else { return false }
            trip += 1
            going = nil
            own.tickets = play.tickets
            play = own
            return true
        }
    }
}
