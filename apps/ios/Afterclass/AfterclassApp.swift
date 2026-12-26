// The iPhone app: the site in a native shell (docs/IOS.md). The server still decides everything;
// the shell only draws the page, keeps the session, and handles what a page cannot (no signal,
// links that leave, the camera prompt).
import SwiftUI

@main
struct AfterclassApp: App {
    init() {
        // iOS may have started the app only because another player came near: carry on listening at once.
        Passing.shared.resume()
    }

    var body: some Scene {
        WindowGroup {
            whole.preferredColorScheme(.dark)
        }
    }

    @ViewBuilder
    private var whole: some View {
        #if DEBUG
        Rehearsed { Shell() }
        #else
        Shell()
        #endif
    }
}
