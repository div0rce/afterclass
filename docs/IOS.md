# The iPhone app (`apps/ios`)

Afterclass on an iPhone is a native app moving to Swift one screen at a time. First run, its tab bar and the screens listed in §1a are Swift; every other screen is the site's own page inside it, so the app is whole at every step. Android and computers keep the site. The server still decides everything ([SECURITY.md](SECURITY.md) §15a). It is plain Swift with no packages, so it builds with Xcode alone.

## 1. What the shell does

| Thing | Where | Rule |
| --- | --- | --- |
| Which addresses are ours | `Site.swift` | The platform root and any host below it, over https. The root comes from `Config/App.xcconfig` (`AFTERCLASS_ROOT_HOST`), never from code. |
| Links that leave | `Site.move` | A top-level link to any other host opens in Safari. `mailto`, `tel` and `sms` open their apps. |
| Links that stay | `Site.move` | One rule decides for every page the top frame opens: ours stays, another site leaves. While a sign-in wall is showing, nothing it opens leaves the app, listed or not, so signing in always comes back to the app. |
| A private test site | `AFTERCLASS_GATE_HOSTS` | Hosts of a sign-in wall that may load inside the app. Empty in the checked-in settings and in a release. |
| No signal | `Lost` in `Shell.swift` | The mark, "No signal." and one key, "Again", which reloads where the player was. |
| Opening | `Mark` in `Shell.swift` | iOS's own launch screen shows the same mark in the same place (`LaunchMark`, a drawing of it), so the glass is not bare while a slow phone is still starting the app. The night field and the mark until the app knows what to open on (§1l). A player who has been through first run on this phone does not wait for that: the tabs are up at once, and the mark stays, in one place, only until the feed is on the glass. When the server cannot be asked who they are (no signal, or a wall in front of the site), the site's page comes up and says so. |
| First open | `Start.swift` | First run in Swift, which signs them in on the way (§1l). An account that quit halfway is brought back to the step it left. The visit is counted under `utm_source=app&utm_medium=ios`, so an account made here is known to come from the app. |
| Sign-in | `Start.swift` | A step of first run (§1l): the player types the six-digit code from the sign-in mail, or taps it over the keyboard, where iOS offers it ([AUTHENTICATION.md](AUTHENTICATION.md) §6). A sign-in asked from the app is mailed the code alone, with no link, so nothing in the mail leaves the app. A mail asked for in a browser still has a link, which opens Safari until the app has universal links (§3). |
| Saving a file | `Browser.swift` | A file one of our pages makes (an archive image) is saved to a temporary folder and handed to the iOS share sheet. A download from any other origin is refused. |
| Asking the phone | `Native.swift`, `apps/web/src/platform/native.ts` | The top page of one of our own hosts may post to the `afterclass` message handler and gets an answer back; any other frame or host is refused. Only what this table and §1a name. Outside the app every call in `native.ts` does nothing. |
| Printing | `Native.swift` | A web view has no print, so `window.print()` (the partners page, a desk drop sheet, the ambassador sheet) opens the iOS print sheet with the page as its print styles lay it out. |
| The whole screen | `Shell.swift`, `rooms.css` | Our pages run to the edges of the glass, and keep clear of the clock, the island and the tab bar themselves with `env(safe-area-inset-*)` (the shell adds `viewport-fit=cover`, so the insets are real). What scrolls under the clock fades into the page's own background color. A page that fills the screen calls `bleed(true)` (first run, the room, the character maker and Quad's board do): the tab bar and the fade step aside until it is left. A sign-in wall, which knows none of this, stays inside the safe area. |
| A tap you can feel | `Native.swift` | `feel('tap' \| 'thud' \| 'pick' \| 'win' \| 'warn' \| 'fail')`. Every press of a key gives one light tap (`Installed` in `app.tsx`), except on the feed while its Sound is off ([FEED.md](FEED.md) §7.10). On Quad's board a pixel is a thud as it hits. |
| A daily reminder | `Native.swift` | The web view has no web push, so the ask on a finished daily game and a switch in Settings ("This phone") turn on **one local reminder**, held by iOS on this phone: "Today's is open.", due by the push's own rule (`push.sendAt`: the time they played, the next day, never 1 to 9 AM, on the phone's clock), and never before the next game opens. Each finished game replaces it; off clears it. iOS asks the player once, on that tap. The server never hears of it, and it says nothing that could be untrue when it arrives. Real push (the settled score) comes with APNs (§3). A tap on it opens `/daily`. |
| Buzzes through a night | `Buzz.swift`, `Rules/Buzzes.swift` | A game that is played with phones in pockets hands the phone every moment of its night at once (`holdBuzzes`), and iOS holds one local notification for each, 60 at most. New ones replace the old, none clears them. All say the same few words, and a tap opens the room. iOS asks for permission on the player's own tap ([SNITCH.md](SNITCH.md) §4). |
| Camera | `Browser.swift` | Offered to our own pages only: scanning a drop code, the photo a character can start from, which never leaves the page ([CHARACTER.md](CHARACTER.md) §4a), and a photo of a household chore, which only the household can open ([HOUSEHOLD.md](HOUSEHOLD.md) §4). The maker in Swift opens iOS's own camera for that photo (§1c). iOS asks the player once, with the words in `Info.plist`. |
| Passing | `Passing.swift`, `PassingLine.swift` | Offers and looks for one Bluetooth service, in the background too, keeps the codes it heard and sends them to the server while the app is open ([PASSING.md](PASSING.md) §9). Off until the player turns it on, which is when iOS asks about Bluetooth. It asks for no location. |
| Telling the site | user agent | Every request carries `AfterclassApp/<version>`. Nothing trusts it for a decision; it only hides steps that make no sense in the app: `isNativeShell` in `apps/web/src/platform/app-install.ts` stops the "Add to Home Screen" step ([FRONTEND.md](FRONTEND.md) §9g). |

