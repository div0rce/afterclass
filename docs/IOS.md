# The iPhone app (`apps/ios`)

Afterclass on an iPhone is a native app moving to Swift one screen at a time. Its tab bar and the screens listed in §1a are Swift; every other screen is the site's own page inside it, so the app is whole at every step. Android and computers keep the site. The server still decides everything ([SECURITY.md](SECURITY.md) §15a). It is plain Swift with no packages, so it builds with Xcode alone.

## 1. What the shell does

| Thing | Where | Rule |
| --- | --- | --- |
| Which addresses are ours | `Site.swift` | The platform root and any host below it, over https. The root comes from `Config/App.xcconfig` (`AFTERCLASS_ROOT_HOST`), never from code. |
| Links that leave | `Site.move` | A top-level link to any other host opens in Safari. `mailto`, `tel` and `sms` open their apps. |
| Links that stay | `Site.move` | One rule decides for every page the top frame opens: ours stays, another site leaves. While a sign-in wall is showing, nothing it opens leaves the app, listed or not, so signing in always comes back to the app. |
| A private test site | `AFTERCLASS_GATE_HOSTS` | Hosts of a sign-in wall that may load inside the app. Empty in the checked-in settings and in a release. |
| No signal | `Lost` in `Shell.swift` | The mark, "No signal." and one key, "Again", which reloads where the player was. |
| Opening | `Mark` in `Shell.swift` | The night field and the mark until the first page has loaded. |
| First open | the site | The shell opens one address, the platform root tagged `utm_source=app&utm_medium=ios`. A visitor who asks for it gets first run's tour, then the way in ([FRONTEND.md](FRONTEND.md) §9b); a signed-in player gets the feed, and an account that quit setup halfway is brought back to the step it left. Nothing in the shell knows any of this. |
| Sign-in | the site | The player types the six-digit code from the sign-in mail on `/signin`, in the app ([AUTHENTICATION.md](AUTHENTICATION.md) §6). A sign-in asked from the app is mailed the code alone, with no link, so nothing in the mail leaves the app. A mail asked for in a browser still has a link, which opens Safari until the app has universal links (§3). On `/signin`, when a link is on the clipboard, an "Open copied link" key opens it in the app if it is ours; the clipboard is read only on that tap. |
| Saving a file | `Browser.swift` | A file one of our pages makes (an archive image) is saved to a temporary folder and handed to the iOS share sheet. A download from any other origin is refused. |
| Asking the phone | `Native.swift`, `apps/web/src/platform/native.ts` | The top page of one of our own hosts may post to the `afterclass` message handler and gets an answer back; any other frame or host is refused. Only what this table and §1a name. Outside the app every call in `native.ts` does nothing. |
| Printing | `Native.swift` | A web view has no print, so `window.print()` (the partners page, a desk drop sheet, the ambassador sheet) opens the iOS print sheet with the page as its print styles lay it out. |
| The whole screen | `Shell.swift`, `rooms.css` | Our pages run to the edges of the glass, and keep clear of the clock, the island and the tab bar themselves with `env(safe-area-inset-*)` (the shell adds `viewport-fit=cover`, so the insets are real). What scrolls under the clock fades into the page's own background color. A page that fills the screen calls `bleed(true)` (the room does): the tab bar and the fade step aside until it is left. A sign-in wall, which knows none of this, stays inside the safe area. |
| A tap you can feel | `Native.swift` | `feel('tap' \| 'thud' \| 'pick' \| 'win' \| 'warn' \| 'fail')`. Every press of a key gives one light tap (`Installed` in `app.tsx`), except on the feed while its Sound is off ([FEED.md](FEED.md) §7.10). |
| A daily reminder | `Native.swift` | The web view has no web push, so the ask on a finished daily game and a switch in Settings ("This phone") turn on **one local reminder**, held by iOS on this phone: "Today's is open.", due by the push's own rule (`push.sendAt`: the time they played, the next day, never 1 to 9 AM, on the phone's clock), and never before the next game opens. Each finished game replaces it; off clears it. iOS asks the player once, on that tap. The server never hears of it, and it says nothing that could be untrue when it arrives. Real push (the settled score) comes with APNs (§3). A tap on it opens `/daily`. |
| Camera | `Browser.swift` | Offered to our own pages only (scanning a drop code). iOS asks the player once. |
| Telling the site | user agent | Every request carries `AfterclassApp/<version>`. Nothing trusts it for a decision; it only hides steps that make no sense in the app: `isNativeShell` in `apps/web/src/platform/app-install.ts` stops the "Add to Home Screen" step ([FRONTEND.md](FRONTEND.md) §9g). |

