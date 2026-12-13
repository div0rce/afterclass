# Experiments

The register of every growth or retention change we test, written down **before** it is read. Format from the ucompute-growth `experiments/BACKLOG.md` (id · hypothesis · metric and threshold · method · status), with the evidence grades of FIRST's evidence register. ADR-0015 is the standard every lever is held to: each number comes from real data and has a test behind it.

An experiment counts only when its metric is measured on the date it was registered for. Shipping a feature is not a result.

Ideas that are not registered yet live in the Cherry Meta opportunity register (`META.md` §4, ADR-0024), each with a control and an alternative explanation; a row moves here when it is registered. The leakage register there uses the grades below.

## How to use it

1. **Register first.** Add a row with the hypothesis, the metric (a field of the staff Growth report, `ANALYTICS.md` §13, or a new count added in the same PR), the threshold, the method and the read dates. Commit it before the change ships, or in the same PR.
2. **Baseline.** Every lever ships against a baseline: G-01's reading for the same weeks, or a holdout. A lever with no baseline is registered as `E2` at best.
3. **Read on the date, once.** Write the numbers as the Growth page shows them: share, `n` and the 95% range. No peeking-and-stopping: an early look is written down as interim and decides nothing.
4. **Decide.** Keep, change or delete, in a dated entry below the table. A null or negative result is written up the same way as a positive one.
5. **Grade.** Set the grade from the scale below. A grade only changes through a dated entry.
6. **Status after a read.** Write the Status cell as `met (YYYY-MM-DD)`, `not met (YYYY-MM-DD)` or `underpowered (YYYY-MM-DD)`. The Cherry Null check (`META.md` §7, ADR-0025) reads it: an item whose experiment has had two read dates without a `met` is removed (every integration, and a feature when the experiment has a threshold). Only the whole cell counts: `met (YYYY-MM-DD)` is met, `met? no` is not. Each read date is followed within 7 days by a Cherry Null review.

The Growth report never says a difference is significant. Neither does this file: two ranges that overlap are reported as "not separated", and a threshold is met or not met, nothing more.

## Evidence grades

Adapted from FIRST's E0 to E7 scale. Its higher grades are about trading regimes; these are about players.

| Grade | Meaning |
| --- | --- |
| E0 | Assumption. Nothing measured. |
| E1 | Anecdote: what a few players said or did. |
| E2 | Correlation in the Growth report, with no comparison group chosen in advance. |
| E3 | Registered before/after: the same metric for cohorts before and after the change, read on the registered date. Other changes in the same weeks can explain it. |
| E4 | Randomized holdout: a share of players picked at random do not get the change, read once on the registered date, each group n of at least 30. |
| E5 | E4, repeated at a second campus or in a second term, with the same direction. |

A lever that costs money, time or attention keeps running only at the grade its row asks for. Nothing is described to players or the owner as "working" below E4.

## Register

