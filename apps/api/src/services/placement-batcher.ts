// apps/api — group commit for placements (docs/PERFORMANCE.md §21c, ADR-0019). Placements on one
// canvas that arrive close together are committed in ONE transaction (`game.placeBatch`), so one
// WAL flush serves all of them; each still gets its own answer, and is answered only after that
// transaction has committed.
//
// Per canvas, per process: a FIFO queue and at most one batch in flight. An idle canvas waits
// `windowMs` for company; a busy one starts its next batch the moment the last one settles, so the
// window costs latency only when nothing else is waiting. Different canvases run in parallel.
// Across processes, batches serialize on the canvas lock the transaction takes.
//
// The canvas is free for its next batch the moment a batch commits. The fan-out and the answers
// follow on a per-canvas chain, so this process still publishes in seq order, and each step is
// bounded by FANOUT_TIMEOUT_MS from its own commit: a hung Redis delays answers by at most that,
// never a later transaction. A queued placement times out on its own timer.
import type { PlacementBatchConfig } from '@quad/config';
import type { BatchItem, BatchOutcome, BatchTiming, PlaceResult } from '@quad/db';

export type QueueErrorCode = 'PLACE_QUEUE_FULL' | 'PLACE_QUEUE_TIMEOUT' | 'PLACE_QUEUE_CLOSED';

/** Load shed before anything was attempted: nothing written, the same Idempotency-Key may be sent again (503). */
export class PlaceQueueError extends Error {
  constructor(readonly code: QueueErrorCode, message: string) {
    super(message);
    this.name = 'PlaceQueueError';
  }
}

export interface PlacementBatcherDeps<R> {
  readonly config: PlacementBatchConfig;
  /** One transaction for the batch. Throws: the batch failed and none of it was written. */
  readonly execute: (items: ReadonlyArray<BatchItem<R>>, onTiming: (t: BatchTiming) => void) => Promise<Array<BatchOutcome<R>>>;
  /** After the commit and before any placement is answered: the fan-out, in seq order. Best effort. */
  readonly afterCommit: (items: ReadonlyArray<BatchItem<R>>, outcomes: ReadonlyArray<BatchOutcome<R>>) => Promise<void>;
  /** A batch slower than 500 ms, or a failed one. */
  readonly warn?: (message: string, detail: Record<string, unknown>) => void;
  /** Milliseconds (tests). */
  readonly now?: () => number;
}

interface Queued<R> {
  readonly item: BatchItem<R>;
  readonly at: number;
  readonly resolve: (r: PlaceResult<R>) => void;
  readonly reject: (e: unknown) => void;
  readonly expiry: NodeJS.Timeout;
}

interface Lane<R> {
  readonly queue: Array<Queued<R>>;
  timer: NodeJS.Timeout | null;
  flight: Promise<void> | null;
  /** Tail of the fan-out chain: committed batches announce and answer one after another, in commit order. */
  fanout: Promise<void>;
  announcing: number;
}

/** Longest a committed batch's fan-out may hold its answers (and the next batch's fan-out) after its commit. */
export const FANOUT_TIMEOUT_MS = 1000;

const SECONDS = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const SIZES = [1, 2, 4, 8, 16, 32, 64, 128, 256];
const SLOW_MS = 500;

class Histogram {
  readonly #counts: number[];
  #sum = 0;
  #n = 0;
  constructor(readonly name: string, readonly help: string, readonly buckets: readonly number[]) {
    this.#counts = buckets.map(() => 0);
  }
  observe(v: number): void {
    this.buckets.forEach((b, i) => {
      if (v <= b) this.#counts[i] = (this.#counts[i] ?? 0) + 1;
    });
    this.#sum += v;
    this.#n += 1;
  }
  get count(): number {
    return this.#n;
  }
  render(): string[] {
    return [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} histogram`,
      ...this.buckets.map((b, i) => `${this.name}_bucket{le="${b}"} ${this.#counts[i] ?? 0}`),
      `${this.name}_bucket{le="+Inf"} ${this.#n}`,
      `${this.name}_sum ${this.#sum}`,
      `${this.name}_count ${this.#n}`,
    ];
  }
}

