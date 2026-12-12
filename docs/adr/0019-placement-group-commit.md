# ADR-0019: Group Commit for Placements by Application Micro-Batching

- **Status:** **Proposed** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/PERFORMANCE.md` §21b–21c, `docs/EVENT_SOURCING.md` §9, `docs/COOLDOWN.md`, `docs/REPLAY.md`, `docs/GAMEPLAY.md` §14, ADR-0012

## 1. Context

The M2 1,000-socket run (`PERFORMANCE.md` §21b) failed B06e: p95 placement ack of 2.8–4.5 s at 5 placements a second, against a 250 ms target and a 750 ms blocking line. Each placement holds the per-canvas advisory lock until its own commit's WAL flush. The WAL is on a spinning disk shared with production. So placements on one canvas commit one at a time, and one slow flush stalls the whole queue. The API process was mostly idle.

## 2. Decision

1. **Durability stays as it is.** A placement is acked only after the transaction holding it commits with `synchronous_commit=on`. No async commit, no ack before commit, no Redis as truth.
2. **Placements for one canvas are batched in each API process** (`apps/api/src/services/placement-batcher.ts`). A batch closes after a short window (default 2 ms, applied only when the canvas is idle) or at a size cap (default 64). At most one batch per canvas is in flight per process. The next batch starts as soon as the previous one's transaction settles, with no window; the fan-out does not hold the canvas. A queued placement is shed by its own timer.
3. **A batch is one transaction under the existing per-canvas lock** (`game.placeBatch` in `@quad/db`): set-based reads of the lock-serialized state, each placement decided in arrival order on facts that include the earlier placements in the batch (`foldBatch`, pure), multi-row writes, one commit. Request validation, the idempotency fast path, the canvas lookup, the cooldown load sample, the rules and the dice happen before queueing.
4. **Each placement keeps its own result**: placed, duplicate, refused, conflict, inactive, or an error from its own rules call. A refusal does not stop the others. If the transaction fails, every placement in it gets the error and nothing of the batch is visible.
5. **After the commit, before any placement is answered,** the batch's accepted cells are published in ascending seq, and each placement's follow-ups (play, ledger, streak, invites, achievements) then run as before. Fan-outs run in commit order on a per-canvas chain, each bounded to 1 s after its commit, so a hung Redis delays answers by at most that and never blocks later transactions.
6. **The queue is bounded.** A full queue (`PLACE_QUEUE_FULL`), a placement that waited past the queue timeout (`PLACE_QUEUE_TIMEOUT`) and a placement arriving during shutdown (`PLACE_QUEUE_CLOSED`) answer 503 with `Retry-After: 1`; nothing was written, and the same Idempotency-Key may be sent again. Metrics cover batch size, queue wait, lock wait, body, commit, depth, rejections and failures.
7. **A flag**, `QUAD_PLACE_BATCH` (`off` by default at merge), selects the path. Off is exactly the one-transaction-per-placement path, which stays as the serial oracle for the equivalence tests.
8. **Postgres settings are not changed.** `commit_delay`/`commit_siblings` are documented as an owner decision (`PERFORMANCE.md` §21c.5).

## 3. Consequences

+ One WAL flush serves a whole batch, and the lock is held for a fixed number of round trips per batch instead of about 12 per placement.
+ Queued placements no longer hold pool connections, so `P2028` from lock queueing goes away; overload is an explicit, retryable 503.
+ Within a process, fan-out goes out in seq order, so clients refetch snapshots less often.
− A second write path until `place` becomes `placeBatch([x])[0]` (after four weeks in production with zero replay divergences). It is held to equivalence by property tests against the serial path (`GAMEPLAY.md` §14).
− Up to `windowMs` of added latency on an idle canvas.
− Placements in one batch share one database timestamp.
− An unexpected integrity error in one item fails its whole batch; monitored with `quad_place_batch_failures_total`.
− A single slow flush still delays its whole batch. The fix for that is WAL storage.

## 4. Alternatives considered

- **`synchronous_commit=off` for placements, or ack before commit:** rejected. An acked placement could be lost on a crash.
- **Redis as the write path, Postgres written later:** rejected. It breaks ES-INV-1 and PERF-INV-8.
- **`commit_delay` alone:** rejected as the primary fix. Placement commits are serialized by the lock, so there is nothing for them to group with; and it is a superuser change to a cluster shared with production. It stays an optional owner tuning step.
- **Optimistic validation outside the lock:** rejected. It needs the same reads under the lock to verify, so it saves nothing.
- **Moving the WAL to SSD:** complementary, not a replacement. An owner hardware decision, recommended alongside this.
- **One global batch per process:** rejected. Canvases do not share a lock, so per-canvas queues keep tenants independent.

## 5. Open questions (owner)

1. **Ack before follow-ups?** Sending the ack before the follow-ups would take about 3 commits off a real player's ack. The results are the same but appear a few ms later. Proposal: a separate flag after this lands.
2. **Follow-ups for synthetic accounts on staging?** A staging-only switch that runs the follow-ups for load accounts would make the M2 rerun measure real-player commit load.
3. **WAL on SSD** for the shared Postgres.
4. **`commit_delay`** (`PERFORMANCE.md` §21c.5).
