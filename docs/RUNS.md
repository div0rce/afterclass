# Solo Runs

A solo run is a game one player plays alone, in about a minute, for a score others can believe: play, see the score and today's place, go again. This doc covers what every such game shares; each game's own rules have a doc of their own. The first is Last Bus (`LAST_BUS.md`). Drunk Deadline (`DEADLINE.md`) is the second, and is dealt only to an account that counts as 18 or over (ADR-0050). Eyes Down (`EYES_DOWN.md`) and Fat Sandwich (`SANDWICH.md`) are the others.

Each game stays behind its registry entry (`cadence: 'arcade'` in `packages/config/src/platform.ts`). The entry has no `enabled`, so a game is off until an operator turns it on in `AFTERCLASS_GAMES_FILE` (`{ "bus": { "enabled": true } }`). Off, its page says so and its routes refuse.

**Related:** ADR-0048, ADR-0060 (upgrades), `MOMENTS.md`, `LEADERBOARDS.md`, `SECURITY.md`
**Code:**
- `packages/core/src/runs/index.ts`: the clock, the dice, the log, the replay and the verdict. Pure.
- `packages/core/src/<game>/index.ts`: one game's rules, as `runs.RunRules`. Pure.
- `apps/api/src/platform/runs.ts`: the routes, today's board, the sweep.
- `packages/db/src/platform/runs.ts`: storage.
- `apps/web/src/platform/run-client.ts`: a page's side of a run.

## 1. Why a score can be believed

The server deals a seed. The phone plays it and sends back what the player did and when, never a score. The server plays the same seed with the same touches and reads the score off its own copy.

So the rules are a fixed-step machine: `step` moves it one tick, thirty to the second (a game that needs finer ones names its own `tps`), and nothing in it reads a clock or a random number of its own. Every engine has to round every sum alike, so arithmetic is `+ - * /` and `Math.sqrt`. `Math.sin`, `Math.pow` and `Math.hypot` are left to each engine and are never used. A game that brings a library brings one that keeps to this, patched if it has to be (`SANDWICH.md` §5).

A game can be different each day. Its rules say how many kinds of night it has (`nights`), the server deals a seed whose remainder is today's (`nightOf` and `seedFor` in `packages/core/src/runs`, on the campus's own day), and the rules read the night off the seed. The replay needs nothing else. Drunk Deadline has five.

What this does not stop: a program that plays well. It has to play the seed it was dealt in the time the run takes, so the most it gets is a good score, never an impossible one.

## 2. The verdict

`runs.judge` takes a run as dealt and the log as it arrived. It is refused, with the reason in `details.reason`, when it is:

| Reason | When |
|---|---|
| `version` | the rules changed since it was dealt |
| `late` | it was dealt more than 30 minutes ago |
| `log` | it is not whole numbers in order, or has more touches than the game allows |
| `unfinished` | the game was not over when the log ended |
| `early` | it came back sooner than it takes to play (less 1.5 seconds for clocks that disagree) |

The server plays a run again in slices and answers other requests in between (`judgeGently`), so a game that is heavy to replay holds nobody up.

A refused run is not stored as a score, and can be sent again. A run counts once: the row is finished only if it was not finished already, so two sends at the same moment are one score.

## 3. The page

`Solo` in `run-client.ts` asks for the seed, steps the game to the frame's time, writes down each touch that did something, and sends the log when the run is over. A page that was out of sight for more than a quarter of a second waits where it was. A run on its clock is a round in play ([FRONTEND.md](FRONTEND.md) §9h): the page shows one Quit key that asks first and says "This run is not scored.", and the run waits while it asks (`solo.hold`). A score that did not get through is kept on the page and can be sent again.

A visitor plays the same game with a seed of the page's own. That is practice: nothing is sent, and the page says it is not counted. Its quit says so too: "Practice. It counts nowhere."

## 4. What a finished run does

1. `recordPlay`, once for each run: streak, points and top played.
2. `scored`, which makes a `beat` moment for the feed (`MOMENTS.md`) when the run is the player's best of the day, and decides any try this player had open in the game. A try is decided by the first run dealt after it was taken.
3. The answer: the score, the player's best before it, and where they stand today.

No tickets are paid for a score, and a result never leads to a shop.

## 5. Boards

- **Today**, in the game's lobby: each player's best run of the campus day, five rows. The campus's one run of the day counts for the day it was dealt, though it ends after midnight. Players a board may not show are left out (`LEADERBOARDS.md`), and so is anybody the reader has blocked or been blocked by.
- **`<game>.best`**, with the other boards while the game is on: each player's best run, this week and all time. Today and this week count only runs by the rules as they are now; a score made by older rules stays on all time. Staff remove a player from it as from any board, and then they have no place today either.

## 6. Storage

