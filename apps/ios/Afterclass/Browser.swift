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
    @Published var path = "/"
    /// The page asked to draw under the island and the home bar itself (a full-screen scene such as a room).
    @Published var bleed = false
    /// The page's own background, so the strips beside the island and the home bar are never another color.
    @Published var tint: UIColor?

    let site: Site
    let view: WKWebView
    private var watch: NSKeyValueObservation?
    private var shade: NSKeyValueObservation?
    private var saved: [ObjectIdentifier: URL] = [:]
    private var reminders: Reminders?
    private let wall: Wall?

    init(site: Site = .current) {
        self.site = site
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        // The site reads this to know it is inside the app (no "Add to Home Screen" step to offer).
        let version = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0"
        config.applicationNameForUserAgent = "AfterclassApp/\(version)"
        // A web view has no print of its own: `window.print()` asks the shell for the iOS print sheet.
        config.userContentController.addUserScript(WKUserScript(source: Native.printHook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Lets a page that asks for the whole screen read where the island and the home bar are.
        config.userContentController.addUserScript(WKUserScript(source: Native.coverHook, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        wall = site.key.map { Wall(key: $0, store: config.websiteDataStore.httpCookieStore) }
        view = WKWebView(frame: .zero, configuration: config)
        super.init()
        view.navigationDelegate = self
        view.uiDelegate = self
        view.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: Native.channel)
        reminders = Reminders { [weak self] path in self?.open(path: path) }
        view.allowsBackForwardNavigationGestures = true
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = UIColor(named: "Night")
        view.scrollView.backgroundColor = UIColor(named: "Night")
        view.scrollView.contentInsetAdjustmentBehavior = .never
        watch = view.observe(\.url, options: [.new]) { [weak self] web, _ in
            let path = web.url?.path ?? "/"
            Task { @MainActor in self?.path = path }
        }
        shade = view.observe(\.underPageBackgroundColor, options: [.initial, .new]) { [weak self] web, _ in
            let color = web.underPageBackgroundColor
            Task { @MainActor in self?.tint = color }
        }
        open(site.start)
    }

    func open(_ url: URL) {
        lost = false
        view.load(URLRequest(url: url))
    }

    /// A page of ours by its path (a tapped reminder). Anything that does not make one of our addresses opens the start.
    func open(path: String) {
        let url = URL(string: "https://\(site.root)\(path)")
        open(url.flatMap { site.owns($0) ? $0 : nil } ?? site.start)
    }

    /// The app is in front again.
    func wake() {
        Task { await wall?.renew() }
    }

    /// Try again where the player was, or from the start when nothing ever loaded.
    func again() {
        open(view.url ?? site.start)
    }

    /// A sign-in link copied from the mail app: open it here so the session lands in the app.
    func openCopiedLink() {
        guard let url = UIPasteboard.general.url, site.owns(url) else { return }
        open(url)
    }

    private func leave(_ url: URL) {
        UIApplication.shared.open(url)
    }

    private func fail(_ error: Error) {
        let code = (error as NSError).code
        // A navigation we cancelled ourselves (a link sent to Safari) is not a failure.
        if code == NSURLErrorCancelled || code == 102 { return }
        lost = true
    }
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
        let next = site.behindWall(url)?.host ?? url.host?.lowercased()
        let mayPass = (action.request.httpMethod ?? "GET") == "GET" && (wall?.mayTry(next) ?? false)
        switch site.move(to: url, from: webView.url, held: { wall?.holds($0) ?? true }, mayPass: mayPass) {
        case .stay:
            decisionHandler(.allow)
        case .pass(let host, let then):
            decisionHandler(.cancel)
            Task {
                await wall?.pass(host)
                view.load(URLRequest(url: then))
            }
        case .leave:
            leave(url)
            decisionHandler(.cancel)
        case .drop:
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        // A freshly loaded document starts inside the safe area; a page that wants the whole screen asks
        // again, and gives it back itself when the player moves on without a load.
        bleed = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        lost = false
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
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
            switch site.move(to: url, from: webView.url, held: { _ in true }, mayPass: false) {
            case .stay, .pass: open(url)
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
