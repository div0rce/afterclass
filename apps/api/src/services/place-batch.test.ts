// A batch is observationally equivalent to placing one at a time (docs/PERFORMANCE.md §21c.4, tests
// 1–8), with the real rules and no database: `foldBatch` over random batch boundaries must give what
// single-placement batches give against an in-memory store that applies each batch's writes, as the
// database would. Seeds come from PLACE_BATCH_SEED (default 1), PLACE_BATCH_RUNS of them (default 5000).
import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import { asStored, foldBatch, type BatchBase, type BatchFold, type BatchItem, type PlayerStateRow, type StoredPlacement } from '@quad/db';
import { rng } from '../__tests__/oracle.js';
import { placementDecider } from './placement.js';

type R = gameplay.PlaceRefusal;
const NOW = new Date('2026-12-07T15:00:00.000Z');
const COOLDOWN_MS = 5 * 60_000;
const RULES = gameplay.rulesInForce({ ...gameplay.DEFAULT_RULES, battery: { cap: 3, minRefillSec: 120 } });
const CANVAS = { id: 'c1', tenantId: 't', status: 'active', width: 20, height: 20, endsAt: null };

interface Cmd { readonly user: string; readonly x: number; readonly y: number; readonly color: number; readonly key: string; readonly burst: boolean; readonly seed: number }

/** What a database holds after some batches, as far as placements can see it. */
interface Store {
  seq: number;
  readonly states: Map<string, PlayerStateRow>;
  readonly colors: Map<string, number>;
  readonly keys: Map<string, StoredPlacement>;
  readonly log: Array<{ seq: number; actor: string; x: number; y: number; prev: number | null; color: number; burstOf: number | null; key: string }>;
}

const emptyStore = (states: ReadonlyArray<readonly [string, PlayerStateRow]> = []): Store => ({ seq: 0, states: new Map(states), colors: new Map(), keys: new Map(), log: [] });

const item = (c: Cmd): BatchItem<R> => ({
  input: { tenantId: 't', canvasId: 'c1', actorUserId: c.user, x: c.x, y: c.y, color: c.color, idempotencyKey: c.key, burst: c.burst },
  decide: placementDecider(RULES, COOLDOWN_MS, 'UTC', { x: c.x, y: c.y }, c.burst, rng(c.seed)),
});

const baseOf = (s: Store, canvas: BatchBase['canvas'] = CANVAS): BatchBase => ({
  now: NOW, canvas, shields: [], events: [], states: s.states, rallies: new Map(), seq: s.seq, keys: s.keys,
});

/** Apply a batch's writes the way `placeBatch` writes them. */
function apply(s: Store, items: ReadonlyArray<BatchItem<R>>, fold: BatchFold<R>): void {
  // The stored colours as the batch found them: `placeBatch` reads them once, before it writes.
  const was = new Map(s.colors);
  for (const e of fold.events) {
    const cell = `${e.x},${e.y}`;
    const head = fold.events.find((h) => h.seq === e.burstOf);
    s.log.push({ seq: e.seq, actor: e.actorUserId, x: e.x, y: e.y, prev: e.prevColor === undefined ? (was.get(cell) ?? null) : e.prevColor, color: e.color, burstOf: e.burstOf, key: e.burstOf === null ? (items[e.item]?.input.idempotencyKey ?? '') : `burst:${head?.seq}:${e.seq - e.burstOf}` });
    s.colors.set(cell, e.color);
    s.seq = e.seq;
  }
  fold.results.forEach((r, i) => {
    if (r.kind === 'placed') s.keys.set(items[i]?.input.idempotencyKey ?? '', r.placement);
  });
  for (const [u, st] of fold.states) s.states.set(u, st);
}

const view = (r: BatchFold<R>['results'][number]) =>
  r.kind === 'placed' || r.kind === 'duplicate' ? { kind: r.kind, placement: r.placement } : r.kind === 'refused' ? { kind: r.kind, reason: r.refusal.reason } : { kind: r.kind };

