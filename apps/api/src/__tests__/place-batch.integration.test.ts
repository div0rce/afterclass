// Group commit against real Postgres (docs/PERFORMANCE.md §21c.4, tests 9–16): `game.placeBatch`
// writes what `game.place` one at a time writes, a failed batch writes nothing, and two processes
// batching on one canvas keep one gap-free order. Runs against a database it may empty.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import { DEFAULT_PLACEMENT_BATCH } from '@quad/config';
import { asStored, createPlacementRepository, createPrismaClient, type BatchItem, type PlaceInput } from '@quad/db';
import { replayCheck } from '../../../../scripts/replay-db.mjs';
import { NOW_ONLY } from '../services/game-facts.js';
import { PlacementBatcher } from '../services/placement-batcher.js';
import { placementDecider } from '../services/placement.js';
import { prisma, quad, reset } from './harness.js';
import { rng } from './oracle.js';
import { DATABASE_URL } from './test-database.js';

type R = gameplay.PlaceRefusal;
const repo = quad;
// A cooldown far longer than any run, so a few milliseconds between the two runs' clocks never flip a decision.
const COOLDOWN_MS = 5 * 60_000;
const RULES = gameplay.rulesInForce({ ...gameplay.DEFAULT_RULES, battery: { cap: 3, minRefillSec: 120 } });

let users: string[] = [];

async function world(tenantId: string, status = 'active'): Promise<string> {
  await prisma.tenant.create({ data: { id: tenantId, slug: tenantId, publicTitle: tenantId, status: 'active' } });
  return (await prisma.canvas.create({ data: { tenantId, termLabel: 'F26', status, width: 20, height: 20 } })).id;
}

interface Cmd { readonly user: number; readonly x: number; readonly y: number; readonly color: number; readonly key: string; readonly burst: boolean; readonly seed: number }

const input = (tenantId: string, canvasId: string, c: Cmd): PlaceInput => ({ tenantId, canvasId, actorUserId: users[c.user] ?? `missing-${c.user}`, x: c.x, y: c.y, color: c.color, idempotencyKey: c.key, burst: c.burst });
const item = (tenantId: string, canvasId: string, c: Cmd): BatchItem<R> => ({
  input: input(tenantId, canvasId, c),
  decide: placementDecider(RULES, COOLDOWN_MS, 'UTC', { x: c.x, y: c.y }, c.burst, rng(c.seed)),
});
const cmd = (user: number, x: number, y: number, color: number, key: string, burst = false): Cmd => ({ user, x, y, color, key, burst, seed: 3 });

async function hold(canvasId: string, tenantId: string, user: number, powerups: string[]): Promise<void> {
  await prisma.quadPlayerState.create({ data: { canvasId, tenantId, userId: users[user] ?? '', powerups } });
}

/** A canvas's log, projection and player states with ids and clocks taken out: what must match between runs. */
async function snapshot(canvasId: string) {
  const events = await prisma.pixelEvent.findMany({ where: { canvasId }, orderBy: { seq: 'asc' } });
  const seqOf = new Map(events.map((e) => [e.id, e.seq]));
  const pixels = await prisma.pixel.findMany({ where: { canvasId }, orderBy: [{ x: 'asc' }, { y: 'asc' }] });
  const states = await prisma.quadPlayerState.findMany({ where: { canvasId }, orderBy: { userId: 'asc' } });
  return {
    events: events.map((e) => ({
      seq: e.seq, actor: e.actorUserId, x: e.x, y: e.y, prev: e.prevColor, color: e.newColor, payload: e.payload, burstOf: e.burstOf,
      key: e.idempotencyKey.replace(/^burst:([^:]+):/, (_, id: string) => `burst:${seqOf.get(id)}:`),
    })),
    pixels: pixels.map((p) => ({ x: p.x, y: p.y, color: p.color, owner: p.ownerUserId, seq: p.seq, last: seqOf.get(p.lastEventId), placedAtIsEvent: events.find((e) => e.id === p.lastEventId)?.createdAt.getTime() === p.placedAt.getTime() })),
    states: states.map((s) => ({
      user: s.userId, placements: s.placements, powerups: s.powerups, supply: s.supplyEventId, spent: s.spentAt !== null, free: s.freeAt !== null,
      // Each refill relative to the placement that spent it: the two runs' clocks differ by milliseconds.
      refills: (s.refills as Array<[number, number]>).map(([from, until]) => until - from),
    })),
  };
}

