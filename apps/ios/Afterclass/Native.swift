// What our own pages may ask the phone for, and nothing else: the print sheet, a tap you can feel,
// one reminder on this phone, and the whole screen for a page that draws its own edges. A page asks with
//   window.webkit.messageHandlers.afterclass.postMessage({ do: "...", ... })
// and gets a promise back (apps/web/src/platform/native.ts is the only caller). A message from any
// frame that is not the top page of one of our hosts is refused. Nothing here decides anything the
// server decides (docs/IOS.md §1, docs/SECURITY.md §15a).
import UIKit
import UserNotifications
import WebKit

enum Native {
    /// The name pages post to.
    static let channel = "afterclass"
    /// The one reminder this phone holds; setting it again replaces it.
    static let reminder = "afterclass.daily"
    /// `window.print()` in a web view does nothing: hand it to the shell.
    static let printHook = "window.print = function () { window.webkit.messageHandlers.afterclass.postMessage({ do: 'print' }); };"

    /// Pages lay out to the screen's edges only when told the viewport covers them; the insets they
    /// read are zero unless the page is also shown edge to edge (`bleed`).
    static let coverHook = "(function () { var m = document.querySelector('meta[name=viewport]'); if (m && m.content.indexOf('viewport-fit') < 0) m.content += ', viewport-fit=cover'; })();"

    /// The feel for each name a page may send. An unknown name does nothing.
    @MainActor
    static func feel(_ name: String) {
        switch name {
        case "tap": UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "thud": UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        case "pick": UISelectionFeedbackGenerator().selectionChanged()
        case "win": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "warn": UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case "fail": UINotificationFeedbackGenerator().notificationOccurred(.error)
        default: break
        }
    }

    /// "on", "off" (the player said no; only iOS Settings undoes it) or "ask" (never asked).
    static func permission() async -> String {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: return "on"
        case .denied: return "off"
        default: return "ask"
        }
    }

    /// Ask the player, once; iOS shows its own question. Returns the state afterwards.
    static func ask() async -> String {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
        return await permission()
    }

    /// Hold one reminder for `at` (replacing any other), or none when `at` is nil or already past.
    static func remind(at: Date?, title: String, body: String, path: String) async -> Bool {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [reminder])
        guard let at, at.timeIntervalSinceNow > 1, await permission() == "on" else { return false }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(80))
        content.body = String(body.prefix(200))
        content.sound = .default
        // Where a tap on it opens: a path on our own site, never an address.
        content.userInfo = ["path": path.hasPrefix("/") && !path.hasPrefix("//") ? path : "/"]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: at.timeIntervalSinceNow, repeats: false)
        do {
            try await center.add(UNNotificationRequest(identifier: reminder, content: content, trigger: trigger))
            return true
        } catch {
            return false
        }
    }
}

extension Browser: WKScriptMessageHandlerWithReply {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        // Only the top page of one of our own hosts may ask.
        let from = message.frameInfo.securityOrigin
        let ours = URL(string: "\(from.protocol)://\(from.host)").map(site.owns) ?? false
        guard message.frameInfo.isMainFrame, ours, let ask = message.body as? [String: Any], let what = ask["do"] as? String else {
            return replyHandler(nil, "refused")
        }
        switch what {
        case "print":
            printPage()
            replyHandler(true, nil)
        case "bleed":
            bleed = ask["on"] as? Bool ?? false
            replyHandler(true, nil)
        case "feel":
            Native.feel(ask["kind"] as? String ?? "")
            replyHandler(true, nil)
        case "notify.state":
            Task { replyHandler(await Native.permission(), nil) }
        case "notify.ask":
            Task { replyHandler(await Native.ask(), nil) }
        case "remind":
            // `at` is milliseconds since 1970, as a page's Date gives it; absent or null clears the reminder.
            let at = (ask["at"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
            let title = ask["title"] as? String ?? ""
            let body = ask["body"] as? String ?? ""
            let path = ask["path"] as? String ?? "/"
            Task { replyHandler(await Native.remind(at: at, title: title, body: body, path: path), nil) }
        default:
            replyHandler(nil, "unknown")
        }
    }

    /// The iOS print sheet for the page as its print styles lay it out.
    private func printPage() {
        let sheet = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = view.title?.isEmpty == false ? view.title! : "Afterclass"
        sheet.printInfo = info
        sheet.printFormatter = view.viewPrintFormatter()
        sheet.present(animated: true)
    }
}

/// Shows a reminder while the app is open too, and opens its page when it is tapped.
final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    private let open: @MainActor (String) -> Void

    init(open: @escaping @MainActor (String) -> Void) {
        self.open = open
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let path = response.notification.request.content.userInfo["path"] as? String ?? "/"
        await open(path)
    }
}
