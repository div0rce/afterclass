# Passing

Two players who were near each other get one **pass** for the day. Passes feed the passing games. This doc owns how a pass is made, what is stored and who can see it. The rules are in `packages/core/src/passing`; the tests are `apps/api/src/platform/passing-rules.test.ts`.

**State:** the rules exist. The table, the routes, the shell code and the games do not yet; each section says so.

## 1. What a pass is

A pass says: these two players of one campus were together on this campus day. It does not say where, and it does not keep the time. It is stored once for the pair, lower id first (`pair`), so either phone's report lands on the same row.

A pass comes from one of three sources (`PASS_SOURCES`):

| Source | How | State |
| --- | --- | --- |
| `beacon` | One phone heard the other's Bluetooth code (§2) | Rules only |
| `tag` | Both tapped the same drop tag on the same campus day ([DROPS.md](DROPS.md) §8) | Not built |
| `party` | Both were in one finished party room (owned by the party rooms feature) | Not built |

A player with no app can still get `tag` and `party` passes on the web.

## 2. How phones hear each other

Only the iPhone app can do this ([IOS.md](IOS.md)); a web page cannot.

1. Every phone with passing on offers one Bluetooth service (`SERVICE_UUID`) and scans for the same one.
2. A phone that finds another connects and reads one value (`CODE_UUID`): that phone's current **beacon code**.
3. A beacon code is 16 random bytes (`codeFrom`). It carries nothing about the player. Only the server knows whose it is.
4. A code lasts ten minutes (`ROTATE_MS`), so a phone cannot be followed by its code. The server hands a phone twelve at once (`issueSlots`), enough for two hours with no signal.
5. The phone reports the codes it heard, each with the minute it heard it (`cleanHeard`: 200 a call at most, none from the future, none older than a day).
6. The server accepts a code only if it was that player's code at that minute, two minutes either side (`codeGoodAt`).

One report is enough: if A heard B, both get the pass. This matters because of what iOS allows. A phone whose app is in the background still offers the service, but only a phone scanning for exactly that service finds it, and its own scanning slows to the point that two pocketed phones may take many minutes to meet or never do (Apple, *Core Bluetooth Background Processing for iOS Apps*; Apple Developer Forums thread 824822, read 2026-12-25). So the design does not depend on it: **an open app sweeps up the phones around it**, and anything two sleeping phones manage is a bonus.

## 3. Who passes whom

`passProblem` decides, and gives the same answer whoever heard whom. Two players pass only if all of these hold:

- they are different players of the same campus;
- both have passing on. It is off until a player says yes on its own screen, and Settings has a switch to hide again;
- neither is under 18, and neither's age is unknown;
- neither has blocked the other.

A refused pass is not stored, and neither phone is told why.

A player gains 40 passes a campus day at most (`DAILY_CAP`), so standing by a door all day wins nothing more.

## 4. When a pass is shown

Never as it happens. A pass is first shown to both players at the next bell at least an hour later (`shownAt`: bells are three hours apart). Passes arrive as a group, so a player cannot work out who was beside them a minute ago. No screen shows a place, a time of day or a map.

## 5. What is stored and for how long

Not built. The rule the table will follow:

- a beacon code row: player, slot, code. Deleted two days after its slot.
- a pass row: the pair, the campus day, the source, when it is shown. No place, no time of day, no signal strength.
- what a phone reported is checked and thrown away; raw reports are not kept and are never logged ([SECURITY.md](SECURITY.md)).
- deleting an account deletes its codes and its passes (`ERASE_PLAN`).

## 6. Limits we accept

- Someone could carry a heard code across campus and replay it inside its twelve minutes. It gains them one pass with a stranger, shown hours later, with no place attached.
- A pass does not prove two people met, only that their phones were within Bluetooth range.
