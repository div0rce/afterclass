// The widgets for the Home Screen and the lock screen (docs/IOS.md §6). Each is one thing, read in a glance, and a tap
// opens that page of the app. One line here for each, and one file.
import SwiftUI
import WidgetKit

#if !WIDGET_TESTS
@main
#endif
struct AfterclassWidgets: WidgetBundle {
    var body: some Widget {
        StreakWidget()
        QuadWidget()
        RoomWidget()
    }
}
