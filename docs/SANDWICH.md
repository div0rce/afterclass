# Fat Sandwich

Stack a taller sandwich than the cook beside you in 45 seconds. Food swings on a rope, a tap drops it, and every layer has real weight. A solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself.

It ships behind its registry entry (`sandwich`, `cadence: 'arcade'`) and is off until an operator turns it on.

**Related:** ADR-0048, ADR-0063, `RUNS.md` §9, `HOOKS.md` (`fixed.ladder`), `MOMENTS.md` §5.6, `LEADERBOARDS.md`
**Code:** `packages/sandwich/src/index.ts` (every rule and number), `packages/core/src/sandwich/cooks.ts` (who you play), `apps/web/src/platform/sandwich.tsx` (the page), `sandwich-scene.ts` (the counter), `sandwich-lesson.ts` (the first play), `scripts/sandwich/` (the food's shapes).

The rules are a package of their own, `@quad/sandwich`, because they carry a physics engine: `@quad/core` stands alone, and a page without a sandwich never loads it. They are held to the same purity as the core (`core-pure.test.ts`): no clock, no chance, nothing outside.

## 1. Dropping

The food swings over the sandwich and drops straight down. What counts is how far its middle lands from the middle of the layer under it. Bread is 44 wide.

| Where it lands | What happens |
|---|---|
| Within 2.4 of the middle | Dead center. It sits square, earns one grease (three at most) and adds to the run of clean drops |
| Further off | It lands where it was dropped, and the run of clean drops starts over |
| More than 55% of a width off | It misses and falls past the counter. Nothing to drop for 0.9 seconds |

**A run asks for more.** Each clean drop in a row takes 12% off the window, down to 1.1, and adds 7.5% to the rope's speed, up to 75% more. The rope also speeds up by itself, from 2.4 to 3.7, as the clock runs out. So nobody sits on a long run, and it is never impossible.

**Weight is real.** Layers put to one side lean, slide and come down. One that leaves the sandwich no longer counts.

## 2. Grease

Throwing grease puts it on the top layer of the other sandwich. The next thing landed there slides off and takes the greasy layer along, unless it lands dead center, which soaks it up. Grease runs off a bare slice and off a pressed layer. The cook throws it too, one at a time, every two to four and a half seconds while there is any.

## 3. Prizes

Three clean drops in a row win a prize, then four more, then five. The player picks which, and when. One is kept at a time.

| Prize | What it does |
|---|---|
| Press | An iron squashes the whole sandwich straight and flat. Nothing moves those layers again |
| Giant | The food on the rope becomes a giant burger, where it hangs. It counts as three and is easier to land on |
| Rush | For five seconds a clean drop counts as two, and the window is 30% wider. The rope does not slow |

## 4. The cooks

Seven by name, in `cooks.ts`. Each lets go a tenth sooner than the one before and aims closer to the middle. More layers than the cook at the bell beats them; as many does not.

**They do not run out.** Whoever beats The Owner meets The Owner 2, then 3, each quicker and steadier by a smaller step than the last, never perfect, for more rounds than a month has room for.

Beating one opens the next. The server decides both: which cook a run is against is dealt with its seed, and whether they were beaten is read off the server's own replay (`RUNS.md` §9). On the first of the campus month everybody starts again at the first cook. The best score stays. Why a ladder, and why it gives no advantage in play: ADR-0063.

### The special of the day

One rule is different each day, for the player and the cook alike (`SPECIALS`). The lobby says it under the game's name, and it is called out as a run begins. There is nothing more to press, and nothing of it stays on the screen.

| Special | What changes |
|---|---|
| Double grease | Every clean drop earns two |
| Prize day | The first prize takes two clean drops in a row, not three, then three, then four |
| Giant hour | Every tenth food is a giant burger |
| Thin stuff | Only cheese, lettuce, tomato and egg |
| Big fillings | Only steak, chicken, mozzarella sticks and fries: taller, so it tips sooner |
| Lunch rush | The rope starts at 3, not 2.4 |
| Steady hands | A run of clean drops no longer narrows the window |
| Slippery | Less than half the grip between layers |

- **It is the whole game's rule that day,** not a second mode. So there is as much to do after one round of it as on any day, and everybody on today's board played by the same rule.
- **Nobody has to invent or schedule one.** The campus day picks it (`specialOf`): the eight are shuffled, each comes once before any comes back, and never the same two days running. Adding one is a line in `SPECIALS`, what it changes, and its test.
- **None moves what a run comes to by much,** so a best from one day means something on the next. The test fails for one that does.

### Reasons to return

In `HOOKS.md` as `fixed.ladder` and `fixed.special`:

- **The next minute:** the result says how far off the best it was, and its big key is the next cook, or the same one again.
- **Tomorrow:** another special, and today's board starts empty.
- **This month:** seven cooks and then The Owner again and again, and a sandwich in the lobby that grows one layer for each beaten.

The feed card says who was beaten: "@ana beat Night Shift with 24 layers."

## 5. The same sum everywhere

The server plays the run again (`RUNS.md` §1), physics included, so a phone and the server have to agree to the last bit over 2,700 ticks. The engine is planck (Box2D in JavaScript). It uses nothing that could differ from one machine to the next, but for three functions: `Math.sin`, `Math.cos` and `Math.atan2`, which each browser rounds its own way.

`patches/planck@1.4.2.patch` gives it its own, made of `+ - * /` and `Math.sqrt`, right to twelve places. pnpm applies the patch wherever the packages are installed, and both Dockerfiles copy `patches/` before they install. **Updating planck means making the patch again, and raising `RULES.version`.**

A run is sixty ticks to the second, twice what other solo games use, because late in a run a clean drop is a window of a few hundredths. The server needs about 0.15 seconds to play one again, so it does it in slices and answers other requests in between (`runs.judgeGently`).

## 6. The look

2.5D pixels, seen from the corner. The food is drawn as solid shapes (`scripts/sandwich/food.mjs`) that `bake.mjs` lights from one side, grains and inks into one small sheet, `public/sandwich/food.png`. Nothing in it is a photo or came from anywhere else. After changing a shape:

```
node scripts/build-sandwich-art.mjs
```

The page draws that sheet on a 2D canvas, in cells of whole device pixels, about the same number across on every phone. Each plate has a bun with a face that goes by what just happened to its sandwich.

With reduced motion on, nothing shakes, pops or glides. The food still swings and falls, because that is the game.

## 7. The first play

The first time, Play opens a practice round on the real rules, from one fixed seed. It stops at the moment each thing is worth doing and waits for the player:

1. Tap now to drop it. (The food hangs dead center.)
2. Dead center earns grease. Throw it.
3. Dead center again. Tap.
4. Three in a row wins a prize. (One more tap.)
5. Pick your prize.
6. Most layers at the bell wins.

It ends on a key that starts a real run. It says "Practice", counts nowhere, can be skipped, and the "?" in the corner of the lobby plays it again. What it teaches is in `sandwich-lesson.ts`; raise its version, and the row in `scripts/how-tos.mjs`, when it teaches something new.

## 8. The page

- **Lobby:** the counter with two cooks at it, one key, this month's sandwich and who is next, the player's best and today's top five.
- **A run:** the two sandwiches side by side, both counts and the clock on top, and under the thumb the run of clean drops, the prizes and the grease. Anywhere on the counter drops the food. Leaving takes the Quit key.
- **The end:** both counts, how near the best, the place today, who is next. Nothing here leads to a shop (ADR-0047).

Keys, for a desktop: Space or the down arrow drops, G throws grease, 1 to 3 pick a prize.

A visitor's runs are practice, against a ladder their own page keeps until it is closed.

## 9. In the iPhone app

A Swift screen, `Sandwich.swift`: the lobby, the keys, the words, the sounds and the end of a run. The counter itself is this page's own code, packed into one file and run in the phone, because a run has to come to the same sandwich there as on the server ([IOS.md](IOS.md) §1n). After changing the rules, the lesson, the scene or the words of a round: `node scripts/ios/sandwich.mjs`.

## 10. Tests

- `apps/api/src/platform/sandwich-rules.test.ts`: every number above, the cooks from first to last, whole runs replayed to the same sandwich, old runs still scoring the same, and the patched engine.
- `apps/api/src/__tests__/platform-runs.integration.test.ts`: the ladder from the first cook to past the last, the feed card, and the first of the month.
- `apps/web/src/platform/sandwich.test.tsx`: the lobby a visitor, a student and a closed game get, what a result says, the faces, and the first play done step by step.
- `apps/web/src/platform/sandwich-art.test.ts`: the sheet is what the shapes draw.
- `scripts/e2e-sandwich.mjs`, walked by `scripts/e2e-platform.mjs`: the first play and then a run by thumb, a run by keyboard the server counts the same, and every screen from 320 wide to a desktop. It plays the same run beside the page, so the page is checked against the rules and not against itself.
- `apps/web/src/platform/native-sandwich.test.ts`: what the app carries is what the code makes, and a whole run in it comes to the same sandwich, touch for touch. `apps/ios/Checks/SandwichChecks.swift` does it again on a Mac.
- `apps/web/src/platform/first-play.test.ts`: the first play, start to finish, by somebody who does what each line says.
- The look check photographs three steps of the first play and five moments of a run (`scripts/look/sandwich.mjs`), each the same to the tick.
