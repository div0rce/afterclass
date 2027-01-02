# Last Bus

Shove through the crowd and get on before the doors shut. The line home is twelve stops long, and a new player is left behind at the third or fourth. What a run brings in buys upgrades, and the next run gets further. The first solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself.

It ships behind its registry entry (`bus`, `cadence: 'arcade'`) and is off until an operator turns it on.

**Related:** ADR-0048, ADR-0060, `RUNS.md`, `MOMENTS.md` §5.6, `FRONTEND.md` §9b-3
**Code:** `packages/core/src/bus/index.ts` (the rules), `packages/core/src/bus/line.ts` (the stops and the prices), `apps/web/src/platform/bus.tsx` (the page), `bus-gear.tsx` (the line and the upgrades on it), `bus-scene.ts` and `bus-places.ts` (the stop, in three.js, on `toon.ts`).

## 1. A stop

The stop is 700 wide and 1100 deep, the bus along one side. The player starts at the far end and walks toward the doors by themself. People in the way hold them up.

- **Swipe** to shove that way: harder for a longer swipe, no more than one every 17 ticks (0.57 seconds) before any upgrade.
- **Tap** once the doors are too narrow to walk through: ten taps for the last sliver, fewer while they are wider.

Doors take 4 seconds to shut once they start. Getting on banks the stop's points and brings the next bus. **Being left ends the run.**

### Who is waiting

| Who | What happens |
|---|---|
| Student | goes down with one shove |
| Professor | goes down, and everyone near stops to stare for a second |
| Coffee | spills it: a puddle the player slips on |
| Crutches | goes down, and it costs points |
| Athlete | shoves back the first time, goes down the second |
| Mascot | takes three shoves, and takes up room |
| Somebody on a scooter | crosses the stop, seen coming for just under a second, and knocks the player over unless shoved first |

Nobody is a real player, nobody is hurt, and everybody is back up in two seconds.

### Letting it out

Everything that goes wrong fills the stress bar: waiting behind somebody, a shove back, a slip, a scooter. So does every shove that lands. Once it is full and at least three people stand in front, the next swipe lets it out. The bus waits, the picture turns to what the player's own eyes see, and there are three seconds for one of three things, which come round in this order:

| Move | How | Best when |
|---|---|---|
| Scream | hold, then let go | the breath is full: later than that it runs out |
| Swing the bag | swipe left, then right | three swings, one each way |
| Charge | tap | as fast as a thumb goes |

It happens at most twice a stop. Doing nothing costs nothing: the moment passes and the run goes on.

### Points

| For | Points |
|---|---|
| Somebody on the floor | 10 |
| Somebody knocked down by somebody else | 15 more for the second in a chain, and 5 more again for each one after |
| The professor | 50 |
| A coffee | 15 |
| An athlete | 30 |
| Somebody on a scooter | 60 |
| A mascot | 100 |
| Crutches | −100 |
| Each second left when the player gets on | 5 |

A chain is one shove that sends people into people. Nobody counts twice at one stop, so shoving the same student over and over earns nothing. The numbers are `PTS`: one that scores an old run differently raises the rules' `version`, and a player's best is their best by the rules of today.

## 2. The line

Twelve stops, always in this order. Each has one thing the one before did not, said in a few words as the bus pulls in, and a place of its own to look at.

| Stop | What is different | Doors start to close after |
|---|---|---|
| Library | nothing yet | 12 s |
| Dining hall | coffee | 10.5 s |
| Gym | athletes | 10 s |
| Parking lot | rain: people slide further, and there are puddles | 9.5 s |
| Bike path | scooters | 9.5 s |
| Lecture hall | a crowd, professors in it | 9.5 s |
| Hill | the bus rolls and pulls up again halfway through | 9 s |
| Stadium | a mascot, and the crowd in the campus's color | 9 s |
| Station | the doors are at the other end | 8.5 s |
| Dorms | rain and scooters | 8 s |
| Finals | everybody has coffee, and the bus rolls | 7.5 s |
| Last stop | all of it | 7 s |

The names are ones any campus has. Somebody who rides it all is home.

**Today's run** is the plain one (`RUNS.md` §8): five stops taken from along the line, nothing brought, the same for everybody on a campus that day. It is the only one that is ranked.

