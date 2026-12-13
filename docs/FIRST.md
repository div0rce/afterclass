# FIRST in shadow: offline detection of canvas developments

> **This document owns the FIRST shadow (milestone M16, ADR-0026):** an offline script that reads a recorded Quad archive, calls battles, surges and stagnation, and scores those calls against the game director's own triggers and staff notes. It has no runtime link: no route, no database, nothing in `apps/` or `packages/` imports it. The gate is F-01 in `EXPERIMENTS.md`.

## 1. What it is

`scripts/first/`:

| File | What |
| --- | --- |
| `shadow.mjs` | The detectors, the director replay, the scorer, and the command line. |
| `term-archive.mjs` | A seeded generator of synthetic term archives with planted developments. |
| `core.mjs` | The one link into Afterclass code: `@quad/core` (pure, no I/O), for `gameplay.directorDecision` and campus time. |
| `shadow.test.mjs` | Tests, run in CI as the "FIRST shadow" step. |

```
pnpm turbo run build --filter=@quad/core
node scripts/first/shadow.mjs --split train          # synthetic, seeds 16001-16005
node scripts/first/shadow.mjs --split heldout        # synthetic, seeds 16101-16105 (needs GATE registered)
node scripts/first/shadow.mjs --archive term.json    # a recorded archive
```

A recorded archive is JSON: `{ timeZone, width, height, events, staffNotes? }`. Each event is a `pixel_events` row (`seq`, `type`, `x`, `y`, `actor` (the `user_id`), `burstOf`, and `at` in epoch ms or `createdAt` as ISO). Only `PixelPlaced` rows with no `burstOf` count as plays, as the director counts them (`GAMEPLAY.md` §4). A staff note is `{ kind: 'battle' | 'surge' | 'stagnation', at, region: { x, y, w, h } }`.

A detection is `{ kind: 'battle' | 'surge' | 'stagnation', region: { x, y, w, h }, start, confidence }`. `--archive` prints every detection in full beside the scores; a synthetic split prints counts only.

## 2. Where the logic comes from

Ported from FIRST (`div0rce/first`, `crates/first-regime`, `ThresholdDetector`, at commit `6be40a1`), read in source, not taken as a dependency (FIRST is Rust and its regimes are about token markets; three rules carried over, the rest did not):

1. **A fixed-precedence threshold ladder over named signals.** First matching rule wins. Here a battle (regional) is checked first, then a surge, then stagnation (canvas-wide).
2. **No call on partial data.** FIRST returns `Unknown` naming the dark sensors instead of guessing a regime (its master plan §152). Here a rate with less than an hour of history, or a baseline under 0.5 plays a minute, is unknown: neither a surge nor stagnation is called on it.
3. **Thresholds are a config object of provisional E0 defaults.** `DEFAULT_THRESHOLDS` in `shadow.mjs`, set by hand on the synthetic train split. They are not learned and are not evidence about Quad.

FIRST's NEWS_SHOCK (a spike against the baseline) became the surge, LOW_ACTIVITY became stagnation, and the contention FIRST reads from bot churn became the battle.

## 3. The detectors

Every minute, reading only plays before that minute (causal, as the director is; a test cuts archives short and checks nothing earlier changes). Nothing is called in the campus's quiet hours (the director's `quietFromHour` to `quietUntilHour`), read on the local clock at every UTC quarter hour, so an archive that starts mid-hour is right from its first minute.

- **Battle.** A play is contested when it covers a cell another player painted in the last 10 minutes. Who holds a cell follows every placement, Burst cells included (as the board does), but only plays (no `burstOf`) count as contested. Called when one 32x32 window (stride 16, so any square up to 16 fits one) holds at least 6 contested plays in the last 5 minutes, by at least 2 players. The region is the box around those plays.
- **Surge.** The last 3 minutes' rate is at least 2.5 times the previous hour's, with at least 8 plays. The region is the busiest 32x32 tile in those 3 minutes.
- **Stagnation.** The last 5 minutes' rate is at most 35% of the previous hour's. The region is the canvas.
- **One development, one detection.** The same kind (for a battle, the same place) is not called again until it has been quiet for 30 minutes. Confidence is the signal over twice its threshold, capped at 1: a scale, not a probability.

## 4. Ground truth and the score

