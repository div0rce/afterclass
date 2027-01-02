// The web view and its rules: our hosts load here, every other link opens in Safari, and a page
// that cannot load hands over to the drawn "no signal" screen. Our own pages can also ask the phone
// for what a page cannot do (print, a tap you can feel, a reminder): see `Native.swift`.
import SwiftUI
import UIKit
import WebKit

@MainActor
final class Browser: NSObject, ObservableObject {
    @Published var lost = false
    @Published var ready = false
    /// The first page is on the glass, some frames after it is ready.
    @Published var drawn = false
    @Published var path = "/"
    /// The page fills the whole screen (a scene such as a room), so the tab bar steps aside.
    @Published var bleed = false
    /// The page has the tab bar under it. The page says so (`frame.tsx`): setup, and anything open over a page, has none.
    @Published var tabs = true
    /// One of our own pages is up, laid out to the edges of the glass.
    @Published var edge = true
    /// Signing in or first run is up: one of our pages with its own way back, so ours is put away.
    var passing: Bool { edge && Page.passes(path) }
    /// A round is in play on the page: the bar, our way back and the swipes are off until it is over (Rules/InPlay.swift).
    @Published private(set) var inPlay = false
    private var round = InPlay()
    /// Looks again when the page would stop being believed.
    private var quiet: Task<Void, Never>?
    /// The page's own background, so the strips beside the island and the home bar are never another color.
    @Published var tint: UIColor?

    let site: Site
    /// The tab this page stands on.
    let tab: MainTab
    let view: WKWebView
    /// Offers an address to the app first (`Router.take`): true when it was opened on another tab or in Swift.
    var route: (URL) -> Bool = { _ in false }
    /// Backs out of signing in (`Router.backOut`): false for a tab's own page, which has its own history to go back in.
    var leave: () -> Bool = { false }
    /// A page has loaded.
    var landed: () -> Void = {}
    /// What this page shows was the last player's: it starts over when its tab is next up.
    var stale = false
    /// A page that waits to load.
    private var opening: Task<Void, Never>?
    private var watch: NSKeyValueObservation?
    private var shade: NSKeyValueObservation?
    private var saved: [ObjectIdentifier: URL] = [:]

    /// The page this one was opened for, over a front drawn in Swift. Nothing for a tab's own page.
    let over: URL?
    /// It is the picture of a card and no page of its own: it neither scrolls nor goes back, so the reel round it can turn.
    let picture: Bool
    /// What the round in such a picture says (Rules/Reel.swift `RoundWord`).
    var says: ([String: Any]) -> Void = { _ in }