The app is portrait, iPhone only, dark, iOS 17 or later. It stores nothing of its own beyond the one pending reminder iOS holds: the session is the site's cookie in the web view's store, and whether the reminder is on is a flag in the site's own storage on the phone (`app:remind`).

## 1a. Tabs and Swift screens

**The tab bar is iOS's own**: Feed, Arcade, Room (`MainTab.swift`), with the site's pixel icons and each room's color. Each tab keeps its own page, so it opens where it was left, and loads nothing until its first visit. A second tap goes back to the tab's front page. When a tab comes up again its page asks the server for what may have changed meanwhile (`afterclass:wake`, heard by `useApi`); the feed alone does not, so it stays on its card. The shell marks every page `data-shell="tabs"`, which puts the site's bar away but keeps its measure; the page says when no bar belongs (`useShellTabs`: first run, sign-in, the character maker, and anything open over the page).

**A link goes where it belongs** (`MainTab.move`, `Router.swift`): another tab's front page brings that tab forward, a path drawn in Swift opens in Swift, and anything else carries on in the page. That holds for a tap on a page, an address a page's script moves to, and a reminder.

**One session.** A Swift screen asks the same API with the web view's own cookies, read for each request and stored nowhere else (`API.swift`, `Jar.swift`), only over https and only from the platform root. A redirect is not followed. When the player changes, every other page starts over, the one under a Swift screen included (`Session.swift`, `Router.turnover`). A page looks again when the last Swift screen over it is put away.

**The way back.** A Swift screen already on the tab's trail is gone back to, never opened a second time, and a sign-in or setup page that has led somewhere is taken off the trail, so back never runs through it again (`Rules/Trail.swift`).

**Counted like the site.** Which Swift screen is in front, and for how long, goes to the same two counts the site's pages send ([ANALYTICS.md](ANALYTICS.md) §13.1, §13.9). `Shell.swift` watches it for every screen (`Views.swift`, `Rules/Showing.swift`), under the ids in `Rules/Surfaces.swift`, written from the site's list by `native-shell.test.ts`. A card that counts its own showing calls `Views.count`.

