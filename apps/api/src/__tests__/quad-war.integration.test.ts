// The arcade's replay of a real board (ADR-0061), end to end: only a campus's own board, only once there is
// enough on it, never a made-up one, never a name, and never a cell a moderator has rolled back.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import { colorHexForValue } from '@quad/config';
import { GAME_HOST, TENANT_ID, call, makeWorld, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const SIDE = 20;
const N = SIDE * SIDE;
let world: World;
let canvasId: string;

/** `turns` placements, one cell each, written to the log and the board as placements are. */
async function paint(who: Player, turns: number, color: (n: number) => number = (n) => 1 + (n % 7)): Promise<void> {
  const now = new Map<number, { color: number; id: string; seq: number }>();
  const events = Array.from({ length: turns }, (_, n) => {
    const cell = (n * 7) % N;
    const event = { id: `e${n}`, tenantId: TENANT_ID, canvasId, actorUserId: who.userId, type: 'PixelPlaced', seq: n + 1, x: cell % SIDE, y: Math.floor(cell / SIDE), prevColor: now.get(cell)?.color ?? null, newColor: color(n), idempotencyKey: `war-${n}` };
    now.set(cell, { color: color(n), id: event.id, seq: n + 1 });
    return event;
  });
  await prisma.pixelEvent.createMany({ data: events });
  await prisma.pixel.createMany({
    data: [...now].map(([cell, p]) => ({ tenantId: TENANT_ID, canvasId, x: cell % SIDE, y: Math.floor(cell / SIDE), color: p.color, ownerUserId: who.userId, lastEventId: p.id, seq: p.seq, placedAt: new Date() })),
  });
}

const ask = (who: Player | null, host?: string) => call<gameplay.WarResponse>(world, who, 'GET', '/api/v1/quad/war', undefined, host ? { host } : {});
const show = (war: gameplay.WarReplay, upTo = war.placements.length / 2): string[] => {
  const board = [...war.board];
  for (let n = 0; n < upTo; n++) board[war.placements[n * 2]!] = war.placements[n * 2 + 1]!;
  return board.map((c) => war.colors[c]!);
};

beforeEach(async () => {
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld();
});
afterAll(async () => {
  await reset();
  await prisma.$disconnect();
});

describe("the arcade's replay of a real board", () => {
  it('ends on the board as it stands, and names nobody', async () => {
    const ana = await signIn(world, 'ana');
    await paint(ana, 900);
    const { status, body, raw } = await ask(ana);
    expect(status).toBe(200);
    const war = body.war!;
    expect([war.width, war.height, war.placements.length]).toEqual([SIDE, SIDE, 1800]);
    const cells = await prisma.pixel.findMany({ where: { canvasId } });
    const real = new Array<string>(N).fill(gameplay.WAR_BLANK);
    for (const c of cells) real[c.y * SIDE + c.x] = colorHexForValue('default', c.color);
    expect(show(war)).toEqual(real);
    // All of this board's placements are in it, so it starts from nothing.
    expect(new Set(show(war, 0))).toEqual(new Set([gameplay.WAR_BLANK]));
    expect(raw).not.toContain('ana');
    expect(raw).not.toContain(ana.userId);
  });

  it('is there for a visitor on the campus host, and for nobody whose campus is not known', async () => {
    const ana = await signIn(world, 'ana');
    await paint(ana, 900);
    expect((await ask(null, GAME_HOST)).body.war).not.toBeNull();
    expect((await ask(null)).body).toEqual({ war: null });
  });

  it('is not made up where the board has too little on it', async () => {
    const ana = await signIn(world, 'ana');
    expect((await ask(ana)).body).toEqual({ war: null });
    await paint(ana, 200);
    expect((await ask(ana)).body).toEqual({ war: null });
  });

  it('never shows a cell a moderator rolled back, from the moment it is', async () => {
    const ana = await signIn(world, 'ana');
    const mod = await signIn(world, 'judy');
    await promote(mod, 'moderator');
    // The very last placement is the only one in this color: what has to go.
    await paint(ana, 900, (n) => (n === 899 ? 9 : 1 + (n % 7)));
    const gone = colorHexForValue('default', 9);
    expect((await ask(ana)).body.war!.colors).toContain(gone);
    const cell = (899 * 7) % N;
    const done = await call(world, mod, 'POST', '/api/v1/moderation/actions', { actionType: 'pixel_rollback', targetRef: `${cell % SIDE},${Math.floor(cell / SIDE)}`, reason: 'removed' }, { host: GAME_HOST, 'idempotency-key': 'war-rollback' });
    expect(done.status).toBe(200);
    const war = (await ask(ana)).body.war!;
    expect(war.colors).not.toContain(gone);
    expect(war.placements.filter((_, i) => i % 2 === 0)).not.toContain(cell);
    // It stands still through the replay, as it stands on the board.
    const now = await prisma.pixel.findUniqueOrThrow({ where: { canvasId_x_y: { canvasId, x: cell % SIDE, y: Math.floor(cell / SIDE) } } });
    expect(show(war, 0)[cell]).toBe(colorHexForValue('default', now.color));
  });
});
