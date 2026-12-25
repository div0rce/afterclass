# The iPhone app (`apps/ios`)

Afterclass on an iPhone is the site inside a small native shell. The server still decides everything ([SECURITY.md](SECURITY.md) §15a); the shell draws the page, keeps the session, and does what a page cannot. It is plain Swift with no packages, so it builds with Xcode alone.

## 1. What the shell does

| Thing | Where | Rule |
| --- | --- | --- |
| Which addresses are ours | `Site.swift` | The platform root and any host below it, over https. The root comes from `Config/App.xcconfig` (`AFTERCLASS_ROOT_HOST`), never from code. |
| Links that leave | `Browser.swift` | A top-level link to any other host opens in Safari. `mailto`, `tel` and `sms` open their apps. |
| A private test site | `AFTERCLASS_GATE_HOSTS` | Hosts of a sign-in wall that may load inside the app. Empty in the checked-in settings and in a release. |
| No signal | `Lost` in `Shell.swift` | The mark, "No signal." and one key, "Again", which reloads where the player was. |
| Opening | `Mark` in `Shell.swift` | The night field and the mark until the first page has loaded. |
| First open | the site | The shell opens one address, the platform root tagged `utm_source=app&utm_medium=ios`. A visitor who asks for it gets first run's tour, then the way in ([FRONTEND.md](FRONTEND.md) §9b); a signed-in player gets the feed, and an account that quit setup halfway is brought back to the step it left. Nothing in the shell knows any of this. |
| Sign-in | the site | The player types the six-digit code from the sign-in mail on `/signin`, in the app ([AUTHENTICATION.md](AUTHENTICATION.md) §6). A sign-in asked from the app is mailed the code alone, with no link, so nothing in the mail leaves the app. A mail asked for in a browser still has a link, which opens Safari until the app has universal links (§3). On `/signin`, when a link is on the clipboard, an "Open copied link" key opens it in the app if it is ours; the clipboard is read only on that tap. |
| Saving a file | `Browser.swift` | A file one of our pages makes (an archive image) is saved to a temporary folder and handed to the iOS share sheet. A download from any other origin is refused. |
| Camera | `Browser.swift` | Offered to our own pages only (scanning a drop code). iOS asks the player once. |
| Telling the site | user agent | Every request carries `AfterclassApp/<version>`. Nothing trusts it for a decision; it only hides steps that make no sense in the app: `isNativeShell` in `apps/web/src/platform/app-install.ts` stops the "Add to Home Screen" step ([FRONTEND.md](FRONTEND.md) §9g). |

The app is portrait, iPhone only, dark, iOS 17 or later. It stores nothing of its own: the session is the site's cookie in the web view's store.

## 2. Building it

1. Copy `apps/ios/Config/Local.example.xcconfig` to `Local.xcconfig` (ignored by git) and set `DEVELOPMENT_TEAM`. A free personal team also needs its own `AFTERCLASS_BUNDLE_ID`.
2. Open `apps/ios/Afterclass.xcodeproj`, pick the phone, Run. Or from a shell:
   `xcodebuild -project apps/ios/Afterclass.xcodeproj -scheme Afterclass -destination 'generic/platform=iOS' -allowProvisioningUpdates build`
3. A build signed by a free personal team stops opening after 7 days and has no push; rebuild to renew.

## 3. Before the App Store

Not built yet. Each line is a rule Apple reviews against (App Review Guidelines, read 2026-12-24).

| Rule | What it asks | State |
| --- | --- | --- |
| 4.2 | More than a repackaged website | Needs native push, haptics and tag reading in the shell |
| 5.1.1(v) | Delete the account inside the app | Done on the site, so in the app too: Settings, Delete account ([PRIVACY.md](PRIVACY.md) §6) |
| 1.2 | Report content, block a player, filter, a contact address | Reports and blocks exist; walk every place a name or a room shows |
| 2.1 | A working sign-in for the reviewer | Sign-in needs a campus address; a review account is needed |
| 3.1.1 | Digital goods bought in the app use in-app purchase | Afterclass+ and tickets are Stripe; see [PAYMENTS.md](PAYMENTS.md) before any buy key shows in the app |
| Universal links | Mail links open the app | Needs a paid team and `/.well-known/apple-app-site-association` |
| Push | Apple Push Notification service | Needs a paid team, a key, and an APNs channel in [NOTIFICATIONS.md](NOTIFICATIONS.md) §11 |

## 4. Tests

The shell has no logic the server relies on. `Site.owns` and `Site.staysInApp` are the only rules; unit tests for them are still to be written (the first test target is the Messages card's, §5). CI compiles the app on every pull request; how it behaves is still checked by running it on a phone and saying so in the PR.

## 5. The Messages card (`apps/ios/Messages`)

Rock Paper Scissors played inside a chat. The app carries a Messages extension (target `AfterclassMessages`, bundle id `$(AFTERCLASS_BUNDLE_ID).messages`): a player picks a hand in the tray under the chat, a card lands in the text field, they send it, and the friend taps the card to throw back. First to two rounds.

| Thing | Where | Rule |
| --- | --- | --- |
| The game | `Duel.swift` | Pure. Every message answers the last throw and leads the next round, so a player sees how a round went the moment they answer it. A tie is played again; a game still open after 60 throws is a draw. |
| Where it lives | the message's own link, `https://<root>/rps?duel=<code>` | No server, no account, no lookup. The code is the game's number, its throws and a check; a damaged or edited one opens as "This card is torn". On a Mac, which has no such card, the link opens `/rps`. |
| What it is worth | nothing | The site never reads a result from here: no ticket, record, streak or bracket. The code hides a waiting throw from a glance at the link, not from someone who reads the source. Anything with a prize is played on `/rps`, where the server commits and reveals ([RPS.md](RPS.md)). |
| A throw is final | `Ledger.swift` | An answer is written down on the phone before its result shows, so closing the card and opening it again does not give another try. The last 200 throws are kept, on the phone only. |
| What a tap does | `Game.swift` | The states: opening, answering, reveal, leading, ready (in the text field), waiting, over, watching, stuck (Messages did not take the card: "Try again" sends the same throw), unreadable. No Messages types, so tests play it. |
| Group chats | `Game.open`, `Ledger.swift` | The first to answer takes the second seat, and their mark travels in the link. After that only the two phones with a seat can throw; anyone else sees "Two are playing" and can start their own. |
| Screens | `GameView.swift` | Laid out from the room given: the tray and the tall sheet. Every band of the cover is a key with a name for VoiceOver; motion stops with Reduce Motion. |
| The bubble | `Card` in `MessagesViewController.swift`, `CardArt` in `Art.swift` | Mid-game it is the RPS cover and says only "Throw back" or the round, never what was thrown. A finished game shows the last two hands and who won. One game is one bubble that moves on (`MSSession`); a rematch is a new one. |

- **Who can play.** Both players need the app. Without it a friend sees the picture and is offered the app, so this is of use only once the app is in the App Store.
- **Signing.** It needs no paid capability. A free team registers a second app id for it.
- **Tests** (`Messages/Tests`, scheme `AfterclassMessages`; the CI job `ios_build` builds the app and runs them in a simulator on every pull request): the rules and the link for hundreds of random games, damaged links, a whole game between two phones, and every screen and card on the smallest and largest phone against its kept picture (`Messages/Tests/Pictures`). CI then installs the app and checks that the phone lists the card for Messages. After a meant change of look, take the new pictures from the run's `messages-pictures` artifact.
- **Not checked by a test.** Sending between two real phones.
