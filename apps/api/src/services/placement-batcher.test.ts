// The group-commit queue on its own (docs/PERFORMANCE.md §21c.4, tests 17–26): a fake executor and
// fake timers, no database.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchItem, BatchOutcome, PlaceInput } from '@quad/db';
import { DEFAULT_PLACEMENT_BATCH, type PlacementBatchConfig } from '@quad/config';
import { FANOUT_TIMEOUT_MS, PlacementBatcher, PlaceQueueError } from './placement-batcher.js';

type Refusal = { readonly ok: false };
type Item = BatchItem<Refusal>;

const item = (key: string, canvasId = 'c1'): Item => ({
  input: { tenantId: 't', canvasId, actorUserId: 'u', x: 0, y: 0, color: 1, idempotencyKey: key, burst: false } satisfies PlaceInput,
  decide: () => ({ ok: false }),
});
const placed = (key: string): BatchOutcome<Refusal> => ({ kind: 'placed', placement: { actorUserId: key, cells: [], note: {} }, facts: null as never, state: null as never });

interface Call { readonly keys: string[]; readonly release: (outcomes?: Array<BatchOutcome<Refusal>>) => void; readonly fail: (e: unknown) => void }

function harness(config: Partial<PlacementBatchConfig> = {}, publish?: (keys: string[]) => Promise<void>) {
  const calls: Call[] = [];
  const events: string[] = [];
  const batcher = new PlacementBatcher<Refusal>({
    config: { ...DEFAULT_PLACEMENT_BATCH, enabled: true, windowMs: 5, maxBatch: 4, maxQueue: 8, queueTimeoutMs: 1000, ...config },
    execute: (items, onTiming) =>
      new Promise((resolve, reject) => {
        const keys = items.map((i) => i.input.idempotencyKey);
        events.push(`execute ${keys.join(',')}`);
        calls.push({
          keys,
          release: (outcomes) => {
            onTiming({ lockWaitMs: 1, bodyMs: 2, commitMs: 3 });
            resolve(outcomes ?? keys.map(placed));
          },
          fail: reject,
        });
      }),
    afterCommit: (items) => {
      const keys = items.map((i) => i.input.idempotencyKey);
      events.push(`publish ${keys.join(',')}`);
      return publish ? publish(keys) : Promise.resolve();
    },
  });
  const submit = (key: string, canvasId = 'c1') => {
    const p = batcher.submit(canvasId, item(key, canvasId));
    p.then(() => events.push(`resolve ${key}`), () => events.push(`reject ${key}`));
    return p;
  };
  return { batcher, calls, events, submit };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('placement batcher', () => {
  it('closes an idle batch when the window ends, and at once at the size cap (17)', async () => {
    const h = harness();
    void h.submit('a');
    void h.submit('b');
    await vi.advanceTimersByTimeAsync(4);
    expect(h.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.calls.map((c) => c.keys)).toEqual([['a', 'b']]);
    h.calls[0]?.release();
    await flush();

    const g = harness();
    for (const k of ['a', 'b', 'c', 'd']) void g.submit(k);
    expect(g.calls.map((c) => c.keys)).toEqual([['a', 'b', 'c', 'd']]); // no timer needed
  });

  it('keeps one batch in flight per canvas, and starts the next on settle with no window (18, 19)', async () => {
    const h = harness();
    void h.submit('a');
    await vi.advanceTimersByTimeAsync(5);
    for (const k of ['b', 'c', 'd', 'e', 'f']) void h.submit(k);
    await vi.advanceTimersByTimeAsync(50);
    expect(h.calls).toHaveLength(1); // still the first batch
    h.calls[0]?.release();
    await flush();
    expect(h.calls.map((c) => c.keys)).toEqual([['a'], ['b', 'c', 'd', 'e']]); // FIFO, capped at 4, started without waiting a window
    h.calls[1]?.release();
    await flush();
    expect(h.calls.map((c) => c.keys)[2]).toEqual(['f']);
  });

  it('runs canvases independently (20)', async () => {
    const h = harness();
    void h.submit('a', 'c1');
    void h.submit('b', 'c2');
    await vi.advanceTimersByTimeAsync(5);
    expect(h.calls.map((c) => c.keys)).toEqual([['a'], ['b']]);
  });

  it('answers each placement with its own outcome, publishing first (21)', async () => {
    const h = harness();
    const a = h.submit('a');
    const b = h.submit('b');
    await vi.advanceTimersByTimeAsync(5);
    h.calls[0]?.release([placed('a'), { kind: 'refused', refusal: { ok: false } }]);
    await expect(a).resolves.toMatchObject({ kind: 'placed', placement: { actorUserId: 'a' } });
    await expect(b).resolves.toEqual({ kind: 'refused', refusal: { ok: false } });
    expect(h.events).toEqual(['execute a,b', 'publish a,b', 'resolve a', 'resolve b']);
  });

  it("rejects only the item whose decide threw", async () => {
    const h = harness();
    const a = h.submit('a');
    const b = h.submit('b');
    await vi.advanceTimersByTimeAsync(5);
    const boom = new Error('decide threw');
    h.calls[0]?.release([placed('a'), { kind: 'error', error: boom }]);
    await expect(a).resolves.toMatchObject({ kind: 'placed' });
    await expect(b).rejects.toBe(boom);
  });

  it('rejects every item of a failed batch, publishes nothing, and goes on to the next batch (22)', async () => {
    const h = harness({ maxBatch: 2 });
    const a = h.submit('a');
    const b = h.submit('b');
    const c = h.submit('c');
    const busy = Object.assign(new Error('timed out'), { code: 'P2028' });
    h.calls[0]?.fail(busy);
    await expect(a).rejects.toBe(busy);
    await expect(b).rejects.toBe(busy);
    expect(h.events.some((e) => e.startsWith('publish'))).toBe(false);
    await flush();
    h.calls[1]?.release();
    await expect(c).resolves.toMatchObject({ kind: 'placed' });
    expect(h.batcher.failures).toBe(1);
  });

  it('never publishes before the transaction has settled', async () => {
    const h = harness();
    void h.submit('a');
    await vi.advanceTimersByTimeAsync(100);
    expect(h.events).toEqual(['execute a']);
  });

  it('sheds load when the queue is full or a placement waited too long, and never attempts a timed-out one (23)', async () => {
    const h = harness({ maxBatch: 1, maxQueue: 2, queueTimeoutMs: 100 });
    void h.submit('a'); // starts at once (size cap 1)
    const b = h.submit('b');
    const c = h.submit('c');
    const d = h.submit('d');
    await expect(d).rejects.toMatchObject({ code: 'PLACE_QUEUE_FULL' });
    await vi.advanceTimersByTimeAsync(150);
    h.calls[0]?.release();
    await expect(b).rejects.toBeInstanceOf(PlaceQueueError);
    await expect(b).rejects.toMatchObject({ code: 'PLACE_QUEUE_TIMEOUT' });
    await expect(c).rejects.toMatchObject({ code: 'PLACE_QUEUE_TIMEOUT' });
    expect(h.calls.map((x) => x.keys)).toEqual([['a']]);
    expect(h.batcher.rejected).toEqual({ queue_full: 1, queue_timeout: 2 });
  });

  it('records batch sizes, waits, lock, body and commit times, depth, rejections and failures (25)', async () => {
    const h = harness();
    void h.submit('a');
    void h.submit('b');
    await vi.advanceTimersByTimeAsync(5);
    expect(h.batcher.depth).toBe(0);
    h.calls[0]?.release();
    await flush();
    const text = h.batcher.metrics();
    expect(text).toContain('quad_place_batch_size_bucket{le="2"} 1');
    expect(text).toContain('quad_place_batch_size_count 1');
    expect(text).toContain('quad_place_queue_wait_seconds_count 2');
    expect(text).toContain('quad_place_batch_lock_wait_seconds_sum 0.001');
    expect(text).toContain('quad_place_batch_tx_seconds_sum 0.002');
    expect(text).toContain('quad_place_batch_commit_seconds_sum 0.003');
    expect(text).toContain('quad_place_queue_depth 0');
    expect(text).toContain('quad_place_rejected_total{reason="queue_full"} 0');
    expect(text).toContain('quad_place_batch_failures_total 0');
    expect(text).not.toContain('c1'); // no canvas label
  });

  it('frees the canvas for the next batch while a publish hangs, and answers within the fan-out bound', async () => {
    const h = harness({ maxBatch: 1 }, () => new Promise<void>(() => undefined)); // a Redis that never answers
    const a = h.submit('a');
    const b = h.submit('b');
    h.calls[0]?.release();
    await flush();
    expect(h.calls.map((c) => c.keys)).toEqual([['a'], ['b']]); // b committed though a's publish hangs
    h.calls[1]?.release();
    await vi.advanceTimersByTimeAsync(FANOUT_TIMEOUT_MS - 1);
    expect(h.events.some((e) => e.startsWith('resolve'))).toBe(false); // answers still wait for the fan-out...
    await vi.advanceTimersByTimeAsync(1); // ...but no longer than the bound
    await expect(a).resolves.toMatchObject({ kind: 'placed' });
    await expect(b).resolves.toMatchObject({ kind: 'placed' });
    expect(h.events).toEqual(['execute a', 'publish a', 'execute b', 'publish b', 'resolve a', 'resolve b']);
  });

  it('publishes batches in commit order even when an earlier publish is slow', async () => {
    let finishA: (() => void) | undefined;
    const h = harness({ maxBatch: 1 }, (keys) => (keys[0] === 'a' ? new Promise<void>((r) => (finishA = r)) : Promise.resolve()));
    void h.submit('a');
    void h.submit('b');
    h.calls[0]?.release();
    await flush();
    h.calls[1]?.release();
    await vi.advanceTimersByTimeAsync(10);
    expect(h.events.filter((e) => e.startsWith('publish'))).toEqual(['publish a']); // b waits its turn
    finishA?.();
    await flush();
    expect(h.events.filter((e) => !e.startsWith('execute'))).toEqual(['publish a', 'publish b', 'resolve a', 'resolve b']);
  });

  it('sheds a queued placement on its own timer while the batch ahead of it hangs', async () => {
    const h = harness({ maxBatch: 1, queueTimeoutMs: 100 });
    void h.submit('a'); // its transaction never settles
    const b = h.submit('b');
    let shed: unknown;
    b.catch((e: unknown) => (shed = e));
    await vi.advanceTimersByTimeAsync(101);
    expect(shed).toMatchObject({ code: 'PLACE_QUEUE_TIMEOUT' });
    expect(h.batcher.depth).toBe(0);
    h.calls[0]?.release();
    await flush();
    expect(h.calls.map((c) => c.keys)).toEqual([['a']]); // b was never attempted
  });

  it('drains what is queued on close and refuses anything new (26)', async () => {
    const h = harness({ maxBatch: 2 });
    const a = h.submit('a');
    const b = h.submit('b');
    const c = h.submit('c');
    const closing = h.batcher.close();
    await expect(h.submit('late')).rejects.toMatchObject({ code: 'PLACE_QUEUE_CLOSED' });
    h.calls[0]?.release();
    await flush();
    h.calls[1]?.release();
    await closing;
    await expect(Promise.all([a, b, c])).resolves.toHaveLength(3);
    expect(h.calls.map((x) => x.keys)).toEqual([['a', 'b'], ['c']]);
  });
});
