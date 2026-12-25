// What the player sees: the night field, the page on top of it, and two things a page cannot draw
// for itself: the "no signal" screen and the key that opens a copied sign-in link.
import SwiftUI
import UIKit

struct Shell: View {
    @StateObject private var browser = Browser()
    @Environment(\.scenePhase) private var phase
    @State private var copiedLink = false

    var body: some View {
        ZStack {
            // Behind everything, in the page's own color once it has one: the strips beside the island
            // and the home bar always match the page.
            Color("Night").ignoresSafeArea()
            if browser.ready && !browser.lost, let tint = browser.tint {
                Color(uiColor: tint).ignoresSafeArea()
            }
            // Inside the safe area, unless the page asked for the whole screen and pads itself (`bleed`).
            BrowserView(browser: browser)
                .ignoresSafeArea(.container, edges: browser.bleed ? .all : [])
                .opacity(browser.ready && !browser.lost ? 1 : 0)
            if browser.lost {
                Lost { browser.again() }
            } else if !browser.ready {
                Mark().accessibilityLabel("Afterclass")
            }
        }
        .overlay(alignment: .bottom) {
            if copiedLink && !browser.lost && browser.path.hasPrefix("/signin") {
                Key(title: "Open copied link") { browser.openCopiedLink() }
                    .padding(.bottom, 24)
            }
        }
        .onChange(of: phase) { _, now in
            // Asks only whether a link is there; reading it waits for the tap.
            guard now == .active else { return }
            copiedLink = UIPasteboard.general.hasURLs
            browser.wake()
        }
    }
}

/// The mark from the app icon: the A and its ticket-yellow pixel.
struct Mark: View {
    var size: CGFloat = 120
    var body: some View {
        Text("A")
            .font(.custom("DelaGothicOne-Regular", size: size))
            .foregroundStyle(Color(red: 0.969, green: 0.957, blue: 0.918))
            .overlay(alignment: .topTrailing) {
                Rectangle().fill(Color.accentColor)
                    .frame(width: size * 0.2, height: size * 0.2)
                    .offset(x: size * 0.18, y: size * 0.02)
            }
            .accessibilityHidden(true)
    }
}

/// The page could not load. One line and one key.
struct Lost: View {
    let again: () -> Void
    var body: some View {
        VStack(spacing: 28) {
            Mark().opacity(0.35)
            Text("No signal.")
                .font(.custom("DelaGothicOne-Regular", size: 28, relativeTo: .title))
                .foregroundStyle(Color(red: 0.969, green: 0.957, blue: 0.918))
            Key(title: "Again", action: again)
        }
        .padding(32)
    }
}

/// The site's key: a flat ticket-yellow slab with a hard shadow.
struct Key: View {
    let title: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(.headline, design: .rounded).weight(.heavy))
                .foregroundStyle(Color("Night"))
                .padding(.horizontal, 28)
                .frame(minHeight: 50)
                .background(Color.accentColor)
                .background(Color.black.offset(x: 4, y: 4))
        }
        .buttonStyle(.plain)
    }
}