`solo_runs`: one row for each run: the player, the game, the seed, the rules' version, when it was dealt and ended, the campus day, the score and the log, and in a game with a ladder (§8) its rung and whether it was beaten. A player has one run of a game out at a time, and dealing another deletes the last.

- A run nobody finished is deleted after an hour.
- The log is dropped after seven days. The score stays while the account does, because the boards are read from these rows.
- Deleting an account deletes its rows.

`solo_progress`: one row for each player and game with a shop: what they earned, the upgrades they hold and how far they got (§8).

## 7. Adding a solo game

1. Write its rules in `packages/core/src/<game>/` as `runs.RunRules`, with tests that pin its numbers and replay a hundred seeds to the same state. A change that scores an old log differently raises `version`.
2. Add it to `GAMES` with `cadence: 'arcade'` and a `path`; to `RUN_RULES` in `apps/api/src/platform/runs.ts`; to `BOARDS` in `scores.ts` (`runBoard`); to `SURFACES`; and give it its words in `moments` and its place in `feed/words.ts`. The feed card is made from `RUN_RULES`.
3. Build its page on `run-client.ts`, and its picture on `toon.ts` if it is drawn in three.js.
4. Put `<NextGame after="<id>" />` under its result, and its upgrades' words in `GEAR_WORDS` if it has a shop (§11).
5. Add it to `apps/api/src/__tests__/platform-runs.integration.test.ts`, to `scripts/e2e-games.json`, and to the look check.
6. A game for adults also says `adults: true` in `GAMES`. That alone keeps it off the public arcade, the boards, the feed, and profiles for everybody who does not count as 18 or over, and every route in §1 and §2 refuses them (ADR-0050). Its cover goes in `adult-covers.tsx`, not `covers.tsx`, and its page is a door that loads the game as a file of its own. The iPhone app has it only with a switch of its own (`"app": true`) and can call it something else (`appName`, ADR-0062). It stays out of `e2e-games.json`: its own walk and its look flows turn it on while they run.

## 8. Upgrades

A game can have a **shop**: upgrades a player earns by playing it (ADR-0060). It says so with `shop` in its `RunRules`: each upgrade with the price of every level, what a finished run brought in, and how far it got. Then it has two kinds of run.

| | Plain | Kit |
|---|---|---|
| The player brings | nothing | the upgrades they hold |
| The seed | one a campus a day, the same for everybody | its own |
| Boards, today's five and "beat this" cards | yes | never |
| Earns | nothing | what the game's `earned` says |

- **The server says what a run was played with.** It reads the upgrades when it deals the run and keeps a copy on it, and the replay uses that copy. A page never says what it owns, and an upgrade bought halfway changes the next run.
- **What is left to spend is not stored.** It is what was earned less the price of what is held, so the two cannot drift. What a run earned is added in the same transaction that finishes it, so a run pays once.
- **Nothing here is ever sold.** Tickets, money, an ad or a friend buy no upgrade, no coin and no extra run, and no reward is random.
- A day's seed is signed with the site's secret, so nobody can work out tomorrow's from this code.
- A visitor can play both kinds as practice. Nothing is kept.

## 9. A ladder

A game can have rungs to climb (ADR-0063): its rules name how many (`rungs`), `start(seed, { rung })` sets one up, and `cleared(state)` says whether a finished run beat it. Fat Sandwich has one.

- **The server deals the rung** with the seed: one past the highest this player has beaten in the game this campus month. With all of them beaten, the last one is dealt again (Fat Sandwich has more than a month has room for, so nobody gets there). No route takes a rung from a page.
- **The server decides the win**, from the same replay that gives the score, and keeps both on the run (`rung`, `cleared`).
- `RunHome.rung` is how many are beaten this month and `RunDeal.rung` the one this run is on. A game without a ladder has neither.

## 10. A rule of the day

A game can play by one different rule each day (`daily: true` in its rules): `start(seed, { rung, day })` is told the campus day and sets the rule up from it, so there is nothing to schedule and nothing to store.

- **The day is the one the run was dealt on.** `RunDeal.day` names it, and the server works it out again from `began_at` when it judges the run, so a run over midnight is scored by the rule it was played under and stays on that day's board and in that month's ladder.
- `RunHome.day` lets the lobby say the rule before a run. A visitor's practice uses the day on their own phone.
- **The seed is never shared.** Every run is dealt its own: with one seed for a whole day, one player's log would score the same for anybody who sent it.

## 11. What the feed says about a run

A game of runs is read from its own `RunRules`, so a new one needs no code here (`runTurn` in `apps/api/src/platform/turns.ts`, [FEED.md](FEED.md) §7.15). Nights come first: tonight's trouble, unless it is beaten. Then a ladder: the next rung this month, and today's special. Then a shop: an upgrade they have the coins for, else today's ranked run if it is not played, else the nearest upgrade and what is missing. An upgrade with no words in `GEAR_WORDS` is never named. A game with none of these is offered by its tagline.