beforeEach(async () => {
  await reset();
  users = [];
  for (let i = 0; i < 8; i += 1) users.push((await prisma.user.create({ data: { email: `u${i}@batch.test`, publicHandle: `batch${i}`, status: 'active' } })).id);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('placeBatch against Postgres (9–14)', () => {
  it('sees earlier spends in the batch, chains a cell painted three times, and keeps one projection row per cell (1, 2, 9, 10)', async () => {
    const canvasId = await world('ta');
    await prisma.pixel.create({ data: { tenantId: 'ta', canvasId, x: 5, y: 5, color: 9, ownerUserId: users[7] ?? '', lastEventId: (await prisma.pixelEvent.create({ data: { tenantId: 'ta', canvasId, actorUserId: users[7] ?? '', type: 'PixelPlaced', seq: 1, x: 5, y: 5, newColor: 9, idempotencyKey: 'seed' } })).id, seq: 1, placedAt: new Date() } });
    const out = await repo.game.placeBatch([cmd(0, 5, 5, 1, 'a'), cmd(0, 5, 5, 2, 'b'), cmd(0, 5, 5, 3, 'c'), cmd(0, 1, 1, 4, 'd')].map((c) => item('ta', canvasId, c)), NOW_ONLY);
    expect(out.map((r) => r.kind)).toEqual(['placed', 'placed', 'placed', 'refused']);
    const events = await prisma.pixelEvent.findMany({ where: { canvasId }, orderBy: { seq: 'asc' } });
    expect(events.map((e) => [e.seq, e.prevColor, e.newColor])).toEqual([[1, null, 9], [2, 9, 1], [3, 1, 2], [4, 2, 3]]);
    expect(new Set(events.map((e) => e.createdAt.getTime())).size).toBe(2); // the batch shares one database clock
    const pixels = await prisma.pixel.findMany({ where: { canvasId } });
    expect(pixels).toHaveLength(1);
    expect(pixels[0]).toMatchObject({ color: 3, seq: 4, lastEventId: events[3]?.id, placedAt: events[3]?.createdAt });
    // The stored state is what the batch carried (7): a re-read gives back exactly what the fold handed the next item.
    const placed = out[2];
    const facts = await repo.game.facts(canvasId, users[0] ?? '', NOW_ONLY);
    expect(placed?.kind === 'placed' && facts?.state).toEqual(placed?.kind === 'placed' ? asStored(placed.state) : null);
  });

  it('answers a repeated key from the batch or the log, and a key a power-up used is a conflict (3, 4, 11)', async () => {
    const canvasId = await world('ta');
    await prisma.quadPowerupUse.create({ data: { tenantId: 'ta', canvasId, userId: users[1] ?? '', kind: 'second_wind', idempotencyKey: 'pw', detail: {} } });
    const first = await repo.game.placeBatch([item('ta', canvasId, cmd(0, 1, 1, 4, 'k'))], NOW_ONLY);
    expect(first[0]?.kind).toBe('placed');
    const out = await repo.game.placeBatch([cmd(0, 1, 1, 4, 'k'), cmd(0, 2, 2, 4, 'k'), cmd(1, 3, 3, 4, 'pw'), cmd(2, 4, 4, 4, 'n'), cmd(2, 4, 4, 4, 'n'), cmd(3, 4, 4, 5, 'n')].map((c) => item('ta', canvasId, c)), NOW_ONLY);
    expect(out.map((r) => r.kind)).toEqual(['duplicate', 'idempotency_conflict', 'idempotency_conflict', 'placed', 'duplicate', 'idempotency_conflict']);
    expect(out[0]).toMatchObject({ placement: first[0]?.kind === 'placed' ? { cells: first[0].placement.cells } : {} });
    expect(await prisma.pixelEvent.count({ where: { canvasId } })).toBe(2);
  });

  it('fails only the item whose decide throws (5)', async () => {
    const canvasId = await world('ta');
    const items = [cmd(0, 0, 0, 1, 'a'), cmd(1, 1, 0, 1, 'b'), cmd(2, 2, 0, 1, 'c')].map((c) => item('ta', canvasId, c));
    const boom = new Error('rules threw');
    const out = await repo.game.placeBatch(items.map((it, i) => (i === 1 ? { ...it, decide: () => { throw boom; } } : it)), NOW_ONLY);
    expect(out.map((r) => r.kind)).toEqual(['placed', 'error', 'placed']);
    expect((await prisma.pixelEvent.findMany({ where: { canvasId }, orderBy: { seq: 'asc' } })).map((e) => e.seq)).toEqual([1, 2]);
  });

  it('answers inactive for every placement on a frozen canvas and writes nothing (12)', async () => {
    const canvasId = await world('ta', 'frozen');
    const out = await repo.game.placeBatch([cmd(0, 0, 0, 1, 'a'), cmd(1, 1, 0, 1, 'b')].map((c) => item('ta', canvasId, c)), NOW_ONLY);
    expect(out.map((r) => r.kind)).toEqual(['inactive', 'inactive']);
    expect(await prisma.pixelEvent.count({ where: { canvasId } })).toBe(0);
    expect(await prisma.quadPlayerState.count({ where: { canvasId } })).toBe(0);
  });

  it('is atomic: one failing write fails the batch, every placement hears it, and nothing is visible (13)', async () => {
    const canvasId = await world('ta');
    const cmds = [cmd(0, 0, 0, 1, 'a'), cmd(1, 1, 0, 1, 'b'), cmd(99, 2, 0, 1, 'c'), cmd(2, 3, 0, 1, 'd'), cmd(3, 4, 0, 1, 'e')]; // user 99 does not exist: a foreign-key violation
    await expect(repo.game.placeBatch(cmds.map((c) => item('ta', canvasId, c)), NOW_ONLY)).rejects.toThrow();
    expect(await prisma.pixelEvent.count({ where: { canvasId } })).toBe(0);
    expect(await prisma.pixel.count({ where: { canvasId } })).toBe(0);
    expect(await prisma.quadPlayerState.count({ where: { canvasId } })).toBe(0);
    // Through the batcher, every one of the five is rejected with that error.
    const batcher = new PlacementBatcher<R>({ config: { ...DEFAULT_PLACEMENT_BATCH, enabled: true }, execute: (items, t) => repo.game.placeBatch(items, NOW_ONLY, t), afterCommit: () => Promise.resolve() });
    const settled = await Promise.allSettled(cmds.map((c) => batcher.submit(canvasId, item('ta', canvasId, c))));
    expect(settled.map((s) => s.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected', 'rejected']);
    expect(await prisma.pixelEvent.count({ where: { canvasId } })).toBe(0);
  });

  it('writes a Burst exactly as place() does, and findPlacement replays a batched Burst (6, 14)', async () => {
    const serial = await world('ta');
    const batched = await world('tb');
    await hold(serial, 'ta', 0, ['burst']);
    await hold(batched, 'tb', 0, ['burst']);
    const cmds = [cmd(1, 0, 0, 1, 'a'), cmd(0, 10, 10, 2, 'b', true), cmd(2, 10, 10, 3, 'c')];
    for (const c of cmds) await repo.game.place(input('ta', serial, c), NOW_ONLY, item('ta', serial, c).decide);
    const out = await repo.game.placeBatch(cmds.map((c) => item('tb', batched, c)), NOW_ONLY);
    expect(out.map((r) => r.kind)).toEqual(['placed', 'placed', 'placed']);
    const [a, b] = [await snapshot(serial), await snapshot(batched)];
    expect(b).toEqual(a);
    expect(b.events.map((e) => [e.seq, e.burstOf])).toEqual([[1, null], [2, null], ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, 2]), [11, null]]);
    expect(b.events[2]?.key).toBe('burst:2:1');
    const replay = await repo.game.findPlacement('tb', 'b');
    expect(replay?.cells.map((c) => c.seq)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(out[1]?.kind === 'placed' && out[1].placement.cells).toEqual(replay?.cells);
  });
});

describe('placeBatch equals place() one at a time (15)', () => {
  const RUNS = Number(process.env['PLACE_BATCH_DB_RUNS'] ?? 20);
  const LENGTH = Number(process.env['PLACE_BATCH_DB_LENGTH'] ?? 100);
  const SEED = Number(process.env['PLACE_BATCH_SEED'] ?? 1);

  it('on seeded streams, with replay at zero divergences on both canvases', { timeout: 600_000 }, async () => {
    const seen = new Set<string>();
    for (let seed = SEED; seed < SEED + RUNS; seed += 1) {
      if (seed !== SEED) {
        await reset();
        users = [];
        for (let i = 0; i < 8; i += 1) users.push((await prisma.user.create({ data: { email: `u${i}@batch.test`, publicHandle: `batch${i}`, status: 'active' } })).id);
      }
      const r = rng(seed);
      const pick = (n: number) => Math.floor(r() * n);
      const cmds: Cmd[] = [];
      for (let i = 0; i < LENGTH; i += 1) {
        const prior = cmds[pick(cmds.length)];
        if (prior && r() < 0.1) cmds.push(r() < 0.5 ? { ...prior, seed: seed * 10_000 + i } : { ...prior, x: pick(4), color: pick(16), seed: seed * 10_000 + i });
        else cmds.push({ user: pick(8), x: pick(4), y: pick(4), color: pick(16), key: `k${i}`, burst: r() < 0.2, seed: seed * 10_000 + i });
      }
      const serial = await world('ta');
      const batched = await world('tb');
      for (let u = 0; u < 8; u += 1) {
        if (r() < 0.5) {
          await hold(serial, 'ta', u, ['burst', 'burst']);
          await hold(batched, 'tb', u, ['burst', 'burst']);
        }
      }
      const kinds = { serial: [] as string[], batched: [] as string[] };
      for (const c of cmds) {
        const o = await repo.game.place(input('ta', serial, c), NOW_ONLY, item('ta', serial, c).decide);
        kinds.serial.push(o.kind === 'refused' ? `refused:${o.refusal.reason}` : o.kind);
      }
      for (let i = 0; i < cmds.length; ) {
        const n = 1 + pick(16);
        const out = await repo.game.placeBatch(cmds.slice(i, i + n).map((c) => item('tb', batched, c)), NOW_ONLY);
        kinds.batched.push(...out.map((o) => (o.kind === 'refused' ? `refused:${o.refusal.reason}` : o.kind)));
        i += n;
      }
      try {
        expect(kinds.batched).toEqual(kinds.serial);
        expect(await snapshot(batched)).toEqual(await snapshot(serial));
        for (const canvasId of [serial, batched]) expect((await replayCheck({ databaseUrl: DATABASE_URL, canvasId })).divergences).toBe(0);
      } catch (e) {
        throw new Error(`seed ${seed}: ${e instanceof Error ? e.message : String(e)}`);
      }
      for (const k of kinds.serial) seen.add(k);
    }
    // The streams reach every answer a placement can get here, so the equality above means something.
    expect([...seen].sort()).toEqual(expect.arrayContaining(['duplicate', 'idempotency_conflict', 'placed', 'refused:cooldown', 'refused:no_powerup']));
  });
});

describe('two processes batching one canvas (16)', () => {
  it('keep seqs contiguous and unique, and the battery exact across them', { timeout: 60_000 }, async () => {
    const canvasId = await world('ta');
    const clients = [createPrismaClient({ connectionString: DATABASE_URL }), createPrismaClient({ connectionString: DATABASE_URL })];
    try {
      const batchers = clients.map((client) => {
        const game = createPlacementRepository(client).game;
        return new PlacementBatcher<R>({ config: { ...DEFAULT_PLACEMENT_BATCH, enabled: true, maxBatch: 8 }, execute: (items, t) => game.placeBatch(items, NOW_ONLY, t), afterCommit: () => Promise.resolve() });
      });
      // Every player sends 5 on a battery of 3, alternating between the two processes.
      const sends = users.flatMap((_, u) => Array.from({ length: 5 }, (_, n) => ({ u, n })));
      const outs = await Promise.all(sends.map(({ u, n }, i) => batchers[i % 2]?.submit(canvasId, item('ta', canvasId, cmd(u, u, n, 1 + n, `p${u}-${n}`)))));
      const accepted = sends.filter((_, i) => outs[i]?.kind === 'placed');
      for (let u = 0; u < users.length; u += 1) expect(accepted.filter((s) => s.u === u)).toHaveLength(3);
      const seqs = (await prisma.pixelEvent.findMany({ where: { canvasId }, orderBy: { seq: 'asc' }, select: { seq: true } })).map((e) => e.seq);
      expect(seqs).toEqual(Array.from({ length: users.length * 3 }, (_, i) => i + 1));
      expect((await replayCheck({ databaseUrl: DATABASE_URL, canvasId })).divergences).toBe(0);
      await Promise.all(batchers.map((b) => b.close()));
    } finally {
      await Promise.all(clients.map((c) => c.$disconnect()));
    }
  });
});