export class PlacementBatcher<R> {
  readonly #deps: PlacementBatcherDeps<R>;
  readonly #lanes = new Map<string, Lane<R>>();
  readonly #now: () => number;
  #closed = false;
  readonly #answering = new Set<Promise<void>>();
  readonly size = new Histogram('quad_place_batch_size', 'Placements per group-commit batch.', SIZES);
  readonly queueWait = new Histogram('quad_place_queue_wait_seconds', 'Time a placement waited in its canvas queue before its batch started.', SECONDS);
  readonly lockWait = new Histogram('quad_place_batch_lock_wait_seconds', 'Time from asking for a connection to holding the canvas lock, per batch.', SECONDS);
  readonly body = new Histogram('quad_place_batch_tx_seconds', 'Time a batch held the canvas lock before COMMIT.', SECONDS);
  readonly commit = new Histogram('quad_place_batch_commit_seconds', 'Time a batch spent in COMMIT (the WAL flush).', SECONDS);
  readonly rejected = { queue_full: 0, queue_timeout: 0 };
  failures = 0;

  constructor(deps: PlacementBatcherDeps<R>) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
  }

  /** Queue a placement on its canvas. Settles after its batch committed (or failed), never before. */
  submit(canvasId: string, item: BatchItem<R>): Promise<PlaceResult<R>> {
    if (this.#closed) return Promise.reject(new PlaceQueueError('PLACE_QUEUE_CLOSED', 'The server is shutting down.'));
    const { maxQueue, maxBatch, windowMs, queueTimeoutMs } = this.#deps.config;
    let lane = this.#lanes.get(canvasId);
    if (!lane) {
      lane = { queue: [], timer: null, flight: null, fanout: Promise.resolve(), announcing: 0 };
      this.#lanes.set(canvasId, lane);
    }
    if (lane.queue.length >= maxQueue) {
      this.rejected.queue_full += 1;
      return Promise.reject(new PlaceQueueError('PLACE_QUEUE_FULL', 'Too many placements are waiting on this canvas.'));
    }
    const settled = new Promise<PlaceResult<R>>((resolve, reject) => {
      // Its own timer: a placement stuck behind a slow batch is shed on time, not when the next batch starts.
      const q: Queued<R> = { item, at: this.#now(), resolve, reject, expiry: setTimeout(() => this.#expire(canvasId, lane, q), queueTimeoutMs) };
      lane.queue.push(q);
    });
    if (!lane.flight) {
      if (lane.queue.length >= maxBatch) this.#start(canvasId, lane);
      else lane.timer ??= setTimeout(() => this.#start(canvasId, lane), windowMs);
    }
    return settled;
  }

  /** Placements waiting, summed over canvases. */
  get depth(): number {
    let n = 0;
    for (const lane of this.#lanes.values()) n += lane.queue.length;
    return n;
  }

  #expire(canvasId: string, lane: Lane<R>, q: Queued<R>): void {
    const i = lane.queue.indexOf(q);
    if (i < 0) return; // already taken into a batch
    lane.queue.splice(i, 1);
    this.#timedOut(q);
    this.#idle(canvasId, lane);
  }

  #timedOut(q: Queued<R>): void {
    this.rejected.queue_timeout += 1;
    q.reject(new PlaceQueueError('PLACE_QUEUE_TIMEOUT', 'The placement waited too long to be written.'));
  }

  /** Forget a canvas with nothing queued, running or still to announce. */
  #idle(canvasId: string, lane: Lane<R>): void {
    if (lane.queue.length > 0 || lane.flight || lane.timer || lane.announcing > 0) return;
    if (this.#lanes.get(canvasId) === lane) this.#lanes.delete(canvasId);
  }

  #start(canvasId: string, lane: Lane<R>): void {
    if (lane.timer) clearTimeout(lane.timer);
    lane.timer = null;
    if (lane.flight) return;
    const now = this.#now();
    const batch: Array<Queued<R>> = [];
    while (batch.length < this.#deps.config.maxBatch && lane.queue.length > 0) {
      const q = lane.queue.shift() as Queued<R>;
      clearTimeout(q.expiry);
      // Backstop for a timer the event loop ran late.
      if (now - q.at > this.#deps.config.queueTimeoutMs) {
        this.#timedOut(q);
        continue;
      }
      this.queueWait.observe((now - q.at) / 1000);
      batch.push(q);
    }
    if (batch.length === 0) return this.#idle(canvasId, lane);
    this.size.observe(batch.length);
    lane.flight = this.#run(canvasId, lane, batch).finally(() => {
      lane.flight = null;
      if (lane.queue.length > 0) this.#start(canvasId, lane); // smart batching: no window while busy
      else this.#idle(canvasId, lane);
    });
  }

  /** The transaction only: the lane is free again as soon as it has committed (or failed). */
  async #run(canvasId: string, lane: Lane<R>, batch: ReadonlyArray<Queued<R>>): Promise<void> {
    const items = batch.map((q) => q.item);
    let timing: BatchTiming | null = null;
    let outcomes: Array<BatchOutcome<R>>;
    try {
      outcomes = await this.#deps.execute(items, (t) => {
        timing = t;
      });
    } catch (err) {
      // The transaction failed: none of the batch was written, and every placement in it hears so.
      this.failures += 1;
      this.#deps.warn?.('quad: a placement batch failed; none of it was written.', { size: batch.length, err });
      for (const q of batch) q.reject(err);
      return;
    }
    const t = timing as BatchTiming | null;
    if (t) {
      this.lockWait.observe(t.lockWaitMs / 1000);
      this.body.observe(t.bodyMs / 1000);
      this.commit.observe(t.commitMs / 1000);
      if (t.lockWaitMs + t.bodyMs + t.commitMs > SLOW_MS) this.#deps.warn?.('quad: slow placement batch.', { size: batch.length, ...t });
    }
    // Committed. Fan-out first, so a client that hears its own ack can already have the delta. It
    // waits for the previous batch's fan-out (seq order), but never longer than FANOUT_TIMEOUT_MS
    // from this commit: past that the answers go out and the chain moves on. A late publish then
    // still queues behind the earlier ones on the one publisher connection.
    let deadline: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      deadline = setTimeout(resolve, FANOUT_TIMEOUT_MS);
    });
    const announced = lane.fanout.then(() => this.#deps.afterCommit(items, outcomes)).catch(() => undefined); // best effort: the batch is durably committed
    lane.announcing += 1;
    lane.fanout = Promise.race([announced, timeout]);
    const answered = lane.fanout.then(() => {
      clearTimeout(deadline);
      batch.forEach((q, i) => {
        const o = outcomes[i];
        if (!o) q.reject(new Error('The placement batch returned no answer for this placement.'));
        else if (o.kind === 'error') q.reject(o.error);
        else q.resolve(o);
      });
      lane.announcing -= 1;
      this.#answering.delete(answered);
      this.#idle(canvasId, lane);
    });
    this.#answering.add(answered);
  }

  /** Refuse new placements, then write and answer every one already queued. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const [canvasId, lane] of this.#lanes) this.#start(canvasId, lane);
    for (;;) {
      const pending = [...[...this.#lanes.values()].flatMap((l) => (l.flight ? [l.flight] : [])), ...this.#answering];
      if (pending.length === 0) return;
      await Promise.all(pending);
    }
  }

  /** Prometheus exposition. No canvas label: the cardinality stays fixed. */
  metrics(): string {
    return [
      ...this.size.render(), ...this.queueWait.render(), ...this.lockWait.render(), ...this.body.render(), ...this.commit.render(),
      '# HELP quad_place_queue_depth Placements waiting for a batch, all canvases.', '# TYPE quad_place_queue_depth gauge', `quad_place_queue_depth ${this.depth}`,
      '# HELP quad_place_rejected_total Placements refused before they were attempted.', '# TYPE quad_place_rejected_total counter',
      `quad_place_rejected_total{reason="queue_full"} ${this.rejected.queue_full}`, `quad_place_rejected_total{reason="queue_timeout"} ${this.rejected.queue_timeout}`,
      '# HELP quad_place_batch_failures_total Placement batches whose transaction failed.', '# TYPE quad_place_batch_failures_total counter', `quad_place_batch_failures_total ${this.failures}`,
    ].join('\n');
  }
}
