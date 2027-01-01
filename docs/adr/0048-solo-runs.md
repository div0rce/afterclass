# ADR-0048: Solo Runs: the Server Plays the Run Again

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (the campus games, 2027-01-01) · **Linked docs:** ADR-0015, ADR-0047, `docs/RUNS.md`, `docs/LAST_BUS.md`, `docs/PRIVACY.md`

## 1. Context

Afterclass is getting short games one player plays alone for a score, Last Bus first. A score goes on a board and into the feed for others to beat, so it has to be believed. A phone that says "I scored 9,000" proves nothing, and a game with thirty ticks to the second cannot ask the server about each one.

## 2. Decision

1. **The phone sends what the player did, never a score.** The server deals a seed, and the phone answers with a log of touches.
2. **The server plays the run again** from that seed and that log, on the same rules in `@quad/core`, and the score it gets is the score.
3. **The rules are whole ticks and plain arithmetic**, so two engines cannot disagree. They read no clock and no outside randomness.
4. **One run, one score.** A run is dealt to one account, lives 30 minutes and is finished once. It cannot come back sooner than it takes to play.
5. **A visitor's run is practice.** It is never sent, and the page says so.
6. **No result is decided before a run, and a score never leads to an offer to buy** (ADR-0047).
7. **One table and one set of routes for every solo game.** A new game is its rules, its page and a line in each list.

## 3. Consequences

+ An impossible score cannot be sent, and a doubted one can be replayed while its log is kept.
+ The next solo game needs no table and no route.
− The rules run twice, so a change to them has to raise their version, and a run dealt before a deploy that did so is refused.
− A program that plays well still gets a good score. Staff can take a player off a board.

## 4. Alternatives Considered

- **Trust the phone's score within limits:** rejected. Any limit loose enough for the best player is a score anybody can send.
- **Play on the server over a socket, as head-to-head matches are:** rejected. It makes a one-person game wait for the network.
- **A table for each game:** rejected; they would differ by name only.

## 5. Affected Docs / Contracts

New `@quad/core` modules `runs` and `bus`. New table `solo_runs` (migration `20270306090000_solo_runs`, additive). New routes under `/api/v1/runs/:game`. New visit action `run.play`. New board `bus.best`. `RUNS.md`, `LAST_BUS.md`, `API.md`, `DATABASE.md`, `FRONTEND.md`, `MOMENTS.md`, `LEADERBOARDS.md`, `ANALYTICS.md`, `PRIVACY.md` and `/privacy`.

## 6. When to Revisit

- A solo game whose rules are too heavy to replay in a request.
- Scores that only a program could make.

## Document Control

- **Path:** `docs/adr/0048-solo-runs.md` · **Acceptance:** ☑ no route takes a score ☑ a run counts once, two sends at the same moment included ☑ the result screen has no link that sells ☑ tests in `apps/api/src/platform/runs-rules.test.ts`, `bus-rules.test.ts`, `apps/api/src/__tests__/platform-runs.integration.test.ts` and `apps/web/src/platform/run-client.test.ts`.