/** Run commands in batches cut at `cuts` (indexes where a new batch starts). */
function run(cmds: readonly Cmd[], cuts: ReadonlySet<number>, start: Store) {
  const out: Array<ReturnType<typeof view>> = [];
  let batch: Cmd[] = [];
  const flush = () => {
    if (batch.length === 0) return;
    const items = batch.map(item);
    const fold = foldBatch(baseOf(start), items);
    apply(start, items, fold);
    out.push(...fold.results.map(view));
    batch = [];
  };
  cmds.forEach((c, i) => {
    if (cuts.has(i)) flush();
    batch.push(c);
  });
  flush();
  return { out, log: start.log, colors: [...start.colors].sort(), states: [...start.states].sort(([a], [b]) => a.localeCompare(b)) };
}

const holding = (powerups: string[]): PlayerStateRow => ({ refills: [], spentAt: null, placements: 0, powerups, freeAt: null, supplyEventId: null });
const cmd = (user: string, x: number, y: number, color: number, key: string, burst = false): Cmd => ({ user, x, y, color, key, burst, seed: 7 });
const fold = (s: Store, cmds: readonly Cmd[]) => {
  const items = cmds.map(item);
  return { items, fold: foldBatch(baseOf(s), items) };
};

describe('foldBatch: fixed scenarios', () => {
  it('lets a player\'s second placement see the first\'s spend: the 4th of 4 on a battery of 3 is refused (1)', () => {
    const { fold: f } = fold(emptyStore(), [cmd('u1', 0, 0, 1, 'a'), cmd('u1', 1, 0, 1, 'b'), cmd('u1', 2, 0, 1, 'c'), cmd('u1', 3, 0, 1, 'd')]);
    expect(f.results.map((r) => r.kind)).toEqual(['placed', 'placed', 'placed', 'refused']);
    expect(f.results[3]).toMatchObject({ refusal: { reason: 'cooldown' } });
    expect(f.states.get('u1')?.refills).toHaveLength(3);
  });

  it('chains previous colours through a cell painted three times, and the last colour wins (2)', () => {
    const s = emptyStore();
    s.colors.set('5,5', 9);
    const { items, fold: f } = fold(s, [cmd('u1', 5, 5, 1, 'a'), cmd('u2', 5, 5, 2, 'b'), cmd('u3', 5, 5, 3, 'c')]);
    apply(s, items, f);
    expect(s.log.map((e) => [e.prev, e.color])).toEqual([[9, 1], [1, 2], [2, 3]]);
    expect(s.colors.get('5,5')).toBe(3);
  });

  it('answers a repeated key with the first placement, or a conflict when it asks for something else (3)', () => {
    const { fold: f } = fold(emptyStore(), [cmd('u1', 1, 1, 4, 'k'), cmd('u1', 1, 1, 4, 'k'), cmd('u1', 2, 2, 4, 'k')]);
    expect(f.results.map((r) => r.kind)).toEqual(['placed', 'duplicate', 'idempotency_conflict']);
    const first = f.results[0];
    expect(f.results[1]).toMatchObject({ placement: first?.kind === 'placed' ? first.placement : null });
    expect(f.events).toHaveLength(1);
  });

  it('does not let a refused placement take its key: a later one with that key is decided afresh (4)', () => {
    const s = emptyStore([['u1', { refills: [[0, NOW.getTime() + 60_000], [0, NOW.getTime() + 60_000], [0, NOW.getTime() + 60_000]], spentAt: NOW, placements: 3, powerups: [], freeAt: null, supplyEventId: null }]]);
    const { fold: f } = fold(s, [cmd('u1', 1, 1, 4, 'k'), cmd('u2', 1, 1, 4, 'k')]);
    expect(f.results.map((r) => r.kind)).toEqual(['refused', 'placed']);
    expect(f.events.map((e) => e.actorUserId)).toEqual(['u2']);
  });

  it('fails only the item whose decide throws (5)', () => {
    const items = [cmd('u1', 0, 0, 1, 'a'), cmd('u2', 1, 0, 1, 'b'), cmd('u3', 2, 0, 1, 'c')].map(item);
    const boom = new Error('rules threw');
    const f = foldBatch(baseOf(emptyStore()), items.map((it, i) => (i === 1 ? { ...it, decide: () => { throw boom; } } : it)));
    expect(f.results.map((r) => r.kind)).toEqual(['placed', 'error', 'placed']);
    expect(f.results[1]).toEqual({ kind: 'error', error: boom });
    expect(f.events.map((e) => e.seq)).toEqual([1, 2]);
  });

  it('gives a Burst consecutive seqs and the next placement the seq after it (6)', () => {
    const s = emptyStore([['u1', holding(['burst'])]]);
    const { fold: f } = fold(s, [cmd('u2', 0, 0, 1, 'a'), cmd('u1', 10, 10, 2, 'b', true), cmd('u3', 0, 1, 3, 'c')]);
    expect(f.results.map((r) => r.kind)).toEqual(['placed', 'placed', 'placed']);
    expect(f.events.map((e) => [e.seq, e.burstOf])).toEqual([[1, null], [2, null], ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, 2]), [11, null]]);
  });

  it('carries a state between items exactly as a re-read of the stored row gives it back (7)', () => {
    const { fold: f } = fold(emptyStore([['u1', holding(['burst', 'second_wind'])]]), [cmd('u1', 3, 3, 1, 'a', true)]);
    const placed = f.results[0];
    expect(placed?.kind).toBe('placed');
    const state = placed?.kind === 'placed' ? placed.state : null;
    expect(state).not.toBeNull();
    if (state) {
      expect(asStored(state)).toEqual(state);
      expect(f.states.get('u1')).toEqual(asStored(state));
    }
  });

  it('answers inactive for every item on a canvas that is not open, and writes nothing', () => {
    const items = [cmd('u1', 0, 0, 1, 'a'), cmd('u2', 1, 0, 1, 'b')].map(item);
    const f = foldBatch(baseOf(emptyStore(), { ...CANVAS, status: 'frozen' }), items);
    expect(f.results.map((r) => r.kind)).toEqual(['inactive', 'inactive']);
    expect(f.events).toHaveLength(0);
    expect(f.states.size).toBe(0);
  });
});