- **The director's triggers.** The real `gameplay.directorDecision` with `DEFAULT_RULES`, every minute, on the archive's plays in the last 10 and 60 full minutes (as `game.activity` counts them). `busy` is a surge trigger, `quiet` a stagnation trigger. The guards about pacing rather than the canvas (players connected, events running, the daily cap, the gap and its jitter) are held open so that every minute the director would call is seen; night stays. Runs of the same call with gaps up to 10 minutes are one trigger.
- **Staff notes.** Each note is a trigger at its time. The director has no battle trigger, so battles are scored against notes only.
- **A hit** is a detection answered by an unmatched trigger of its kind 1 to 30 minutes later (a battle's note must also be within 4 cells of it). A trigger in the detection's own minute was not preceded: that detection is late, like one after its trigger started, and is not a hit. Lead is the trigger's start minus the detection's, so at least 1 minute. Precision is hits over detections, recall is answered triggers over triggers, and lead is the median over hits.
- **Chance.** The same detections are moved to the same time of day 1, 2 and 3 days either side (`CHANCE_SHIFT_DAYS`), each shift scored alone against the same triggers, and pooled: chance precision. With the director firing about 20 quiet and 9 busy triggers a day, a detection at a random time often finds one within 30 minutes, so precision means little without it. The amended F-01 gate asks each kind to beat chance by 0.15.

## 5. The synthetic archives

No real term archive exists yet (Quad has not finished a term; `PERFORMANCE.md` §21d), so the shadow was tuned and scored on archives from `term-archive.mjs`. A term is 15 weeks on a 256x256 canvas, 600 players painting near a home spot, about 1,500 plays a day following a campus-time daily curve (about 170,000 events). Planted per week: 3 surges (to 2.5-4x, 30-60 minutes, mostly in one area), 3 stagnations (to 10-40%, 40-90 minutes), 4 battles (two sides of 1-3 players trading a 8-16 cell square, 20-60 minutes, noted by staff 5-20 minutes after the start), and 8 decoys (3-5 minute spikes and 2-5 minute skirmishes that nobody notes). Every number is an assumption about how a campus plays.

**The split is by seed.** Train: 16001 to 16005. Held-out: 16101 to 16105. Thresholds were set on train only. F-01 was committed before the held-out split was first scored, and its amendment before the re-read (the PR's commit order shows both). Nothing in code stops the held-out split being run again: reading it once per registered gate is a rule kept by commit order. Commit order also cannot prove the held-out split was not looked at before registration, since the generator and detectors were importable in between (`EXPERIMENTS.md`, F-01 amendment).

## 6. Result on the synthetic held-out split (2026-12-13)

Five synthetic terms, 849,473 events. **On the amended gate F-01 is not met: surge and stagnation fail, battle passes.** On the gate as first registered every kind passed; review found that gate counted same-minute hits as leads and had no chance baseline, and F-01 was amended (stricter, thresholds unchanged) before the re-read. Both reads are below; the amended one is the one that counts.

**Amended gate (hits need a lead of at least 1 minute; precision at least 0.15 above chance):**

| Kind | Gate (precision, over chance, median lead) | Detections | Triggers | Hits | Late | Precision | Chance | Recall | Median lead | Met |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| battle | 0.7, +0.15, 5 min | 321 | 300 | 247 | 54 | 0.769 | 0.000 | 0.823 | 8 min | yes |
| surge | 0.6, +0.15, 2 min | 2,625 | 4,817 | 1,218 | 1,011 | 0.464 | 0.259 | 0.253 | 3 min | no |
| stagnation | 0.6, +0.15, 2 min | 5,226 | 10,747 | 2,998 | 1,983 | 0.574 | 0.546 | 0.279 | 4 min | no |

Train on the amended scorer, for comparison: battle 0.801 (chance 0), surge 0.464 (chance 0.269), stagnation 0.574 (chance 0.551).

**Gate as first registered (same-minute hits counted, no chance term), kept for the record:**

| Kind | Gate (precision, median lead) | Detections | Triggers | Hits | Late | Precision | Recall | Median lead |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| battle | 0.7, 5 min | 321 | 300 | 255 | 45 | 0.794 | 0.85 | 7 min |
| surge | 0.6, 2 min | 2,625 | 4,817 | 1,652 | 577 | 0.629 | 0.343 | 2 min |
| stagnation | 0.6, 2 min | 5,226 | 10,747 | 3,531 | 1,450 | 0.676 | 0.329 | 3 min |

Train on that scorer: battle 0.817 and 7 min, surge 0.621 and 2 min, stagnation 0.677 and 3 min. Those thresholds were set just under these train numbers, so on identically generated held-out data the first gate mostly checked that held-out resembled train.

**What this does and does not show.**

- It is synthetic: grade E0. It shows the detectors, the director replay and the scorer work together as written. It says nothing about Quad's players.
- **Most director triggers on these terms are noise, not planted developments.** At about 1,500 plays a day the director's 10-against-60-minute comparison flips on chance: about 960 surge and 2,150 stagnation triggers per term, against 45 planted of each. The surge and stagnation leads above are mostly the detector beating the director to the same noise.
- **On the planted developments themselves there is no lead.** Read beside the gate and deciding nothing (computed after the gate was read; `plantedRead` in `shadow.mjs`, printed by `--split heldout`): of 225 planted surges the detector called 198 and the director 213, both 195, median lead **0 minutes**; of 225 planted stagnations, 167 and 218, both 166, median lead **0 minutes**.
- **The battle lead is set by the generator.** Staff notes were planted 5 to 20 minutes after each battle began; a 7-minute median lead says the detector calls a battle early in that window, not that staff would be beaten by 7 minutes on a real campus.
- **Stagnation detection is at chance** (0.574 against 0.546). Surge beats chance by 0.205, but its precision is under the gate.

## 7. What happens next

- **No sidecar link.** ADR-0026 records the synthetic result and does not propose one (§2 there says why).
- **The real gate.** F-01 is read again with the same detectors and thresholds and the amended gate, on the first recorded term archive: export the term's `pixel_events` and any staff notes to the archive format above and run `--archive`. Only that read can justify an ADR proposing a sidecar link, and then only for kinds that pass.
- Staff notes need a place to be written down during the term for the real read to have battle ground truth; today there is none.

## 8. Tests

`scripts/first/shadow.test.mjs` (CI step "FIRST shadow", after the replay check builds `@quad/core`): a surge is called before the real director calls the same minutes busy; a drop is called stagnation and a steady canvas nothing; a thin baseline and the quiet hours call nothing; two players trading a square is a battle in that square, while one player repainting it, or two players each repainting their own half, is not; two fights far apart are two detections and one long fight is one; taking back a Burst cell is contested, Burst cells alone are not; an archive starting mid-hour keeps the quiet hours on the local clock; `--archive` prints each detection in full; every detection is made from plays strictly before its minute, and cutting an archive leaves earlier detections unchanged; the replay gives the same call as `directorDecision` on the same counts, and none with the director off; the scorer by hand (hits, lead, late, a trigger in the detection's own minute is late not a hit, one trigger per detection, a battle in the wrong place, the gate on precision and on lead); chance by hand (whole-day shifts scored apart and pooled, shifts outside the archive dropped, a margin gate failing at chance or without a chance read); the same seed gives the same archive and scores and another seed does not; the split is disjoint; `GATE` matches F-01's row; nothing in `apps/` or `packages/` mentions the shadow and it imports only Node built-ins, its own files and `@quad/core`. Each rule was mutation-checked: turning it off (actor ignored in contention, no unknown state, no quiet hours, reading the current minute for a surge or a battle, no refractory period, late or reused or misplaced hits accepted, the gate ignoring lead, same-minute hits counted, chance or its margin ignored, a single chance shift, wrong director inputs, the gate drifting from the register, an unseeded generator, an import from `apps/`, a runtime file naming the shadow, cell ownership blind to Burst cells, Burst cells counted as contested, the local hour cached from the archive's start, the command line dropping detections) fails a test.

## Document Control

- **Path:** `docs/FIRST.md` · **Purpose:** the FIRST shadow, its ground truth, the synthetic archives and the F-01 result. **Decision:** ADR-0026. **Dependencies:** `GAMEPLAY.md` §8 (the director), `EXPERIMENTS.md` (F-01), `META.md` §7 (the `first-shadow` review item), `PERFORMANCE.md` §21d (no real archive yet).