The app is portrait, iPhone only, dark, iOS 17 or later. The session is the site's cookie in the web view's store. What the app keeps itself is the one pending reminder iOS holds, whether it is on and when it is due (a flag of the app's own, `Native.wanted`), where a player is in first run and that somebody has finished it here (§1l), how much of the glass its keyboard took (§1l), which games have introduced themselves here (§1m), a character that is not saved yet (§1c), and, while passing is on, its file of codes (deleted when it is turned off) or a note that a "turn off" has still to reach the server. The site's pages keep a copy of the reminder's flag (`app:remind`) and take the app's over each time they show the switch (`syncRemind`), so Settings and the daily game never disagree. `PrivacyInfo.xcprivacy` tells Apple about that flag.

## 1a. Tabs and Swift screens

**The tab bar is iOS's own**: Feed, Arcade, Room (`MainTab.swift`), with the site's pixel icons and each room's color. Each tab keeps its own page, so it opens where it was left, and loads nothing until its first visit. A second tap goes back to the tab's front page. When a tab comes up again its page asks the server for what may have changed meanwhile (`afterclass:wake`, heard by `useApi`); the feed alone does not, so it stays on its card. The shell marks every page `data-shell="tabs"`, which puts the site's bar away but keeps its measure; the page says when no bar belongs (`useShellTabs`: first run, sign-in, the character maker, and anything open over the page).

**A link goes where it belongs** (`MainTab.move`, `Router.swift`): another tab's front page brings that tab forward, a path drawn in Swift opens in Swift, and anything else carries on in the page. That holds for a tap on a page, an address a page's script moves to, and a reminder.

**One session.** A Swift screen asks the same API with the web view's own cookies, stored nowhere else (`API.swift`, `Jar.swift`), only over https and only from the platform root, or for a board from the game's own host (§1e). A redirect is not followed. When the player changes, every other page starts over, the one under a Swift screen included (`Session.swift`, `Router.turnover`). A page looks again when the last Swift screen over it is put away.

**No request waits on WebKit.** WebKit keeps those cookies in a process of its own, which may answer late or never, so the app keeps them in memory while it runs (`Rules/Keeper.swift`; `WebCookies.swift` is the store it reads) and nothing else asks for them.

- **Who waits, and how long.** Only the first request after the app starts, and one made right after a page changed a cookie: ten seconds at most, then it is refused like one without a connection. Every other request goes out at once and has the store read again behind it.
- **An old session never wins.** What the server sends (signed in, signed out, account deleted) is known before the answer it came with is handed on, and no older reading of the store undoes it. From the moment the store says that a cookie changed, the old ones are not sent.
- **The pages follow.** The same cookies go on into the web view, and a page that is about to load waits until they are there.

**The way back.** A Swift screen already on the tab's trail is gone back to, never opened a second time, and a sign-in or setup page that has led somewhere is taken off the trail, so back never runs through it again (`Rules/Trail.swift`). While signing in or first run is up, the page's own back key is the only one: the app's key and its edge swipes stand aside (`Page.passes`), and backing out leads to the Swift screen it was opened from: the first screen of signing in asks the app with `{ do: 'back' }`, which answers `true` when it went back and `false` when there is no such screen under it, and the site's front door does the same.

**The keyboard.** The web view makes room for it and SwiftUI does not, so a page is moved once and reads what is left from `visualViewport`. A swipe down puts it away on any page.

**Counted like the site.** Which Swift screen is in front, and for how long, goes to the same two counts the site's pages send ([ANALYTICS.md](ANALYTICS.md) §13.1, §13.9). `Shell.swift` watches it for every screen (`Views.swift`, `Rules/Showing.swift`), under the ids in `Rules/Surfaces.swift`, written from the site's list by `native-shell.test.ts`. A card that counts its own showing calls `Views.count`.

| Drawn in Swift | File |
| --- | --- |
| `/notifications` | `Inbox.swift` |
| `/shop` | `Shop.swift`, and the tray a thing comes up on in `ShopTray.swift`; what stands on which shelf is `Rules/Store.swift`, the steps of buying `Rules/Till.swift`, and the aisles (`Rules/Aisles.swift`) are written from the site's. "Try it in your room" opens `/room?try=<item>`. The page's streak how-to (the "?" on the freeze) is not in the app yet |
| `/locker` | `Locker.swift` |
| `/room` (the tab's front), `/room/<name>` | `RoomScreen.swift` (§1g) |
| `/daily` | `Daily.swift`, the crowd in `DailyArt.swift`, and what the phone works out for itself in `Rules/DailyRules.swift`. While a prompt is up it is the whole screen, with no tab bar and no back key. A visitor gets the way in; a guest game stays on the site. The first time, it opens on its three cards (`DailyIntro.swift`, §1m). If sending an answer fails and the same prompt comes back, the player keeps the answer and the original deadline. The clock sends once at zero. After that the player can press "Again" to retry. |
| `/friends` | `Friends.swift`; a player on a row, the keys of a friendship and the word on what happened are in `People.swift` |
| `/scores` | `Scores.swift`; `board`, `scope` and `period` in the address pick the view, as on the site |
| `/achievements`, `/invite` | `Achievements.swift`, `Invite.swift`, both on `ForPlayer.swift`: one answer from the server to a signed-in player, with the way in, the wait and the refusal done once. A screen that only reads starts from it |
| `/u/<name>` | `Profile.swift`, with the report sheet. A page with a name at the end of its address goes in `Drawn.named` instead of `Drawn.paths` |
| `/guilds`, `/guilds/<name>` | `Crews.swift`, with the sheet a crew is started and changed in, and `CrewPage.swift`. The emblem parts are `Rules/CrewLooks.swift`, written from core; the rules and the log's words are `Rules/CrewRules.swift` |
| `/settings` | `Settings.swift`, with its phone part in `Texts.swift`. The words agreed to before a text are `Rules/TextWords.swift`, written from core |
| `/you` | `You.swift`; its doors and the streak's fire are written from the site's (`Doors.swift`, `Fire.swift`), and what the streak card works out is `Streak.swift`. A shop's deal ([SPONSORS.md](SPONSORS.md) §9.1) is `Deals.swift`, its words and waits `Deal.swift`, and the shop itself `ShopFront.swift` from `ShopScene.json` |
| `/character` | `Maker.swift`, `Selfie.swift` for the photo; their rules in `Rules/MakerRules.swift`, `Rules/SelfieRead.swift` and `Rules/PhotoPixels.swift` (§1c) |
| `/canvas` on a game's host | `QuadScreen.swift` (§1e) |
| `/arcade` (a tab's front page) | `Arcade.swift` draws it, `ArcadeFloor.swift` asks the server, `ArcadeNote.swift` is what the character says, `SlotTicket.swift` the slot's line (`SlotLine.swift`), `Lineup.swift` the words and sums (§1j) |
| `/feed` (a tab's front page) | `Feed.swift` is the reel, `FeedCards.swift` a card and what is played in it, `FeedScenes.swift` its scene, `FeedDesk.swift` asks the server and plays the sounds, `Reel.swift` the rules (§1k). A visitor and an account still in first run get the site's page |
| `/passing` | `PassingRoom.swift`; the hallway's art is `Corridor.swift`, written from the site's |

Staff and shop-owner pages stay web pages.

To add a screen:

1. Its own file in `apps/ios/Afterclass/` with one view inside `Screen(title:reload:)`, or `Screen(reload:) { Marquee(room:) }` for a room with a color of its own. It gives the night, the heading, the way back at the bottom left and the pull to reload. A wide button that can come to rest at the foot of the screen takes `.besideBack()`, so the back key never covers it (`Rules/Lane.swift`). The folder is synchronized, so the project file does not change.
2. Read with `API.shared.get`, change with `API.shared.send`. Decode only the fields it draws. Words that depend on what happened come from the server (`inboxLine` in `@quad/core` is the pattern), so the two apps never disagree.
3. Colors, type and icons from `Look.swift` and `Art.swift`; keys, prices, notices and strips of choices from `Kit.swift`; a player's face or anything worn from `Face.swift` and `Item.swift` (`Avatar(card:)`, `ItemView(art:)`). `Art.swift` is written from `pixels.tsx`, `rooms.ts`, `wardrobe.tsx` and `social.tsx`: after changing one, `npx vitest run src/platform/native-shell.test.ts -u` in `apps/web`.
4. Every state: on the way, empty, refused, signed out.
5. Its path in `Drawn.paths` and one case in `Screens`, both in `Screens.swift`, and a row above. Open other pages with `router.open("/path")`, never by address.

**A tab's front page in Swift** is a view in `Fronts` and a rule in `Front.face`, both in `Screens.swift`: `.swift` when it shows, `.web` while the site's page should (the feed, while a wall stands in front of the site), `.wait` until the session is read. A page not drawn in Swift yet opens over whatever Swift is up, with the way back to it. `router.open` also takes a whole address on one of our hosts, for a game. The front goes back to its top when `router.tops[tab]` changes and asks the server again when `router.wakes[tab]` does. It says `router.arrived(tab)` when it has something to show (§1d). A screen that fills the glass is named in `MainTab.whole`: the tab bar steps aside for it, so it carries its own way out (`router.before` is the tab the player came from). It stands `BarEnd()` (`Bar.swift`) at its top right: tickets, the streak's fire, the bell and the player's face, or the way in for a visitor, in the order of the site's top bar.

## 1b. A player's character

The app draws characters itself, so a list of faces needs no pictures from the server. The art, the colors and the order of the picks are `Character.json`; how the parts go together is `Figure.swift`, a port of `packages/core/src/character/draw.ts`. The two are held together by about a thousand finished pictures: `native-character.test.ts` writes `Character.json` and `apps/ios/Checks/characters.json` from the site's own code, and the checks (§4) draw each person in Swift and compare every cell. After changing a character's art, `npx vitest run src/platform/native-character.test.ts -u` in `apps/web`; after changing how it is put together, `Figure.swift` too. A look newer than the installed app is drawn as a starting character.

## 1c. The character maker

`/character` is the maker of [CHARACTER.md](CHARACTER.md) §4 in Swift: the same seven groups, parts, options, names, colors, keys and steps. What it offers is `Maker.json`; what depends on the person (what headwear covers, which color a part comes in, a shuffle, Undo) is `MakerRules.swift`, a port of `maker-rules.ts`. `SelfieRead.swift` is the photo reader and the oval (§4a there), a port of `selfie-read.ts` and `selfie-fit.ts`; `PhotoPixels.swift` hands it the part of the photo in the oval, and `PhotoChecks.swift` reads a four-colored picture to see that it is the right part, the right way up. `native-maker.test.ts` writes `Maker.json` and the site's answers (`apps/ios/Checks/maker.json`), and the checks (§4) work each one out in Swift and compare: what is offered to a couple of hundred people, every row of colors, 200 shuffles on the same dice, the people offered for some sixty painted photos, and fingers on a photo. After changing what the maker offers or how a photo is read, `npx vitest run src/platform/native-maker.test.ts -u` in `apps/web`; after changing a rule, the Swift too.

- **What is not saved stays on this phone**, as it stays in the browser on the site: one look in the app's own settings, gone when it is saved or taken back.
- **The photo.** The camera is iOS's own; "Choose one" is the system's picker, which hands over the one photo and asks for no access to the library. The photo is held in memory while it is fitted, never written or sent, dropped once it is read, and covered while the app is put away, so it is not in the picture iOS keeps of the screen. `Selfie.swift` and `SelfieRead.swift` may not name anything that sends, saves or finds faces, and `native-maker.test.ts` fails if they do.
- **The clock and the tab bar step aside**: the backdrop is any of the player's colors, and white numbers cannot be read on most of them. A Swift screen that fills the glass is named in `MainTab.whole`, because iOS leaves the bar standing when the screen itself asks for it to go.
- **A look made with something newer** than the installed app says so instead of opening, so an old app never saves over it.

## 1d. Moving between tabs

`Motion.swift` moves the app the way the site moves ([FRONTEND.md](FRONTEND.md) §9c-2). A tab comes in a few points from the side it sits on. The way to a player's room and back is the red campus bus: it pulls up over the whole screen, the tab bar too, while the room loads underneath, and drives off past the player when the room has something to show. `Router.show` starts both, and `Router.before` is the tab the player came from. With Reduce Motion on, for a visitor, or on a campus with no buses listed, there is no ride.

- **The screen before stays until the next one has drawn.** A page of the site paints nothing for its first few frames, so a picture of the tab just left, without the see-through bar, stands over it for 0.3 seconds at most, and goes as the new one slides in. No tab ever shows empty, and no strip of the old one shows beside it.
- **The tab bar belongs to the tab on screen.** iOS listens to every tab's wish for the bar, the ones off screen too, so each of them says what the one on screen wants (`Router.isBare(router.tab)`). Asking otherwise let a room that finished loading late take the bar from the feed, and locked the app on the second visit to the room.
- **A tab's front page in Swift calls `router.arrived(tab)`** once its first picture is up, and also when it has only a shut door or a refusal to show. A tab drawn by the site does it by itself. A tab that never says so is let go after five seconds.
- The rules (which way, which sky, which route, where the sign's lamps land) are `Ride.swift`. Its numbers and the campuses' routes are `Ride.json`, and `apps/ios/Checks/ride.json` holds it to the site's own answers over a year; `native-ride.test.ts` writes both: after changing the ride, `npx vitest run src/platform/native-ride.test.ts -u` in `apps/web`.
- The drawings are the site's own phone drawings, in `Ride/`. `node scripts/ride-art.mjs` writes both copies.
- A Swift screen opened over a tab keeps iOS's own push and swipe back.

## 1e. Quad

Quad's board is Swift too. Any address that ends at a board on the site opens it: `/canvas` on a game's host, the root's `/canvas`, Quad's front door (`Site.board`, asked before the root's own paths). The screen talks to the host it was opened on, so another campus's board is another page and no campus is named in the app. The archive and its replay stay the site's pages.

| Part | File | Rule |
| --- | --- | --- |
| The screen | `QuadScreen.swift` | The site's phone layout ([FRONTEND.md](FRONTEND.md)): the board to the edges of the glass with the tab bar out of the way (`MainTab.whole`), the plate with the game's menu top left, tickets and the player top right, back bottom left, the view key bottom right, the tray under the thumb. |
| The board | `QuadBoard.swift` | One picture with one pixel a cell, enlarged without smoothing and only by whole pixels of the glass, so cells stay sharp and equally wide. iOS's own pinch, drag and bounce; the view key glides on the site's own curve, at 120 frames a second where the phone has them; Reduce Motion skips the glide and the fall. |
| The tray and the tag | `QuadTray.swift`, `QuadTag.swift` | Two rows of the palette, the mixer in their place, the one key and the power-ups held; over a picked pixel its place, its color's everyday name and who painted it. The tag reads through the last page and keeps the newest 1,000 placements, most recent first. |
| The line | `QuadLive.swift`, `API.socket` | The live line opens before the board is read, and every change goes through one numbered ledger (`Quad.Ledger`), so none is lost, doubled or painted out of order ([REALTIME.md](REALTIME.md)). A gap has the board read again. The line is asked for a sign of life every 15 seconds and tried again later and later, half a minute at most. It goes out like any request (§1a): our own hosts, the web view's cookies, no redirect; the server takes it by its `Origin`. |
| A placement | `QuadLive.send` | One press is one command under one `Idempotency-Key`, kept until the server answers, so a lost answer never costs a second charge. The pixel shows when the server says so. |
| The rules | `Rules/QuadRules.swift` | What the battery, the key, the events and the refusals say. Only words and drawing: the server decides. |
| The practice round | `QuadLessons.swift`, `Rules/QuadPractice.swift` | The four lessons on ten by ten squares that live on the phone, offered once to a player who has not done them, and always in the menu. Its tickets are paid by the server, once. |
| Loading | `QuadScreen.swift` | A blank board where the board will be, breathing in three steps (still with Reduce Motion), under a key that already says what to do. |
| The flash | `Cheer.swift`, `Rules/Cheers.swift` | An achievement unlocked on the board is cheered on it, by the site's rules ([FRONTEND.md](FRONTEND.md) §9c-3): the unread count rises, the newest notices are read, each new unlock is shown once and put down as read, so no page of the site shows it again. The mark kept on the phone is the server's time of the last one, for each player. `CheersFor` works over any Swift screen; only Quad mounts it so far. |
| Sound | `QuadSound.swift` | The site's notes made as waves on the phone. It obeys the silent switch, never stops the player's music, and its switch is in the menu. |

`native-quad.test.ts` holds it to the site: it writes the palette, the words, the art and the notes (`Rules/QuadArt.swift`) and a long list of the site's own answers (`apps/ios/Checks/quad.json`), and the checks (§4) ask Swift the same questions. After changing any of Quad's rules, words or colors, `npx vitest run src/platform/native-quad.test.ts -u` in `apps/web`, then bring `QuadRules.swift` in line until the checks hold. The pixel lettering is Press Start 2P (SIL Open Font License), the site's own.

## 1f. The world round a room

The hall a player lives in, its block and the campus's sky ([ROOM.md](ROOM.md) §2b) are drawn by the app too. A hall is never described twice: the app draws the same data the API sends the site (`Hall.swift`).

| File | What it is |
| --- | --- |
| `World.swift` | The drawing, a port of `apps/web/src/platform/world/draw.ts`, in the same squares of 256 cells. No views, so it runs off the main thread and in the checks |
| `Sky.swift` | The sky the server worked out, where the sun, moon and squares go, and the shape of the moon |
| `World.json` | The made-up hall, and what the clouds, stars, sun, moon and falling weather are made of, written from `world/plain.ts` and `world/sky.ts` |
| `Backdrop.swift` | `Backdrop`, behind a room: the sky, the ground and the hall, wherever the room is dragged or pinched to (`BackdropView` for a room that moves its own layers). `Falling`, in front of it: rain, snow, petals or leaves. Neither can be tapped, and less motion holds both still |
| `Halls.swift` | `HallPicker`: every hall by part of campus, and "Rather not say" |

The two drawings are held together by finished pictures: `native-world.test.ts` writes `World.json` and `apps/ios/Checks/world.json` from the site's own code (every hall round a room and as its small picture, and every season, hour and weather), and the checks (§4) draw each one in Swift and compare every cell. After changing a hall, the sky or a color, `npx vitest run src/platform/native-world.test.ts -u` in `apps/web`; after changing how anything is drawn, `World.swift` too. A kind of wall, ground or weather newer than the installed app is drawn as the plainest one.

## 1g. The room

The room ([ROOM.md](ROOM.md)) in Swift: the player's own on the Room tab, anybody else's at `/room/<name>`, from any link. It does what the page does, by the same rules; ROOM.md says what those are and this section only where they live here.

| File | What it is |
| --- | --- |
| `Rules/RoomRules.swift`, `RoomPlace.swift` | The grid, what stands where, and where that is on the screen |
| `Rules/RoomPaint.swift`, `RoomFixed.swift`, `RoomOutside.swift`, `RoomSheet.swift` | The picture: the room and its light, the window and the board, friends' floors below and the floors between seen through |
| `Rules/RoomAnswer.swift` | What the server says about a room, and the lines and rows made of it |
| `Rules/RoomCamera.swift`, `RoomHand.swift` | The view and the fingers: a finger on the piece in hand moves the piece, any other moves the view |
| `Rules/RoomPlay.swift`, `RoomStay.swift` | What each key does and asks the server, and whose room is up |
| `RoomBoard.swift` | The room on the glass: the world (§1e), the floors, the room, what a slid piece shows, and every piece named for VoiceOver |
| `RoomKeys.swift` | What floats over it: the bar, the rows, the arrow keys, tickets |
| `RoomScreen.swift` | The whole screen, its shut doors, the wait and the way out |

- **Going to a friend's** happens in place: the room that is up stays until the other one is read, then the view travels from floor to floor. The last tap wins, and with no signal the player stays where they are and is told so.
- **Fingers.** A tap picks a piece, a hold picks it up, a drag on the piece in hand slides it along the quarter steps with a tick for each, and letting go puts it down. A flick runs on and an edge gives, as anywhere on the phone. With Reduce Motion the view goes straight there.
- **Leaving the tab does not take the question back** (`Room.Play.again`): on a slow line the next visit finds the room there and then asks for a newer one.
- **A room is painted off the main thread**, in numbers, one picture at a time, the newest asked for first. A room that reads the same is not painted again when its tab comes back or the sky is looked at: the sun and the moon move behind the picture (`Room.Shot`). Judge its speed on a release build: a debug one paints many times slower.
- **Held to the page.** `native-room.test.ts` writes `apps/ios/Checks/room.json` from the site's own code: made-up rooms and every answer the page works out from them. The checks (§4) work each one out in Swift and compare, play an evening of decorating against a made-up server (`RoomEvening.swift`) and put fingers down where a phone would (`RoomHandling.swift`). `room-paint.json` keeps the finished pictures of the rooms by number, so a changed cell fails: after a meant change of the drawing, run the checks once with `ROOM_PAINT=write`. After changing a rule on the site, `npx vitest run src/platform/native-room.test.ts -u` in `apps/web`, then the rule here.

## 1h. The site's drawings

The arcade's covers and stages, the Daily band and every scene of the feed are drawn once, in `apps/web/src/platform` (`covers.tsx`, `feed-art.tsx`, `shop-art.tsx`, `daily-art.tsx`). The app draws the same shapes from `Drawings.json`, which `native-drawings.test.tsx` writes from the site's own markup: every transform, inherited color and shape is worked out down to lines and curves (`drawing.ts`). After changing one, run `npx vitest run src/platform/native-drawings.test.tsx -u` in `apps/web`; a stale file fails `pnpm check`. A new scene is one line in that test's `SOURCES`.

- **On screen**: `Drawing("cover.quad", playing: true)`. A cover's or a stage's move plays once when `playing` turns on and goes back when it turns off; a scene's own moves go on while `live` holds. Each drawing knows how it sits in a frame of another shape. `Drawing.color` and `Drawing.ink` are a cover's own colors. Nothing moves with Reduce Motion, and nothing is painted per frame unless a line is drawing itself.
- **What a card fills in** (`Fill`): the room's color, words by name, players by their place on the card, the lit cells of a canvas, stamps.
- **Lettering on covers** is kept as outlines in `letters.json` (`scripts/ios/letters.py`), since two of its three faces are not in the app and some words are stretched.
- **Moves** are listed in `drawing.ts` as `feed.css` and `platform.css` have them; the test reads both sheets and fails when they part.
- **Held together at both ends**: the test compares every drawing with the site's own picture of it, and the app's check in CI paints all of them with `Sketch.swift` and compares a 12 by 12 grid of colors.

## 1i. Quad's living mural

The board on the arcade's stage is Quad's war, as on the site ([ADR-0061](adr/0061-a-real-war-on-quads-stage.md), [FRONTEND.md](FRONTEND.md) §4a), shown by `MuralStage`.

**The campus's own.** The arcade asks `GET /api/v1/quad/war` once a player, and where there is an answer `CampusWar.swift` plays it, under the bar's keys a line that says what it is. An answer that does not add up is not played. The stage stays in Quad's red until the answer is in, two seconds at most.

**The made-up one**, anywhere else and on the feed's week card: a port of `campus-art.ts` (`MuralArt.swift`) and `campus-territories.ts` (`Mural.swift`). Fought from the same lots, the two give the same board. `native-mural.test.ts` writes the site's wars, and a real one's replay, to `apps/ios/Checks/mural.json`, and the checks (§4) play each in Swift and compare every pixel. After changing the war, bring the Swift files in line and run `npx vitest run src/platform/native-mural.test.ts -u` in `apps/web`.

It paints only while it is on screen, and a player who asked for less motion gets one finished board.

## 1j. The arcade

One answer, `GET /api/v1/arcade`, says what stands on the arcade, in what order and in which words ([API.md](API.md)). The site's `/arcade` is drawn from the same function (`arcade()` in `@quad/config/lineup`), so the two never show different games.

- **The stage** runs from the top of the glass, behind the clock and the island, down to a panel in the game's own color. Quad's is its living mural (§1i) and the panel's red paints itself up into it; another game stands its drawn scene (§1h), whole, on the panel; a game with neither stands its cover. Pulled down it grows and the page asks the server again; scrolled up it hangs back. Night lies over the clock and thins out below it, so the time reads over any art.
- **What the character says** (`POST /api/v1/next`) is said by the player's own character. With Quad on the stage they stand on the panel's edge, over the board, and the whole of them is the key. On any other stage, and for an offer, they have a band under the panel. Places that were painted over are a key each. A sponsor's line is never put in their mouth: it keeps its labeled ticket.
- **The slot's line** (`POST /api/v1/slots/game`) is asked once each time the page comes up, since the one request is the one view counted ([SPONSORS.md](SPONSORS.md)): never before it is known who is looking, and not again for a pull or a game that opens, and a load that was left for a newer one never takes its turn (`SlotTurn`; the picture run counts the requests). A sponsor's key goes through our counter and opens in Safari. A shop's deal is taken on its ticket and used there or under You, on the same screens (`Deals.swift`, [SPONSORS.md](SPONSORS.md) §9.1). It stays with the offer and the player it was given to (`SlotLine.claim`): another offer in the slot, or another player signing in, starts with nothing taken. The page holds the open deal, not the ticket, so one turned to a cashier stays up when the slot gets another line.
- **The campus standing** counts its own showing (`card.rivalry`), as the site's does, and only when there are two campuses to show.
- **Top played this week and What's on** are asked for with the page (`GET /api/v1/arcade/top`, [CLUBS.md](CLUBS.md) §4). The row is there once enough people played and holds only games the lineup has; What's on is a key to the web page while that part is on.
- **Turns.** A phone has no pointer, so the covers on screen take turns to move, one at a time. Quad's mural moves by itself and takes none. Nothing moves with Reduce Motion.
- **Time** runs on the server's clock. The page asks again when a game opens or today's Daily closes, and the live line is asked for twice a minute.
- **Held to the site**: `native-arcade.test.ts` writes the live line in four time zones, the notes, the countdowns, the turns, the Daily's key, the slot's label and the campus standing from the site's own code to `apps/ios/Checks/arcade.json`, and the checks (§4) work each one out in Swift. After changing one, bring `Lineup.swift` in line and run `npx vitest run src/platform/native-arcade.test.ts -u` in `apps/web`. The same test fails when a fixed line on the page is worded differently in the two.

## 1k. The feed

The server sends each card finished ([FEED.md](FEED.md) §12): its words, the drawing in its scene and what is filled into it, who is named and what the key opens. The app has no case for a kind of card, so a new kind needs nothing here unless something new is played in it.

- **The reel** is one card to a screen, and every swipe stops on the next. The catch-up comes first, then the mix, then the day's end. `Reel` holds the order, when more is asked for, and the match that waits behind an unplayed one. `Dwell` measures how long a card was looked at, and only while the feed is in front with nothing over it.
- **Played in the card**: a quick match, "Call it", an upvote on what the campus said, and playable moments ([MOMENTS.md](MOMENTS.md)). A moment played in its own game is taken first and opens that game only once the server has stored the try. What a played card says is the server's (`told`).
- **After it**: the run, the sounds and the reel moving on by itself follow [FEED.md](FEED.md) §7.10 to §7.13, the calm reel for a reader under 18 included. The sounds are made from the site's notes, play beside the reader's own music and stay quiet with the phone's silent switch. With Reduce Motion or VoiceOver the reel never moves by itself.
- **A Blackout card** draws its hall from the site's two pictures, with the windows and their order from `Blackout.json` (written by the same test) and `HallLights.swift`, so a window lit on one screen is lit on all of them.
- **A sponsored card** keeps its dashed frame, its sticker and its line. Its key goes through our counter and opens in Safari. A shop's deal is taken in the card and used on the app's own screen for it (`Deals.swift`, [SPONSORS.md](SPONSORS.md) §9.1); the card then says where it stands.
- **The poster word** is League Gothic (`Fonts/LeagueGothic-Latin.ttf`), the site's own, cut to the letters a card can show. Five letters fill the width; a longer word is set smaller and stays whole.
- **Held to the site**: `native-reel.test.tsx` renders every kind of card on the site and compares its words, key, tag and players with what the app is sent, then writes those cards with the site's sounds, marks and times to `apps/ios/Checks/reel.json`. The checks (§4) read them with the app's own code. After changing a card, the run or a sound, bring `Reel.swift` in line and run `npx vitest run src/platform/native-reel.test.tsx -u` in `apps/web`. The same test fails when a fixed line is worded differently in the two.
- **Photographed**: the picture run (§4) also takes every kind of card, played and not, from that same file.

## 1l. First run and sign-in

The one flow of [FRONTEND.md](FRONTEND.md) §9b in Swift: the same screens in the same order, the same words, and the same lounge. `Start.swift` is the frame (the line of steps, the slide from left to right, the one back key, the panel that grows and makes room for a keyboard), `StartSteps.swift` what each step looks like, `StartFlow.swift` where the player is and what is asked of the server, `Lounge.swift` the scene. The character step is the maker (§1c) with a Skip.

- **What the app opens on** (`Setup.door`): the mark until it is known who is playing; first run for nobody and for an account that has not finished; the tabs for everybody else. Somebody who has finished on this phone gets the tabs without waiting for an answer, and after a sign-out lands on the email, with the opening one step back. No answer at all, on a phone nobody has finished on, is "No signal.".
- **It is in place of the tabs**, not over them, so there is nothing under it to go back to: the back key takes one step back and the opening has none. An address asked for meanwhile (a reminder, a page that needed a player) is kept and opened when it is over. Then every page starts over, since each was read by nobody.
- **The TV** shows what the site's shows. The daily is on it only when the server says there is one: `daily` in `GET /api/v1/arcade` ([API.md](API.md)). Without an answer it is left off.
- **The keyboard** (`Start.typing`): while one is up the line of steps goes, the panel closes up and the couch sinks behind it, so the field, the key and the name on the character are all in view. A swipe down anywhere, or a tap on the scene, puts it away. Every field goes through `Field` in `StartSteps.swift`: a touch raises the panel first and asks for the keyboard with it, for as much as the last one on this phone took (`Rules/KeyRoom.swift`, letters and digits apart), and the panel goes down as the field lets go. iOS brings a keyboard without its row of suggestions and adds that a moment later, so a height within a row of what there is room for moves nothing, and the one remembered is the tallest it stood at. iOS says none of this until the keyboard is under way, and the first keyboard since the app was opened can take a slow phone seconds with everything on the screen held still, so for that one the panel is up before it is asked for. The code's field takes the keyboard by itself, so its step stands clear of one from its first frame. Where none comes the panel closes up again, and no more room is made until one does: there is a real keyboard plugged in.
- **What hangs on the wall** (the name and the lights) is up only while all of it is clear of the line of steps. Where the name is short of room the couch goes down for it, up to 15 cells (`LoungeRules.lowered`), which is enough for every iPhone's first screen. Over a panel as tall as "Pick your class" the TV would be in the way of the line as well, so there the camera goes back, a whole pixel of the screen to a cell at a time (`LoungeRules.far`). Up close, while a name is picked, the line is away. There, and with a keyboard up, the TV reaches the top of the glass, so the wall is drawn over it behind the clock and fades out under it (`Dusk`), on every step.
- **A page on its way to `/start` or `/signin`** never gets there: the router asks who is playing and opens these screens instead (`Setup.leads`). `/signin/confirm`, a link from a mail, stays the site's page.
- **A sign-in wall** in front of a test site is something only a web view can pass, so there the tabs come up first, and first run takes their place once a page of ours has loaded.
- **What this phone keeps** until first run ends: the step, and when a code was asked for (for as long as it can work). Never an address or a name.
- **The rules** (which steps, where to come back to, what a refusal says, what the TV shows, who does what on which beat) are `Rules/Setup.swift` and `Rules/LoungeRules.swift`. `native-start.test.tsx` writes the scene (`Lounge.json`) and the site's answers (`apps/ios/Checks/start.json`), and the checks (§4) work each one out in Swift and compare. It also fails when a line in the three Start files is not said on the site. After changing the lounge, a step or a word: `npx vitest run src/platform/native-start.test.tsx -u` in `apps/web`, and the Swift too when it is a rule or a word.

## 1m. A game's own first cards

What [FRONTEND.md](FRONTEND.md) §9b-3 is on the site, for a game the app draws itself: today's game so far, and Quad has its practice round (§1e). `DailyIntro.swift` puts the cards over the game the first time a player opens it with no game started that day, and behind the "?" beside its line after that. No clock runs under them: "Play" on the last card starts the game, and closing them early leaves the player at its start.

- **Words**: `HowCard.daily` in `Rules/HowRules.swift`, made from the numbers the server sent. `native-how.test.ts` writes what the site says for a few of them (`apps/ios/Checks/how.json`), and the checks (§4) compare.
- **Pictures**: `how.daily.*` in `Drawings.json` (§1h), written with how their parts come in, one after another. That plays once, when the card is first the one in front; with less motion asked for the picture is whole from the start.
- **Seen** is a mark on this phone (`ac.how.daily.1`), taken off when somebody new finishes first run on it (`How.startOver`).

## 2. Building it

1. Copy `apps/ios/Config/Local.example.xcconfig` to `Local.xcconfig` (ignored by git) and set `DEVELOPMENT_TEAM`. A free personal team also needs its own `AFTERCLASS_BUNDLE_ID`.
2. Open `apps/ios/Afterclass.xcodeproj`, pick the phone, Run. Or from a shell:
   `xcodebuild -project apps/ios/Afterclass.xcodeproj -scheme Afterclass -configuration Release -destination 'generic/platform=iOS' -allowProvisioningUpdates build`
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

The app has no logic the server relies on. Where a tap goes and which cookie a request carries are plain rules in `Site.swift`, `MainTab.swift` and `Jar.swift`, how those cookies are kept is `Keeper.swift`, played against a web view that answers late or not at all (`KeeperChecks.swift`), what passing does next in `PassingRules.swift`, and a character's picture comes from `Figure.swift` alone (§1b). The site's drawings come from `Sketch.swift` (§1h), the mural from `MuralArt.swift`, `Mural.swift` and `CampusWar.swift` (§1i), the arcade's words from `Lineup.swift` (§1j), and the reel's order, run and sounds from `Reel.swift` (§1h). The character maker's rules and its photo reader are `MakerRules.swift` and `SelfieRead.swift` (§1c), and first run's are `Setup.swift` and `LoungeRules.swift` (§1l). The bus ride's numbers are `Ride.swift` (§1d), a room is `Room*.swift` (§1g), and its hall and sky are `Hall.swift`, `Sky.swift` and `World.swift` (§1f). They live in `apps/ios/Afterclass/Rules/`, which holds only files that need nothing but Foundation (`PhotoPixels.swift` needs Core Graphics, so it and its check are empty off a Mac), and are run by `apps/ios/Checks` in the CI job that also compiles the app. A new rules file goes in that folder; its checks go in a file of their own there as a function, with one line in `main.swift`:

`swiftc -O apps/ios/Afterclass/Rules/*.swift apps/ios/Checks/*.swift -o /tmp/shell-checks && /tmp/shell-checks`

**Pictures of the app itself**: `bash scripts/ios/pictures.sh <folder>` on a Mac runs the real site and API with the look check's made-up players, starts the app in the simulator as one of them, films it moving between tabs and then photographs the three tabs, every path in `Drawn.paths` and the four screens of a shop's deal; the maker on a few parts and on each step of the photo, and first run on every one of its screens, the ones with a field also with the keyboard up (`INSIDE` in `scripts/ios/pictures.mjs`), places no address leads to; the room with its rows open, a piece in hand, from across the street and at a friend's; then the arcade is taken further down as well, and with a shop's deal on its ticket, offered and taken, the feed on every kind of card, played and not, and what the app opens on for a visitor. Last, on the smallest and the largest phone, each woken when its turn comes: the world round a room under four made-up skies, the halls to pick from, passing with more players than the glass holds, the room again, and three steps of first run. The films come first, so a run cut short still has them: a walk from tab to tab at the speed a player sees, to the room and back from the feed and from the arcade: `Rehearsal.swift` writes down at each stop whether the tab bar is on the glass and whether the bus came and left, and at the end whether a tab never had anything to show, and the run fails when a stop is missing or wrong, because no single picture shows a bar that comes and goes, a bus that never comes or an app that has locked. A stop is three seconds, and longer while the bus waits, up to just before it would give up on the tab (`Ride.Stop`). The run's log also says how long each bus waited, how long the app stood still, and what every request on the way waited for, to be read and not held to anything; then the bus to the room, ten times slower than it is. A screen is photographed once it has stopped asking the server, so a slow Mac shows no half-loaded one. A picture of a part further down the arcade waits until the app says it has scrolled there, and fails the run if it never does. The world has to have asked the server for the halls, or its picture is of another screen and fails the run. A simulator that stops answering costs one picture and fails the run at its end. A file is named `swift-…` or `web-…` for what draws the screen. `IOS_PICTURES_ONLY` takes a few by those names and skips the rest, and the workflow's "Run workflow" asks for the same. Use the full name without the extension, such as `swift-arcade-deal` or `swift-start`. The CI job "iPhone app pictures" does it on every pull request that touches `apps/ios` and keeps them as `ios-pictures`; it also fails when the app does not start or falls over. Quad's board is taken while it loads, as it opens, in its practice round, with an achievement unlocked, with a pixel picked, with the mixer open, and with a pixel placed, which has to reach the database; the shop on four aisles and with its tray open. A debug build takes the player, the screen and that place on its launch line (`Rehearsal.swift`); a release has none of it.

`native-social.test.ts` does it for friends, and `native-quad.test.ts` for Quad (§1e). `native-daily.test.ts` does it for the daily game: the clock, the tiles, the words and the reminder's hour (`apps/ios/Checks/daily.json`). The page side of the bridge is covered by `apps/web/src/platform/native.test.ts`, and `native-shell.test.ts` holds the two sides together. `native-you.test.ts` does it for You: it writes the doors, the fire and a list of streaks with the site's own answers (`apps/ios/Checks/streak.json`), and the checks work each one out in Swift and compare; after changing any of them, `npx vitest run src/platform/native-you.test.ts -u` in `apps/web`. `native-deals.test.tsx` does the same for a shop's deal: every line of its four screens as the site renders them, its clock and its waits (`apps/ios/Checks/deals.json`), and the site's drawing of a shop taken apart for the app (`ShopScene.json`). `native-shop.test.ts` does it for the Shop: it writes the aisles and a stocked shop with the site's own answers (`apps/ios/Checks/shop.json`: what stands where, what each price tag says, how large a thing is drawn), and holds the tray to the site's words and addresses. The first Xcode test target is the Messages card's (§5). What only a phone can show (haptics, the print sheet, the strips, signing in) is checked by running the app on one and saying so in the PR.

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
