# Household

The people a player lives with, and what they keep up together: one chore list, one shopping list, one count of who paid what, and one room with everybody in it. This doc owns the rules. Why it is built this way is [ADR-0055](adr/0055-the-household.md).

| Part | Where |
| --- | --- |
| Rules (pure) | `packages/core/src/household` |
| Storage | `packages/db/src/platform/household.ts`, migration `20270313090000_households` |
| Routes and the timed pass | `apps/api/src/platform/household.ts` ([API.md](API.md) §12.3e2) |
| Page and room | `apps/web/src/platform/household*.tsx`, classes `hh-` |

## 1. The switch

Off until an operator turns it on: `{ "household": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE` (`householdEnabled`, `@quad/config`). Off, every route answers 404 and `/home` says "Not open yet". The pass that deletes old photos runs either way. No page links to `/home` yet; a player gets there from the bell when a roommate asks them in. Where it is linked from is decided when it is switched on.

## 2. Who lives together

1. Two to eight people (`MIN_PEOPLE`, `MAX_PEOPLE`) at one campus. Everyone in it said yes themselves.
2. Anybody in it can ask a player in by username, 20 a day. The first ask makes the household, with the asker in it. Seats held by open asks count toward the eight.
3. A player is in one household at a time. Saying yes takes them out of one they are alone in if it holds no costs; otherwise they move out first.
4. A no is kept for 30 days (`ASK_AGAIN_DAYS`): the same household cannot ask again until then, and is told only that they were asked.
5. Nobody is asked into, or joins, a household with somebody they block or who blocks them.
6. Alone, a player can read the page, decorate and move out. Lists and money start when a roommate moves in.
7. **Moving out is one confirm and happens at once.** Their photos, thumbs and things in the room go. Turns they still had go to the others. They can read nothing of the household any more. Costs stay for the people left, who still see what is owed.
8. When the last person leaves, the household and everything in it is deleted.

## 3. Chores

1. "Make our list" puts eight common chores on the list, one on each day of the week but one with two, shared so nobody has two more than anybody else (`deal`). Chores can be added (a common one, or up to 40 typed characters) and taken off, up to 30.
2. The household's week is seven days from the day its list was made. Each week the shares move round by one person.
3. A turn can be done any day of its week until midnight, campus time, on its own day.
4. Whoever ticks it says who did it. **Each of them gets 10 tickets, for up to three chores a campus day.** A chore pays each person once each time it comes round: the ledger key is `chore:<turn>`, and a second tick is refused.
5. Two roommates swap turns only when the one asked says yes. Only the two of them see the ask.
6. **Your turn, not your fault.** A turn whose day went by is not sent to anyone. It is never shown, counted or named. All that is left of it is dust: one step for each in the last seven days, up to three (`dustOf`).
7. **A whole week.** When every turn of a week is done, and there were at least four (`WHOLE_MIN`), everyone in the household earns 10% more tickets from playing for seven days, the room shines and the dust is gone. One buff a week. It adds to what the ledger pays for plays (`PLAY_KINDS`), never to chores, gifts or purchases. Parts of a ticket are carried to the next play (`buffOn`).

The amounts are `household` in the reward table (`apps/api/src/platform/rewards.ts`). An operator can change them; the buff is never over 100% or seven days.

## 4. Photos

1. A photo of a chore is a wish, never a condition: a chore pays the same without one.
2. The phone makes it small (1600 pixels at most) before it is sent. The server keeps only the picture: place, time, camera and every other note in the file are dropped (`cleanPhoto`). A file that is not a whole JPEG is refused.
3. **Only people who live there now can open it.** Everyone else gets a 404, staff included, and no cache keeps it.
4. It is deleted seven days after it was taken, when its owner takes it off or moves out, or with their account. It cannot be opened past seven days even if the pass is late.
5. A roommate can give it a thumbs up.
6. A model on our own server may look at it ([UCOMPUTE.md](UCOMPUTE.md) §3b), only when `UCOMPUTE_VISION_MODEL` is set. It is not set today. It answers after the page does. A yes is one fixed line; a no is "Is that from October?". Neither changes what was paid. The photo is never sent to another company.

## 5. The shared room

One room for everybody, drawn by the dorm room's own code ([ROOM.md](ROOM.md)). Up to eight characters stand in it, apart from each other, clear of the furniture.

- Each person puts in what they own. The first visit here also opens their own room if they never have, so the starter pieces are there to bring. Only they can move it or take it out. A piece can stand here and in its owner's own room.
- The last floor or wallpaper laid is the one that shows.
- A piece put up for sale leaves the room. So does everything of somebody who moves out.
- Dust (§3.6) and shine (§3.7) are drawn over it.

## 6. Groceries and money

1. One shopping list. What was bought twice or more in 60 days and is not on the list is offered as a tap, six at most. A bought thing shows until the day ends and can be unticked.
2. A cost is what it was, which jar, how much (to $10,000), who paid and who it was for. It is split evenly to the cent. Each cost and each payback carries a key from the page, so a second press writes it once. A payback may be more than one cost can, since it settles many, and the last person living there can still write one down.
3. What everyone owes is worked out from all of it and shown as the fewest payments that settle it (`settleUp`). "Paid" is pressed by one of the two people in it.
4. Three jars, food, bills and fun, each with a monthly budget. They empty as the month's costs go in, and start over on the first.
5. **Afterclass never moves the money. It only keeps the count.** There is no pay button and no link to one.

## 7. The page

`/home`: the shared room is the picture at the top, with the week under it. Chores, groceries, money and roommates follow, two columns on a wide screen. A chore opens where it is. The page looks again every 30 seconds while it is open. `/home/room` is the room full screen, to decorate.

Words typed by a player (a chore, a thing to buy, a cost) are seen only by the household. There is no chat.

## 8. Limits

| What | Limit |
| --- | --- |
| Reads | 240 a minute |
| Changes | 90 a minute |
| Asks | 20 a day |
| Photos sent | 40 an hour, 600 KB each |
| Photos opened | 300 a minute |
| On the shopping list | 100 |

## 9. Counting

Campus counts only, in `daily_counters` under `household`: `moved_in`, `list_made`, `chore_done`, `three_in_week_one`, `week_whole`. No name and no amount of money is counted.

## 10. Tests

- `apps/api/src/platform/household-rules.test.ts`: every number above, the sharing, the swaps of a week, dust, the buff's arithmetic, settling up, the photo's metadata, and that a slipped turn is in nothing the page is sent.
- `apps/api/src/__tests__/platform-household.integration.test.ts`, against a real database: **a chore pays once, and only the household can open a photo**; two people ticking at once; moving in, out and deleting an account; the switch.
- `apps/web/src/platform/household.test.tsx`: every state of the page, the drawings, and that no state has a word of blame.
- `scripts/e2e-platform.mjs`: two roommates in two browsers, from the ask to settling up. The look check photographs the states; the layout walk fits them at every width.
