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
| Passing | `Passing.swift` | Offers and looks for one Bluetooth service, in the background too, and keeps the codes it heard until the page sends them ([PASSING.md](PASSING.md)). Off until the page starts it, which is when iOS asks the player. It holds no session and asks for no location. Nothing starts it yet. |
| Telling the site | user agent | Every request carries `AfterclassApp/<version>`. Nothing trusts it for a decision; it only hides steps that make no sense in the app: `isNativeShell` in `apps/web/src/platform/app-install.ts` stops the "Add to Home Screen" step ([FRONTEND.md](FRONTEND.md) §9g). |

The app is portrait, iPhone only, dark, iOS 17 or later. The session is the site's cookie in the web view's store. The only thing the shell stores itself is passing's file of codes, deleted when passing is turned off.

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

The shell has no logic the server relies on. `Site.owns` and `Site.staysInApp` are the only rules; unit tests for them land with the first Xcode test target. Until then a change here is checked by running the app on a phone and saying so in the PR.
