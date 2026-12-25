# The iPhone app (`apps/ios`)

Afterclass on an iPhone is the site inside a small native shell. The server still decides everything ([SECURITY.md](SECURITY.md) §15a); the shell draws the page, keeps the session, and does what a page cannot. It is plain Swift with no packages, so it builds with Xcode alone.

## 1. What the shell does

| Thing | Where | Rule |
| --- | --- | --- |
| Which addresses are ours | `Site.swift` | The platform root and any host below it, over https. The root comes from `Config/App.xcconfig` (`AFTERCLASS_ROOT_HOST`), never from code. |
| Links that leave | `Browser.swift` | A top-level link to any other host opens in Safari. `mailto`, `tel` and `sms` open their apps. |
| Links that stay | `Site.move` | One rule decides for every page the top frame opens: ours stays, another site leaves. While a sign-in wall is showing, nothing it opens leaves the app, listed or not, so signing in always comes back to the app. |
| A private test site | `AFTERCLASS_GATE_HOSTS` | Hosts of a sign-in wall that may load inside the app. Empty in the checked-in settings and in a release. |
| Its key | `Wall.swift`, `AFTERCLASS_GATE_ID`, `AFTERCLASS_GATE_SECRET` | With a Cloudflare Access service token the app opens the wall itself, so nobody testing sees it: one request per host of ours, no redirect followed, and the pass it answers with goes into the web view's cookies. Renewed when the app comes back after an hour. A refused key shows the wall, in the app. The two values live only in the ignored `Local.xcconfig` and in builds made from it; a build with them must never be handed out or uploaded. Cloudflare's strict service token setting has to be off, since with it on no pass is given. |
| No signal | `Lost` in `Shell.swift` | The mark, "No signal." and one key, "Again", which reloads where the player was. |
| Opening | `Mark` in `Shell.swift` | The night field and the mark until the first page has loaded. |
| First open | the site | The shell opens one address, the platform root tagged `utm_source=app&utm_medium=ios`. A visitor who asks for it gets first run's tour, then the way in ([FRONTEND.md](FRONTEND.md) §9b); a signed-in player gets the feed, and an account that quit setup halfway is brought back to the step it left. Nothing in the shell knows any of this. |
| Sign-in | the site | The player types the six-digit code from the sign-in mail on `/signin`, in the app ([AUTHENTICATION.md](AUTHENTICATION.md) §6). A sign-in asked from the app is mailed the code alone, with no link, so nothing in the mail leaves the app. A mail asked for in a browser still has a link, which opens Safari until the app has universal links (§3). On `/signin`, when a link is on the clipboard, an "Open copied link" key opens it in the app if it is ours; the clipboard is read only on that tap. |
| Saving a file | `Browser.swift` | A file one of our pages makes (an archive image) is saved to a temporary folder and handed to the iOS share sheet. A download from any other origin is refused. |
| Asking the phone | `Native.swift`, `apps/web/src/platform/native.ts` | The top page of one of our own hosts may post to the `afterclass` message handler and gets an answer back; any other frame or host is refused. Three things only, below. Outside the app every call in `native.ts` does nothing. |
| Printing | `Native.swift` | A web view has no print, so `window.print()` (the partners page, a desk drop sheet, the ambassador sheet) opens the iOS print sheet with the page as its print styles lay it out. |
| The whole screen | `Shell.swift`, `Native.swift` | A page is drawn inside the safe area, and the strips beside the island and the home bar take the page's own background color, so they never differ from it. A page that fills the screen and pads itself with `env(safe-area-inset-*)` calls `bleed(true)` (the room does) and is drawn edge to edge, under the island and the home bar; it gives the screen back when it is left. The shell adds `viewport-fit=cover` to the page's viewport so those insets are real; inside the safe area they read zero. |
| A tap you can feel | `Native.swift` | `feel('tap' \| 'thud' \| 'pick' \| 'win' \| 'warn' \| 'fail')`. Every press of a key gives one light tap (`Installed` in `app.tsx`). |
| A daily reminder | `Native.swift` | The web view has no web push, so the ask on a finished daily game and a switch in Settings ("This phone") turn on **one local reminder**, held by iOS on this phone: "Today's is open.", due by the push's own rule (`push.sendAt`: the time they played, the next day, never 1 to 9 AM, on the phone's clock). Each finished game replaces it; off clears it. iOS asks the player once, on that tap. The server never hears of it, and it says nothing that could be untrue when it arrives. Real push (the settled score) comes with APNs (§3). A tap on it opens `/daily`. |
| Camera | `Browser.swift` | Offered to our own pages only (scanning a drop code). iOS asks the player once. |
| Telling the site | user agent | Every request carries `AfterclassApp/<version>`. Nothing trusts it for a decision; it only hides steps that make no sense in the app: `isNativeShell` in `apps/web/src/platform/app-install.ts` stops the "Add to Home Screen" step ([FRONTEND.md](FRONTEND.md) §9g). |

The app is portrait, iPhone only, dark, iOS 17 or later. It stores nothing of its own beyond the one pending reminder iOS holds: the session is the site's cookie in the web view's store, and whether the reminder is on is a flag in the site's own storage on the phone (`app:remind`).

## 2. Building it

1. Copy `apps/ios/Config/Local.example.xcconfig` to `Local.xcconfig` (ignored by git) and set `DEVELOPMENT_TEAM`. A free personal team also needs its own `AFTERCLASS_BUNDLE_ID`.
2. Open `apps/ios/Afterclass.xcodeproj`, pick the phone, Run. Or from a shell:
   `xcodebuild -project apps/ios/Afterclass.xcodeproj -scheme Afterclass -destination 'generic/platform=iOS' -allowProvisioningUpdates build`
3. A build signed by a free personal team stops opening after 7 days and has no push; rebuild to renew.

## 3. Before the App Store

Not built yet. Each line is a rule Apple reviews against (App Review Guidelines, read 2026-12-24).

| Rule | What it asks | State |
| --- | --- | --- |
| 4.2 | More than a repackaged website | The shell prints, gives haptics and holds a local daily reminder (§1). Still to come: push through APNs and tag reading |
| 5.1.1(v) | Delete the account inside the app | Done on the site, so in the app too: Settings, Delete account ([PRIVACY.md](PRIVACY.md) §6) |
| 1.2 | Report content, block a player, filter, a contact address | Reports and blocks exist; walk every place a name or a room shows |
| 2.1 | A working sign-in for the reviewer | Sign-in needs a campus address; a review account is needed |
| 3.1.1 | Digital goods bought in the app use in-app purchase | Afterclass+ and tickets are Stripe; see [PAYMENTS.md](PAYMENTS.md) before any buy key shows in the app |
| Universal links | Mail links open the app | Needs a paid team and `/.well-known/apple-app-site-association` |
| Push | Apple Push Notification service | Needs a paid team, a key, and an APNs channel in [NOTIFICATIONS.md](NOTIFICATIONS.md) §11 |

## 4. Tests

The shell has no logic the server relies on. Where a tap may go, who is shown the wall's key and what counts as a pass are plain rules in `Site.swift`, run by `apps/ios/Checks/main.swift` in the CI job that also compiles the app:

`swiftc apps/ios/Afterclass/Site.swift apps/ios/Checks/main.swift -o /tmp/shell-checks && /tmp/shell-checks`

The page side of the bridge is covered by `apps/web/src/platform/native.test.ts`, and `native-shell.test.ts` holds the two sides together. What only a phone can show (haptics, the print sheet, the strips, signing in) is checked by running the app on one and saying so in the PR.