| id | Hypothesis | Metric, threshold | Method | Read | Status | Grade |
|---|---|---|---|---|---|---|
| G-01 | Baseline. Before any growth lever, we know how many sign-ups play once and come back on day 1, 7 and 30. | Funnel panel: played, D1, D7, D30, each with n and range. No threshold: this is the baseline every later row compares with. | Passive. Growth report, 12-week window, all campuses and per campus. | 2026-12-20 (first D7 cohort complete), 2027-01-12 (first D30 cohort complete), then every 4 weeks | running from this PR's deploy | E2 |
| G-02 | Invited players stay at least as well as players who arrived on their own, so invites are worth paying for. | Invites panel: invited D7 vs not-invited D7. Met if the invited share is at least the organic share and each group has n of at least 30. Not separated if the ranges overlap. | Passive comparison, same sign-up weeks. No randomization (who gets invited is not random). | 2027-01-12, then with G-01 | running from this PR's deploy | E2 |
| G-03 | Share cards get clicked: a share button after each session, with OG cards (master plan #14), turns into invite-link opens. | Click-through: link opens per share tap (needs the share-tap count added with #14). Met at 0.5 opens per tap or more with n of at least 30 taps; and link opens per 100 players active that week, in the 4 weeks after, at least 1.5 times the 4 weeks before. | Registered before/after around the #14 deploy. | 4 weeks after the #14 deploy | blocked: #14 not built | E0 |
| G-04 | Ambassadors (master plan #15) bring sign-ups who play, not just sign-ups. | Share of an ambassador's referred sign-ups that played once. Met at 60% or more with n of at least 30; and their D7 is not below G-02's invited D7 range. | Passive, per ambassador: sign-ups and sign-ups who played, counted from the invite records while they are an ambassador (`AMBASSADORS.md` §4), on the desk's Ambassadors room. | 6 weeks after the first ambassador's link goes live | waiting for the first approved ambassador | E0 |
| G-05 | Streaks with freezes (master plan #18) raise day 7 return. | D7 for players with streaks vs a 10% random holdout without them. Met if the streak group's D7 is at least 5 points above the holdout's, each n at least 30. Not separated if the ranges overlap. | Randomized holdout, like the texts holdout (`NOTIFICATIONS.md`). | 3 weeks after #18 ships (two full D7 cohorts) | blocked: #18 not built | E0 |
| B-01 | A local business will pay a recurring monthly fee for a labelled "Presented by" line, so sponsorship can fund Afterclass. | At least 1 signed recurring founding sponsor (any tier, a signed contract for at least 3 months, first invoice sent) from the first 10 businesses contacted. Met or not met; a count, no range. | Business test, not a player experiment. The owner contacts 10 businesses from the prospects list in the private ops repo, using the partners page (`/partners`) and the printed media kit (`SPONSORS.md` §8), and logs each contact's date, tier discussed, outcome and objections there. | 2027-02-01 (8 weeks from the first contact window), once | waiting for the partners page deploy and the first contact | E0 |
| I-01 | Baseline. The homepage "what next" card's deterministic baseline policy (ADR-0021) gets followed often enough to be worth a later policy's comparison. | Growth report, "What next card" panel: per action, acted of closed (acted plus no-outcome), with n and range, real players only. No threshold: this is the baseline every later policy compares with. NO_ACTION's share of deliveries is read beside it. | Passive. Every signed-in homepage view is a decision; outcome is a click on the card within 24 hours, else an explicit no-outcome from the sweep. | 4 weeks after deploy, then every 4 weeks | running from this PR's deploy | E2 |
| P-01 | Quad Pulse (ADR-0022) brings players with no Quad charge back: seeing where their cells changed, with a jump to each place, makes more of them return within a day than the plain count does. | Growth report, "Quad Pulse holdout (P-01)" panel: back within 24 hours (a signed-in homepage visit or a placement 30 minutes to 24 hours after their first exposure with no charge), Pulse arm against holdout, each with n and range, real players only. Met if the Pulse arm's share is at least 5 points above the holdout's, the two 95% ranges do not overlap, and each arm has n of at least 30. All players, whatever their charges, are read beside it and decide nothing. | Randomized holdout: a player's arm is a fixed hash of `pulse-1` and their account id, 50% each; the holdout sees M11's plain count. An exposure is stored each time the territory card is chosen with at least one changed cell on the current canvas, in either arm (a count from an archived canvas alone gives the Pulse arm no region to see, so it is no exposure in either arm). | 6 weeks after deploy, once. If either arm has n under 30 then, it is written down as underpowered and read once more at 12 weeks | running from this PR's deploy | E0 |
| O-01 | Offers chosen by a bandit (AdaptiveMobs' epsilon-greedy, ADR-0023) get followed more often than offers in fixed rotation, without players coming back less. | Growth report, "Offers: bandit against rotation (O-01)" panel. **Metric:** player-days with an offer followed (the card's link tapped within 24 hours, attributed on the M11 decision) of player-days with an offer decision closed, per arm, real players only. The unit is the player-day (UTC), not the decision, so reloads by one player are not counted as independent trials. **Met** if the bandit arm's share is at least 2 points above rotation's, the two 95% ranges do not overlap, and each arm has at least 300 closed player-days from at least 30 players. **Guardrail:** back on day 7 (a play on the UTC day exactly 7 days after the player's first offer exposure, as G-01 counts D7), each arm at least 30 players with day 7 ended; any drop (the bandit arm's day 7 share below rotation's) fails O-01 whatever the metric says. | Randomized: only players who attested 18+ at checkout are enrolled; their arm is a fixed hash of `offers-1` and their account id, 50% each; rotation is the control. Everyone else (under 18 or unknown age) gets rotation and is not counted. An exposure is stored each time an enrolled player's card shows an offer. The bandit learns only from its own arm's closed decisions, real players only, counted as player-days so one player cannot steer it. | 8 weeks after deploy, once. If either arm is under its minimum then, it is written down as underpowered and read once more at 12 weeks (inside the 90-day keep of exposures and decisions, so the first cohort is still there) | running from this PR's deploy | E0 |
| F-01 | FIRST's detection, ported offline (ADR-0026), sees a battle, a surge or a stagnation on Quad's canvas before the director's own trigger or a staff note does, often enough and early enough that a sidecar link would be worth proposing. | `scripts/first/shadow.mjs`, per kind, pooled over the split: precision (detections answered by a trigger of their kind 1 to 30 minutes later, a battle also in the same place, over all detections; a trigger in the detection's own minute was not preceded and does not count), chance precision (the same detections moved to the same time of day 1, 2 and 3 days either side, each shift scored alone against the same triggers, pooled) and median lead (trigger start minus detection start, over the hits), with recall read beside it. Ground truth is the real `directorDecision` replayed every minute (busy is a surge, quiet a stagnation) and the archive's staff notes (battles). **Met** only if every kind passes: battle: precision at least 0.7, at least 0.15 above chance, and median lead at least 5 minutes; surge: precision at least 0.6, at least 0.15 above chance, and median lead at least 2 minutes; stagnation: precision at least 0.6, at least 0.15 above chance, and median lead at least 2 minutes. (Amended 2026-12-13 after review, see Decisions; the gate as first registered counted same-minute hits and had no chance term.) | Offline replay, no runtime link. Detector thresholds set by hand on the synthetic train split (seeds 16001 to 16005) only; this row is committed before the held-out split (seeds 16101 to 16105) is scored, and the held-out split is scored once. Synthetic archives (`scripts/first/term-archive.mjs`) are assumptions about how a campus plays, so a synthetic result grades the detectors' plumbing, not Quad. | Synthetic held-out: in the M16 PR, once on the gate as first registered and once on the amended gate. Real: once, on the first recorded term archive, with the same detectors, thresholds and the amended gate; only that read can justify proposing a sidecar link | synthetic held-out: met on the first gate, not met on the amended gate (surge and stagnation fail; 2026-12-13); real: waiting for the first term archive | E0 |

The Growth page shows G-01 and G-02 directly: they are its Funnel and Invites panels. I-01 is its "What next card" panel, P-01 its "Quad Pulse holdout (P-01)" panel, and O-01 its "Offers: bandit against rotation (O-01)" panel. G-03 to G-05 get their numbers on the page when the feature they test ships with its count.

## Decisions

### 2026-12-06: register opened

G-01 and G-02 registered with the growth measurement PR; they start reading when it is deployed. G-03 to G-05 are registered ahead of the features they test, so their thresholds are fixed before anyone sees a number.

### 2026-12-07: B-01 registered

B-01 is registered with the partners page PR, before any business is contacted. On 2027-02-01 it is read once: met if at least one of the first 10 contacted has signed a recurring contract. If not, the result is recorded here as negative, with each objection heard (price, audience size, category, timing, no reply), and the tiers or the audience are revisited before anyone else is contacted. Contacts after the first 10 do not count toward B-01.

### 2026-12-12: I-01 registered

I-01 is registered with the decision contract PR (ADR-0021), before any card is shown. It has no threshold: it is the baseline. Acting means following the card's link; it does not show the card caused anything, so it stays E2 until a later policy runs against a randomized holdout of this one.

### 2026-12-12: P-01 registered

P-01 is registered with the Quad Pulse PR (ADR-0022), before any player sees Pulse. The rule the owner set for M12 holds: if on the read date the threshold is not met, or the ranges are not separated, Pulse is changed or removed, and that decision is written here with the numbers. A Pulse arm that does worse than the holdout is removed. Underpowered at 12 weeks (an arm under 30) counts as not met.

### 2026-12-12: O-01 registered

O-01 is registered with the offers PR (ADR-0023, milestone M13), before any offer is chosen by the bandit. The rule the owner set for M13 holds: the bandit is kept only if, on the read date, it beats rotation on the registered metric (threshold met, ranges separated, each arm at its minimum) with no drop in day 7 return. Otherwise rotation stays and the bandit is removed, and that decision is written here with the numbers. Underpowered at 12 weeks counts as not met: rotation stays. The re-read was moved from 16 to 12 weeks before any deploy: exposures and decisions are deleted after 90 days, so a 16-week read would have lost the earliest players. Enrollment is limited to players who attested 18+ at checkout (ADR-0023 §2.4), so the sample may grow slowly; that is accepted, not worked around. Before any deploy, review changed the unit from the decision to the player-day (UTC): every homepage load is a decision, so counting decisions let one player's reloads and taps dominate the bandit's counts and narrowed the 95% ranges as if repeated views were independent.

### 2026-12-13: F-01 registered

F-01 is registered with the FIRST shadow PR (ADR-0026, milestone M16), after the detectors were tuned on the synthetic train split and before the held-out split was scored: the gate above is fixed first, then the held-out numbers are written here whatever they are. The owner's rule for M16 holds: only if detections precede the director's triggers or staff notes with the registered precision and lead time may an ADR propose a sidecar link. A synthetic pass is not that evidence; the gate is run again, unchanged, on the first real term archive.

### 2026-12-13: F-01 read on the synthetic held-out split

Read once, after the registration commit, on seeds 16101 to 16105 (five synthetic terms, 849,473 events): battle precision 0.794, median lead 7 minutes (gate 0.7 and 5); surge 0.629 and 2 minutes (gate 0.6 and 2); stagnation 0.676 and 3 minutes (gate 0.6 and 2). Every kind met its gate, on synthetic data, so the grade stays E0. Read beside it and deciding nothing: most director triggers on these terms are chance swings at about 1,500 plays a day, and on the planted surges and stagnations themselves the median lead over the director is 0 minutes; the battle lead reflects the noting delay the generator planted. Decision: keep the shadow offline, propose no sidecar link (ADR-0026 §2.6), and read F-01 again, unchanged, on the first recorded term archive. Details in `FIRST.md` §6.

### 2026-12-13: F-01 amended after review, before the real read

Review of the M16 PR found three faults in the gate as first registered, and F-01 is amended for them. Every change makes the gate stricter; no detector threshold changes. The amendment is made after the synthetic held-out numbers were seen (including the reviewer's estimate of the effect of the first change), so the synthetic re-read below is not a blind read; the real read is.

1. **Same-minute hits.** The scorer counted a trigger in the detection's own minute as a hit with lead 0. The milestone asks for detections that *precede* the director, so a hit now needs the trigger at least 1 minute later; a same-minute detection is late.
2. **No chance baseline.** At about 1,500 plays a day the director fires about 20 quiet and 9 busy triggers a day, so a detection at a random time often finds one within 30 minutes. Precision is now read beside chance precision (the same detections moved whole days, same time of day), and each kind must beat chance by at least 0.15.
3. **Thresholds just under train.** The precision and lead thresholds were set just under the train results (battle 0.817 and 7 minutes, surge 0.621 and 2, stagnation 0.677 and 3), so on identically generated held-out data they mostly checked that held-out resembled train; a pass was close to certain. The thresholds are kept (moving them now would be tuning after seeing held-out), and the chance margin is the part that says whether the detector is useful. Also: the registration commit came 78 seconds after the tool commit, and the generator and detectors were importable in between, so commit order alone cannot show the held-out split was not looked at before registration. There is no sign it was; it is just not provable from history. The script's "refuse the held-out split" guard could never fire once `GATE` was set and has been removed; reading the held-out split once per registered gate is a rule kept by commit order, not by code.

### 2026-12-13: F-01 re-read on the synthetic held-out split, amended gate

Read once, after the amendment commit, on the same seeds 16101 to 16105, same detectors and thresholds. **Not met.**

| Kind | First gate (precision, lead) | Amended: precision | Chance precision | Median lead | Amended gate |
| --- | --- | --- | --- | --- | --- |
| battle | 0.794, 7 min, met | 0.769 | 0.000 | 8 min | met |
| surge | 0.629, 2 min, met | 0.464 | 0.259 | 3 min | not met: precision under 0.6 (0.205 above chance, which passes) |
| stagnation | 0.676, 3 min, met | 0.574 | 0.546 | 4 min | not met: precision under 0.6, and only 0.028 above chance |

Without same-minute hits, 434 surge and 533 stagnation hits are gone (some detections then match a later trigger, which is why these precisions sit a little above the reviewer's 0.453 and 0.527, computed by dropping lead-0 hits only). Stagnation detection on these archives is at chance. Grade stays E0. Decision unchanged and now firmer: no sidecar link (ADR-0026 §2.6); the shadow stays offline; F-01 is read on the first recorded term archive with the amended gate.
