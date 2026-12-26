# Passing

Two players who were near each other get one **pass** for the day. Passes feed the passing games. This doc owns how a pass is made, what is stored and who can see it. Tests: `apps/api/src/platform/passing-rules.test.ts` and `apps/api/src/__tests__/platform-passing.integration.test.ts`.

| Piece | Where | State |
| --- | --- | --- |
| Rules | `packages/core/src/passing` | Built |
| Storage | `packages/db/src/platform/passing.ts`, migration `20270216090000_passing` | Built |
| Routes and the timed pass | `apps/api/src/platform/passing.ts` ([API.md](API.md)) | Built |
| The iPhone's Bluetooth | `apps/ios/Afterclass/Passing.swift` | Written; not yet run on two phones (§8) |
| The page that joins the two, the ask screen, the switch in Settings, the privacy policy's lines | | Not built: until they are, no player can turn passing on |
| The games | | Not built |

## 1. What a pass is

A pass says: these two players of one campus were together on this campus day. It does not say where or at what time. It is stored once for the pair, lower id first (`pair`), so either phone's report lands on the same row.

A pass comes from one of three sources (`PASS_SOURCES`):

| Source | How | State |
| --- | --- | --- |
| `beacon` | One phone heard the other's Bluetooth code (§2) | Built, but for the page that joins phone and server |
| `tag` | Both tapped the same drop tag on the same campus day ([DROPS.md](DROPS.md) §8) | Not built |
| `party` | Both were in one finished party room (owned by the party rooms feature, which calls `passTogether`) | The call is built; nothing calls it yet |

A player with no app can still get `tag` and `party` passes on the web.

## 2. How phones hear each other

Only the iPhone app can do this ([IOS.md](IOS.md)); a web page cannot.

1. Every phone with passing on offers one Bluetooth service (`SERVICE_UUID`) and scans for the same one.
2. A phone that finds another connects and reads one value (`CODE_UUID`): that phone's current **beacon code**.
3. A beacon code is 16 random bytes (`codeFrom`). It carries nothing about the player. Only the server knows whose it is.
4. A code lasts 15 minutes (`ROTATE_MS`), so a phone cannot be followed by its code. The server hands a phone a day of them at once (`issueSlots`), so it keeps broadcasting with the app shut or no signal. Asking again gives the same codes.
5. The phone keeps the codes it heard, each with the time. The page sends them the next time the app is open (`cleanHeard`: 200 a call at most, none more than two minutes ahead of the server's clock, none older than a day, and the earliest time for each code).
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
