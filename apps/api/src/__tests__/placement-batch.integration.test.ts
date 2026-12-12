// Group commit through the real app (docs/PERFORMANCE.md §21c.4, tests 24 and 27–31): an ack only
// after the commit, fan-out in seq order, the platform's follow-ups exactly as one at a time, replays
// answered without a second broadcast, and a full queue shed as a retryable 503.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLACEMENT_BATCH, type PlacementBatchConfig } from '@quad/config';
import type { gameplay } from '@quad/core';
import { NOW_ONLY } from '../services/game-facts.js';
import { FANOUT_TIMEOUT_MS, PlacementBatcher } from '../services/placement-batcher.js';
import { announceBatch, placementBatcher, type PlacementDeps } from '../services/placement.js';
import { GAME_HOST, call, makeWorld, prisma, quad, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const ON: PlacementBatchConfig = { ...DEFAULT_PLACEMENT_BATCH, enabled: true };
const on = (config: PlacementBatchConfig = ON) => (d: PlacementDeps): PlacementDeps => ({ ...d, batch: placementBatcher(d, config) });
const off = (d: PlacementDeps): PlacementDeps => d;

let world: World | undefined;

beforeEach(async () => {
  await world?.app.close();
  world = undefined;
  await reset();
  await seedWorld();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const post = (w: World, p: Player, x: number, y: number, key: string, color = 3) =>
  call<{ seq?: number }>(w, p, 'POST', '/api/v1/canvas/current/pixels', { at: { x, y }, color }, { host: GAME_HOST, 'idempotency-key': key });
const seqs = (w: World) => w.published.flatMap((m) => ((m as { type?: string }).type === 'PixelPlaced' ? [(m as { seq: number }).seq] : []));

describe('group commit through the app', () => {
  it('takes the batch path only with the flag on (24)', async () => {
    const place = vi.spyOn(quad.game, 'place');
    const placeBatch = vi.spyOn(quad.game, 'placeBatch');
    world = await makeWorld({ batch: off });
    const ana = await signIn(world, 'ana');
    expect((await post(world, ana, 1, 1, 'a')).status).toBe(201);
    expect([place.mock.calls.length, placeBatch.mock.calls.length]).toEqual([1, 0]);
    await world.app.close();
    world = await makeWorld({ batch: on() });
    expect((await post(world, await signIn(world, 'ben'), 2, 2, 'b')).status).toBe(201);
    expect([place.mock.calls.length, placeBatch.mock.calls.length]).toEqual([1, 1]);
  });

  it('publishes 20 concurrent placements in strictly ascending seq (28)', async () => {
    world = await makeWorld({ batch: on() });
    const w = world;
    const [ana, ben] = [await signIn(w, 'ana'), await signIn(w, 'ben')];
    const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => post(w, i % 2 ? ben : ana, i % 10, Math.floor(i / 10), `c${i}`)));
    expect(answers.map((a) => a.status)).toEqual(Array(20).fill(201));
    const published = seqs(w);
    expect(published).toHaveLength(20);
    expect(published).toEqual([...published].sort((a, b) => a - b));
    expect(new Set(published).size).toBe(20);
  });

  it('answers a replayed key with the original, with no second broadcast or follow-up (30)', async () => {
    world = await makeWorld({ batch: on() });
    const ana = await signIn(world, 'ana');
    const first = await post(world, ana, 4, 4, 'same');
    const again = await post(world, ana, 4, 4, 'same');
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body.seq).toBe(first.body.seq);
    expect(seqs(world)).toEqual([first.body.seq]);
    expect(await prisma.gameParticipation.findMany({ where: { userId: ana.userId }, select: { score: true } })).toEqual([{ score: 1 }]);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'quad.place' } })).toBe(1);
  });

  it('acks only after the commit, and sheds a full queue as a retryable 503 (27, 31)', async () => {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const entered: string[][] = [];
    let batcher: PlacementBatcher<gameplay.PlaceRefusal> | undefined;
    world = await makeWorld({
      batch: (d) => {
        batcher = new PlacementBatcher<gameplay.PlaceRefusal>({
          config: { ...ON, maxBatch: 1, maxQueue: 1 },
          execute: async (items, t) => {
            entered.push(items.map((i) => i.input.idempotencyKey));
            await gate;
            return quad.game.placeBatch(items, NOW_ONLY, t);
          },
          afterCommit: (items, outcomes) => announceBatch(d, items, outcomes),
        });
        return { ...d, batch: batcher };
      },
    });
    const w = world;
    const ana = await signIn(w, 'ana');
    let answeredA = false;
    const a = post(w, ana, 1, 1, 'qa').then((r) => ((answeredA = true), r));
    await vi.waitFor(() => expect(entered).toEqual([['qa']]));
    const b = post(w, ana, 2, 2, 'qb');
    await vi.waitFor(() => expect(batcher?.depth).toBe(1));
    const c = await post(w, ana, 3, 3, 'qc');
    expect(c.status).toBe(503);
    expect(c.raw).toContain('busy');
    // The first placement's transaction has not committed, so it is not answered and not readable.
    await new Promise((r) => setTimeout(r, 50));
    expect(answeredA).toBe(false);
    expect(await prisma.pixelEvent.count({ where: { idempotencyKey: 'qa' } })).toBe(0);
    open();
    const [ra, rb] = await Promise.all([a, b]);
    expect([ra.status, rb.status]).toEqual([201, 201]);
    for (const key of ['qa', 'qb']) expect(await prisma.pixelEvent.count({ where: { idempotencyKey: key } })).toBe(1);
    // Nothing of the shed placement was written; the same key goes through now.
    expect(await prisma.pixelEvent.count({ where: { idempotencyKey: 'qc' } })).toBe(0);
    expect((await post(w, ana, 3, 3, 'qc')).status).toBe(201);
    expect(batcher?.metrics()).toContain('quad_place_rejected_total{reason="queue_full"} 1');
  });

  it('keeps committing later placements while a publish hangs, and answers them within the fan-out bound', async () => {
    // A connected Redis that never answers PUBLISH (the production publisher has no command timeout).
    const hung: PlacementDeps['bus'] = { ready: () => Promise.resolve(), subscribe: () => () => undefined, close: () => Promise.resolve(), publish: () => new Promise<void>(() => undefined) };
    world = await makeWorld({ batch: (d) => ({ ...d, batch: placementBatcher({ ...d, bus: hung }, { ...ON, maxBatch: 1 }) }) });
    const w = world;
    const [ana, ben] = [await signIn(w, 'ana'), await signIn(w, 'ben')];
    let answeredA = false;
    const a = post(w, ana, 1, 1, 'ha').then((r) => ((answeredA = true), r));
    await vi.waitFor(() => prisma.pixelEvent.count({ where: { idempotencyKey: 'ha' } }).then((n) => expect(n).toBe(1)));
    const b = post(w, ben, 2, 2, 'hb');
    // b reaches Postgres while a's fan-out is still stuck: the canvas lane is not held by it.
    await vi.waitFor(() => prisma.pixelEvent.count({ where: { idempotencyKey: 'hb' } }).then((n) => expect(n).toBe(1)), { timeout: FANOUT_TIMEOUT_MS / 2 });
    expect(answeredA).toBe(false);
    const [ra, rb] = await Promise.all([a, b]);
    expect([ra.status, rb.status]).toEqual([201, 201]);
  });

  it('sends Retry-After: 1 with the 503', async () => {
    world = await makeWorld({ batch: (d) => ({ ...d, batch: new PlacementBatcher<gameplay.PlaceRefusal>({ config: ON, execute: () => Promise.reject(Object.assign(new Error('full'), { code: 'PLACE_QUEUE_FULL' })), afterCommit: () => Promise.resolve() }) }) });
    const ana = await signIn(world, 'ana');
    const res = await world.app.inject({ method: 'POST', url: '/api/v1/canvas/current/pixels', headers: { host: GAME_HOST, cookie: ana.cookie, 'idempotency-key': 'r1', 'content-type': 'application/json', origin: `http://${GAME_HOST}` }, payload: { at: { x: 1, y: 1 }, color: 3 } });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('1');
  });

  it('runs the same follow-ups as one at a time: days, seasons, tickets, streaks and achievements (29)', async () => {
    async function play(batch: (d: PlacementDeps) => PlacementDeps) {
      await world?.app.close();
      await reset();
      const canvas = await seedWorld();
      world = await makeWorld({ batch });
      const w = world;
      const players = [await signIn(w, 'ana'), await signIn(w, 'ben')];
      const handle = new Map(players.map((p, i) => [p.userId, `p${i}`]));
      // Concurrent, so the batch path really batches; each player's own placements are distinct cells.
      const answers = await Promise.all(Array.from({ length: 6 }, (_, i) => post(w, players[i % 2] as Player, i, 0, `f${i}`)));
      expect(answers.map((a) => a.status)).toEqual(Array(6).fill(201));
      const who = (id: string) => handle.get(id) ?? id;
      const by = <T extends { userId: string }>(rows: T[]) => rows.map((r) => ({ ...r, userId: who(r.userId) })).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
      return {
        participation: by(await prisma.gameParticipation.findMany({ select: { userId: true, gameId: true, score: true } })),
        days: by(await prisma.gameDay.findMany({ select: { userId: true, gameId: true, day: true, score: true } })),
        ledger: by((await prisma.ledgerEntry.findMany({ select: { userId: true, delta: true, kind: true, idempotencyKey: true } })).map((e) => ({ ...e, idempotencyKey: e.idempotencyKey.replace(canvas, 'CANVAS').replace(/:\d+$/, ':N') }))),
        wallets: by(await prisma.wallet.findMany({ select: { userId: true, balance: true } })),
        streaks: by(await prisma.streak.findMany({ select: { userId: true, current: true, dayScore: true } })),
        achievements: by(await prisma.userAchievement.findMany({ select: { userId: true, achievementId: true } })),
      };
    }
    const one = await play(off);
    const batched = await play(on());
    expect(batched).toEqual(one);
    expect(one.participation).toEqual([{ userId: 'p0', gameId: 'quad', score: 3 }, { userId: 'p1', gameId: 'quad', score: 3 }]);
  });
});
