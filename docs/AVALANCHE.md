# Avalanche and the Daily Chain

> **This document owns Avalanche:** its rules, the practice bot, the Daily Chain puzzle and how an attempt is scored and counted. The endpoints are in `API.md` §12.6; the page is `FRONTEND.md` §9f; the table is in `DATABASE.md`. The engine is `packages/core/src/avalanche/index.ts`, shared by the page and the API.

Avalanche is Afterclass's mancala. It is a clean-room TypeScript port of the owner's Mancala-Solver (Java): its sowing rule and its one-turn solver. It is always on: it lives on the platform root at `/games/avalanche` rather than a game subdomain, sits on the homepage shelf, and is never the week's featured game (`GameSeed.path` in `@quad/config`).

## 1. The board and the rule

Fourteen cups, numbered as in the source: your pits are 1 to 6 along the bottom and your store is cup 7 on the right. The other side's pits are 8 to 13 across the top and its store is cup 0 on the left. Stones travel up the numbers, skipping the other side's store.

A pick lifts every stone in one of your pits and drops one in each cup after it. Where the last stone lands decides what happens:

| Last stone lands in | Then |
| --- | --- |
| Your store | You pick again |
| A pit that already had stones | Lift them all and keep sowing from there (the avalanche) |
| An empty pit | The turn is over |

There are no captures. A turn always ends: sowing only moves forward, and every lap drops a stone in your store.

**The two-player game** (practice) starts with four stones in every pit. It ends the moment either side's pits are all empty, as in the source. Here each side then banks what is left on its own side, so all 48 stones are counted; the source just compares stores. Most stones in your store wins.

## 2. The practice bot

`botPick`: minimax with alpha-beta over a number of picks (a free pick is a pick of its own). Easy reads 1 pick ahead, medium 3, hard 6. It scores a position by its store lead, and a finished game far above any lead. It is deterministic: equal picks go to the lowest pit, so a position always gets the same answer. It runs in the browser; nothing about practice is sent to the server or recorded.

## 3. The Daily Chain

One board per campus day, the same for everyone. The puzzle is the source solver's question: **one turn, bank as many stones as you can.**

- **The day** is the campus-local calendar day (`RETENTION.md` §1). The board is built from a hash of the date (`chainPuzzle`), so every campus on the same date plays the same board, a reload never changes it, and it is replaced at campus midnight.
- **The board.** Each of the 12 pits gets 1 to 7 stones, stores empty. A draw is kept only when its best line needs at least 3 picks and every complete turn banks at least one stone, so the best line is a real chain and every finished attempt counts as a play. Otherwise the next draw for that day is tried. A draw whose search would pass `CHAIN_BUDGET` (20,000 positions) is passed over the same way, so building a day takes milliseconds on the request path instead of seconds on the rare board that needs over a million.
- **The target** shown before you start is the most any turn can bank: the solver's optimum (`solveTurn`), found by exhaustive search. Once your own attempt is done the page also shows one line that reaches it.
- **One attempt.** Your first pick starts it, and picks are sent one at a time, so a reload resumes where you were instead of starting over. The attempt ends when a stone lands in an empty pit (or your side runs out). After that, every pick is refused. An attempt left unfinished at campus midnight stays unscored: the new day's board replaces it.

### 3a. Scoring: the server replays the picks

The player sends `{ day, index, pit }` for each pick, never a score. The server rebuilds the day's board, replays every stored pick plus the new one with the same engine (`replayChain`), and stores the result. A pick that is not a pit from 1 to 6, an empty pit, or a pick after the turn ended is refused and nothing is stored. Any score or other field in the request is ignored.

Picks for one attempt are stored under a row lock: `index` is the pick's place in the turn, so a retried request lands once and two tabs cannot both make pick 3. A retry of the same pick answers what is stored.

### 3b. What a finished attempt counts for

A finished attempt is one play (`recordPlay`, game `avalanche`, season `chain`, score = stones banked). So it goes on the day tally (`game_days`), moves the streak and pays any daily it completes (`RETENTION.md`), counts on the weekly and all-time **Daily Chain** scoreboard (`avalanche.chain`, signed-in players only), and is checked for achievements. It pays no tickets of its own.

### 3c. The day's list

The page lists today's finished attempts at your school, best first, ties sharing a rank (`rank`), with how many players have finished. Load-test accounts (`User.isSynthetic`) never appear and are never counted: the list query filters them, and their plays never reach the tally (`TESTING.md`). A player a staff member removed from `avalanche.chain` (or every board) is left off, and a block hides two players from each other, as on every scoreboard.

## 4. Sharing

A finished attempt has a **Share your result** button: the share sheet (or clipboard) with a short text and the player's invite link to Avalanche (`/r/CODE/avalanche`, which lands on this page). The text has one square per pick and a ten-square bar of how close the score came to the best. It shows no board and no picks, so it gives nothing away. A completed share counts once on the `chain` surface (`ANALYTICS.md` §13).

## 5. Limits

- The puzzle is the same on every campus on the same date. A player who has finished can tell someone the best line; the target is the solver's, so a perfect score is always possible and is not proof of anything.
- The engine runs in the browser, so a player could work the board out before picking. The server only guarantees the picks are legal and scored truthfully, once.
- A puzzle takes tens of milliseconds to build; the API keeps the last few days in memory.

## 6. Tests

- `apps/api/src/platform/avalanche.test.ts`: sowing against 132 cases and the solver against 41 boards produced by running the source Java unchanged (`avalanche.source-cases.json`); the solver against brute force on 200 random small boards; replay refusals; three months of daily puzzles (reachable target, 3+ picks, every turn banks); the share text; the two-player game and the bot (legal, deterministic, harder beats easier).
- `apps/api/src/__tests__/platform-avalanche.integration.test.ts`: the server replays picks and ignores a sent score, refuses illegal and out-of-order picks, one attempt a day, the old day's pick after midnight, the day tally and streak, a load-test account kept off the list and the tally, and a staff-removed or blocked player kept off the list.
