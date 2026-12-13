# ADR-0027: Where the Ranking Runs: in the API Process, not the UCompute Sidecar or a Batch Job

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (milestone M17, ledger #30) · **Linked docs:** ADR-0021, ADR-0022, ADR-0023, `UCOMPUTE.md`, `PERFORMANCE.md` §21e, `EXPERIMENTS.md` (I-01, P-01, O-01, U-01)

## 1. Context

M17 puts the UCompute sidecar to work (name pre-screen and staff blurbs; embeddings were removed by the first Cherry Null review and stay removed) and asks one placement question: where should the ranking model run? "The ranking model" is what orders things for one player on a request:

- **M11, the what-next card** (ADR-0021): `decide` scores the candidates (territory 3, play Quad 2, one offer 1, NO_ACTION 0) on every signed-in homepage view. Its inputs are fresh per request: did the player place a pixel today, which of their cells were painted over since they last looked.
- **M12, Quad Pulse** (ADR-0022): `pulseRegions` ranks the changed cells into regions for that same view.
- **M13, offers** (ADR-0023): `banditPick` chooses one offer from per-campus counts of followed offers (`decisions.offerStats`, one indexed query).

All three are pure functions in `@quad/core`, called in the API process today. A later learned ranker would replace or sit beside them. Three places are possible.

## 2. Candidates and evidence

**Measured** (`scripts/bench/ranking-placement.mjs`, `PERFORMANCE.md` §21e; Apple M2, 8 GB, Node 22.23, 2026-12-13, three runs): the same `decide` with O-01's bandit policy, timed three ways.

| Where | p50 | p95 | p99 | Notes |
| --- | --- | --- | --- | --- |
| API process (`decide` in-process) | 0.0003 ms | 0.0004 to 0.0006 ms | 0.0008 ms | 100,000 calls |
| Sidecar (same `decide` behind loopback HTTP in another process) | 1.6 to 1.9 ms | 2.3 to 2.7 ms | 3.2 to 3.9 ms | 5,000 calls; in one earlier run a single call passed 300 ms |
| Offline batch (a Map read of a precomputed answer) | under 0.0001 ms | 0.0002 ms | 0.0003 ms | plus about 14 to 22 ms to rank 10,000 players once |

The sidecar row is a floor: it has no model in it. UCompute itself has no ranking or scoring endpoint (its API is `/v1/chat/completions`, `/v1/completions`, `/v1/embeddings`; `crates/common-api/src/lib.rs` in `div0rce/ucompute-dev`), so a ranker there would be a generation call. UCompute's own committed benchmark puts the first token of Qwen2.5 0.5B (Q4_K_M, Metal, M2) at 37 ms; its two smaller catalog models are `smollm2-360m-instruct-q8_0` at about 30 ms and `stories15M` (a 15M-parameter story model) at 4.4 ms, on the same M2 (`benchmarks/results/20261014T164004Z-…` and `…163828Z-…`). None is a ranker, and even the smallest adds its first token on top of the loopback hop. UCompute's admission control shares the engine's slots between every caller (`admission.rs`: at most `max_concurrent` generations, the rest queue up to `queue_timeout_ms`), so a ranking call would wait behind name checks and blurbs.

**Evidence grade.** These are latency measurements on one development machine, not production and not player outcomes. On the `EXPERIMENTS.md` scale they decide nothing about whether any ranking helps players (E0 for that); they bound what each placement costs. The comparison does not depend on the machine: the in-process and sidecar rows differ by more than three orders of magnitude.

**Compared:**

| | API process | UCompute sidecar | Offline batch |
| --- | --- | --- | --- |
| Latency on the request | microseconds | about 2 ms with no model; 37 ms or more with one, plus queueing | microseconds to read |
| Failure isolation | fails only with the request; pure code, no I/O | a new failure on the homepage path: needs the 300 ms fallback, and M17's test shows the fallback works only because no gameplay path waits on it | a missed job serves stale answers; no request-time failure |
| Freshness (M11, M12 need it) | per request | per request | stale by up to a run: "played today" and "changed since you last looked" would be wrong for the rest of the day |
| Cost | none new | a model resident in RAM on the one host, shared slots with the pre-screen | a scheduled job and a table |
| Privacy | as today | as today if loopback (UCompute's rules) | a stored ranking per player: new data to list in `PRIVACY.md` |
| Fits the M11 to M13 contract | yes, it is the contract (`observe`, `evaluate`, `present`, `attribute`) | only through a network hop inside `evaluate` | only for inputs that do not change within a day |

## 3. Decision

1. **The ranking runs in the API process**, as pure `@quad/core` functions, as it does now. A learned ranker, when one is registered, is a pure function over a model read into the API process (coefficients, a small table), called from `evaluate`, with its policy name stored on each decision as ADR-0021 requires.
2. **Not in the UCompute sidecar.** UCompute is for text jobs off the gameplay path (names, blurbs). It has no ranking endpoint, a model call costs tens of milliseconds and queues behind other jobs, and the homepage card would gain a failure mode it does not have. The 300 ms fallback is a guard for name checks, not a budget to spend on the homepage.
3. **Offline batch only for slow-moving aggregates.** If a ranker needs inputs that are expensive to compute and change slowly (a campus's offer statistics, a model's weights), a scheduled job computes those and the API reads them, as the bandit's counts already come from one indexed query. Per-player answers are not precomputed: they would be stale for M11 and M12.
4. **Nothing ships with this ADR.** No ranker is added and no ranking moves. The benchmark script stays as the evidence.

## 4. Consequences

+ The homepage card keeps no network dependency; its latency is the reads in `observe`, not the ranking.
+ The sidecar stays isolated to name checks and blurbs, which M17's test proves gameplay never waits on.
− A ranker too large for the API process (a neural model) has no home under this decision; it would need a new ADR with its own measurement.
− The benchmark is one machine's; production numbers would come from the API's own request timings if a ranker is added.

## 5. Alternatives Considered

- **Embeddings in UCompute for similarity ranking:** rejected again; the Cherry Null review removed them because nothing read them, and they come back only with a reader and a registered baseline (`UCOMPUTE.md` §4).
- **A separate ranking service:** the sidecar row is its floor, and it adds a deploy unit to a one-host setup.

## 6. When to Revisit

- A ranker is registered in `EXPERIMENTS.md` whose model cannot be held in the API process.
- O-01 is read and the bandit stays, and its counts query shows up in the homepage's timings.
- UCompute gains a scoring endpoint with a measured latency under a few milliseconds.

## Document Control

- **Path:** `docs/adr/0027-where-the-ranking-runs.md` · **Acceptance:** ☑ three candidates compared on latency, failure isolation, cost and the M11 to M13 needs ☑ measured locally, grade stated ☑ UCompute read at source level ☑ embeddings stay removed ☑ no code change to the ranking.
