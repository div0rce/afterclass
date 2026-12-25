// The screens drawn in Swift. Everything else is still the site's own page. To add one: a file of its
// own with the view, its path in `Drawn.paths`, and one case in `Screens` (docs/IOS.md §1a). A tap on that path
// anywhere, in a page or in Swift, opens it from then on.
import SwiftUI

enum Drawn {
    /// Exact paths on the platform root.
    static let paths: [String] = ["/notifications", "/shop", "/locker", "/you"]

    static func has(_ path: String) -> Bool { paths.contains(path) }
}

struct Screens: View {
    let page: Page

    var body: some View {
        switch page.path {
        case "/notifications": Inbox()
        case "/shop": Shop()
        case "/locker": Locker()
        case "/you": You()
        default: EmptyView()
        }
    }
}

/// What every Swift screen stands on: the night to the edges of the glass, the heading, the content, and
/// the way back under the thumb. `reload` is the pull on the list.
struct Screen<Head: View, Content: View>: View {
    let reload: () async -> Void
    /// Runs from edge to edge, above the content.
    @ViewBuilder let head: Head
    @ViewBuilder let content: Content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                head
                VStack(alignment: .leading, spacing: 28) { content }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16)
            }
            // The last row clears the way back.
            .padding(.bottom, 84)
        }
        .refreshable { await reload() }
        .background(Look.night.ignoresSafeArea())
        .overlay(alignment: .bottomLeading) {
            Button { dismiss() } label: {
                Pixels("undo", size: 21)
                    .foregroundStyle(Look.paper)
                    .frame(width: 52, height: 52)
                    .background(Look.deck2, in: Circle())
                    .overlay(Circle().strokeBorder(Look.line, lineWidth: 2))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Back")
            .padding(16)
        }
        .toolbar(.hidden, for: .navigationBar)
        .background(SwipeBack())
    }
}

/// The plain heading, for a screen without a room color of its own.
struct Heading: View {
    let title: String

    var body: some View {
        Text(title)
            .font(Look.display(32))
            .foregroundStyle(Look.paper)
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, 16)
            .padding(.top, 12)
    }
}

extension Screen where Head == Heading {
    init(title: String, reload: @escaping () async -> Void, @ViewBuilder content: () -> Content) {
        self.init(reload: reload, head: { Heading(title: title) }, content: content)
    }
}

/// A screen with nothing to list: the icon, one line and one key.
struct Bare: View {
    let icon: String
    let title: String
    let key: String
    let action: () -> Void

    var body: some View {
        VStack(spacing: 22) {
            Pixels(icon, size: 72).foregroundStyle(Look.dim)
            Text(title).font(Look.display(22)).foregroundStyle(Look.paper).multilineTextAlignment(.center)
            Key(title: key, action: action)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 72)
    }
}

/// iOS turns its own swipe from the left edge off when the navigation bar is hidden. This keeps it.
private struct SwipeBack: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Holder { Holder() }
    func updateUIViewController(_ holder: Holder, context: Context) {}

    final class Holder: UIViewController, UIGestureRecognizerDelegate {
        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            navigationController?.interactivePopGestureRecognizer?.delegate = self
            navigationController?.interactivePopGestureRecognizer?.isEnabled = true
        }

        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            (navigationController?.viewControllers.count ?? 0) > 1
        }
    }
}