| Drawn in Swift | File |
| --- | --- |
| `/notifications` | `Inbox.swift` |
| `/shop` | `Shop.swift` |
| `/locker` | `Locker.swift` |
| `/you` | `You.swift`; its doors and the streak's fire are written from the site's (`Doors.swift`, `Fire.swift`), and what the streak card works out is `Streak.swift` |
| `/arcade` (a tab's front page) | `Arcade.swift` draws it, `ArcadeFloor.swift` asks the server, `ArcadeNote.swift` is what the character says, `SlotTicket.swift` the slot's line, `Lineup.swift` the words and sums (§1e) |
| `/feed` (a tab's front page) | `Feed.swift` is the reel, `FeedCards.swift` a card and what is played in it, `FeedScenes.swift` its scene, `FeedDesk.swift` asks the server and plays the sounds, `Reel.swift` the rules (§1f). A visitor and an account still in first run get the site's page |

Staff and shop-owner pages stay web pages.

To add a screen:

1. Its own file in `apps/ios/Afterclass/` with one view inside `Screen(title:reload:)`, or `Screen(reload:) { Marquee(room:) }` for a room with a color of its own. It gives the night, the heading, the way back at the bottom left and the pull to reload. The folder is synchronized, so the project file does not change.
2. Read with `API.shared.get`, change with `API.shared.send`. Decode only the fields it draws. Words that depend on what happened come from the server (`inboxLine` in `@quad/core` is the pattern), so the two apps never disagree.
3. Colors, type and icons from `Look.swift` and `Art.swift`; keys, prices, notices and strips of choices from `Kit.swift`; a player's face or anything worn from `Face.swift` and `Item.swift` (`Avatar(card:)`, `ItemView(art:)`). `Art.swift` is written from `pixels.tsx`, `rooms.ts`, `wardrobe.tsx` and `social.tsx`: after changing one, `npx vitest run src/platform/native-shell.test.ts -u` in `apps/web`.
4. Every state: on the way, empty, refused, signed out.
5. Its path in `Drawn.paths` and one case in `Screens`, both in `Screens.swift`, and a row above. Open other pages with `router.open("/path")`, never by address.

**A tab's front page in Swift** is a view in `Fronts` and a rule in `Front.face`, both in `Screens.swift`: `.swift` when it shows, `.web` while the site's page should (the feed for a visitor or an account still in first run), `.wait` until the session is read. A page not drawn in Swift yet opens over whatever Swift is up, with the way back to it. `router.open` also takes a whole address on one of our hosts, for a game. The front goes back to its top when `router.tops[tab]` changes and asks the server again when `router.wakes[tab]` does. It stands `BarEnd()` (`Bar.swift`) at its top right: tickets, the streak's fire, the bell and the player's face, or the way in for a visitor, in the order of the site's top bar.

## 1b. A player's character

The app draws characters itself, so a list of faces needs no pictures from the server. The art, the colors and the order of the picks are `Character.json`; how the parts go together is `Figure.swift`, a port of `packages/core/src/character/draw.ts`. The two are held together by about a thousand finished pictures: `native-character.test.ts` writes `Character.json` and `apps/ios/Checks/characters.json` from the site's own code, and the checks (§4) draw each person in Swift and compare every cell. After changing a character's art, `npx vitest run src/platform/native-character.test.ts -u` in `apps/web`; after changing how it is put together, `Figure.swift` too. A look newer than the installed app is drawn as a starting character.

## 1c. The site's drawings

The arcade's covers and stages, the Daily band and every scene of the feed are drawn once, in `apps/web/src/platform` (`covers.tsx`, `feed-art.tsx`, `shop-art.tsx`, `daily-art.tsx`). The app draws the same shapes from `Drawings.json`, which `native-drawings.test.tsx` writes from the site's own markup: every transform, inherited color and shape is worked out down to lines and curves (`drawing.ts`). After changing one, run `npx vitest run src/platform/native-drawings.test.tsx -u` in `apps/web`; a stale file fails `pnpm check`. A new scene is one line in that test's `SOURCES`.

- **On screen**: `Drawing("cover.quad", playing: true)`. A cover's or a stage's move plays once when `playing` turns on and goes back when it turns off; a scene's own moves go on while `live` holds. Each drawing knows how it sits in a frame of another shape. `Drawing.color` and `Drawing.ink` are a cover's own colors. Nothing moves with Reduce Motion, and nothing is painted per frame unless a line is drawing itself.
- **What a card fills in** (`Fill`): the room's color, words by name, players by their place on the card, the lit cells of a canvas, stamps.
- **Lettering on covers** is kept as outlines in `letters.json` (`scripts/ios/letters.py`), since two of its three faces are not in the app and some words are stretched.
- **Moves** are listed in `drawing.ts` as `feed.css` and `platform.css` have them; the test reads both sheets and fails when they part.
- **Held together at both ends**: the test compares every drawing with the site's own picture of it, and the app's check in CI paints all of them with `Sketch.swift` and compares a 12 by 12 grid of colors.

## 1d. Quad's living mural

The board on the arcade's stage paints itself on the phone, as it does on the site: a port of `campus-art.ts` (`MuralArt.swift`) and `campus-territories.ts` (`Mural.swift`), shown by `MuralStage`. Painted from the same lots, the two give the same board, so `native-mural.test.ts` writes the site's boards to `apps/ios/Checks/mural.json` and the checks (§4) paint each one in Swift, up to a minute of raids in, and compare every pixel. After changing the mural, bring both Swift files in line and run `npx vitest run src/platform/native-mural.test.ts -u` in `apps/web`. It paints only while it is on screen, and a player who asked for less motion gets one finished board.

## 1e. The arcade

One answer, `GET /api/v1/arcade`, says what stands on the arcade, in what order and in which words ([API.md](API.md)). The site's `/arcade` is drawn from the same function (`arcade()` in `@quad/config/lineup`), so the two never show different games.

- **The stage** runs from the top of the glass, behind the clock and the island, down to a panel in the game's own color. Quad's is its living mural (§1d) and the panel's red paints itself up into it; another game stands its drawn scene (§1c), whole, on the panel; a game with neither stands its cover. Pulled down it grows and the page asks the server again; scrolled up it hangs back. Night lies over the clock in steps, so the time reads over any art.
- **What the character says** (`POST /api/v1/next`) is said by the player's own character. With Quad on the stage they stand on the panel's edge, over the board, and the whole of them is the key. On any other stage, and for an offer, they have a band under the panel. Places that were painted over are a key each. A sponsor's line is never put in their mouth: it keeps its labeled ticket.
- **The slot's line** (`POST /api/v1/slots/game`) is asked once each time the page comes up, since the one request is the one view counted ([SPONSORS.md](SPONSORS.md)). A sponsor's key goes through our counter and opens in Safari.
- **Turns.** A phone has no pointer, so the covers on screen take turns to move, one at a time. Quad's mural moves by itself and takes none. Nothing moves with Reduce Motion.
- **Time** runs on the server's clock. The page asks again when a game opens or today's Daily closes, and the live line is asked for twice a minute.
- **Held to the site**: `native-arcade.test.ts` writes the live line in four time zones, the notes, the countdowns, the turns, the Daily's key, the slot's label and the campus standing from the site's own code to `apps/ios/Checks/arcade.json`, and the checks (§4) work each one out in Swift. After changing one, bring `Lineup.swift` in line and run `npx vitest run src/platform/native-arcade.test.ts -u` in `apps/web`. The same test fails when a fixed line on the page is worded differently in the two.

## 1f. The feed

The server sends each card finished ([FEED.md](FEED.md) §12): its words, the drawing in its scene and what is filled into it, who is named and what the key opens. The app has no case for a kind of card, so a new kind needs nothing here unless something new is played in it.

- **The reel** is one card to a screen, and every swipe stops on the next. The catch-up comes first, then the mix, then the day's end. `Reel` holds the order, when more is asked for, and the match that waits behind an unplayed one. `Dwell` measures how long a card was looked at, and only while the feed is in front with nothing over it.
- **Played in the card**: a quick match, "Call it", an upvote on what the campus said, and playable moments ([MOMENTS.md](MOMENTS.md)). A moment played in its own game is taken first and opens that game only once the server has stored the try. What a played card says is the server's (`told`).
- **After it**: the run, the sounds and the reel moving on by itself follow [FEED.md](FEED.md) §7.10 to §7.13, the calm reel for a reader under 18 included. The sounds are made from the site's notes, play beside the reader's own music and stay quiet with the phone's silent switch. With Reduce Motion or VoiceOver the reel never moves by itself.
- **A sponsored card** keeps its dashed frame, its sticker and its line. Its key goes through our counter and opens in Safari.
- **The poster word** is League Gothic (`Fonts/LeagueGothic-Latin.ttf`), the site's own, cut to the letters a card can show.
- **Held to the site**: `native-reel.test.tsx` renders every kind of card on the site and compares its words, key, tag and players with what the app is sent, then writes those cards with the site's sounds, marks and times to `apps/ios/Checks/reel.json`. The checks (§4) read them with the app's own code. After changing a card, the run or a sound, bring `Reel.swift` in line and run `npx vitest run src/platform/native-reel.test.tsx -u` in `apps/web`. The same test fails when a fixed line is worded differently in the two.
- **Photographed**: the picture run (§4) also takes every kind of card, played and not, from that same file.

## 2. Building it

1. Copy `apps/ios/Config/Local.example.xcconfig` to `Local.xcconfig` (ignored by git) and set `DEVELOPMENT_TEAM`. A free personal team also needs its own `AFTERCLASS_BUNDLE_ID`.
2. Open `apps/ios/Afterclass.xcodeproj`, pick the phone, Run. Or from a shell:
   `xcodebuild -project apps/ios/Afterclass.xcodeproj -scheme Afterclass -destination 'generic/platform=iOS' -allowProvisioningUpdates build`
3. A build signed by a free personal team stops opening after 7 days and has no push; rebuild to renew.

## 3. Before the App Store

Not built yet. Each line is a rule Apple reviews against (App Review Guidelines, read 2026-12-24).

| Rule | What it asks | State |
| --- | --- | --- |
| 4.2 | More than a repackaged website | The tab bar and the first screens are Swift (§1a); the app prints, gives haptics and holds a local daily reminder (§1). Still to come: push through APNs and tag reading |
| 5.1.1(v) | Delete the account inside the app | Done on the site, so in the app too: Settings, Delete account ([PRIVACY.md](PRIVACY.md) §6) |
| 1.2 | Report content, block a player, filter, a contact address | Reports and blocks exist; walk every place a name or a room shows |
| 2.1 | A working sign-in for the reviewer | Sign-in needs a campus address; a review account is needed |
| 3.1.1 | Digital goods bought in the app use in-app purchase | Afterclass+ and tickets are Stripe; see [PAYMENTS.md](PAYMENTS.md) before any buy key shows in the app |
| Universal links | Mail links open the app | Needs a paid team and `/.well-known/apple-app-site-association` |
| Push | Apple Push Notification service | Needs a paid team, a key, and an APNs channel in [NOTIFICATIONS.md](NOTIFICATIONS.md) §11 |

## 4. Tests

The app has no logic the server relies on. Where a tap goes and which cookie a request carries are plain rules in `Site.swift`, `MainTab.swift` and `Jar.swift`; a character's picture comes from `Figure.swift` alone (§1b), the streak card's sums from `Streak.swift` and `Fire.swift`, the site's drawings from `Sketch.swift` (§1c), the mural from `MuralArt.swift` and `Mural.swift` (§1d), the arcade's words from `Lineup.swift` (§1e) and the reel's order, run and sounds from `Reel.swift` (§1f). They live in `apps/ios/Afterclass/Rules/`, which holds only files that need no screen (Foundation, and Core Graphics to draw with), and are run by `apps/ios/Checks` in the CI job that also compiles the app. A new rules file goes in that folder; its checks go in a file of their own there as a function, with one line in `main.swift`:

`swiftc apps/ios/Afterclass/Rules/*.swift apps/ios/Checks/*.swift -o /tmp/shell-checks && /tmp/shell-checks`

**Pictures of the app itself**: `bash scripts/ios/pictures.sh <folder>` on a Mac runs the real site and API with the look check's made-up players, starts the app in the simulator as one of them and photographs the three tabs and every path in `Drawn.paths`. A file is named `swift-…` or `web-…` for what draws the screen. The CI job "iPhone app pictures" does it on every pull request that touches `apps/ios` and keeps them as `ios-pictures`; it fails when the app does not start or falls over. A debug build takes the player and the screen on its launch line (`Rehearsal.swift`); a release has none of it.

The page side of the bridge is covered by `apps/web/src/platform/native.test.ts`, and `native-shell.test.ts` holds the two sides together. `native-you.test.ts` does it for You: it writes the doors, the fire and a list of streaks with the site's own answers (`apps/ios/Checks/streak.json`), and the checks work each one out in Swift and compare; after changing any of them, `npx vitest run src/platform/native-you.test.ts -u` in `apps/web`. What only a phone can show (haptics, the print sheet, the strips, signing in) is checked by running the app on one and saying so in the PR.
