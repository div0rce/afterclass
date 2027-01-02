# Passing

Two players who were near each other get one **pass** for the day. Passes feed the passing games. This doc owns how a pass is made, what is stored and who can see it. Tests: `apps/api/src/platform/passing-rules.test.ts` and `apps/api/src/__tests__/platform-passing.integration.test.ts`.

| Piece | Where | State |
| --- | --- | --- |
| Rules | `packages/core/src/passing` | Built |
| Storage | `packages/db/src/platform/passing.ts`, migration `20270216090000_passing` | Built |
| Routes and the timed pass | `apps/api/src/platform/passing.ts` ([API.md](API.md)) | Built |
| The iPhone's Bluetooth | `apps/ios/Afterclass/Passing.swift` | Written; not yet run on two phones (§8) |
| The phone's line to the server | `apps/ios/Afterclass/PassingLine.swift`, rules in `Rules/PassingRules.swift` | Built (§9) |
| The screens: the iPhone's in Swift, the browser's, the switch in Settings | `apps/ios/Afterclass/PassingRoom.swift`, `apps/web/src/platform/passing.tsx` | Built (§9); nothing in the app links to them yet |
| The games | | Not built |

## 1. What a pass is

A pass says: these two players of one campus were together on this campus day. It does not say where or at what time. It is stored once for the pair, lower id first (`pair`), so either phone's report lands on the same row.

A pass comes from one of three sources (`PASS_SOURCES`):

| Source | How | State |
| --- | --- | --- |
| `beacon` | One phone heard the other's Bluetooth code (§2) | Built |
| `tag` | Both tapped the same drop tag on the same campus day ([DROPS.md](DROPS.md) §8) | Not built |
| `party` | Both were in one finished party room (owned by the party rooms feature, which calls `passTogether`) | The call is built; nothing calls it yet |

A player with no app can still get `tag` and `party` passes on the web.

## 2. How phones hear each other

Only the iPhone app can do this ([IOS.md](IOS.md)); a web page cannot.