describe('foldBatch: property (8)', () => {
  const SEED = Number(process.env['PLACE_BATCH_SEED'] ?? 1);
  const RUNS = Number(process.env['PLACE_BATCH_RUNS'] ?? 5000);

  function stream(seed: number): { cmds: Cmd[]; cuts: Set<number>; start: Array<[string, PlayerStateRow]> } {
    const r = rng(seed);
    const pick = (n: number) => Math.floor(r() * n);
    const cmds: Cmd[] = [];
    const n = 1 + pick(40);
    for (let i = 0; i < n; i += 1) {
      const prior = cmds[pick(cmds.length)];
      if (prior && r() < 0.1) {
        // A retried key: half the time the same request, half the time a different one.
        cmds.push(r() < 0.5 ? { ...prior, seed: seed * 1000 + i } : { ...prior, x: pick(4), color: pick(16), seed: seed * 1000 + i });
        continue;
      }
      cmds.push({ user: `u${1 + pick(8)}`, x: pick(4), y: pick(4), color: pick(16), key: `k${i}`, burst: r() < 0.2, seed: seed * 1000 + i });
    }
    const cuts = new Set(cmds.flatMap((_, i) => (r() < 0.3 ? [i] : [])));
    // Some players start holding power-ups, so Bursts are accepted as well as refused.
    const start = Array.from({ length: 8 }, (_, i) => [`u${i + 1}`, holding(r() < 0.5 ? ['burst', 'burst'] : [])] as [string, PlayerStateRow]);
    return { cmds, cuts, start };
  }

  it('batches at random boundaries equal one placement at a time', { timeout: 120_000 }, () => {
    for (let seed = SEED; seed < SEED + RUNS; seed += 1) {
      const { cmds, cuts, start } = stream(seed);
      const one = run(cmds, new Set(cmds.map((_, i) => i)), emptyStore(start));
      const batched = run(cmds, cuts, emptyStore(start));
      try {
        expect(batched).toEqual(one);
      } catch (e) {
        throw new Error(`seed ${seed} (PLACE_BATCH_SEED=${seed} PLACE_BATCH_RUNS=1): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  });
});