    init(site: Site, tab: MainTab, over: URL? = nil, picture: Bool = false) {
        self.site = site
        self.over = over
        self.picture = picture
        self.tab = tab
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        // The site reads this to know it is inside the app (no "Add to Home Screen" step to offer).
        config.applicationNameForUserAgent = Native.agent
        // A web view has no print of its own: `window.print()` asks the shell for the iOS print sheet.
        config.userContentController.addUserScript(WKUserScript(source: Native.printHook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Lets a page that asks for the whole screen read where the island and the home bar are.
        config.userContentController.addUserScript(WKUserScript(source: Native.coverHook, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        // The tab bar is ours, so the site puts its own away, and a link to another tab or a Swift screen asks here first.
        config.userContentController.addUserScript(WKUserScript(source: Native.tabsHook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: Native.linkHook(root: site.root, own: over == nil ? tab.path : "", others: MainTab.allCases.map(\.path) + Drawn.paths, named: Drawn.named), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        view = WKWebView(frame: .zero, configuration: config)
        super.init()
        view.navigationDelegate = self
        view.uiDelegate = self
        view.configuration.userContentController.addScriptMessageHandler(Ear(self), contentWorld: .page, name: Native.channel)
        view.allowsBackForwardNavigationGestures = !picture
        view.scrollView.isScrollEnabled = !picture
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = UIColor(named: "Night")
        view.scrollView.backgroundColor = UIColor(named: "Night")
        view.scrollView.contentInsetAdjustmentBehavior = .never
        // A swipe down puts the keyboard away on any page. (`keyboardDismissMode` hears only a page that scrolls as a
        // whole, and first run scrolls inside itself.)
        let down = UISwipeGestureRecognizer(target: self, action: #selector(putKeyboardAway))
        down.direction = .down
        down.cancelsTouchesInView = false
        down.delegate = self
        view.addGestureRecognizer(down)
        watch = view.observe(\.url, options: [.new]) { [weak self] web, _ in
            let url = web.url
            Task { @MainActor in self?.moved(to: url) }
        }
        shade = view.observe(\.underPageBackgroundColor, options: [.initial, .new]) { [weak self] web, _ in
            let color = web.underPageBackgroundColor
            Task { @MainActor in self?.tint = color }
        }
        // A page cannot say it is still in play while the app is out of sight, so the wait for it stands still.
        NotificationCenter.default.addObserver(self, selector: #selector(slept), name: UIApplication.willResignActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(woke), name: UIApplication.didBecomeActiveNotification, object: nil)
        // The app opens on the feed's tab, at the site's own front door: first run, sign-in or the feed is the site's call.
        if let over { open(over) } else if tab == .feed { open(site.start) } else { home() }
    }

    func open(_ url: URL) {
        lost = false
        stale = false
        opening?.cancel()
        guard Keeper.shared.storing else { return _ = view.load(URLRequest(url: url)) }
        // Signed in or out in Swift a moment ago: the page loads once the web view knows, so it is never the last player's.
        opening = Task { [weak self] in
            await Keeper.shared.stored()
            if !Task.isCancelled { _ = self?.view.load(URLRequest(url: url)) }
        }
    }

    /// The tab's front page, or its top when it is already there.
    func home() {
        stale = false
        if MainTab.standing(at: path) == tab, view.url != nil {
            view.scrollView.setContentOffset(.zero, animated: true)
            // The feed scrolls inside its page, so the page does that part itself.
            view.evaluateJavaScript(Native.topHook, completionHandler: nil)
        } else {
            URL(string: "https://\(site.root)\(tab.path)").map(open)
        }
    }

    /// The tab is up again: start over for a new player, else let the page look at what changed meanwhile.
    func wake() {
        if stale {
            stale = false
            if let over { open(over) } else { URL(string: "https://\(site.root)\(tab.path)").map(open) }
        } else {
            view.evaluateJavaScript(Native.wakeHook, completionHandler: nil)
        }
    }

    /// Back once the page has put a frame on the glass: a page draws none while its tab is away.
    func painted() async {
        _ = try? await view.callAsyncJavaScript("await new Promise(function (done) { requestAnimationFrame(function () { requestAnimationFrame(done); }); });", contentWorld: .defaultClient)
    }

    /// The page changed its own address without a tap we could ask about (its script moved on). When that
    /// address is another tab's or a Swift screen's, it opens there and this page steps back.
    private func moved(to url: URL?) {
        path = url?.path ?? "/"
        swipes()
        guard let url, route(url) else { return }
        if view.canGoBack { view.goBack() } else if over == nil { URL(string: "https://\(site.root)\(tab.path)").map(open) }
    }

    @objc private func putKeyboardAway() { view.endEditing(true) }

    /// A swipe from the edge must not throw the player out halfway through signing in or first run, or out of a round.
    private func swipes() {
        view.allowsBackForwardNavigationGestures = !passing && !inPlay && !picture
    }

    /// The page says a round is in play, or over. Nothing of ours leads out of one.
    func play(_ on: Bool) {
        round.say(on, at: Date())
        settle()
    }

    /// The page is gone (a new one, a crash, no signal), and whatever round it held with it.
    private func unheld() {
        round.forget()
        settle()
    }

    @objc private func slept() {
        round.slept(at: Date())
        settle()
    }

    @objc private func woke() {
        round.woke(at: Date())
        settle()
    }

    /// What the page last said, as far as it is still believed, and a look again when that would run out.
    private func settle() {
        quiet?.cancel()
        quiet = nil
        let now = Date()
        let on = round.on(at: now)
        if on != inPlay {
            inPlay = on
            swipes()
        }
        // Out of sight the wait stands still; `woke` comes back here.
        guard round.away == nil, let left = round.left(at: now) else { return }
        quiet = Task { [weak self] in
            try? await Task.sleep(for: .seconds(left + 0.05))
            if !Task.isCancelled { self?.settle() }
        }
    }

    /// Try again where the player was, or from the start when nothing ever loaded.
    func again() {
        open(view.url ?? over ?? site.start)
    }

    private func leave(_ url: URL) {
        UIApplication.shared.open(url)
    }

    private func fail(_ error: Error) {
        let code = (error as NSError).code
        // A navigation we cancelled ourselves (a link sent to Safari) is not a failure.
        if code == NSURLErrorCancelled || code == 102 { return }
        lost = true
        unheld()
    }
}

extension Browser: UIGestureRecognizerDelegate {
    /// The page keeps its own scrolling and dragging.
    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}

extension Browser: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        // A file one of our pages made for the player (an archive image): save it, then offer where it goes.
        if action.shouldPerformDownload {
            let from = action.sourceFrame.securityOrigin
            let ours = URL(string: "\(from.protocol)://\(from.host)").map(site.owns) ?? false
            return decisionHandler(ours ? .download : .cancel)
        }
        // Only the top page is held to our hosts; a frame inside it is the page policy's business.
        guard action.targetFrame?.isMainFrame ?? true else { return decisionHandler(.allow) }
        switch site.move(to: url, from: webView.url) {
        case .stay:
            // Going back is this page's own history; anything else may belong to another tab or to Swift.
            decisionHandler(action.navigationType != .backForward && route(url) ? .cancel : .allow)
        case .leave:
            leave(url)
            decisionHandler(.cancel)
        case .drop:
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        // A freshly loaded document starts over: a page that fills the screen, or has no tab bar, says so again.
        // The room always does (room.tsx), so it is never laid out around a bar that then goes away.
        bleed = webView.url?.host?.lowercased() == site.root && MainTab.standing(at: webView.url?.path ?? "") == .room
        edge = webView.url.map(site.owns) ?? true
        // The platform's pages have the tab bar. A game on its own host, or a wall, does not.
        tabs = webView.url?.host?.lowercased() == site.root
        // And no round is in play on a page that has only just loaded.
        unheld()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        lost = false
        landed()
        guard !drawn else { return }
        Task { [weak self] in await self?.painted(); self?.drawn = true }
        // A page that never answers is shown all the same.
        Task { [weak self] in try? await Task.sleep(for: .seconds(0.6)); self?.drawn = true }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // The page crashed, and the round with it: the player is not left with no way out.
        unheld()
        again()
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
}

extension Browser: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        // Its own folder each time, so a second save of the same name never collides; only the last part of the name is kept.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let name = (suggestedFilename as NSString).lastPathComponent
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent(name.isEmpty ? "afterclass" : name)
            saved[ObjectIdentifier(download)] = file
            completionHandler(file)
        } catch {
            completionHandler(nil)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = saved.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        present(sheet, otherwise: {})
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        saved.removeValue(forKey: ObjectIdentifier(download))
    }
}

extension Browser: WKUIDelegate {
    // A link that asks for a new window: ours loads here, anything else leaves.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            switch site.move(to: url, from: webView.url) {
            case .stay: if !route(url) { open(url) }
            case .leave: leave(url)
            case .drop: break
            }
        }
        return nil
    }

    // The camera (scanning a drop code) is offered to our own pages only; iOS still asks the player once.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let ours = URL(string: "\(origin.protocol)://\(origin.host)").map(site.owns) ?? false
        decisionHandler(ours && type == .camera ? .grant : .deny)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, otherwise: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert) { completionHandler(false) }
    }

    func present(_ alert: UIViewController, otherwise: @escaping () -> Void) {
        guard var top = view.window?.rootViewController else { return otherwise() }
        while let next = top.presentedViewController { top = next }
        top.present(alert, animated: true)
    }
}

struct BrowserView: UIViewRepresentable {
    let browser: Browser
    func makeUIView(context: Context) -> WKWebView { browser.view }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
