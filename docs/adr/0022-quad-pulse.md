# ADR-0022: Quad Pulse (what changed on your territory, where, and why), on Postgres

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (milestone M12) · **Linked docs:** ADR-0015, ADR-0021, `EXPERIMENTS.md` (P-01), `PERFORMANCE.md` §21d, `PRIVACY.md`, `API.md`, `ANALYTICS.md` §13, `GAMEPLAY.md` §14

## 1. Context

The homepage "what next" card (ADR-0021) already tells a player how many of their Quad cells were painted over since they last looked. M12 asks for Quad Pulse: those changes as places, ranked by a transparent rule, each one a jump into the canvas. It also sets two tests. Quiver (div0rce/quiver, C++ SIMD kernels) may compute the spatial features only if it is at least 2x faster at p95 than the Postgres baseline on a recorded term archive, with identical outputs. And Pulse stays only if a randomized holdout shows a registered lift in 24-hour return for players with no Quad charge; otherwise it is changed or removed.

## 2. Decision

1. **One territory read.** `changedCells` in `packages/db/src/platform/decisions.ts` returns every cell the player held when they last looked that another real player has painted over since, with who and when. "Held" is the surviving placement history (a rolled-back placement is nobody's, a rollback is never someone painting over you), exactly as ADR-0021 §4 defined it. The card's count is the number of these cells; Pulse's regions are made of exactly these cells, so the two cannot disagree. "Last looked" is unchanged: the player's last placement or the last territory card they were shown, whichever is later.
2. **The heuristic, in full** (`packages/core/src/platform/pulse.ts`, pure). Group: cells on the same canvas at most 3 apart across and at most 3 apart down are one region, chained (a Burst is always one region). Rank: more of your cells first; then more different painters; then the most recent change; then position (top, then left). The first 3 regions are listed, each with its cell count, painter count and how long ago; the cells in the rest are counted ("and 4 more cells elsewhere"). The card says the ranking rule in one line. No learned model, no weights, nothing about the player beyond their own cells.
3. **Jump to region.** Each region links to the game host's canvas with `?at=x,y,w,h`. The game screen, once drawn, glides to the region and outlines it for 6 seconds. Malformed or off-board values are ignored; a region past an edge is cut to it. Only the current canvas's cells become regions (Pulse jumps to the live canvas); the count still covers every changed cell, so the regions add up to the count's cells on the current canvas.
4. **Pulse rides on the territory card.** The decision contract is unchanged: same candidates, same baseline policy, same choice. Pulse changes what the territory card shows, nothing else. The card names no painter and no canvas id; painters are counted on the server and never sent.
5. **Quiver passed its gate; it is not adopted, for operational reasons; Postgres stays.** On a deterministic recorded term archive (256x256, 600 players, 250,480 events, `scripts/bench-pulse.mjs`), the Postgres read answered at p95 81.8 ms. Quiver answered the same 300 questions with identical outputs at p95 0.29 ms over columns held in memory: 279x faster, so M12's gate (at least 2x at p95, identical outputs) is met. Filling those columns from the archive took p95 589 ms once, about 2 ms per question it answered. The gate allows Quiver; it does not require it. Adopting it would need a resident copy of every campus's event log kept in step with every placement on every API node, and a native C++23 addon in the API image; plain JavaScript over the same in-memory columns is already 57x faster than Postgres, so most of that gain is residency, not Quiver (Quiver adds 4.9x over it). The Postgres read sits well inside B12 (200 ms target), so neither the copy nor the addon is worth carrying today. The owner can overrule this. The numbers and the method are in `PERFORMANCE.md` §21d; the gate is `scripts/bench/pulse-gate.mjs`; the C++ side is `scripts/bench/pulse-quiver.cpp`, and Quiver is not a dependency.
6. **The holdout (P-01).** A player's arm is fixed by FNV-1a of `pulse-1:<user id>`: half get Pulse, half (the holdout) get the plain count they had in M11. No one chooses an arm and it never changes. Every time the territory card is chosen with at least one changed cell on the current canvas, an exposure is stored for that player in their arm (a count from an archived canvas alone, around a term's rollover, would give the Pulse arm no region to see, so it is no exposure in either arm), with whether they had no Quad charge available at that moment (read the way the game screen reads the battery). The registered read, per arm, real players only, each player once from their first exposure (their first no-charge exposure for the registered population): came back between 30 minutes and 24 hours later, as a signed-in homepage visit or a placement at the same campus. It is on the staff Growth report ("Quad Pulse holdout (P-01)") and registered in `EXPERIMENTS.md` with its threshold and read date. If the threshold is not met on the read date, Pulse is changed or removed.
7. **Data is minimal and short-lived.** An exposure holds the experiment, campus, player, arm, the no-charge flag and when. It is deleted 90 days after it was written (with the decisions, by the same timed pass) and with the account. Load-test accounts are left out of every count.

## 3. Consequences

+ Players see where their art changed and can go straight there; the list adds up to the card's number on the current canvas.
+ The ranking is short enough to print on the card, and the same cells always give the same order.
+ Pulse has to earn its place: a fixed holdout and a registered threshold decide whether it stays.
+ No new runtime dependency, no native code, no second copy of the event log.
− One more stored row per territory card shown (the exposure), bounded by the 90-day deletion.
− Half the players do not get Pulse while P-01 runs.
− The read is per request (p95 82 ms on a full term's archive). If it grows past B12's target, the first step is an index or a cached projection, then the resident-copy route measured in §21d.

## 4. Alternatives Considered

- **Adopt Quiver, which passed its gate (279x):** not now. The gate measures the computation; adopting it also means filling and maintaining a resident copy, which is most of the cost and all of the engineering risk, and plain JavaScript gets most of the gain without a native dependency. Revisit if a resident projection of the event log exists for another reason.
- **A learned ranking:** rejected; M12 asks for a transparent heuristic, and P-01 tests whether Pulse helps at all before anything cleverer is tried.
- **Pulse as its own page:** rejected; it would be seen only by players who already went looking, and the holdout could not tell anything about return.
- **Name the painters:** rejected for now; counts say what changed without pointing players at each other.

## 5. Affected Docs / Contracts

New `@quad/core` contracts (`ChangedCell`, `PulseRegion`, `pulseRegions`, `PulseCard`, `PulseSpot`, `pulseCard`, `pulseArm`, `PULSE_*`, `PulseArmStat`); `DecisionContext.pulse` (optional), the territory card's optional `pulse`; `StaffGrowthResponse.pulse`. `decisions.changedCells` replaces the count-only query inside `observeHome`. New repository `experiments` and table `experiment_exposures` (migration `20261226090000_experiment_exposures`, additive). `Platform.quadCharges` (optional). Game screen `?at=`. `API.md`, `ANALYTICS.md` §13, `EXPERIMENTS.md` P-01, `PERFORMANCE.md` §21d, `PRIVACY.md` and `/privacy`, invariants in `GAMEPLAY.md` §14. No WebSocket or event contract changes.

## 6. When to Revisit

- P-01's read date: keep, change or remove Pulse, written in `EXPERIMENTS.md`.
- The read's p95 passes B12's 200 ms target in production, or a resident projection of the event log is built for another reason: rerun `scripts/bench-pulse.mjs` with `--quiver`.

## Document Control

- **Path:** `docs/adr/0022-quad-pulse.md` · **Acceptance:** ☑ one territory read for the count and the regions ☑ the heuristic stated in full ☑ jump to region ☑ Quiver gate measured (met), numbers recorded, adoption decision stated ☑ deterministic holdout with logged exposures, registered ☑ additive migration ☑ privacy and retention.
