// A page holds the buzzes of a night on this phone, all at once (docs/SNITCH.md §4): `holdBuzzes` in
// apps/web/src/platform/native.ts. What they say is the same on every phone in the room.
import Foundation
import UserNotifications

enum Buzz {
    /// Hold a buzz at each of these moments in place of any held before. None clears them. False if nothing is held.
    static func hold(_ at: [Double], title: String, body: String, path: String?) async -> Bool {
        let center = UNUserNotificationCenter.current()
        let held = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(Buzzes.prefix) }
        center.removePendingNotificationRequests(withIdentifiers: held)
        let waits = Buzzes.waits(at, now: Date())
        guard !waits.isEmpty, await Native.permission() == "on" else { return false }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(80))
        content.body = String(body.prefix(200))
        content.sound = .default
        content.userInfo = ["path": Buzzes.path(path)]
        for (i, wait) in waits.enumerated() {
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: "\(Buzzes.prefix)\(i)", content: content, trigger: trigger))
        }
        return true
    }
}