1. Every phone with passing on offers one Bluetooth service (`SERVICE_UUID`) and scans for the same one.
2. A phone that finds another connects and reads one value (`CODE_UUID`): that phone's current **beacon code**.
3. A beacon code is 16 random bytes (`codeFrom`). It carries nothing about the player. Only the server knows whose it is.
4. A code lasts 15 minutes (`ROTATE_MS`), so a phone cannot be followed by its code. The server hands a phone a day of them at once (`issueSlots`), so it keeps broadcasting with the app shut or no signal. Asking again gives the same codes.
5. The phone keeps the codes it heard, each with the time. The app sends them while it is open (`cleanHeard`: 200 a call at most, none more than two minutes ahead of the server's clock, none older than a day, and the earliest time for each code).
6. The server accepts a code only if it was that player's code at that time, two minutes either side (`codeGoodAt`). It answers `204` whatever matched, so a phone cannot be used to ask who is standing here.

One report is enough: if A heard B, both get the pass. This matters because of what iOS allows. A phone whose app is in the background still offers the service, but only a phone scanning for exactly that service finds it, and its own scanning slows to the point that two pocketed phones may take many minutes to meet or never do (Apple, *Core Bluetooth Background Processing for iOS Apps*; Apple Developer Forums thread 824822, read 2026-12-25). So the design does not depend on it: **an open app sweeps up the phones around it**, and anything two sleeping phones manage is a bonus.

## 3. Who passes whom

`passProblem` decides, and gives the same answer whoever heard whom. Two players pass only if all of these hold:

- they are different players of the same campus;
- both have passing on. It is off until a player says yes on its own screen, and Settings has a switch to hide again;
- neither is under 18, and neither's age is unknown;
- neither has blocked the other.

A refused pass is not stored, and neither phone is told why. The same rules are applied again on every read, so a block, hiding or an under-18 answer takes away a pass that was already shown.

A player gains 40 passes a campus day at most (`DAILY_CAP`; a pass needs room on both sides), so standing by a door all day wins nothing more.

## 4. When a pass is shown

Never as it happens. A pass is first shown to both players at the next bell at least an hour later (`shownAt`: bells are three hours apart). Passes arrive as a group, so a player cannot work out who was beside them a minute ago. No screen shows a place, a time of day or a map.

## 5. What is stored and for how long

- `passing_prefs`: a row means on. Off deletes it.
- `passing_codes`: player, slot, code. Deleted two days after the slot (`CODE_KEEP_MS`), and at once when the player turns passing off.
- `passes`: the pair, the campus day, the source, and the bell it is first shown at. That bell is the nearest thing to a time that is kept: a three-hour window. No place and no signal strength. Deleted after 120 days (`PASS_KEEP_DAYS`).
- What a phone reported is checked and thrown away. It is not stored and not logged.
- Deleting an account deletes its rows in all three.
- On the phone: a day of its own codes and up to a day of heard ones, in one file that turning passing off deletes.

## 6. Limits we accept

- Someone could carry a heard code across campus and replay it before it runs out, 17 minutes at most. It gains them one pass with a stranger, shown hours later, with no place attached.
- A pass does not prove two people met, only that their phones were within Bluetooth range.
- A heard code waits on the phone until the app is next open, so the other player's pass waits too. After a day it is dropped.

## 7. What other features read

- `repo.passing.passedAmong(tenantId, readerId, ownerIds, now)`: which of those players the reader has a shown pass with. The feed's moments use it. It says nothing of when.
- `passTogether(platform, { tenantId, userIds, source })`: everyone listed was together just now.

## 8. The test on two phones

Bluetooth does not run in the Simulator, so nothing below is known until it is done. Two iPhones, two accounts of one campus with passing on, both apps opened once. For each row: start both phones at least 50 m apart, bring them within 5 m for the time given, part them, then open both apps and read `passes`. Do each row five times and write down how many made a pass.

| # | Phone A | Phone B | Together for | What it settles |
| --- | --- | --- | --- | --- |
| 1 | App open | App open | 1 minute | The baseline: five of five, or the code is wrong |
| 2 | App open | Locked in a pocket | 1 minute | The sweep the design rests on |
| 3 | App open | App ended by iOS (not swiped away) | 1 minute | Whether iOS starts the app again to answer |
| 4 | Locked | Locked | 5 and 30 minutes | How much two pocketed phones manage alone |
| 5 | App open | App swiped away | 1 minute | Expected: none. If so, the ask screen says to leave it running |

**Waking a locked phone.** Apple documents one more way in: a phone that watches for a beacon is started for some seconds when it comes near one, and may use Bluetooth then. It needs location set to "Always", which this build does not ask for (a test holds that line). Before it is asked for, three more rows, in a test build only:

| # | Phone A | Phone B | Beacon | What it settles |
| --- | --- | --- | --- | --- |
| 6 | Locked | Locked | A bought beacon by the door | Whether both wake, and are awake at the same moment for long enough to read each other |
| 7 | App open and acting as the beacon | Locked | None | Whether an open phone can wake the pocketed ones round it with nothing bought |
| 8 | Row 6 again, one hour with the beacon in range throughout | | | Whether it wakes once on arrival only, and what it costs in battery |

Row 6 is the one to doubt. A phone is woken on arriving, so two phones that arrive ten minutes apart are not awake together; the second has to find the first by its background broadcast, which is row 4 with one side awake.

## 9. The screens

Only the iPhone app can listen, so passing is asked for there and nowhere else. `/passing` is a Swift screen in the app ([IOS.md](IOS.md) §1a) and a page in a browser. The two draw one hallway: `Corridor.swift` is written from `passing-art.tsx` by `passing.test.tsx`, which also holds their shared words together.

**In the app** (`PassingRoom.swift`), one line and at most one key, whichever stands most in the way (`PassingStep`):

| State | Line | Key |
| --- | --- | --- |
| Under 18 | Passing is for players 18 and over. | |
| Not past the 18 and over line (an app that has not caught up) | Passing is for players 18 and over. | Go on (the line, `FRONTEND.md` §9b) |
| Off, or on but new to this phone | Walk past a player and you both get a pass. | Turn it on (iOS asks about Bluetooth here, on the tap) |
| Bluetooth refused to Afterclass | Bluetooth is off for Afterclass. | Open iPhone Settings |
| Bluetooth off on the phone | Bluetooth is off on this phone. | |
| On, nobody yet | Nobody yet. | |
| On, with passes | The count of today and yesterday, each player, linked | |

"Turn off passing" is under all of it while it is on. Before the first pass the picture shows the player and one other, to say what a pass is; once it is on, only people they passed.

**In a browser** the page says what passing is, shows who you passed and turns it off; it never turns it on. Settings has the same key, only while it is on, on the site and in the app.

**Phone and server** (`PassingLine.swift`, decided by `PassingPlan`): when the app opens, comes back or changes player, and every five minutes while it is open, it sends what the phone heard and, once an hour, fetches a day of codes. The phone goes quiet and forgets everything when the player signs out, when passing is off at the server (turned off in a browser), and when another player signs in, so one player's report is never sent as another's. The session stops passing as soon as the cookie changes or disappears, even if the tabs are gone or the phone opened with saved codes and no session. Replies from the previous session cannot turn it back on. Turning it off works with no signal: the phone stops at once and tells the server when it can. A player who never turned it on costs no request.
