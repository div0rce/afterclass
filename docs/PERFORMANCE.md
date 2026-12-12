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
(Detail → `OBSERVABILITY.md`.) Collect: latency histograms for B01–B14; FPS/frame-time; WS connection counts + fan-out latency; cooldown value + load score; projection lag; error/rejection rates; queue depths. Traces/spans across the placement hot path. **Alert** when a metric approaches its blocking threshold. **Regression detection**: track budget metrics over releases.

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
