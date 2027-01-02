// What our own pages may ask the phone for, and nothing else: the print sheet, a tap you can feel,
// one reminder on this phone, whether the tab bar shows, and a link that belongs to another tab or to a
// Swift screen. A page asks with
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
    /// read then keep it clear of the clock, the home bar and the tab bar. The site's own script adds a
    /// second such line once it starts, and the last one counts: every one is told, as it arrives.
    static let coverHook = "(function () { function cover() { document.querySelectorAll('meta[name=viewport]').forEach(function (m) { if (m.content.indexOf('viewport-fit') < 0) m.content += ', viewport-fit=cover'; }); } cover(); new MutationObserver(cover).observe(document.head, { childList: true }); })();"

    /// How the app names itself on every request, a page's or a Swift screen's.
    static let agent = "AfterclassApp/\((Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0")"

    /// The page's tab is up again: it asks for what may have changed on another tab or a Swift screen.
    static let wakeHook = "window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('afterclass:wake'))"
    /// A second tap on the tab that is up.
    static let topHook = "window.dispatchEvent(new Event('afterclass:top'))"

    /// Marks the document before it draws, so the site's own tab bar never shows (rooms.css, `data-shell`).
    static let tabsHook = "document.documentElement.setAttribute('data-shell', 'tabs');"

    /// A plain tap on a link to another tab, or to a path with a Swift screen, is handed over whole: the
    /// page does not start going there first. `own` is the tab the page stands on.
    static func linkHook(root: String, own: String, others: [String], named: [String]) -> String {
        let list = others.filter { $0 != own }.map { "'\($0)'" }.joined(separator: ",")
        let roots = named.map { "'\($0)/'" }.joined(separator: ",")
        return """
        window.addEventListener('click', function (e) {
          if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
          if (!a || a.hasAttribute('download')) return;
          var u = new URL(a.href, location.href);
          var named = [\(roots)].some(function (r) { var end = u.pathname.slice(r.length); return u.pathname.indexOf(r) === 0 && end && end.indexOf('/') < 0; });
          if (u.host !== '\(root)' || !named && [\(list)].indexOf(u.pathname) < 0) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          window.webkit.messageHandlers.afterclass.postMessage({ do: 'open', url: u.href });
        }, true);
        """
    }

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

    /// Whether the player wants the reminder on this phone, for the pages and the Swift screens alike. Nil until either has said.
    static var wanted: Bool? { UserDefaults.standard.object(forKey: "remind") as? Bool }
    static var reminding: Bool {
        get { wanted ?? false }
        set { UserDefaults.standard.set(newValue, forKey: "remind") }
    }

    /// When the reminder now held is due.
    static var heldAt: Date? {
        get { UserDefaults.standard.object(forKey: "remind.at") as? Date }
        set { UserDefaults.standard.set(newValue, forKey: "remind.at") }
    }

    /// Hold one reminder for `at` (replacing any other), or none when `at` is nil or already past.
    static func remind(at: Date?, title: String, body: String, path: String) async -> Bool {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [reminder])
        heldAt = nil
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
            heldAt = at
            return true
        } catch {
            return false
        }
    }
}

/// Hears the pages for a browser without keeping it: a web view holds on to what it reports to, and a page opened
/// over a Swift screen has to go when it is put away.
final class Ear: NSObject, WKScriptMessageHandlerWithReply {
    private weak var browser: Browser?
    init(_ browser: Browser) { self.browser = browser }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let browser else { return replyHandler(nil, "gone") }
        browser.userContentController(controller, didReceive: message, replyHandler: replyHandler)
    }
}

extension Browser {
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
        case "tabs":
            tabs = ask["on"] as? Bool ?? true
            replyHandler(true, nil)
        case "play":
            // A round is in play on the page, or over (Rules/InPlay.swift). It says "on" again every two seconds.
            play(ask["on"] as? Bool ?? false)
            replyHandler(true, nil)
        case "open":
            // Only ever another tab or a Swift screen; anything else stays the page's own business.
            let url = (ask["url"] as? String).flatMap(URL.init(string:))
            replyHandler(url.map { site.owns($0) && route($0) } ?? false, nil)
        case "back":
            // The first screen of signing in has nowhere to go back to by itself.
            replyHandler(leave(), nil)
        case "round":
            // The picture of a card in the feed: what happens in the round it shows (RoundHall.swift).
            says(ask)
            replyHandler(true, nil)
        case "feel":
            Native.feel(ask["kind"] as? String ?? "")
            replyHandler(true, nil)
        case "notify.state":
            Task { replyHandler(await Native.permission(), nil) }
        case "notify.ask":
            Task { replyHandler(await Native.ask(), nil) }
        case "remind.state":
            // Nothing when neither side has ever said: the page then says what it knows (`remind.keep`).
            guard let on = Native.wanted else { return replyHandler(nil, nil) }
            var kept: [String: Any] = ["on": on]
            if let at = Native.heldAt { kept["at"] = at.timeIntervalSince1970 * 1000 }
            replyHandler(kept, nil)
        case "remind.keep":
            Native.reminding = ask["on"] as? Bool ?? false
            replyHandler(true, nil)
        case "remind":
            // `at` is milliseconds since 1970, as a page's Date gives it; absent or null clears the reminder.
            let at = (ask["at"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
            let title = ask["title"] as? String ?? ""
            let body = ask["body"] as? String ?? ""
            let path = ask["path"] as? String ?? "/"
            Task { replyHandler(await Native.remind(at: at, title: title, body: body, path: path), nil) }
        case "buzzes":
            let at = (ask["at"] as? [Any] ?? []).compactMap { ($0 as? NSNumber)?.doubleValue }
            let (title, body, path) = (ask["title"] as? String ?? "", ask["body"] as? String ?? "", ask["path"] as? String)
            // Its turn is taken here, as the message comes in, and not when the task gets round to it.
            let held = Buzz.hold(at, title: title, body: body, path: path)
            Task { replyHandler(await held.value, nil) }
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
