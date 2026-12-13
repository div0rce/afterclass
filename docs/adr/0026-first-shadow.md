# ADR-0026: FIRST in Shadow on Quad Activity, Offline, with No Sidecar Link Yet

- **Status:** **Accepted** (the offline shadow) · **Date:** 2026-12 · **Deciders:** Product owner (milestone M16) · **Linked docs:** ADR-0015, ADR-0025, `FIRST.md`, `EXPERIMENTS.md` (F-01), `GAMEPLAY.md` §8, `META.md` §7, `PERFORMANCE.md` §21d

## 1. Context

M16 asks for FIRST (`div0rce/first`, an event-intelligence research system) in shadow on Quad: offline detection of canvas developments (battles, surges, stagnation) on recorded archives, with no runtime link. Its test: on a held-out term archive, detections precede the director's own triggers or staff-noted events with registered precision and lead time; only then may a sidecar link be proposed in an ADR. No real term archive exists yet (M12 found the same, `PERFORMANCE.md` §21d), and there are no staff notes on record.

## 2. Decision

1. **An offline script, not a service.** `scripts/first/shadow.mjs` reads an archive (a `pixel_events` export, or a synthetic one) and writes detections `{ kind, region, start, confidence }`. No route, no database access, no scheduled job. It imports only `@quad/core` (pure) and Node built-ins; a test fails if anything in `apps/` or `packages/` mentions it, or if it imports anything else.
2. **FIRST's logic is ported, not depended on.** From `crates/first-regime` (`ThresholdDetector`, commit `6be40a1`): a fixed-precedence threshold ladder, no call on partial data (FIRST's `Unknown` state), and provisional E0 thresholds in one config object. FIRST is Rust with its own storage and market-specific regimes; a dependency would bring all of that for about 100 lines of rules. The source is named in the file.
3. **Ground truth is the director itself.** The real `directorDecision` is replayed minute by minute over the archive (its pacing guards held open, night kept), and its busy and quiet calls are surge and stagnation triggers. Staff notes are battle triggers (the director has none). A detection is a hit when a trigger of its kind follows it 1 to 30 minutes later (the same minute is not "before"), and precision is read against chance: the same detections moved whole days.
4. **Synthetic archives, split by seed, gate registered first.** `scripts/first/term-archive.mjs` writes 15-week terms with planted surges, stagnations, battles and decoys. Thresholds were set on train seeds; F-01's gate (battle precision 0.7 and median lead 5 minutes; surge and stagnation 0.6 and 2 minutes) was committed before the held-out seeds were scored. Review then found it counted same-minute hits and had no chance baseline; it was amended (hits need a 1-minute lead, precision at least 0.15 above chance, thresholds unchanged) and committed before the held-out re-read. Reading held-out once per gate is kept by commit order, not by code.
5. **The held-out result: not met, on synthetic data.** On the amended gate: battle 0.769 (chance 0) and 8 minutes, met; surge 0.464 (chance 0.259) and 3 minutes, not met; stagnation 0.574 (chance 0.546) and 4 minutes, not met. On the gate as first registered every kind passed (0.794, 0.629, 0.676); that pass came from same-minute hits and chance matches (`FIRST.md` §6). Grade E0.
6. **No sidecar link is proposed.** The milestone lets an ADR propose one once the gate is met. It is not met on the amended gate, and the battle pass is not evidence either:
   - Stagnation detection is at chance, and surge precision is under the gate once same-minute hits stop counting.
   - At about 1,500 plays a day the director's own trigger is mostly noise (about 960 busy and 2,150 quiet triggers per synthetic term against 45 planted surges and 45 planted stagnations), so most surge and stagnation hits are the detector reaching the same noise a few minutes earlier.
   - On the planted surges and stagnations themselves, read after the gate and deciding nothing, the median lead over the director is 0 minutes.
   - The battle lead reflects the 5 to 20 minute noting delay the generator planted, not how fast staff notice battles.
   - The milestone's test names a held-out term archive; a synthetic one stands in for it, it does not replace it.
7. **The real gate.** F-01 is run again, with the same detectors and thresholds and the amended gate, on the first recorded term archive. If it is met there, a new ADR may propose a sidecar link for the kinds that pass, with its own runtime contract. If not, the negative result is recorded in `EXPERIMENTS.md` and the `first-shadow` item in the Cherry Null review moves to `remove`.

## 3. Consequences

+ The question "does FIRST see Quad's developments before the director does" has a registered, rerunnable answer path, with the gate fixed before the first held-out read and its amendment fixed before the re-read.
+ Nothing at runtime changes: no player, staff page or API path sees the shadow.
+ The director replay is reusable for any later question about the director on a recorded archive.
− The only result so far is synthetic, and on the planted developments it shows no lead.
− There is nowhere for staff to note a battle during a term, so the real read will have no battle ground truth unless that is added.

## 4. Alternatives Considered

- **Propose a sidecar on the first gate's pass:** rejected; that gate counted same-minute hits and chance matches (§2.4 to §2.6).
- **Lower the thresholds or retune on held-out after the amendment:** rejected; that would be tuning on the held-out split.
- **Depend on FIRST's crate:** rejected; a Rust toolchain and FIRST's storage for a threshold ladder.
- **Score against planted episodes instead of the director:** rejected as the gate; the milestone names the director's triggers and staff notes. The planted read is printed beside the gate.
- **Replay the director with its pacing guards on:** rejected as ground truth; the gap and daily cap hide most developments after the first one in a day, so a detector would be marked wrong for calling them.

## 5. Affected Docs / Contracts

New `scripts/first/` (shadow, generator, core link, tests) and the CI step "FIRST shadow". `EXPERIMENTS.md` F-01 and its decision entries. `FIRST.md`. The Cherry Null review gains `first-shadow` (integration, decision `test`), covering the `div0rce/first` repo the code names. No API, event, database or WebSocket contract changes.

## 6. When to Revisit

- The first recorded term archive exists: run F-01 on it, with the amended gate.
- Staff start noting developments during a term: export them with the archive.

## Document Control

- **Path:** `docs/adr/0026-first-shadow.md` · **Acceptance:** ☑ offline only, with a test that nothing at runtime imports it ☑ FIRST source read and ported, attributed ☑ ground truth from the real director ☑ seeded generator, split by seed ☑ gate registered before the held-out read, amendment before the re-read ☑ both held-out reads recorded ☑ no sidecar link in this change.
