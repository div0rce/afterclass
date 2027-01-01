# Last Bus

Get through the crowd and onto the bus before the doors shut. One thumb, about a minute, as many as five buses. The first solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself.

It ships behind its registry entry (`bus`, `cadence: 'arcade'`) and is off until an operator turns it on.

**Related:** ADR-0048, `RUNS.md`, `MOMENTS.md` §5.6, `FRONTEND.md` §9b-3
**Code:** `packages/core/src/bus/index.ts` (every rule and number), `apps/web/src/platform/bus.tsx` (the page), `bus-scene.ts` (the stop, in three.js, on `toon.ts`).

## 1. A bus

The stop is 800 wide and 1250 deep, the bus along one side. The player starts at the far end and walks toward the doors by themself. People in the way hold them up.

- **Swipe** to shove that way: harder for a longer swipe, no more than one every 0.4 seconds.
- **Tap** once the doors are too narrow to walk through: ten taps for the last sliver, fewer while they are wider.

The first bus's doors start to close after 20 seconds and are shut at 25. Each bus after it is 3 seconds quicker. The crowd starts at 34 and grows by 6 a bus, and some of them get on too.

Getting on banks the bus's points and brings the next bus. **Being left ends the run, and the points made on that bus go with it.** Points from the buses before it stay. After the fifth bus the run is over and everything is banked.

## 2. Who is waiting

| Who | How many | What happens |
|---|---|---|
| Student | the rest | goes down with one shove |
| Professor | 1 | goes down, and everyone near stops to stare for a second |
| Coffee | 3 | spills it: a puddle the player slips on |
| Crutches | 1 | goes down, and it costs points |
| Athlete | none on the first bus, one more on each after | shoves back the first time, goes down the second |

Nobody is a real player, nobody is hurt, and everybody is back up in two seconds.

## 3. Points

| For | Points |
|---|---|
| Somebody on the floor | 10 |
| Somebody knocked down by somebody else | 15 more for the second in a chain, and 5 more again for each one after |
| The professor | 50 |
| A coffee | 15 |
| An athlete | 30 |
| Crutches | −100 |
| Each second left when the player gets on | 5 |

A chain is one shove that sends people into people. Nobody counts twice on one bus, so shoving the same student over and over earns nothing. The numbers are `PTS` and `packages/core` is where they change: one that scores an old run differently raises the rules' `version`.

## 4. The page

The lobby is the stop with the computer going for a bus, the key, today's top five and the player's best. A run is the stop, a clock, the points and which bus it is. One line says "Swipe to shove" until the first shove, and another says to tap when the doors have to be squeezed through.

The result says the score, what it was made of, where it stands today, and, for a player who was left, the points that went with the bus. Its one big key plays again. It links to nothing that sells (ADR-0047).

Three picture cards say what the game is the first time a player opens the lobby, and wait behind "?" after that.

Keys, for a desktop: the arrows or WASD shove, Space squeezes.

With reduced motion on, the lobby's stop is one held moment and the camera does not shake. In a run people still fly, because that is the game.

## 5. Words

The route on the bus and the campus's color come from the tenant (`words.buses`), never from this game's code. A campus with none gets a bus with no letters.

## 6. Tests

`apps/api/src/platform/bus-rules.test.ts` (the numbers above, and a hundred seeds replayed to the same state), `apps/api/src/__tests__/platform-runs.integration.test.ts` (a run from deal to board to the feed), `apps/web/src/platform/bus.test.tsx` (the lobby a visitor, a student and a closed game get, and a swipe as the rules take it), `scripts/e2e-platform.mjs` (a visitor practises and a student's run is scored) and the look check's result screen.