## 3. The upgrades

Every run along the line in which anybody was shoved brings in coins: one for each 20 points, lost points too, 8 for each bus caught and 5 for turning up. Coins are spent on four things, five levels each:

| Upgrade | What it does | Prices |
|---|---|---|
| Arms | shoves harder and more often, and who goes down stays down longer | 25, 70, 160, 300, 480 |
| Bag | a shove reaches more people, a shove back hurts less, and some of the crowd give way | 30, 80, 180, 330, 520 |
| Shoes | walks faster, and gets up sooner after a slip | 35, 100, 220, 400, 640 |
| Nerve | stress fills sooner, comes out harder, and leaves the player quick for longer | 35, 90, 200, 360, 560 |

They show: a bigger bag, other shoes, bigger arms. A computer player with none never reaches the end of the line, each upgrade alone takes it further, and buying the cheapest as it goes it holds all of them after 16 to 20 runs. `bus-rules.test.ts` keeps the first two true.

Coins are not tickets. They can't be bought, given away or used anywhere else, they don't run out, and nothing refills by the hour (ADR-0060).

## 4. The page

The lobby is the stop with the computer going for a bus, the key, how far along the line the player has been, the upgrades with their prices, and today's run with its five best. Somebody who comes from a score in the feed is offered today's run first (`/bus?run=today`), because that is what the score was made on.

A run is the stop, a clock, the points and which stop it is, and the stress bar. One line by the thumb says what to do, one thing at a time. Words over the crowd are kept for what is worth saying: a chain, a professor, something that went wrong.

The first time somebody presses Play, the game teaches itself in a practice round first ([FRONTEND.md](FRONTEND.md) §9b-4, `bus-lesson.ts`): one real stop, by the real rules, with the clock stopped while it waits for a move. Six lines: shove, a crowd knocked into each other, a stress bar that fills, a breath to hold, a scream to let go, and the doors. It can't be lost, it counts nowhere, Skip goes straight on to the run, and its last key starts one. The "?" in the stage's corner plays it again.

A run cannot be left by accident ([FRONTEND.md](FRONTEND.md) §9h). Quit asks first and says what it costs: the coins of a run along the line, the score of today's run, nothing in practice. The run stands still under the question, and a breath or a key that was held is let go.

The result of a run along the line says how far it got, with the furthest yet marked, what it brought in, and the upgrades in place, with what the next one still takes. The result of today's run says the score, where it stands and the points that went with the bus. One big key plays the same kind again. Nothing on either links to anything that sells (ADR-0047).

A visitor can play all of it. Their coins and upgrades last as long as the page is open, and the result says so.

Keys, for a desktop: the arrows or WASD shove and swing, Space squeezes, charges, and holds a breath until it is let go.

With reduced motion on, the lobby's stop is one held moment and the camera does not shake, tilt or sweep. In a run people still fly, because that is the game.

## 5. Words

The route on the bus and the campus's color come from the tenant (`words.buses`), never from this game's code. A campus with none gets a bus with no letters.

## 6. The picture

Few people, drawn big, lit from one side, on a plain ground that is a different place at every stop: `bus-places.ts` is the ground, the sky and what stands behind the bus. People have faces only from the front, which the player sees in first person: mouths open. Whoever stands right against the player's eye is left out there. A scooter's path is marked on the ground before it comes.

## 7. Tests

`apps/api/src/platform/bus-rules.test.ts` (the numbers above, every stop and upgrade, and a hundred seeds replayed to the same state), `apps/api/src/__tests__/platform-runs.integration.test.ts` (a run from deal to board to the feed), `platform-gear.integration.test.ts` (coins earned, spent, and never twice), `apps/web/src/platform/bus.test.tsx` (the lobby a visitor, a student and a closed game get, the shelf, what the page asks for, and a swipe as the rules take it), `first-play.test.ts` (the lesson played by somebody who does what it says, and by somebody who only reads), `scripts/e2e-bus.mjs` (the practice round through to a real run, a visitor's run, an upgrade bought and kept, a scream, and today's run scored), `scripts/in-play/bus.mjs` (every way out of both runs and the practice round) and the look check's lobby, first play, scream and result screens.
