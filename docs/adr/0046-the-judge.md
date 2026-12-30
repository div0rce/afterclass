# ADR-0046: The Judge: Experiments That Start, Read and Settle Themselves

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0022, ADR-0023, ADR-0045, `EXPERIMENTS.md` ("Read by the judge"), `FEED.md` §7.3, `DATABASE.md`, `API.md`

## 1. Context

Four experiments change what players see: P-01, O-01, M-01 and C-01. Each has a written plan, but a person had to remember the date, take the numbers, do the statistics and change the code. An experiment nobody reads keeps half the players on the worse arm for as long as it is forgotten, and one that is looked at every day is stopped on a lucky day.

The rules come from FIRST (div0rce/first, its `statistics` and `experiments` crates): write the plan down before the numbers exist, freeze it with a hash, resample with a fixed seed so a result can be taken again, and keep every result, good or bad. They are ported in one file and nothing is imported.

## 2. Decision

1. **Plans are code**, in `packages/core/src/platform/judge.ts`, and `EXPERIMENTS.md` holds the wording. A test fails when the table there and the code differ, and another freezes each plan's hash.
2. **A plan is stored when its experiment starts** (`experiment_runs`), with its hash. The database refuses to change or delete it. If the code's plan later has another hash, the experiment is reported as `changed` and is never read: editing a plan after its start is starting another experiment.
3. **One read per date.** On the registered date the numbers are taken, the verdict is `met`, `not_met` or `short` (too few players), and the numbers are stored with it (`experiment_reads`, append-only). Only a short read gets the second date, and too few players then counts as not met. The database refuses an early read and a second winner. A read that is taken late counts nothing from after its date; what has been deleted by then is left out for both halves, and a guard with nothing left to count makes the read short.
4. **The verdict is acted on.** The new arm wins only if it was met. Anything else ends on the control. From then on everyone the experiment covered gets the winning arm and no more exposures are stored.
5. **It never widens who is covered.** The bandit and the brain are for players who confirmed 18 or older, before and after a win (ADR-0023 §2.4).
6. **Players are the unit.** Where one player gives many days or cards (M-01, C-01), ranges come from drawing whole players again 1,000 times, so one busy player cannot make a result look certain. O-01 and P-01 keep the ranges they were registered with.
7. **C-01 starts by itself** in the pass that ends O-01, because both draw on the same players. `brain.liveFrom` stays as a way to set a day by hand.
8. **C-01 can be stopped early, and never won early.** Every week the difference in visit days is read at 99%. If all of it is below zero, with at least 100 players a half, the rules choose for everyone from then on. The database refuses a weekly look that names a win.
9. **One switch.** `experiments.act` in the reward table, 1 by default. At 0 the judge writes verdicts down and moves nothing, and does not start C-01.
10. **It checks the brain's word.** Each stored thought now carries the chance it gave to a return tomorrow and to a payment. `GET /api/v1/staff/experiments` sets those against what happened: of the days it said about 30%, how many it was, and whether it beats always saying the average.

## 3. Consequences

+ A test ends on its date whether or not anyone remembers it, and the losing half stops losing.
+ Every verdict can be taken again from the stored plan, and none can be quietly improved.
+ An experiment that hurts players ends within a week of the numbers saying so.
− A winner reaches every player without a person in between. The plans, the guards and the switch are where a person decides.
− Four or five looks at C-01's guard before its read mean a small chance (about 1 in 50, one-sided at 99%) of stopping a harmless brain. That is the cheaper mistake.
− A new experiment needs a plan, a way to take its numbers and a place that asks who won. It cannot be added from the desk.
− One small read a minute per server, and at most one row a week. The heavy reads run at most once an hour, only when something is due, at the end of the timed pass.

## 4. Alternatives considered

- **Look every day and stop when it is significant.** Rejected: it finds a difference between two identical halves far more often than it says it does.
- **Move players to the better arm bit by bit.** Rejected here: the guards (does a player come back) take weeks to show, and by then the arm would have won on taps.
- **Only report, and wait for a person.** Kept as `experiments.act` 0.

## 5. Affected docs and contracts

Migration `20270301090000_judge` (two new tables, additive). `GET /api/v1/staff/experiments`. `experiments.act` in the reward table. `StaffBrainResponse.mode` gains `won` and `lost`. `EXPERIMENTS.md`, `API.md`, `DATABASE.md`, ADR-0045 §2.9.

## 6. When to revisit

- Any plan's first read.
- A fifth experiment that changes what players see.
- An attorney determination on under-18 players is recorded.
