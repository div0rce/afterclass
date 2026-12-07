// The replay check against a real database (scripts/replay-db.mjs, docs/TESTING.md §5.1): placements
// and a moderator's rollback made through the real app replay to exactly the stored projection, and
// one event written to the log without its projection is reported as one divergence.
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
  it('replays the stored log to the projection, and counts one planted divergent event as one', async () => {
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    expect(await place(world, ana, 1, 1, 2)).toBe(201);
    expect(await place(world, ben, 1, 1, 5)).toBe(201); // overwrites ana
    expect(await place(world, ana, 2, 2, 4)).toBe(201);
    expect((await quad.rollbackPixel({ tenantId: TENANT_ID, canvasId, actorUserId: ana.userId, x: 1, y: 1, reason: 'test', idempotencyKey: 'rb-1' })).kind).toBe('rolledBack');

    const clean = await replayCheck({ databaseUrl: DATABASE_URL });
    expect(clean.events).toBe(4);
    expect(clean.divergences).toBe(0);
    expect(clean.canvases).toEqual([expect.objectContaining({ canvasId, events: 4, cells: 2, divergences: 0 })]);

    // A placement in the log that the projection never saw: the replay paints (3,3), the projection does not.
    const last = await prisma.pixelEvent.findFirstOrThrow({ where: { canvasId }, orderBy: { seq: 'desc' } });
    await prisma.pixelEvent.create({
      data: { tenantId: TENANT_ID, canvasId, actorUserId: ben.userId, type: 'PixelPlaced', seq: last.seq + 1, x: 3, y: 3, prevColor: null, newColor: 7, idempotencyKey: 'planted-divergence' },
    });
    const planted = await replayCheck({ databaseUrl: DATABASE_URL, canvasId });
    expect(planted.events).toBe(5);
    expect(planted.divergences).toBe(1);
    expect(planted.canvases[0]?.examples).toEqual([{ cell: '3,3', replay: { color: 7, owner: ben.userId, seq: last.seq + 1 }, projection: null }]);
  });
});
