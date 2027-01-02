# Drunk Deadline

It's 11:57. Submit it. A homework assignment, two arms that don't listen and a head that won't stay up. One round is 90 seconds, played alone for a score. A solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself and who may see it.

It ships behind its registry entry (`deadline`, `cadence: 'arcade'`, `adults: true`) and is off until an operator turns it on: `{ "deadline": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE` for the site, and `"app": true` beside it for the iPhone app as well. In the app it is called **Deadline** (ADR-0062).

**Related:** ADR-0050, ADR-0062, ADR-0048, `RUNS.md`, `MOMENTS.md` §5.6, `PRIVACY.md`, `IOS.md`
**Code:** `packages/core/src/deadline/index.ts` (every rule and number), `apps/web/src/platform/deadline.tsx` (the door), `deadline-game.tsx` (the page), `deadline-scene.ts` (the desk, drawn on a 2D canvas), `deadline-nights.tsx` (the five nights in the lobby), `deadline-lesson.ts` (the practice round), `deadline-cover.tsx` and `adult-covers.tsx` (the arcade cover, which `arcade-shelf.tsx` finds a place for), `apps/api/src/platform/adults.ts` (who may see it).

## 1. What it never shows

The character is simply a mess at midnight. There is **no drink, no bottle and no party** in the picture or the words, and nobody gets ahead by drinking. A drawing or a line added later keeps to that. A rules test reads the words, and another reads every file of the iPhone app and of the game's page for "drunk".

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

### One thing is wrong each night

The five come in turn, a day each, and everybody on campus has the same one. The server picks it with the seed (`RUNS.md` §1).

| Night | What is wrong | What to do |
|---|---|---|
| `cat` | A cat lies on four of the keys. A hand on it types nothing, and it moves. It moves by itself every 5 seconds | Type around it |
| `dark` | The power goes for 3 seconds in every 7. It fades and never flashes | Each hand holds a small light |
| `fan` | A fan blows for 2 seconds in every 4, one way and then the other. It pushes the hands and a loose file | Lean into it |
| `tabs` | Two tabs trade places every 2.5 seconds | Aim where it is now |
| `phone` | "MOM" rings for 5 seconds, and again 12 to 14 seconds later. The hands swing wider while it does | Slap it quiet |

The email after midnight is the same on every night.

## 3. Points

| For | Points |
|---|---|
| It went in | 100 |
| Each second left | 10 |
| A clean sentence | 150 |
| Never a face on the keyboard | 150 |

A round that was never submitted scores nothing. The numbers are `PTS`, and one that scores an old round differently raises the rules' `version`. Version 2 brought the five nights.

## 4. The page

The lobby is the desk with somebody passable at it, the key, what is wrong tonight, today's top five and the player's best. The five nights stand in a row: tonight's is lifted, and one handed in this month has its color and a check (`RunHome.nights`, from stored runs). A round is the whole screen: the desk, the student's face beside the clock, and one short line by the thing to touch. The line changes as the player does it, so there is no page of rules.

The first Play is a practice round (`FRONTEND.md` §9b-4), and the "?" in the corner of the lobby plays it again. It is the real desk with nothing wrong at it: the coach says six things, one at a time, each done before the next is said. Hold the corner, pull the lid up, slap a key, lift the head, open the class page, hand it in. The sentence takes four keys, the head sinks once and stops short of the keys, and the clock waits at every step, so it can't be lost (`deadline.PRACTICE`). It is sent nowhere. Its last key starts a real round. The coach's card never lies on the thing it asks for. Raise the version in `deadline-lesson.ts`, and the row in `scripts/how-tos.mjs`, when it teaches something new.

A round is in play until its result ([FRONTEND.md](FRONTEND.md) §9h): the way out is "Quit" beside the clock, which asks first and says "This round is not scored.", and the round stands still while it asks. In the practice round Skip is the way out, and so is the browser's Back.

The last twenty seconds turn the clock's plate gold. Nothing flashes, nothing turns red and the screen never counts down at anybody. Falling asleep darkens the edges of the room.

The result says when it went in or what got you ("You were 2 keys short."), what the score is made of, where it stands today, how far the next player on today's board is ahead, and what is wrong tomorrow. Again is one press, and so is the next game. It links to nothing that sells (ADR-0047).

Keys: W A S D move the left hand and E lets it go; the arrows and Enter are the right; Space taps the head. With reduced motion on, the lobby is one held picture, and nothing shakes, sways or flies. Sound is the same switch as the feed's, and is on the round's top bar.

## 5. Who may see it

Only a player who counts as 18 or over (past the line, and never said under 18; `PROFILES.md` §5a), and the server decides on every request (ADR-0050).

| Who asks | What they get |
|---|---|
| Signed out | A door that says "18 and over" and how to sign in |
| Not past the 18 and over line yet | The line, before any page opens (`FRONTEND.md` §9b). Asked here directly, the door, with a key to the line |
| Under 18 | The same door, and the rest of the arcade |
| The iPhone app, whoever asks, without its own switch | Nothing is open |
| 18 or over | The game |

The app's switch is turned on only once its App Store age answers declare alcohol references (ADR-0062 §2.5).

None of the first four is shown the game's name or sent its picture, a score or the page's code. The name itself can be read in the site's own list of games and on `/privacy`, which ADR-0050 §3 accepts. The arcade, the boards, the feed, profiles and friends' "last played" leave it out for them too (`adults.ts`), and so do the feed's cards on how a try ended, also for a player whose answer changed since. The page is not in a search engine and has no link card.

## 6. Words

"@ana submitted at 11:59:58. Nobody read it." is the feed card. Its clock comes from the server's copy of the round. The class on the laptop is History 101 at every campus.

## 7. Tests

- `apps/api/src/platform/deadline-rules.test.ts`: every number above, each night's trouble, that every night can be handed in, and a hundred seeds replayed to the same state.
- `apps/api/src/__tests__/platform-deadline.integration.test.ts`: **an account that doesn't count as 18 or over never gets the page or a round**, and is not told of the game by any other route; faked, early, repeated and borrowed rounds are refused; a campus is dealt one night, the next day the next, and a night is marked only by a round that went in; the app has the game only with its switch, as Deadline.
- `apps/web/src/platform/deadline.test.tsx`: the door each of them meets, what every line says, and the cover.
- `apps/web/src/platform/deadline-lesson.test.ts` and `first-play.test.ts`: the practice round start to finish by a player who does what it says, two minutes of one who does nothing, and that the coach points beside what it asks for and never at it.
- `scripts/e2e-deadline.mjs` (in `pnpm test:e2e:platform`): the whole visit in a browser, the practice round through to a real one, a round by mouse, one by keyboard and one lost, then the same account in the iPhone app with the switch off and on.
- The look check photographs the door, the lobby, each line of the practice round, every step, both results and each of the five nights, on a phone and a desktop (`scripts/look/deadline.mjs`).
