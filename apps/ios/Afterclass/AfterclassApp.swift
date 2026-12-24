// The iPhone app: the site in a native shell (docs/IOS.md). The server still decides everything;
// the shell only draws the page, keeps the session, and handles what a page cannot (no signal,
// links that leave, the camera prompt).
import SwiftUI

@main
struct AfterclassApp: App {
    var body: some Scene {
        WindowGroup {
            Shell()
                .preferredColorScheme(.dark)
        }
    }
}
