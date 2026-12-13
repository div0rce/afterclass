# Quad: Performance Budgets & Scalability

> **This document owns Quad's concrete, testable performance budgets, scalability assumptions, and performance-test expectations.** Every budget has a **target** and a **blocking threshold** so claims are verifiable (`PRIN-ALIVE`). It conforms to all Phase 1–3 docs and does **not** rewrite any contract.
>
> **Altitude:** budgets + measurement + scalability. **No** code/benchmarks/dashboards/config. **No** versions (`TECH_BASELINE.md`). Tenant-neutral (Rutgers Quad = tenant #1). Numbers below are **initial budgets** to validate via load tests (`LG-5`) and tune via ADRs; the *shape* (target + blocking + method) is the contract, the exact figures are tunable.
>
> **Measurement convention:** latencies are **p95** unless noted, measured server-side excluding client network where stated; client metrics assume a **representative mid-tier mobile device on a typical campus network**.

---

## 1. Purpose & Scope
The canvas must *feel instantaneous* at thousands of concurrent users while never trading away correctness or fairness. This doc fixes the budgets that make "alive" measurable. **In scope:** principles, critical journeys, the budget table, per-layer budgets, scalability/load tiers, degradation, anti-patterns, observability + perf tests, invariants. **Out of scope:** concrete infra (`DEPLOYMENT.md`), dashboards/alerts detail (`OBSERVABILITY.md`), overall test strategy (`TESTING.md`), contract definitions (owned by their docs).

## 2. Responsibilities vs. Non-Responsibilities
| Performance **owns** | It does **not** own |
| --- | --- |
| Budgets (target + blocking) + measurement methods | Contracts (API/WS/DB/ES/render/cooldown/auth/tenant) |
| Scalability assumptions + load tiers | Concrete infrastructure (`DEPLOYMENT.md`) |
| Required performance tests + regression gates | Dashboard/alert specifics (`OBSERVABILITY.md`) |

## 3. Performance Principles
- **`P-DP-1` Testable budgets**: every target has a blocking threshold + measurement (`PERF-INV-1`).
- **`P-DP-2` User-perceived responsiveness**: optimize the journeys users feel, not vanity metrics.
- **`P-DP-3` Graceful degradation**: shed quality, never correctness (`§18`).
- **`P-DP-4` Correctness over speed**: never a fairness/security shortcut for latency (`PERF-INV-2`).
- **`P-DP-5` Mobile-first**: budgets assume mid-tier mobile, not a workstation.

## 4. Critical User Journeys
Initial canvas load · pan/zoom · place pixel · cooldown display · live WS update · reconnect/resnapshot · report→rollback moderation · replay playback · archive browsing · leaderboard/profile/heatmap loading. Each maps to budget rows (§5) and a perf test (§21).

## 5. Performance Budget Table
| # | Metric | Target (p95) | Blocking threshold | Method |
| --- | --- | --- | --- | --- |
| B01 | Initial HTML/app-shell interactive | < 1.5 s | > 3 s | synthetic (mid-tier mobile) |
| B02 | Canvas metadata load | < 150 ms | > 500 ms | API timing |
| B03 | Snapshot fetch + decode (typical canvas) | < 800 ms | > 2 s | client timing |
| B04 | First canvas paint after decode | < 200 ms | > 800 ms | client timing |
| B05 | Pan/zoom FPS | ≥ 55 fps | < 30 fps | render profiler |
| B06 | Pixel placement API (server-side) | < 100 ms | > 300 ms | API timing |
| B06e | Placement end-to-end ack (incl. network) | < 250 ms | > 750 ms | client timing |
| B07 | Event append + projection update (in-txn) | < 30 ms | > 100 ms | DB timing |
| B08 | Cooldown check read (Redis) | < 5 ms | > 25 ms | Redis timing |
| B09 | WS delta fan-out (commit → other clients) | < 200 ms | > 1 s | end-to-end probe |
| B10 | Client delta-to-paint | ≤ next rAF (~16 ms) | > 100 ms | render profiler |
| B11 | Reconnect → consistent state | < 2 s | > 5 s | client timing |
| B12 | Leaderboard/profile/analytics query (cached) | < 200 ms | > 1 s | API timing |
| B13 | Replay scrub/jump (with checkpoints) | < 300 ms | > 1.5 s | client timing |
| B14 | Archive artifact (final image) load | < 1.5 s | > 4 s | client timing |

Budgets are **per tenant/canvas** and hold at the launch load tier (§17). Blocking thresholds **gate launch** (`LG-5`) and, where feasible, **gate merge** on the hot path (§21).

## 6. Frontend Performance
- **React boundaries:** the canvas is a client island; **no per-pixel React re-render**: deltas go to `@quad/render`, not React state (`FE-INV-7`, `PERF-INV-4`).
- **Bundle/code-split:** lazy-load heavy/non-critical views (replay, admin); keep the canvas path lean.
- **Mobile input latency:** gestures handled in the engine, not via heavy state churn; tap→feedback feels immediate.
- **Accessibility not sacrificed:** keyboard/ARIA parallels remain even under degradation (`FRONTEND.md` §10).

## 7. Rendering Performance (`@quad/render`)
- **Budgets:** B04/B05/B10. **Dirty-region + rAF coalescing**; many deltas → one frame.
- **2D baseline** with offscreen 1px/cell buffer; visible frame = single transformed blit.
- **Memory budget:** offscreen buffer ≈ W×H×4 bytes (e.g., 1000² ≈ 4 MB, 2000² ≈ 16 MB); cap client buffer (≈ ≤ 64 MB) → **tiling** beyond.
- **Low-end/mobile:** degrade to ≥ 30 fps + cheaper blit before stutter.
- **WebGL/tiling upgrade triggers:** sustained sub-budget FPS, or canvas size exceeding the memory cap → `ADR-0005`.

## 8. API Performance
- **Hot placement path** (B06): minimal work before the atomic append, resolve tenant, authn (cached session), authz, validate, cooldown read, append.
- **Idempotency/validation overhead** kept small (indexed key check; schema validation is cheap).
- **Auth/session lookup** is a fast server-side read (Redis-backed sessions).
- **Tenant resolution** is an in-memory registry lookup.
- **Error paths** are cheap (no heavy work on rejection, incl. `COOLDOWN_ACTIVE`).

## 9. Database Performance
- **Event append** (B07): sequential insert into the active-canvas partition.
- **Current projection update**: single-cell upsert (PK `(canvas,x,y)`), atomic with append.
- **Pixel history lookup**: index-backed `(canvas,x,y,seq)`, paginated.
- **Stats/leaderboard projections**: eventually consistent, off the hot path.
- **Indexing/partitioning**: per `DATABASE.md` §13–§14; partition pruning keeps the hot path fast; archived partitions cold.

## 10. Redis/Valkey Performance
- **Cooldown check/set** (B08): O(1) reads/writes; sub-5 ms target.
- **Presence**: approximate counters with heartbeat TTL.
- **WS fan-out / pub/sub**: low-latency publish; contributes to B09.
- **Key eviction constraints**: cooldown keys **protected from eviction** (eviction = unfair early placement, `COOL-INV-12`).

## 11. WebSocket Performance
- **Connection targets**: launch tier ≈ **10k+ concurrent connections per tenant** (stretch 25k+), horizontally scaled (§16).
- **Fan-out latency**: B09.
- **Batching/coalescing**: coalesce rapid deltas, especially to slow clients (`WEBSOCKETS.md` §14).
- **Backpressure / slow-client**: bounded send buffers; never block the server. Each socket's outbound buffer is capped at 1 MiB; a client over it is closed with 1013 and resyncs from the snapshot (`WEBSOCKETS.md` §14).
- **Presence cost**: O(N) sends per canvas per second at most, whatever the join rate. Presence is broadcast at once on a quiet canvas, then coalesced to one trailing broadcast per second (`WEBSOCKETS.md` §16). Before this, every join and leave went to every subscriber, so N joins cost O(N²) sends.
- **Reconnect storms**: clients back off exponentially (1 s to 30 s) with full jitter, so a deploy's reconnects spread over the window rather than landing together.

## 12. Cooldown Performance
- **Recompute interval**: ~30–60 s (illustrative; `COOLDOWN.md`).
- **Load-score input collection**: cheap reads from Redis/metrics; off the placement path.
- **Cooldown check latency**: B08.
- **Fail-closed**: under Redis uncertainty, reject placements (correctness > availability of writes).
- **Write-load is naturally bounded**: sustained placement rate ≈ `activeUsers / cooldownSeconds` (e.g., 10k users at the 5-min floor ⇒ ~33 placements/s); the dynamic cooldown rises under load, further capping append throughput (`PERF-INV-9`), a key scalability property.

## 13. Event-Sourcing / Rebuild Performance
- **Projection rebuild**: bounded by canvas event count; **checkpoints/keyframes** keep rebuild/scrub cheap (`EVENT_SOURCING.md` §14).
- **Shadow verification**: run off-peak/async; not on the hot path.
- **Replay/chunk derivation**: chunked + precomputed assets for archived terms (`REPLAY.md`).

## 14. Analytics / Leaderboards / Profiles / Heatmaps Performance
- **Projection freshness**: eventually consistent; "today" refreshes promptly.
- **Cache TTLs + stale-while-revalidate**: short-TTL cached reads (B12); serve stale while recomputing where acceptable.
- **Query budgets**: B12; always paginated/bounded.
- **Precomputation**: heatmap tiles + leaderboard projections precomputed; never computed on the placement path.

## 15. Archives / Replay Performance
- **Final-image generation**: server-side, off-peak at freeze; not user-blocking.
- **Replay asset generation**: precomputed at archive; reproducible from log.
- **Archive browsing**: B14; immutable artifacts are CDN/cache-friendly.
- **Post-archive correction artifact**: generated separately, exceptional (`ARCHIVES.md`).

## 16. Scalability Model
- **Single-tenant launch**: one busy tenant meets all budgets.
- **Multiple tenants**: tenants are independent; load doesn't bleed across (`COOL-INV-10`, `TENANT-INV-5`).
- **Horizontal API scale**: stateless api instances behind a load balancer.
- **WS instance scale**: many WS instances; **Redis pub/sub** connects them (fan-out latency is the scaling watch-item).
- **Redis fan-out limits**: monitor pub/sub throughput; shard/scale Redis as connection counts grow (topology → `DEPLOYMENT.md`).
- **Postgres scaling**: read replicas for projections/queries; the append hot path is bounded by cooldown (§12); partitioning per canvas.

## 17. Load Tiers
| Tier | Scale | Budget posture |
| --- | --- | --- |
| **Local/dev** | 1–few users | functional, not load-validated |
| **Closed pilot** | tens–hundreds | budgets met; observe real behavior |
| **Rutgers public launch** | ~10k+ concurrent/tenant | **all blocking thresholds must pass** (`LG-5`) |
| **Multi-tenant future** | many tenants concurrently | per-tenant budgets hold; horizontal scale |

## 18. Graceful Degradation
Under stress, shed quality in this order, **always preserving placement correctness/fairness**:
1. Lower rendering FPS (≥30) + cheaper blit.
2. Batch/coalesce deltas to slow/lagging clients.
3. Force `ReconnectRequired` → snapshot resync for far-behind clients.
4. Serve cached/stale projections (leaderboards/analytics/heatmaps).
5. Delay/defer heavy analytics + non-critical jobs.
6. (Cooldown naturally rises under load, reducing write pressure.)
Placement validity, cooldown enforcement, audit, and tenant isolation are **never** degraded.

## 19. Anti-Patterns (forbidden)
- **Polling** the live canvas (use WS deltas) (`PERF-INV-3`).
- **Per-pixel React state/re-render**.
- **Unbounded history/query** (always paginate) (`PERF-INV-6`).
- **Synchronous heavy analytics on the placement path** (must be async) (`PERF-INV-5`).
- **Client-side authority** for cooldown/fairness.
- **Redis as durable truth** (`PERF-INV-8`).

## 20. Observability Requirements
(Detail → `OBSERVABILITY.md`.) Collect: latency histograms for B01–B14; FPS/frame-time; WS connection counts + fan-out latency; cooldown value + load score; projection lag; error/rejection rates; queue depths. Traces/spans across the placement hot path. With group commit on (§21c), the API also reports the `quad_place_batch_*` and `quad_place_queue_*` metrics (`OBSERVABILITY.md` §5). **Alert** when a metric approaches its blocking threshold. **Regression detection**: track budget metrics over releases.

## 21. Performance Testing Expectations
(Strategy → `TESTING.md`.)
- Microbenchmarks where useful (cooldown calc, projection apply).
- **API latency tests** (B06/B07/B12) against real Postgres/Redis.
- **DB integration benchmarks** (append/projection/history at volume).
- **WS fan-out load tests** (connection counts + B09).
- **Rendering FPS tests** (B05/B10) on representative inputs/devices.
- **Reconnect tests** (B11) and **replay scrub tests** (B13).
- **Archive generation tests** (B14/freeze pipeline).
- **Tenant isolation under load** (no cross-tenant degradation).
- **No-regression budgets in CI** for the canvas hot path where feasible (B06/B07/B10).

## 21a. Socket load runs (`scripts/load/socket-load.mjs`)
What it measures, per run:

| Number | Meaning |
|---|---|
| `connect.successRate` | Sockets that reached `CanvasSubscribed` within 15 s, out of `--clients` |
| `acks.p50ms/p95ms/p99ms` | For every accepted placement: the POST's answer time minus its send time (B06e as the client sees it) |
| `deltas.p50ms/p95ms/p99ms` | For every accepted placement and every subscribed socket: the `PixelPlaced` arrival time minus the time the POST was sent (B09 measured end to end, fan-out included) |
| `deltas.missing` | Deliveries that never arrived (accepted placements × sockets − arrivals) |
| `serverErrors` | 5xx answers + network failures + socket `Error` frames + sockets the server closed mid-run |
| `placements.refused` | 4xx answers by status: cooldown, battery and rate-limit refusals are rules working, not errors |
| `memory.rssBefore/rssAfter` | `process_resident_memory_bytes` (the API's `/metrics` now also reports it and `nodejs_heap_used_bytes`), or null when unreachable. The public edge does not proxy `/metrics`, so on staging pass `--metrics http://127.0.0.1:<api port>/metrics` through an SSH tunnel to the API |

Each account keeps one placement in flight and waits out its own cooldown; a refused account rests 5 s. So the achieved rate is at most `--rate` and at most what the accounts' cooldowns allow: raise `--clients` for more writers.

**Where it may run.** Local hosts (`localhost`, `*.localhost`, `127.0.0.1`, `::1`) and hosts with a `staging` label. The script exits `2` for anything else, and the API refuses load-test sign-in on production hosts (`TESTING.md` §8b), so a mistaken target fails twice.

**On staging** (a copy with its own database and secrets, `DEPLOYMENT.md`):
1. Set `SYNTHETIC_SIGNIN_SECRET` (`openssl rand -hex 32`) in the staging API's environment and restart it. The API logs that load-test sign-in is on.
2. Check the plan: `node scripts/load/socket-load.mjs --target https://quad.staging.afterclass.lol --clients 200 --rate 20 --duration 60 --dry-run`.
3. Run it from a machine other than the server, with the secret in the environment only: `LOAD_SYNTHETIC_SECRET=… node scripts/load/socket-load.mjs --target https://quad.staging.afterclass.lol --clients 200 --rate 20 --duration 60 --max-p99 500`. It exits non-zero below 99% connect success (`--min-connect`), on any server error, or over `--max-p99` when given. Step N up (100, 200, 500, 1,000) and keep each report.
4. Unset the secret and restart when done. The synthetic accounts stay (marked; they count for nothing) so the next run reuses them.

The run itself is not a placement storm: at 1,000 sockets every accepted placement is 1,000 sends, so start with a low `--rate` and watch memory between steps.

**On the operator host** (no separate staging machine yet): `deploy/host/staging.sh` (`DEPLOYMENT.md` §6) brings up a loopback-only copy beside production and runs each step as `staging.sh load <clients> [rate] [seconds]`, with production's `/readyz`, load average and memory checked before and after and the report kept in `~/quad-staging/reports/`. The harness then shares the server's CPU and has no real network between it and the API; §21b says what that means for the numbers.

**On production: never.** The harness refuses the host, the API refuses the sign-in, and the live presence count would show the sockets to real players. A production check is the status page and `/readyz`, not load.

## 21b. Socket load results
**Run of 2026-12-07** (00:31–00:48 US Eastern), the 1,000-socket acceptance test: at 1,000 sockets, p95 placement acknowledgement inside B06e and zero replay divergences, or the pilot gate stays closed.

- **What ran.** `main` at `3d0dc7c` plus this change's harness and replay check (scripts only; the API is `3d0dc7c`'s). Host: the operator desktop (16 cores, 15 GB RAM, Postgres 17 with its WAL on the same spinning 2 TB disk as production's, `fsync` and `synchronous_commit` on, `commit_delay` 0, WAL archiving on), through `deploy/host/staging.sh`: database `quad_staging` in production's Postgres, a Redis server of its own, the API alone on `127.0.0.1:3021` with `NODE_ENV=production` and `QUAD_DYNAMIC_COOLDOWN=1`, a 256×256 canvas, no web app and no edge.
- **Method.** `staging.sh load <clients> <rate> 60` on the host with `--local`, steps 100 → 200 → 500 → 1,000 sockets, 5 placements a second, then 1,000 at 10 a second. Production's `/readyz` answered ready before and after every step; the 1-minute load average never passed 1.9 on 16 cores and available memory stayed above 13,000 MB.
- **Caveats.** The harness ran on the same machine as the API and the database, so its CPU is shared with the server and there is no network between them: these latencies include that contention and exclude real network, so a phone on campus would see more, not less. Each account keeps one placement in flight and has a battery of 3, so the accounts that had already played in earlier steps were refused for cooldown (`429`); that is the rules working. Postgres was shared with production at near-zero traffic. One canvas, one API process.

| Step | Connected | Ack p50 / p95 / p99 (ms) | Delta p50 / p95 / p99 (ms) | Deliveries (missing) | Sent / accepted / refused | Server errors | API RSS before → after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 @ 5/s | 100/100 | 23 / 30 / 51 | 22 / 29 / 50 | 10,000 (0) | 100 / 100 / 0 | 0 | 191 → 186 MB |
| 200 @ 5/s | 200/200 | 596 / 8,684 / 10,030 | 596 / 8,083 / 9,021 | 40,000 (0) | 231 / 200 / 0 | 31 × 503 | 186 → 218 MB |
| 200 @ 5/s, again | 200/200 | 26 / 2,079 / 3,074 | 25 / 2,079 / 3,066 | 40,000 (0) | 200 / 200 / 0 | 0 | 218 → 218 MB |
| 500 @ 5/s | 500/500 | 26 / 1,084 / 1,564 | 23 / 1,081 / 1,563 | 109,000 (0) | 300 / 218 / 82 × 429 | 0 | 218 → 227 MB |
| **1,000 @ 5/s** | 1,000/1,000 | **31 / 734 / 3,629** | 26 / 733 / 3,616 | 180,000 (0) | 300 / 180 / 120 × 429 | 0 | 187 → 231 MB |
| 1,000 @ 10/s | 1,000/1,000 | 2,419 / 8,114 / 9,092 | 2,273 / 6,633 / 8,345 | 439,000 (0) | 600 / 439 / 115 × 429 | 46 × 503 | 231 → 242 MB |
| **1,000 @ 5/s, verification run** | 1,000/1,000 | **32 / 2,837 / 3,542** | 29 / 2,761 / 3,408 | 300,000 (0) | 300 / 300 / 0 | 0 | 235 → 303 MB |
| 1,000 @ 5/s, verification run, again | 1,000/1,000 | 34 / 4,543 / 5,248 | 30 / 4,462 / 5,157 | 299,000 (0) | 300 / 299 / 0 | 1 × 5xx | 248 → 295 MB |

**Verification run** (2026-12-07, 01:23–01:30 US Eastern, an independent re-run of the 1,000 step only): the same host, script and settings, on a freshly created `quad_staging` with a fresh build of this branch on `main` at `a19da63` (the placement path, `placement-repository.ts` and `services/placement.ts`, is unchanged since `3d0dc7c`). Production's `/readyz` was ready before and after each step, the load average stayed under 1.5 and available memory above 13,000 MB. Its p95 is 3.9 and 6.2 times the first run's. The difference is how many placements committed: the first run's 1,000 step reused accounts that had played in four earlier steps, so 120 of its 300 sends were cooldown refusals and only 180 placements (3 a second) took the canvas lock; on the fresh database every send was accepted, so 5 a second really committed. With 180 to 300 samples a run, p95 is the 9th to 15th slowest placement, so one slow flush on the shared disk moves it by seconds (the earlier 200 steps already varied from 2.1 to 8.7 s). The verification run's `pg_stat_activity` samples agree with the bottleneck below: 289 active samples on `LWLock:WALWrite`, 188 on `Lock:advisory`, 74 on `IO:WalSync`, 1 on CPU; the API used 10% of one core and the host stayed at least 86% idle.

The 503s are `P2028`: Prisma could not start a transaction in time because every pool connection was held by a placement queued on the canvas lock (in the first 200 step some also expired while queued). Nothing else logged an error.

**Replay check** (`scripts/replay-db.mjs` on `quad_staging` after the last step): 1,337 events, 1,323 painted cells, **0 divergences** between the replayed log and the stored projection. Verification run: 300 events, 300 cells, 0 divergences after its first step, and 599 events, 598 cells, 0 divergences after its second.

**Verdict: the M2 test fails; the pilot gate stays closed.** At 1,000 sockets and 5 placements a second, p95 acknowledgement was 734 ms in the first run, against B06e's 250 ms target and just under the 750 ms blocking line, but that run committed only 3 placements a second; with all 5 committing, the verification run measured 2.8 s and 4.5 s, past blocking. At 10 a second it was 8.1 s with 46 server errors. B09 (delta p95 733 ms in the first 1,000 @ 5/s step, 2.8 and 4.5 s in the verification run, 6.6 s at 10 a second) and B06 (server-side, which on loopback is the ack: past 300 ms blocking) fail with it. The replay half passes.

**The bottleneck is the Postgres commit path, not sockets.** Every placement takes the per-canvas advisory lock and holds it until its commit is flushed to the WAL, so placements on one canvas commit one at a time, each paying a WAL flush on a spinning disk that production's Postgres and its WAL archiving also write to. Sampling `pg_stat_activity` every 0.5 s during the steps found the staging backends waiting on `Lock:advisory` (the queue) and `LWLock:WALWrite` / `IO:WalSync` (the flush) and almost never on CPU. Medians stay at 25–30 ms; the tail is stalls of one to nine seconds when a flush is slow, and at 10 a second the queue never drains. The rest was idle: the API process used 4% of one core over the 1,000 @ 5/s step and 14% at 10/s, host CPU never fell below 64% idle (sampled from the second 200 step on), and fan-out delivered every one of the 818,000 deltas. The delta percentiles track the acknowledgement percentiles, the delta usually arriving first, so the delta tail is the commit tail. The event loop and fan-out are not what to fix. What would move the tail is the commit path: the WAL on faster storage than this disk, or fewer flushes per placement under the lock (group commit, `commit_delay`, or `synchronous_commit = off` for placements, each a durability decision for an ADR); the numbers above are what the current setup does.

## 21c. Placement group commit (ADR-0019)
The fix for §21b's failed M2 step: placements on one canvas that arrive close together commit in one transaction, so one WAL flush serves all of them, and each still gets its own result. Behind `QUAD_PLACE_BATCH` (off by default). §21c.1–21c.9 are the design as approved; §21c.10 is what was built and measured.

### 21c.1 Every side effect of a placement today, and where it happens

**Before the transaction**, per request, with no lock held:

| # | Effect | Where |
|---|---|---|
| 1 | Write rate limit, in Redis (`RATE_LIMITED`) | `routes/pixels.ts` preHandler |
| 2 | Shape checks: tenant, principal, `Idempotency-Key` header, body | `routes/pixels.ts`, `services/placement.ts:147` |
| 3 | Idempotency fast path: `game.findPlacement`, a DB read. A replay returns the stored result with no fan-out | `placement.ts` |
| 4 | `findCurrentCanvas`, then bounds and palette checks | `placement.ts` |
| 5 | `cooldownInForce`: a Redis rate-counter read, or the DB count if Redis fails | `placement.ts` |
| 6 | `rulesInForce`: the rules loader | `placement.ts` |

**Inside the transaction** (`gameplay-repository.ts:326`, `place`). The advisory lock is held from step 7 until the commit finishes.

| # | Effect |
|---|---|
| 7 | `pg_advisory_xact_lock(hashtext(canvasId))` (`:220`) |
| 8 | Idempotency under the lock: a stored placement gives `duplicate` or `idempotency_conflict` |
| 9 | Another command already used the key (`pixel_events` or `quad_powerup_use`): `idempotency_conflict` |
| 10 | `readFacts`: `clock_timestamp()`, the canvas row, the player's `quad_player_state`, the rally buff, shields, events |
| 11 | Canvas not `active`: `inactive` |
| 12 | `decide`, pure (`gameplay.decidePlacement`): battery and cooldown, free placement, shields, Burst, power-up grant. The two dice rolls are drawn here |
| 13 | `max(seq)` for the canvas |
| 14 | Per painted cell (a Burst has up to 9): read the previous colour, insert into `pixel_events` (BEFORE INSERT trigger sets `burst_of`; append-only triggers), upsert into `pixels` |
| 15 | Upsert `quad_player_state` |
| 16 | `COMMIT`: the WAL flush. The lock is released only after it (xact locks are released after `RecordTransactionCommit`) |

That is about 12 round trips plus one flush per placement, all under the canvas lock.

**After the commit**, sequentially inside the request (`placement.ts` ~236–272):

| # | Effect |
|---|---|
| 17 | `rateCounter.record` (Redis INCR, best effort) |
| 18 | `getPublicIdentity` (DB read, best effort) |
| 19 | `bus.publish`, one per cell (Redis PUBLISH, then WS fan-out on every node). Published only for `placed`, never for a duplicate |
| 20 | `onPlaced`, then `recordPlay` (`app.ts:298`, `platform/play.ts`). Skipped for synthetic accounts and campuses that do not offer the game. Each step is best effort: `progress.played` (`game_participation` + `game_days`, 1 commit); `payForPlay` (`economy.apply` ×2, each its own transaction and commit, idempotent by `play:<key>` and `first:<game>:<day>`); `trackStreak` (streak row transaction, notifications); `qualifyInvites` (invite tallies, rewards, inviter achievements); `checkIt` (`playTotals`, then `checkAchievements` when an unlock is possible) |
| 21 | `201` with the result |

**Outside the request path**, all reading the same tables:
- Rival notices (`runRivals` timer, reads `game_days` and `pixel_events`).
- Moderation rollbacks (own transaction, takes the same canvas lock).
- Director, events and power-ups (same canvas lock).
- The replay check (log against projection).

**Finding A: the M2 run did not measure real-player commit load.** For a real player, the ack waits for steps 17–20, which add about 3 more WAL-flushing commits (played, ledger, streak) on the same disk. Synthetic load accounts skip step 20, so a real player's ack today costs about 4 flushes, not 1. These commits are not under the canvas lock, so they do not queue other players, but they add to the ack time.

**Finding B: fan-out order today depends on timing.** Concurrent requests publish after their own commits, each after its own identity lookup. So a delta with seq N+1 can reach Redis before seq N. `canvas-client.ts:326` treats `seq > watermark + 1` as a gap and refetches the whole snapshot. Under load that becomes a refetch storm across every connected client.

### 21c.2 Local measurement (shape only)

**Setup:** Postgres 17.12 in Docker on an SSD laptop, `synchronous_commit=on`, `commit_delay=0`. One canvas and 400 users. The real `game.place` runs in a closed loop; a timed `pg.Client` splits each transaction. The batch rows run a prototype of the set-based batch transaction from §21c.3.

**Today's path** (p50 / p95, ms):

| Concurrency | Throughput | End to end | Lock wait | Body under lock | Commit | Lock held |
|---|---|---|---|---|---|---|
| 1 | 121/s | 7.7 / 12.7 | 0.3 / 0.5 | 6.2 / 10.5 | 0.4 / 1.5 | 6.8 / 11.4 |
| 8 | 145/s | 50 / 79 | 43 / 68 | 5.5 / 9.7 | 0.5 / 1.4 | 6.1 / 10.4 |
| 32 | 115/s | 247 / 514 | 68 / 133 | 6.8 / 14.3 | 0.6 / 1.8 | 7.4 / 15.6 |

At 32 concurrent, most of the end-to-end time is not lock wait. It is waiting for one of the 10 pool connections, which are all held by placements queued on the lock. That is the M2 `P2028` mechanism: Prisma's default `maxWait` is 2 s.

**Batch prototype** (one transaction, set-based reads, multi-row writes, one commit):

| Batch size | Throughput | Lock held per batch (p50 / p95) | Body | Commit | Lock held per placement |
|---|---|---|---|---|---|
| 1 | 135/s | 5.9 / 11.7 | 5.3 | 0.4 | 5.9 |
| 8 | 580/s | 10.2 / 21.8 | 8.6 | 1.5 | 1.27 |
| 32 | 1,572/s | 18.4 / 25.8 | 14.6 | 3.3 | 0.57 |
| 128 | 2,541/s | 47.3 / 90.2 | 34.6 | 12.1 | 0.37 |

**What this shows:**
- **Cost under the lock drops sharply.** On SSD the per-placement cost under the lock is round trips, not the flush. Batching cuts lock time per placement 10–16× at sizes 32–128, and gives one flush per batch.
- **The production host is the other way round.** The M2 `pg_stat_activity` samples are dominated by `WALWrite`/`WalSync`, so the flush is the cost there. Batching fixes both with the same mechanism.
- **Commit time grows with batch size** (more WAL per flush). So 64 is the default cap: about 30 ms under the lock, which is B07's target.

**Session `commit_delay`** (locally the role is a superuser: `SET commit_siblings=1; SET commit_delay=2000`):
- No gain. Today's path at 32 concurrent got worse: 80/s against 115/s, p95 959 ms against 514 ms. The batch rows were unchanged within noise.
- This matches the theory. Placement commits on a canvas are serialized by a lock held through the commit, so no other placement commit can join the group.
- For a non-superuser, `SET commit_delay` failed with `permission denied to set parameter "commit_delay"` (PG17 context: `superuser`; `commit_siblings` is `user`).

### 21c.3 Design

#### Decision
- **Durability stays as it is.** A placement is acked only after its own transaction commits with `synchronous_commit=on`.
- **Throughput comes from group commit by application micro-batching.** Placements for one canvas that arrive close together commit in one transaction, so one WAL flush serves all of them.
- **Each placement keeps its own result:** placed, duplicate, refused (cooldown, battery, shield, no power-up, nothing to paint), conflict, or inactive.

#### Where it lives

| Part | Package | Why |
|---|---|---|
| `game.placeBatch(items, look)`: the one transaction, set-based reads, the in-order decide loop, multi-row writes | `packages/db` (`gameplay-repository.ts`) | All DB I/O lives in `@quad/db`, and it is the only path that appends placements. Each item carries its own `decide` closure, so `@quad/db` still knows nothing about the rules |
| `foldBatch(base, items)`: the pure in-memory part of the decide loop | `packages/db` (exported, no I/O) | So equivalence can be property-tested without a database (the property test lives in `apps/api/src/services/place-batch.test.ts`, beside the real rules it decides with) |
| The batcher (per-canvas queues, window and size, one batch in flight, backpressure, metrics, shutdown) | `apps/api/src/services/placement-batcher.ts` | Timers, process lifetime, HTTP 503 and `/metrics` are runtime concerns |
| Config parsing and defaults | `packages/config/src/placement-batch.ts` | Takes an explicit env record (no `process.env` read), like the rest of `@quad/config` |

The existing `game.place` stays unchanged. It is:
- the flag-off path;
- the serial oracle for the equivalence tests;
- removable later. Once batching has run in production for 4 weeks with zero replay divergences, `place(x)` becomes `placeBatch([x])[0]` (follow-up ADR note).

#### Repository API (`packages/db`)
```ts
type BatchItem<R> = { input: PlaceInput; decide: (facts: GameFacts) => PlaceWrite | R };
type BatchOutcome<R> = PlaceResult<R> | { kind: 'error'; error: unknown };
placeBatch<R extends { ok: false }>(items: readonly BatchItem<R>[], look: Lookback): Promise<BatchOutcome<R>[]>;
// all items share one canvasId (asserted); results[i] answers items[i]
```

**Inside one `db.$transaction`:**
1. Take `pg_advisory_xact_lock(hashtext(canvasId))`, the same lock as today, so it serializes with other processes, rollbacks, power-ups, the director and lifecycle changes.
2. Set-based reads, one round trip each, all under the lock:
   - keys `IN (...)` in `pixel_events` and `quad_powerup_use`;
   - `clock_timestamp()`;
   - the canvas row;
   - `quad_player_state` for `userId IN (...)`;
   - rally buffs for `userId IN (...)`;
   - shields and events (once per batch);
   - `max(seq)`;
   - previous colours for the batch's cells via `unnest(xs, ys)`.

   A key already stored as a placement needs the full `findPlacement` for the Burst cells. That is a rare per-item read.
3. **Decide loop, in arrival order** (`foldBatch`). For each item:
   - **Key in the in-batch map** (accepted earlier in this batch): `duplicate` if it is the same placement, `idempotency_conflict` if not. Only accepted placements enter the map, as serially: a refused command writes no key.
   - **Key found in the DB:** `duplicate` or `idempotency_conflict`, exactly as today.
   - **Canvas not active:** every item is `inactive`.
   - **Otherwise:** build that player's facts. The player's state is the state left by their last accepted placement in this batch, converted by the same `toState` normalizer a DB re-read applies. So a battery check sees earlier spends in the batch exactly as a serial re-read would.
   - Call `item.decide(facts)` inside try/catch:
     - a throw makes that item `{kind:'error'}`, and the others continue (nothing has been written yet);
     - a refusal returns `refused`;
     - acceptance assigns `seq` values in arrival order (a Burst's cells are consecutive). Each cell's `prevColor` is the colour from the earlier batch event on that cell, else the DB colour.
   - Buffer the writes.
4. **Writes, once per batch:**
   - `pixel_events`: `createManyAndReturn` for each placement's first event, which returns the Prisma-generated cuid. Then, only if the batch has a Burst, `createMany` for the follow-on cells with key `burst:<firstId>:<i>`, `payload.g.burstOf` and `burst_of`, as today.
   - `pixels`: one `INSERT … SELECT unnest(...) ON CONFLICT DO UPDATE`, with **one row per cell, the highest seq**. Postgres rejects a second update of the same row in one statement (SQLSTATE 21000), and the projection is the last writer by seq anyway.
   - `quad_player_state`: one upsert with **one row per player**, holding their final state.
   - All `createdAt`/`placedAt` values are the batch's database clock, as today, where every cell is stamped with `facts.now`.
5. **Return; `COMMIT`.** One flush. Nothing is visible unless everything commits.

**Why the state reads stay under the lock.** The requirement is to hold the lock only for the batch's write, not across validation work.
- Everything that does not depend on lock-serialized state now runs before the request is even queued (steps 2–6 and the dice rolls).
- Battery, shields, canvas status, seq and the previous colour are written by other processes under this lock. Reading them before the lock would let two processes overdraw a battery.
- An optimistic version (read early, re-check under the lock) costs the same reads under the lock, so it saves nothing.
- What does change is that the lock covers about 10 round trips per batch instead of about 12 per placement.
- If the body still dominates after batching, the reads in step 2 can be folded into one SQL statement returning JSON. That is phase 2, only if measured.

#### Batcher (`apps/api`)
```ts
interface Queued { item: BatchItem<PlaceRefusal>; enqueuedAt: number; resolve; reject }
// per canvasId: { queue: Queued[], timer?: NodeJS.Timeout, inFlight: boolean }
submit(canvasId, item): Promise<BatchOutcome>
```

**Queueing:**
- `submit` appends to the canvas queue (FIFO, so arrival order = submit order in this process).
- If `queue.length ≥ maxQueue`, it rejects at once with a `PLACE_QUEUE_FULL` error.
- If nothing is in flight and no timer is set, it starts a `windowMs` timer. At `maxBatch` queued items, the batch closes at once.

**When a batch closes:**
- Only if `!inFlight`, it takes up to `maxBatch` items.
- Items older than `queueTimeoutMs` are rejected first as `PLACE_QUEUE_TIMEOUT`, never attempted. Each queued item also has its own `queueTimeoutMs` timer, so it is shed on time even while the batch ahead of it is stuck; the check at batch start is the backstop for a late timer.
- It sets `inFlight` and calls `placeBatch`.

**When a batch's transaction settles** (commits or fails; the fan-out below does not hold the canvas):
- It clears `inFlight`.
- If items are waiting, the next batch starts **immediately**, with no window. This is smart batching: under load, batches form while the previous one is committing, so the window only adds latency when the canvas is idle.
- An idle canvas entry is deleted.

**Result mapping:** `results[i]` resolves or rejects item i's promise.
- `{kind:'error'}` rejects that item only.
- If `placeBatch` throws (DB error, timeout, lost connection), every item in the batch is rejected with that error.

**Per process, per canvas:** at most one transaction in flight. The fan-out and answers of committed batches run on a separate per-canvas chain, so they never hold up the next transaction. Different canvases (tenants) run in parallel, so pool use is bounded by active canvases, not by queued requests.

**Shutdown** (`onClose`):
- Stop accepting new items (503).
- Close the open window, drain the queue in batches, then await the batch in flight and every committed batch's answers.
- If the process is killed, queued items are lost but none was acked. Clients retry with the same key.

#### Changes in `placePixel`
- Steps 2–6 are unchanged.
- The `decide` closure is the same one as today. It still computes `after` for the response from the facts it is given, which now include the earlier spends in the batch.
- With the flag on, it calls `batcher.submit(canvas.id, { input, decide })` instead of `repo.game.place`. With the flag off, the code path is exactly today's.

#### Fan-out and post-commit effects
After the batch commits and **before** any item's promise resolves, the batcher calls one batch-level hook that the placement service provides. The canvas is already free for the next batch: the hooks of successive batches run one after another on a per-canvas chain, in commit order, and each is bounded by `FANOUT_TIMEOUT_MS` (1 s, `placement-batcher.ts`) from its own commit. Past that bound its answers go out and the chain moves on, so a connected but unresponsive Redis (the publisher has no command timeout) delays answers by at most 1 s and never blocks a later transaction. A publish still pending then stays queued on the one publisher connection, ahead of later ones, so order holds; only a hook still in its identity lookup at the bound can publish after the next batch, which the client's gap refetch covers.
1. `getPublicIdentity` for each distinct accepted actor, run concurrently and best effort.
2. `rateCounter.record` per accepted command (one unit each, as today; a Burst counts as one), best effort.
3. `bus.publish` for every painted cell of every accepted item, **in ascending seq**. The publishes go out back to back on the single publisher connection, which keeps their order, and failures are swallowed as today.

   This fixes Finding B within a process. Across processes, ordering is the same as today: two nodes' batches may publish out of order. The client's gap handling covers that.
4. Then each item's promise resolves in arrival order. Each request continues as today:
   - `onPlaced`, then `recordPlay`, using the first cell's seq for the play key `quad:<canvas>:<seq>` and `deps.now()`;
   - then its `201`.

   The ack still waits for its own follow-up chain, so game_days, active days, the ledger, streaks, invites, achievements and rival inputs are written exactly as before, by the same code, after the commit. Duplicates are never published or followed up. Refused, conflicting and inactive items get the same error mapping as today.

**Unchanged by construction:**
- Idempotency (same key gives the stored result; conflicting key gives 409).
- Rollbacks: a separate transaction under the same lock, serialized with batches.
- Rival notices: timer reads of the same rows.
- Scores and tallies: the same follow-ups.
- The replay check: the event log and projection are row-for-row what a serial run in the same order writes, apart from timestamps.

#### Multi-process correctness
- Each API process has its own batcher. Batches from different processes serialize on the same per-canvas advisory lock.
- `max(seq)` is read under the lock, and in READ COMMITTED each statement after the lock wait sees the previous holder's commit. So seq stays a gap-free total order across processes, and battery, shield and key checks are never stale.
- A batch is atomic, so a multi-process run equals a serial run in the order (batch commit order, then arrival order within each batch). Today the cross-process order is lock acquisition order, which is just as arbitrary.

#### Backpressure
- **Rejections.** `PLACE_QUEUE_FULL` (queue at `maxQueue`) and `PLACE_QUEUE_TIMEOUT` (waited longer than `queueTimeoutMs` before its batch started) both answer **503 with `Retry-After: 1`**. To do that, add both codes to the `BUSY` set in `plugins/errors.ts:17`. That reuses the existing "database busy, nothing written, same Idempotency-Key may be sent again" path.
- **What this replaces.** Today's overload signal is Prisma `P2028` after `maxWait` 2 s. With the batcher, queued placements no longer hold pool connections, so `P2028` from placement queueing goes away.
- **Batch transaction failure.** Every item gets the transaction's error: `BUSY` codes give 503, anything else 500. There is no automatic retry. A client retry with the same key is safe because the next batch re-checks keys under the lock. That also covers the "commit outcome unknown" case, which is the same as today.

#### Config (`packages/config/src/placement-batch.ts`)
```ts
export interface PlacementBatchConfig { enabled: boolean; windowMs: number; maxBatch: number; maxQueue: number; queueTimeoutMs: number }
export function placementBatchConfig(env: Readonly<Record<string, string | undefined>>): PlacementBatchConfig
```

| Env | Default | Bounds | Reason |
|---|---|---|---|
| `QUAD_PLACE_BATCH` | `off` at first merge, `on` after the M2 rerun passes | `on`/`off` | Feature flag. Off means today's exact code path |
| `QUAD_PLACE_BATCH_WINDOW_MS` | 2 | 0–50 | Applied only when idle. A spinning-disk flush is at least 8 ms, so 2 ms costs under 25% of one flush and lets near-simultaneous arrivals share it. 0 gives pure smart batching |
| `QUAD_PLACE_BATCH_MAX` | 64 | 1–256 | Locally about 30 ms under the lock at 64, which is B07's target. Bounds statement and WAL size (at most 576 event rows with Bursts) |
| `QUAD_PLACE_QUEUE_MAX` | 512 | ≥ `maxBatch`, ≤ 10,000 | Per canvas, per process. Above this, waiting exceeds the B06e blocking line at the expected batch rate |
| `QUAD_PLACE_QUEUE_TIMEOUT_MS` | 2000 | 100–10,000 | Same semantics as Prisma's `maxWait` today: shed instead of serving a stale request |

An invalid or out-of-range value **fails boot** with a message naming the variable, so a typo cannot silently run with defaults. `apps/api/runtime.ts` reads `process.env` and passes the record in.

**Config tests:** defaults; each variable parsed; each bound rejected at both edges; `maxQueue < maxBatch` rejected; flag spellings (`on`/`off`, unset gives the default); no `process.env` access (the function is pure over its argument).

#### Metrics
Added to `MetricsRegistry` with a small histogram renderer. There is no canvas label, to keep cardinality bounded.

| Metric | Type | What it shows |
|---|---|---|
| `quad_place_batch_size` | histogram, buckets 1,2,4,8,16,32,64,128,256 | Batch sizes |
| `quad_place_queue_wait_seconds` | histogram | Time from enqueue to batch start |
| `quad_place_batch_lock_wait_seconds` | histogram | Time from BEGIN to lock acquired: contention across processes and with moderation |
| `quad_place_batch_tx_seconds` | histogram | Time from lock to callback end (the body) |
| `quad_place_batch_commit_seconds` | histogram | Time from callback return to `$transaction` resolved (the flush) |
| `quad_place_queue_depth` | gauge, summed over canvases | Queue size |
| `quad_place_rejected_total{reason="queue_full"\|"queue_timeout"}` | counter | Load shed |
| `quad_place_batch_failures_total` | counter | Failed batch transactions |

A batch slower than 500 ms is logged with its size and its lock-wait, body and commit times.

### 21c.4 Test list (equivalence with serial placement)

**Pure (`foldBatch`, no DB; `apps/api/src/services/place-batch.test.ts`):**
1. The same player twice in one batch: the second sees the first's spend, and the battery refuses the 4th of 4 when the cap is 3.
2. The same cell three times: event `prevColor` values chain (DB colour, c1, c2), and the projection is the last.
3. The same key twice: same placement gives `duplicate` with the first's cells; different parameters give `idempotency_conflict`.
4. A refused item writes nothing and does not register its key, so a later same-key item is decided afresh, as serially.
5. A throwing `decide` gives `{kind:'error'}` for that item only.
6. A Burst's seqs are consecutive and later items' seqs follow it.
7. The state carried between items equals `toState` of the stored row (round-trip identity).
8. **Property test:** 5,000 seeded streams (mulberry32, seed printed on failure, no new dependency). Users 1–8, cells in a 4×4 region, random colours, Burst flag, 10% repeated keys (half with changed parameters), random batch boundaries. `foldBatch` over the boundaries must equal a fold of single-item batches on an in-memory store: identical outcomes, event list, projection and states.

**Integration (throwaway DB; `apps/api/src/__tests__/place-batch.integration.test.ts`):**

9. Fixed scenarios 1–6 through `placeBatch` against real Postgres.
10. One `pixels` row per cell even when a batch writes a cell twice (regression for SQLSTATE 21000).
11. Key already used by a power-up: `idempotency_conflict`.
12. Canvas frozen before the batch: every item `inactive`, nothing written.
13. Atomicity: a forced failure on item 3 of 5 (an FK to a deleted user) fails the batch; all 5 get errors and nothing is visible in `pixel_events`, `pixels` or `quad_player_state`.
14. Burst follow-on keys `burst:<firstId>:<i>` and `burst_of` match `place()`, and `findPlacement` replays a batched Burst.
15. **Property test against the DB:** 50 seeded streams of about 200 placements. Run A uses serial `place()` per item on database A. Run B uses `placeBatch` with random boundaries on database B.
    - Rules have a cooldown of at least 5 min, so millisecond clock differences cannot flip a decision. Dice come from a seeded roll per item index.
    - Compare per-item outcome kind and reason; `pixel_events` ordered by seq (actor, x, y, prev, new, payload, burst_of, key, with `burst:<id>` normalized to the first cell's seq); `pixels`; `quad_player_state`, with refill times taken relative to each placement's `createdAt`.
    - Run the replay check on both databases: zero divergences.
16. **Two processes:** two Prisma clients and two batchers on one DB hammer one canvas. Seqs are contiguous and unique; each user sends 5 with a battery of 3 and gets exactly 3 accepted; replay has zero divergences.

**Batcher unit (`apps/api/src/services/placement-batcher.test.ts`, fake executor and fake clock):**

17. The window closes a batch at `windowMs`; `maxBatch` closes it at once.
18. One batch in flight per canvas; the next starts on settle with no window.
19. FIFO across batches.
20. Canvases are independent.
21. Results map back by index.
22. An executor throw rejects every item in its batch only.
23. `queue_full` and `queue_timeout` rejections; the timed-out item is never passed to the executor.
24. The flag off bypasses the batcher.
25. Metrics are recorded.
26. Shutdown drains the queue and refuses new items.

**API integration (`placement-batch.integration.test.ts`, flag on):**

27. A 201 implies the event is readable (ack only after commit).
28. 20 concurrent POSTs: `PixelPlaced` messages reach a subscriber in strictly ascending seq.
29. The follow-ups (`game_days`, `game_participation`, ledger entries, streak, achievements) match the flag-off run for the same request sequence.
30. A replayed key returns the original with no second publish or follow-up.
31. Queue full (`maxQueue=1`, slow executor): `503` with `Retry-After: 1`, and the same key succeeds afterwards.
32. The existing placement, gameplay and replay suites pass unchanged with the flag on and off (CI matrix).

**Catalogue:** add "a batch is observationally equivalent to serial placement" and "fan-out after commit, in seq order" to the invariant catalogue (`docs/GAMEPLAY.md` §14), mapped to tests 8, 15, 16 and 28, so `check:invariants` enforces them.

### 21c.5 `commit_delay` / `commit_siblings` (owner decision; not changed)
- **Cluster-wide and superuser-only.** `commit_delay` is a superuser setting (PG17), and the host's Postgres is shared with production. Production settings were not touched.
- **No session measurement on staging.** A session `SET` from staging is possible only if the role in `quad.env` (which `staging.sh` reuses) is a superuser. It would delay only staging's own commits. This step made no host run, so it was not measured there.
- **It cannot help the placement batch itself.** Only one placement transaction per canvas is ever committing, so there is nothing for it to group with. What it can group are the follow-up commits (Finding A), other canvases, and production's own traffic.
- **Recommended starting values** (PostgreSQL docs):
  - Run `pg_test_fsync` on the WAL disk and set `commit_delay` to half the single 8 kB flush time. For a 7,200 rpm disk that is typically 4,000–5,000 µs.
  - Use `commit_siblings` 2–3, since the docs suggest lower values on high-latency media.
  - Apply with `ALTER SYSTEM` and a reload only after the batcher has landed and the M2 rerun has shown the follow-up commits are the remaining tail.
  - Remove it if `quad_place_batch_commit_seconds` p50 rises by more than the delay with no throughput gain.
- **`GRANT SET ON PARAMETER commit_delay`** (PG15+) to the app role is also a server privilege change, so it is the owner's call too.

### 21c.6 What batching will and will not fix on the host
- **It removes:** the advisory-lock queue (188 `Lock:advisory` samples in the verification run), one flush per placement under the lock, pool starvation and `P2028`, and the post-stall drain. A stall of S seconds used to queue S × 5 placements that each needed their own flush. Now one flush clears them.
- **It does not shorten a single flush.** A placement whose batch's flush stalls for 2 s still waits 2 s. If slow flushes on the shared spinning disk cover more than 5% of wall time, p95 stays past B06e.
- **The remaining fix is the WAL on SSD.** It is an owner hardware/ops decision and appears as an alternative in the ADR.
- **The M2 load is not realistic for real players.** It skips the follow-ups (Finding A). Real players add about 3 commits to each ack.

### 21c.7 Rollout
1. Land `placeBatch`, `foldBatch`, the batcher, config, metrics and the tests, with the flag **off**. CI runs suites 9–32 with the flag on and off.
2. On staging (`staging.sh`), set `QUAD_PLACE_BATCH=on` and rerun the M2 steps: 1,000 @ 5/s and 10/s, flag on and off, the same day. Record ack and delta percentiles, the batch histograms, `pg_stat_activity` samples and the replay check.
3. If B06e p95 is under 750 ms (target 250 ms), with zero server errors and zero divergences, turn it on in production. Watch `quad_place_batch_failures_total`, rejections and the replay check daily for 4 weeks. Then make on the default.
4. Separately, as owner decisions: the WAL on SSD, `commit_delay` (§21c.5), and Open question 1.

### 21c.8 Docs to update with the change
- `PERFORMANCE.md`: §21c, and a §20 note on the new metrics.
- ADR-0019 (below).
- `EVENT_SOURCING.md` §append: one transaction may append several commands. ES-INV-4 and ES-INV-5 hold per command and the batch is atomic.
- `COOLDOWN.md`: the load sample is taken before queueing, so it can be up to `queueTimeoutMs` old.
- `OBSERVABILITY.md`: the metrics.
- `DEPLOYMENT.md`: the env variables.
- `GAMEPLAY.md` §14: the catalogue entries.

### 21c.9 Acceptance
The M2 1,000-socket step reruns with the batcher on:
- p95 ack under 750 ms (blocking), target under 250 ms;
- zero 5xx;
- zero replay divergences;
- production `/readyz` checked before and after every step;
- staging torn down at the end.

### 21c.10 Status of this change (2026-12-12)
**Built:** everything in §21c.3, behind `QUAD_PLACE_BATCH=off`: `foldBatch` and `game.placeBatch` (`packages/db/src/repositories/gameplay-repository.ts`), the batcher with window, size cap, bounded queue, queue timeout, shutdown drain and metrics (`apps/api/src/services/placement-batcher.ts`), the batch path and the seq-ordered fan-out in `services/placement.ts`, the config (`packages/config/src/placement-batch.ts`), the 503 mapping (`plugins/errors.ts`), and the `/metrics` section. `deploy/host/staging.sh up` now passes any `QUAD_PLACE_*` variable in the caller's environment to the staging API, so the rerun is `QUAD_PLACE_BATCH=on staging.sh up`.

**Tests:** every item of §21c.4 has a test, named with its number. Test 15 runs 50 seeded streams of 200 placements by default (`PLACE_BATCH_DB_RUNS`, `PLACE_BATCH_DB_LENGTH`). The pure property test (8) runs 5,000 seeds. CI runs the placement, auth, WebSocket, gameplay, replay and synthetic integration suites a second time with `QUAD_PLACE_BATCH=on` (32). The two catalogue rows are in `GAMEPLAY.md` §14. The key tests were mutation-checked: dropping the in-batch state carry fails 1 and 8; letting a refused item take its key fails 4 and 8; dropping the previous-colour chain fails 2 and 8; dropping the canvas lock fails 16; writing one projection row per event instead of per cell fails 10; publishing in reverse seq fails 28; skipping the fan-out fails 21; resolving an item of a failed batch fails 22. A hung publish is covered too (review fix): holding the canvas through the fan-out fails `frees the canvas for the next batch while a publish hangs` and its API twin `keeps committing later placements while a publish hangs`; dropping the fan-out bound fails the first; dropping the per-item queue timer fails `sheds a queued placement on its own timer`; dropping the commit-order chain fails `publishes batches in commit order even when an earlier publish is slow`.

**Measured on the host (2026-12-12, 18:37–18:44 US Eastern).** The M2 rerun (§21c.7 step 2) ran on the operator host through `staging.sh` with this branch at `e71ba2c`, built fresh into `~/quad-staging/app`. Each step had its own fresh `quad_staging` (`staging.sh up`, one `load`, a `/metrics` scrape, `replay`, `down`), so every send came from an account that had not played and the two flag settings saw the same load; the flag-off steps ran first, as the same-day baseline. Other settings as in §21b (the verification run's): harness on the host with `--local`, 60 s, defaults for the window (2 ms), batch cap (64), queue (512) and queue timeout (2 s). Production's `/readyz` (port 3001, and `staging.sh`'s own check) answered ready before and after every step, free disk stayed at 119 GB, and the 1-minute load average stayed under 1.6 on 16 cores. The API's `tsc` build segfaulted under the default V8 stack on the host (twice); it built with `node --stack-size=4000`, which changes the compiler run, not its output.

| Step | `QUAD_PLACE_BATCH` | Sent / accepted | Ack p50 / p95 / p99 (ms) | Delta p50 / p95 / p99 (ms) | 5xx | Replay (events, cells, divergences) | Batches (mean size) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 @ 5/s | off | 300 / 300 | 33 / 2,031 / 3,603 | 29 / 2,030 / 3,575 | 0 | 300, 299, 0 | — |
| 1,000 @ 10/s | off | 600 / 557 | 599 / 5,462 / 8,106 | 595 / 5,329 / 7,550 | 43 × 503 (`P2028`) | 557, 557, 0 | — |
| **1,000 @ 5/s** | **on** | 300 / 300 | **36 / 1,101 / 1,705** | 32 / 1,074 / 1,679 | **0** | 300, 300, **0** | 252 (1.19) |
| 1,000 @ 10/s | on | 600 / 600 | 301 / 1,699 / 2,159 | 297 / 1,654 / 2,092 | 0 | 600, 599, 0 | 333 (1.80) |

Every socket connected (1,000/1,000) and no delta was missing in any step. With the flag on, `quad_place_batch_failures_total` stayed 0 and the queue was empty at the end of each step. The batch commit histogram shows the cause of the remaining tail: at 5/s, 213 of 252 batch commits finished within 50 ms but 39 took 0.1–2.5 s (3 over 1 s); at 10/s, 269 of 333 within 50 ms and 62 took 0.1–2.5 s. Those are the slow WAL flushes on the shared spinning disk (§21c.6), and the placements queued behind a slow flush wait for it (queue wait at 10/s: 12 of 600 over 1 s, none over 2.5 s).

**Verdict: §21c.9 fails.** At 1,000 sockets and 5 placements a second with the batcher on, p95 ack was 1,101 ms, past the 750 ms blocking line (target 250 ms); the other conditions pass (zero 5xx, zero divergences, production ready before and after every step, staging torn down). Group commit does what §21c.6 said it would: against the same-day flag-off baseline it halved p95 at 5/s (2,031 → 1,101 ms), cut p95 at 10/s from 5,462 to 1,699 ms, and removed the 43 `P2028` 503s, because one flush now clears a queue that used to need one flush per placement. It does not shorten a single slow flush, and those alone keep p95 past blocking on this disk. The flag stays off in production and the pilot gate stays closed. What is left is the owner decision in §21c.7 step 4: the WAL on SSD, or `commit_delay` (§21c.5). Reports: `~/quad-staging/reports/` and `~/quad-staging/m2-*/` on the host.

## 21d. Quad Pulse feature computation: the Quiver gate (ADR-0022)
**The gate (milestone M12):** Quiver computes Pulse's spatial features only if, on a recorded term archive, it is at least 2x faster at p95 than the Postgres baseline with identical outputs. Otherwise Postgres stays and the negative result is recorded here.

**What is computed.** For one player and the moment they last looked: every cell they held then (their surviving placement, rolled-back placements excluded) that another real player has painted over since. Regions and ranking are a pure function of those cells (`@quad/core` `pulseRegions`), the same on either side, so the cells are what is compared.

**The archive.** No real term archive exists yet (Quad has not finished a term), so `scripts/bench-pulse.mjs` writes one deterministically (seed 20261212) into a throwaway database: a 256x256 canvas (staging's size), 600 players (one in 20 a load-test account), 250,000 placements over a 15-week term, each player painting mostly near a home spot, one placement in 500 rolled back by a moderator a minute later. 250,480 events, 61,959 painted cells. 300 questions: 150 players sampled evenly, each asked twice (since their own last placement, as the homepage asks on the term's last day, and since a week before the end). 2,780 changed cells in all, up to 74 for one question.

**Three ways, the same answers** (compared as each question's set of changed cells; the painter and time of a changed cell are read from that cell's own row in every way, so they are not compared separately).
- **Postgres:** the production read, `decisions.changedCells` through Prisma, as the API calls it (warmed once first).
- **JavaScript, in memory:** the same rule over typed-array columns of the archive already loaded into the process. A control: it shows what holding the data in memory buys without Quiver.
- **Quiver, in memory:** the same rule over the same columns in C++ (`scripts/bench/pulse-quiver.cpp`): `compare_selvec` under a validity bitmap picks the placements at or before the moment and the cells painted after it, then a scalar pass over the selected rows. Quiver at `c0ee255`, NEON backend.
- **Filling the columns:** reading the archive's events and cells from Postgres into those columns, timed 20 times. One fill answers every question after it; this is the cost of keeping a resident copy, not of a question.

**Run of 2026-12-12**, Apple M2 (8 GB), Postgres 17.12 in Docker on the same machine, Node 26:

| Way | p50 (ms) | p95 (ms) | Outputs |
| --- | --- | --- | --- |
| Postgres (production read) | 65.4 | 81.8 | (baseline) |
| JavaScript over in-memory columns | 1.26 | 1.45 | identical, 300 of 300 |
| Quiver over in-memory columns | 0.28 | 0.29 | identical, 300 of 300 |
| Filling the in-memory columns | 548 | 589 | |

Ratios at p95: Postgres over Quiver in memory 279x; Postgres over JavaScript in memory 57x; JavaScript over Quiver 4.9x. One fill (p95 589 ms) spread over the 300 questions it answered is about 2 ms a question, so Quiver with its fill counted is still about 36x faster than Postgres. (Postgres was warmed with one pass over the questions before timing; the fill was timed cold, so the comparison does not favour Quiver.)

**Verdict: the gate is met; Quiver is not adopted, for operational reasons; Postgres stays.** Quiver's computation is 279x faster than Postgres at p95 with identical outputs, well past 2x (`scripts/bench/pulse-gate.mjs` judges it; the script prints `gate`). The milestone allows Quiver, it does not require it, and adopting it is not worth it today: the speed exists only over a resident copy of every campus's event log, kept in step with every placement on every API node (or a new service that does), plus a native C++23 addon in the API image for both architectures; and most of the speed comes from holding the data in memory, which plain JavaScript already turns into 57x (Quiver adds 4.9x over it). The Postgres read's p95 of 82 ms on a whole term is inside B12's 200 ms target, once per signed-in homepage view with something changed. No Quiver code or dependency is added; the benchmark files stay so the measurement can be rerun. This is an engineering call the owner can overrule: if a resident copy of the event log is wanted anyway, Quiver passed its gate.

**Rerun:**
```
docker exec rutgers-canvas-postgres-1 psql -U quad -d postgres -c "CREATE DATABASE bench_pulse"
DATABASE_URL=postgresql://quad:quad@127.0.0.1:5432/bench_pulse pnpm --filter @quad/db exec prisma migrate deploy
pnpm turbo run build --filter=@quad/db --filter=@quad/core
# Quiver side (optional): amalgamate div0rce/quiver, then build next to quiver.cpp
c++ -std=c++23 -O3 -march=native scripts/bench/pulse-quiver.cpp quiver.cpp -o pulse-quiver
DATABASE_URL=postgresql://quad:quad@127.0.0.1:5432/bench_pulse node scripts/bench-pulse.mjs --quiver ./pulse-quiver
```
The script refuses a database whose name does not start with `bench_` or end in `_test`. Revisit (ADR-0022 §6) if the read passes B12's target in production or a resident projection of the event log is built for another reason.

## 21e. The UCompute sidecar and gameplay (M17, ADR-0028)
**The test (milestone M17):** killing the sidecar leaves gameplay p95 unchanged, with the 300 ms fallback (`UCOMPUTE.md` §1). `apps/api/src/__tests__/platform-ucompute.integration.test.ts`, "the sidecar up, slow, hung and killed while Quad is played", runs in CI (both placement paths: the integration job runs it with `QUAD_PLACE_BATCH` unset; it passes locally with it on).

**Method.** The test starts a stand-in UCompute in its own process on a loopback port. One player places pixels and reads the snapshot (two gameplay requests a round) while three other players change their usernames, so name checks are in flight during each phase. Phases: **up** (answers at once), **slow** (answers after 1 s, past the budget), **hung** (accepts, never answers) and **killed** (the process is sent SIGKILL; restarted on the same port for the next block). 8 blocks of 15 rounds, the phase order rotated each block so drift and machine noise fall on every phase alike: 240 gameplay requests a phase.

**What it holds.**
- **No gameplay path calls UCompute:** in every phase the client's own `calls` counter rises by exactly the number of name checks, and so does the stub's own count of requests that reached it (from any caller, so a gameplay path calling the sidecar without the client shows too). This is the primary proof.
- **The fallback is 300 ms, and bounds every call on a request path:** each sidecar call is timed at the client's `fetch`, from the request leaving to the give-up. On a slow or hung sidecar it lasts at least 295 ms (it waited for the budget) and less than 300 + 150 ms plus the longest stall of the test process in that phase (`monitorEventLoopDelay`, which also records the host pausing the process); on a killed one, less than 150 ms plus that stall. The 300 is written in the test as a number, not read from the client's constant, so a changed budget fails it (and the unit test pins the constant and the abort timer's argument). Timing the sidecar call rather than the whole rename keeps database work and host pauses out of the bound; a rename still waiting 30 s fails at once.
- **Gameplay p95 unchanged, within a tolerance:** each of slow, hung and killed has a p95 at most twice the sidecar-up p95 plus 50 ms (about 110 ms on CI's 30 ms). That tolerance is wide on purpose and is the secondary check, not the proof: phases differ by up to about 2.2 times on a loaded laptop with the stub's own count showing no gameplay call (below), so a tighter bound (1.5 times plus 25 ms was tried after review) fails on noise. What it reliably catches is a gameplay path waiting on the slow or hung sidecar, which adds the 300 ms budget to its requests; that is mutation-checked with the call-count checks switched off.
- **Every fallback reaches U-01:** each rename in the three down phases stores its exposure with `fell_back` true.
- **No gameplay module imports the client:** the relative-import closure (`from`, side-effect `import '…'` and dynamic `import('…')`) of `routes/pixels.ts`, `ws.ts`, `session.ts`, `game.ts`, `live.ts` and `services/placement.ts` reaches no `ucompute`, `prescreen` or `sidecar` file.

**Local runs, 2026-12-13, after review** (Apple M2, Postgres 17 in Docker, Node 22.23; other work on the same machine), gameplay p95 in ms, and the slowest sidecar call per phase:

| Run | up | slow | hung | killed | slowest sidecar call (slow, hung, killed) |
| --- | --- | --- | --- | --- | --- |
| one transaction per placement | 37.1 | 39.8 | 74.1 | 75.8 | 306, 306, 2 |
| same | 46.9 | 88.3 | 73.4 | 101.1 | 305, 308, 2 |
| same | 55.6 | 50.8 | 65.7 | 79.3 | 304, 305, 3 |
| same, whole file | 68.0 | 57.5 | 48.6 | 73.2 | 305, 303, 4 |
| `QUAD_PLACE_BATCH=on`, whole file | 42.1 | 83.9 | 63.4 | 61.4 | 307, 305, 2 |

Every sidecar call on a slow or hung sidecar ended between 300 and 320 ms; the longest stall of the test process in any phase was 30 ms. The p95s differ by up to 2.2 times between phases, and not always with "up" fastest (up was slowest in one run); the killed phase was above "up" in four of five runs, by up to 2.15 times. That is not a wait on the sidecar: no gameplay request reached it (both counts), and a call to the killed sidecar is refused in 2 to 4 ms. The cause was not found; it stays inside the tolerance, which is why the tolerance is not tighter. On a heavily loaded machine (load average 40 to 90 from other work) two runs failed outside the sidecar: a placement answered 503, and once a rename was still waiting after 30 s; neither happened at normal load, and the bounded sidecar calls held in both.

**Mutation checks** (each fails the test; the file was restored after each):
- The client's budget set to 900 ms: the unit test fails (`expected 900 to be 300`), and the integration test fails on its own number (`slow: sidecar call … expected 909.95 to be less than 464.48`).
- A `preHandler` hook that awaits `ucompute.screen` before every `/pixels` request: `up: sidecar calls: expected 18 to be 3`.
- The same hook with the call-count, stub-count and call-bound checks removed (2 blocks): the p95 check alone fails (`slow: gameplay p95 … expected 421.1 to be less than or equal to 129.9`).
- A dynamic `import('../platform/prescreen.js')` added to `routes/pixels.ts`: the import check fails (the old `from`-only scan missed it).
- Fallbacks never recorded on the exposure: `expected 0 to be 72`.

**Where a ranking model would run.** `scripts/bench/ranking-placement.mjs` times the what-next card's `decide` (with O-01's bandit) in the API process, behind a loopback HTTP hop to another process, and as a batch-precomputed lookup. Three runs, same machine: in-process p95 0.0004 to 0.0006 ms; over loopback p95 2.3 to 2.7 ms with no model in it; a lookup p95 0.0002 ms, after ranking 10,000 players in 14 to 22 ms. ADR-0028 keeps ranking in the API process. Rerun: `pnpm turbo run build --filter=@quad/core && node scripts/bench/ranking-placement.mjs`.

## 22. Performance Invariants (`PERF-INV-*`)
- **`PERF-INV-1`** Every performance claim has a target, a blocking threshold, and a measurement method.
- **`PERF-INV-2`** Correctness/fairness is never sacrificed for speed.
- **`PERF-INV-3`** No polling for the live canvas; updates are WS deltas.
- **`PERF-INV-4`** No per-pixel React re-render; rendering is rAF-coalesced and decoupled.
- **`PERF-INV-5`** The placement hot path does minimal work before the atomic append; heavy analytics are async.
- **`PERF-INV-6`** History/queries are always bounded (paginated); no unbounded scans on the hot path.
- **`PERF-INV-7`** Under load, degrade gracefully while preserving placement correctness.
- **`PERF-INV-8`** Redis is cache/coordination only, never durable truth; cooldown uncertainty → fail closed.
- **`PERF-INV-9`** Write load is naturally bounded by cooldown (≈ activeUsers/cooldown).
- **`PERF-INV-10`** Budgets are enforced by automated perf tests; hot-path regressions gate merge where feasible.

## 23. Diagrams
### 23.1 Placement hot-path latency
```mermaid
flowchart LR
  C["client"] -->|B06e| API["api: tenant·authn·authz·validate"]
  API -->|B08| RDS["cooldown check (Redis)"]
  API -->|B07| DB["append + projection (atomic)"]
  API -->|B09| WS["publish → fan-out → other clients"]
  API --> ACK["ack to placer"]
```
### 23.2 Snapshot + WS delta performance
```mermaid
flowchart LR
  SNAP["REST snapshot (B03)"] --> PAINT["first paint (B04)"]
  WS["WS deltas (B09)"] --> APPLY["delta-to-paint (B10)"]
  APPLY --> STATE["canvas state"]
  STATE -. gap .-> RESNAP["reconnect→consistent (B11)"]
```
### 23.3 Rendering frame pipeline
```mermaid
flowchart LR
  D["deltas this frame"] --> BUF["buffer write + dirty rects"]
  BUF --> RAF["rAF: coalesce"] --> BLIT["transformed blit"] --> FRAME["frame (≥55fps / B05)"]
```
### 23.4 Projection/cache freshness
```mermaid
flowchart LR
  LOG[("event log")] --> HOT["hot projection (in-txn, fresh)"]
  LOG --> JOBS["async jobs"] --> AGG[("analytics/leaderboard/heatmap projections")]
  AGG --> CACHE["short-TTL cache (SWR) (B12)"]
```
### 23.5 Graceful degradation
```mermaid
flowchart TB
  LOAD{"under stress?"} -- no --> NORMAL["full quality"]
  LOAD -- yes --> STEP["lower FPS → coalesce → resnapshot → cached projections → defer analytics"]
  STEP --> KEEP["placement correctness + fairness preserved"]
```

## 24. Decisions Deferred to Deeper Docs / ADRs
| Decision | Owner |
| --- | --- |
| Exact production load target + final budget numbers | load tests / `ADR` / `DEPLOYMENT.md` |
| Canvas dimensions (drives B03/memory) (`P-Q-3`) | product / `MULTI_TENANCY.md` config |
| WebGL/tiling trigger | `ADR-0005` |
| Postgres partitioning/index specifics + read replicas | `DATABASE.md` / `DEPLOYMENT.md` |
| Redis topology/sharding | `DEPLOYMENT.md` |
| CDN / object-storage delivery strategy | `DEPLOYMENT.md` |
| Load-test tooling + CI perf gates | `TESTING.md` / `DEPLOYMENT.md` |

## 25. Document Control
- **Path:** `docs/PERFORMANCE.md`
- **Purpose:** Quad's concrete, testable performance budgets, scalability model, and performance-test expectations.
- **Dependencies:** all Phase 1–3 docs (esp. `RENDERING`, `WEBSOCKETS`, `COOLDOWN`, `DATABASE`, `EVENT_SOURCING`, `API`, `SECURITY`). **Consumed by:** `TESTING.md`, `OBSERVABILITY.md`, `DEPLOYMENT.md`, `MILESTONES.md`, `specs/*`, ADRs.
- **Acceptance checklist:** ☑ all 25 parts ☑ principles ☑ critical journeys ☑ budget table with **target + blocking** (B01–B14) ☑ per-layer budgets (frontend/render/API/DB/Redis/WS/cooldown/ES/analytics/archives) ☑ scalability + load tiers ☑ degradation ladder (correctness preserved) ☑ anti-patterns ☑ observability + perf tests ☑ `PERF-INV-1…10` ☑ 5 Mermaid diagrams ☑ no contracts rewritten ☑ versions referenced not declared ☑ tenant-neutral ☑ no code/benchmark/config files.
- **Open questions:** see §24.
- **Next recommended:** `docs/DEPLOYMENT.md` (local/staging/prod topology, Docker, CI/CD, env/secrets, migrations, rollbacks).
