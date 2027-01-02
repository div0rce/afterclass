# Drunk Deadline

It's 11:57. Submit it. A homework assignment, two arms that don't listen and a head that won't stay up. One round is 90 seconds, played alone for a score. A solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself and who may see it.

It ships behind its registry entry (`deadline`, `cadence: 'arcade'`, `adults: true`) and is off until an operator turns it on.

**Related:** ADR-0050, ADR-0048, `RUNS.md`, `MOMENTS.md` §5.6, `PRIVACY.md`, `IOS.md`
**Code:** `packages/core/src/deadline/index.ts` (every rule and number), `apps/web/src/platform/deadline.tsx` (the door), `deadline-game.tsx` (the page), `deadline-scene.ts` (the desk, drawn on a 2D canvas), `deadline-cover.tsx` and `adult-covers.tsx` (the arcade cover, which `arcade-shelf.tsx` finds a place for), `apps/api/src/platform/adults.ts` (who may see it).

## 1. What it never shows

The character is simply a mess at midnight. There is **no drink, no bottle and no party** in the picture or the words, and nobody gets ahead by drinking. A drawing or a line added later keeps to that. A rules test reads the words.

## 2. A round

The desk is 800 wide and 1420 deep, seen over the student's shoulder. The laptop's clock runs from 11:57:00 to midnight, twice as fast as a real one.

**Each thumb moves one arm**, the one on its own side. The hand follows loosely and overshoots. Letting go brings it down, flat, wherever it is by then, and it lies there for half a second. **The head sinks by itself**, sooner as the night goes on. A tap lifts it. On the keyboard it types nonsense, and takes three taps to get up.

| Step | What to do | What goes wrong |
|---|---|---|
| Open the laptop | One hand holds a front corner, the other drags the lid up | With nothing holding the base the lid barely moves. Let go and it falls |
| Write one sentence | Any eight keys. Nobody reads it | Between two keys is both of them, and the sentence is no longer clean |
| Find the class page | One of six tabs, in a new order each round | A wrong one is open for 1.5 seconds |
| Drag the file into the box | Pick it up, let go over the box | It slides away when dropped, and the box drifts from side to side |
| Press Submit | Bring a hand down on it | |

A hand let go of on the corner stays there for six seconds before it slips, so one thumb, or a mouse, can open the laptop alone. The quit question takes both hands off the desk the same way, as two lifted fingers, before it stops the clock (`handsOff` in `deadline-hands.ts`, held by `deadline-hands.test.ts`): the hand on the corner starts its six seconds, the lid falls, a file is dropped and a hand in the air comes down.

**Midnight.** The first time the clock runs out there is one more go: the email. Words drift past for 15 seconds and five of them make it. "Sorry" is worth 3, "please", "professor" and "extension" 2, "laptop" and "tomorrow" 1. "Bro" costs 3, and the others cost 1 or 2. Five or more in all is a yes, and 20 more seconds on the step the player was at (or the next, for somebody who never got the laptop open). Anything less is a no, and the round is over.

## 3. Points

| For | Points |
|---|---|
| It went in | 100 |
| Each second left | 10 |
| A clean sentence | 150 |
| Never a face on the keyboard | 150 |

A round that was never submitted scores nothing. The numbers are `PTS`, and one that scores an old round differently raises the rules' `version`.

## 4. The page

The lobby is the desk with somebody passable at it, the key, today's top five and the player's best. A round is the whole screen: the desk, the student's face beside the clock, and one short line by the thing to touch. It is in play until its result ([FRONTEND.md](FRONTEND.md) §9h): the way out is "Quit" on the clock's plate, which asks first and says "This round is not scored.", and the round stands still while it asks. The line changes as the player does it, so there is no page of rules.

The last twenty seconds turn the clock's plate gold. Nothing flashes, nothing turns red and the screen never counts down at anybody. Falling asleep darkens the edges of the room.

The result says when it went in or what got you ("You were 2 keys short."), what the score is made of and where it stands today. Again is one press, and so is the next game. It links to nothing that sells (ADR-0047).

Keys: W A S D move the left hand and E lets it go; the arrows and Enter are the right; Space taps the head. With reduced motion on, the lobby is one held picture, and nothing shakes, sways or flies. Sound is the same switch as the feed's, and is on the round's top bar.

## 5. Who may see it

Only a player who has said they are 18 or over (`adultAttestedAt`, `PRIVACY.md`), and the server decides on every request (ADR-0050).

| Who asks | What they get |
|---|---|
| Signed out | A door that says "18 and over" and how to sign in |
| Never said | The same door, asking. The answer is the one on the account, used everywhere |
| Under 18 | The same door, and the rest of the arcade |
| The iPhone app, whoever asks | Nothing is open. Its App Store age answers have to declare alcohol references first |
| 18 or over | The game |

None of the first four is shown the game's name or sent its picture, a score or the page's code. The name itself can be read in the site's own list of games and on `/privacy`, which ADR-0050 §3 accepts. The arcade, the boards, the feed, profiles and friends' "last played" leave it out for them too (`adults.ts`), and so do the feed's cards on how a try ended, also for a player whose answer changed since. The page is not in a search engine and has no link card.

## 6. Words

"@ana submitted at 11:59:58. Nobody read it." is the feed card. Its clock comes from the server's copy of the round. The class on the laptop is History 101 at every campus.

## 7. Tests

- `apps/api/src/platform/deadline-rules.test.ts`: every number above, and a hundred seeds replayed to the same state.
- `apps/api/src/__tests__/platform-deadline.integration.test.ts`: **an account that hasn't said 18 or over never gets the page or a round**, and is not told of the game by any other route; faked, early, repeated and borrowed rounds are refused.
- `apps/web/src/platform/deadline.test.tsx`: the door each of them meets, what every line says, and the cover.
- `scripts/e2e-deadline.mjs` (in `pnpm test:e2e:platform`): the whole visit in a browser, a round by mouse, one by keyboard and one lost.
- The look check photographs the door, the lobby, every step and both results, on a phone and a desktop (`scripts/look/deadline.mjs`).
