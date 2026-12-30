// The web view's own cookie store, for the app's one `Keeper`.
import Foundation
import WebKit

@MainActor
final class WebCookies: NSObject, CookieStore, WKHTTPCookieStoreObserver {
    var changed: () -> Void = {}
    private let store = WKWebsiteDataStore.default().httpCookieStore

    override init() {
        super.init()
        store.add(self)
    }

    func read(_ done: @escaping @MainActor @Sendable ([HTTPCookie]) -> Void) { store.getAllCookies(done) }
    func write(_ cookie: HTTPCookie, _ done: @escaping @MainActor @Sendable () -> Void) { store.setCookie(cookie, completionHandler: done) }
    func cookiesDidChange(in cookieStore: WKHTTPCookieStore) { changed() }
}

extension Keeper {
    static let shared = Keeper(WebCookies())
}
