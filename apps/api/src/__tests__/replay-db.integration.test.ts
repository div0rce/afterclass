// The replay check against a real database (scripts/replay-db.mjs, docs/TESTING.md §5.1): placements
// and a moderator's rollback made through the real app replay to exactly the stored projection, and
// one planted divergence of each kind (log only, projection only, wrong color, wrong owner) is
// reported once each.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { replayCheck } from '../../../../scripts/replay-db.mjs';
import { TENANT_ID, makeWorld, place, prisma, quad, reset, seedWorld, signIn, useGameHost, type World } from './harness.js';
import { DATABASE_URL } from './test-database.js';

useGameHost();

let world: World;
let canvasId: string;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld({ cooldownMs: 0 });
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('replay check on a database', () => {
  it('replays the stored log to the projection, and reports each planted kind of divergence once', async () => {
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    expect(await place(world, ana, 1, 1, 2)).toBe(201);
    expect(await place(world, ben, 1, 1, 5)).toBe(201); // overwrites ana
    expect(await place(world, ana, 2, 2, 4)).toBe(201);
    expect(await place(world, ben, 2, 2, 8)).toBe(201); // overwrites ana and stays: replay order matters here
    expect((await quad.rollbackPixel({ tenantId: TENANT_ID, canvasId, actorUserId: ana.userId, x: 1, y: 1, reason: 'test', idempotencyKey: 'rb-1' })).kind).toBe('rolledBack');

    const clean = await replayCheck({ databaseUrl: DATABASE_URL });
    expect(clean.events).toBe(5);
    expect(clean.divergences).toBe(0);
    expect(clean.canvases).toEqual([expect.objectContaining({ canvasId, events: 5, cells: 2, divergences: 0 })]);

    // One planted divergence of each kind: (3,3) a placement in the log the projection never saw,
    // (4,4) a projection row no surviving placement backs, (2,2) a wrong color, (1,1) a wrong owner.
    const last = await prisma.pixelEvent.findFirstOrThrow({ where: { canvasId }, orderBy: { seq: 'desc' } });
    await prisma.pixelEvent.create({
      data: { tenantId: TENANT_ID, canvasId, actorUserId: ben.userId, type: 'PixelPlaced', seq: last.seq + 1, x: 3, y: 3, prevColor: null, newColor: 7, idempotencyKey: 'planted-divergence' },
    });
    await prisma.pixel.create({ data: { tenantId: TENANT_ID, canvasId, x: 4, y: 4, color: 9, ownerUserId: ana.userId, lastEventId: last.id, seq: last.seq, placedAt: new Date() } });
    await prisma.pixel.update({ where: { canvasId_x_y: { canvasId, x: 2, y: 2 } }, data: { color: 6 } });
    await prisma.pixel.update({ where: { canvasId_x_y: { canvasId, x: 1, y: 1 } }, data: { ownerUserId: ben.userId } });
    const planted = await replayCheck({ databaseUrl: DATABASE_URL, canvasId });
    expect(planted.events).toBe(6);
    expect(planted.divergences).toBe(4);
    const cellOf = (d: unknown) => (d as { cell: string }).cell;
    expect([...(planted.canvases[0]?.examples ?? [])].sort((a, b) => cellOf(a).localeCompare(cellOf(b)))).toEqual([
      { cell: '1,1', replay: { color: 2, owner: ana.userId, seq: expect.any(Number) }, projection: { color: 2, owner: ben.userId } },
      { cell: '2,2', replay: { color: 8, owner: ben.userId, seq: expect.any(Number) }, projection: { color: 6, owner: ben.userId } },
      { cell: '3,3', replay: { color: 7, owner: ben.userId, seq: last.seq + 1 }, projection: null },
      { cell: '4,4', replay: null, projection: { color: 9, owner: ana.userId } },
    ]);
  });
});
