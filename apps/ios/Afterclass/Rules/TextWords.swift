// Written from packages/core/src/platform/index.ts by apps/web/src/platform/native-settings.test.ts. Do not edit:
// change it there, then run that test with `-u`.

enum TextWords {
    static let version = 2
    static let disclosure = "Afterclass Texts. Turning a switch on means you agree to get automated text messages from Afterclass at the number you verified, only for the kinds you turn on: game reminders, major event announcements, friend and crew invitations, and weekly release announcements (promotional). Texts are optional and never needed to play. Message frequency varies. Msg & data rates may apply. Reply STOP to cancel, HELP for help."
    static let kinds: [(key: String, label: String, about: String)] = [
        ("game", "Game reminders", "When your Quad battery is full or a reward unlocks. At most one a day."),
        ("event", "Major events", "When a big event is about to start. At most one a day."),
        ("social", "Friends and crews", "When someone adds you or invites you to a crew while you are away. At most one a day."),
        ("release", "Weekly release", "When the new game of the week opens. About one a week. This one is promotional."),
    ]
}
