# ADR-0063: A Ladder of Cooks: What Fat Sandwich Keeps From One Run to the Next

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner · **Linked docs:** ADR-0015, ADR-0044, ADR-0047, ADR-0048, `docs/SANDWICH.md`, `docs/RUNS.md`, `docs/HOOKS.md`

## 1. Context

A solo game gives a score and a place on today's board. That is a reason to go again for the few at the top, and a weak one for everybody else. Fat Sandwich is played against a computer cook, so there is something nearer to beat than a stranger's best: the next cook.

What a player keeps between runs can change how the next one plays. That is worth writing down before it is built, because it is where a game can start to sell an advantage or to punish somebody for a day off.

## 2. Decision

1. **Seven cooks, each a little better than the last, and no end to them.** Beating one opens the next. Past the seventh the same cook comes back a little better each time, by smaller and smaller steps. A loss costs nothing and the same cook is there again.
2. **The server says which cook, and whether they were beaten.** The rung is dealt with the seed and the win is read off the server's replay. A page asks for a run, never for a cook.
3. **Progress makes the game harder and never the player stronger.** Nothing earned on the ladder helps in a run, so today's board compares like with like but for the cook.
4. **It starts over with the campus month, for everybody, and the page says so.** It is not taken away for staying out, and nothing counts down. The best score stays.
5. **It pays nothing and sells nothing.** No tickets, no skipping a cook, no second chance for money (ADR-0015, ADR-0047).
6. **One rule is different each day, for everybody and for the cook too.** It is the whole game's rule that day and not a second mode, it is picked by the campus day from eight that are written and tested, and it is announced, never counted down to. Every run still gets its own seed.
7. **The ladder and the rule of the day belong to solo runs, not to this game.** Two columns on `solo_runs`, `rung` and `cleared`, and two optional parts of a game's rules (`RUNS.md` §9 and §10). The next game that wants one writes no table.

## 3. Consequences

+ Everybody has a next thing to do that is within reach, whatever the board looks like.
+ The ladder cannot be faked: it is the same replay as the score.
− A player on a later cook has more grease thrown at them, so the same hands score a little lower. The board does not correct for it.
− The specials are not all equally hard. They are held to within a band, and a best made on a generous day is a little easier to have made.
− Eight specials come round about every eight days. More have to be written if players tire of them.

## 4. Alternatives Considered

- **A special as a round of its own beside the ladder:** rejected. Once played there is nothing left of it that day, and it needs a second board and a second key.
- **One shared seed for the day:** rejected. One player's log would score the same for anybody who sent it.
- **A menu to fill,** foods unlocked by playing: rejected for now. It brings players back to collect, not to play better.
- **Better tools between runs:** rejected. It makes today's board a measure of time spent.

## 5. Affected Docs / Contracts

Migration `20270318090000_solo_run_ladder` (additive). `RunDeal.rung`, `RunHome.rung` on `/api/v1/runs/:game`, only for a game with a ladder. `RunDeal.day`, `RunHome.day` for a game with a rule of the day. Hooks `fixed.ladder` and `fixed.special`. `SANDWICH.md`, `RUNS.md`, `HOOKS.md`, `API.md`, `DATABASE.md`, `PRIVACY.md` and `/privacy`.

## 6. When to Revisit

- Most players stop at the same cook.
- A second game wants progress that changes what the player can do. That is another decision than this one.

## Document Control

- **Path:** `docs/adr/0063-a-ladder-of-cooks.md` · **Acceptance:** ☑ no route takes a rung ☑ a lost run opens nothing ☑ a new month starts at the first cook and keeps the best ☑ tests in `apps/api/src/__tests__/platform-runs.integration.test.ts` and `apps/api/src/platform/sandwich-rules.test.ts`.
