// Quad Pulse (ADR-0022), end to end: the territory card's changed cells as ranked regions for a player in
// Pulse's arm, the plain count for a player in the holdout, the same read behind both, an exposure for
// every territory card with the arm and whether the player had a charge left, and the registered read
// (EXPERIMENTS.md P-01) per arm on the staff Growth report.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LEGACY_DECISIONS } from '../platform/policies.js';
import { platform } from '@quad/core';
import { TENANT_ID, call, makeWorld, outsider, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const NOW = '2026-12-10T15:00:00.000Z';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let world: World;

const next = (p: Player) => call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', {});
const later = (ms: number): void => {
  world.clock.now += ms;
};

/** Place pixels at the test clock's time (the log and the canvas stamp the database's clock; moved here). */
async function paint(who: Player, cells: Array<[number, number]>): Promise<void> {
  const [last] = await prisma.$queryRaw<Array<{ seq: number }>>`SELECT coalesce(max(seq), 0)::int AS seq FROM pixel_events`;
  for (const [x, y] of cells) expect(await place(world, who, x, y)).toBe(201);
  const at = new Date(world.clock.now);
  await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
  try {
    await prisma.$executeRaw`UPDATE pixel_events SET created_at = ${at} WHERE seq > ${last?.seq ?? 0}`;
    await prisma.$executeRaw`UPDATE pixels SET placed_at = ${at} WHERE seq > ${last?.seq ?? 0}`;
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
  }
}

let named = 0;
/** A new player whose fixed arm is `arm`: arms come from a hash of the account id, so sign in until one fits. */
async function playerIn(arm: platform.PulseArm): Promise<Player> {
  for (;;) {
    const p = await signIn(world, `pl${++named}`);
    if (platform.pulseArm(p.userId) === arm) return p;
  }
}

const block = (x0: number, y0: number, w: number, h: number): Array<[number, number]> =>
  Array.from({ length: w * h }, (_, i): [number, number] => [x0 + (i % w), y0 + Math.floor(i / w)]);

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 30 * 24 * 3600 });
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('Quad Pulse on the territory card', () => {
  it("lists where a Pulse player's cells changed, ranked, each with its true why, and the regions add up to the card's count", async () => {
    const [ana, bo, cy] = [await playerIn('pulse'), await signIn(world, 'bob'), await signIn(world, 'cyd')];
    // The test canvas is 20x20: three spots more than PULSE_JOIN apart.
    await paint(ana, [...block(0, 0, 3, 3), ...block(10, 2, 2, 1), [17, 17]]);
    later(HOUR);
    await paint(bo, [...block(0, 0, 3, 2), [10, 2]]); // 6 cells in the first block, 1 in the second
    later(HOUR);
    await paint(cy, [[2, 2], [11, 2], [17, 17]]); // one more in each, a second painter
    later(HOUR);
    const card = (await next(ana)).body.card;
    expect(card).toEqual({
      kind: 'territory', cells: 10,
      pulse: {
        regions: [
          { x: 0, y: 0, w: 3, h: 3, cells: 7, painters: 2, latestAt: Date.parse(NOW) + 2 * HOUR },
          { x: 10, y: 2, w: 2, h: 1, cells: 2, painters: 2, latestAt: Date.parse(NOW) + 2 * HOUR },
          { x: 17, y: 17, w: 1, h: 1, cells: 1, painters: 1, latestAt: Date.parse(NOW) + 2 * HOUR },
        ],
        more: 0,
      },
    });
    // One read behind both: the count is every changed cell, and the regions hold exactly those.
    if (card?.kind !== 'territory' || !card.pulse) throw new Error('expected Pulse');
    expect(card.pulse.regions.reduce((n, r) => n + r.cells, 0) + card.pulse.more).toBe(card.cells);
  });

  it('counts the cells past the listed regions instead of listing them', async () => {
    const [ana, bo] = [await playerIn('pulse'), await signIn(world, 'bob')];
    const spots: Array<[number, number]> = [[0, 0], [5, 0], [10, 0], [15, 0], [0, 10]]; // PULSE_SHOWN + 2 regions on a 20x20 canvas
    await paint(ana, spots);
    later(HOUR);
    await paint(bo, spots);
    later(HOUR);
    const card = (await next(ana)).body.card;
    expect(card).toMatchObject({ kind: 'territory', cells: spots.length, pulse: { more: 2 } });
    if (card?.kind !== 'territory') throw new Error('expected territory');
    expect(card.pulse?.regions).toHaveLength(platform.PULSE_SHOWN);
  });

  it('is the plain count for a player in the holdout: no regions, the same card M11 shows', async () => {
    const [hal, bo] = [await playerIn('holdout'), await signIn(world, 'bob')];
    await paint(hal, block(0, 0, 2, 2));
    later(HOUR);
    await paint(bo, block(0, 0, 2, 1));
    later(HOUR);
    expect((await next(hal)).body.card).toEqual({ kind: 'territory', cells: 2 });
  });

  it('never names a painter or a canvas to the player', async () => {
    const [ana, bo] = [await playerIn('pulse'), await signIn(world, 'bob')];
    await paint(ana, [[3, 3]]);
    later(HOUR);
    await paint(bo, [[3, 3]]);
    later(HOUR);
    const raw = JSON.stringify((await next(ana)).body);
    expect(raw).not.toContain(bo.userId);
    expect(raw).not.toContain(bo.handle);
    expect(raw).not.toMatch(/canvas/i);
  });
});

describe('the holdout (P-01)', () => {
  it("stores an exposure for every territory card, in the player's arm, and none for any other card", async () => {
    const [ana, hal, bo] = [await playerIn('pulse'), await playerIn('holdout'), await signIn(world, 'bob')];
    await paint(ana, [[1, 1]]);
    await paint(hal, [[2, 2]]);
    later(HOUR);
    await paint(bo, [[1, 1], [2, 2]]);
    later(HOUR);
    await next(ana);
    await next(hal);
    await next(bo); // played today, nothing changed: no card, no exposure
    later(DAY);
    await next(ana); // play Quad: not an exposure
    const rows = await prisma.experimentExposure.findMany({ orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => [r.userId, r.arm, r.experiment, r.tenantId])).toEqual([
      [ana.userId, 'pulse', platform.PULSE_EXPERIMENT, TENANT_ID],
      [hal.userId, 'holdout', platform.PULSE_EXPERIMENT, TENANT_ID],
    ]);
  });

  it('stores no exposure in either arm when only an archived canvas changed: the Pulse arm would see no region', async () => {
    const [ana, hal, bo] = [await playerIn('pulse'), await playerIn('holdout'), await signIn(world, 'bob')];
    await paint(ana, [[1, 1]]);
    await paint(hal, [[2, 2]]);
    later(HOUR);
    await paint(bo, [[1, 1], [2, 2]]);
    later(HOUR);
    // The term rolls over: the painted canvas is archived and a new one opens, untouched.
    await prisma.canvas.updateMany({ where: { tenantId: TENANT_ID, status: 'active' }, data: { status: 'archived' } });
    await prisma.canvas.create({ data: { tenantId: TENANT_ID, termLabel: 'S27', status: 'active', width: 20, height: 20 } });
    expect((await next(ana)).body.card).toEqual({ kind: 'territory', cells: 1 });
    expect((await next(hal)).body.card).toEqual({ kind: 'territory', cells: 1 });
    expect(await prisma.experimentExposure.count()).toBe(0);
  });

  it('records whether the player had a Quad charge left when the card was chosen', async () => {
    await world.app.close();
    world = await makeWorld({ at: NOW, cooldownMs: HOUR, sessionTtlSeconds: 30 * 24 * 3600 });
    const [ana, cy, bo] = [await signIn(world, 'ana'), await signIn(world, 'cyd'), await signIn(world, 'bob')];
    // Each places once: with an hour's cooldown, each has no charge left until it is back.
    await paint(ana, [[1, 1]]);
    await paint(cy, [[2, 2]]);
    later(HOUR);
    await paint(bo, [[1, 1]]);
    await paint(await signIn(world, 'dee'), [[2, 2]]);
    later(HOUR);
    // cy's charge came back long ago (the battery reads the database clock, so its spend is moved back).
    await prisma.quadPlayerState.updateMany({ where: { userId: cy.userId }, data: { spentAt: new Date(Date.now() - DAY) } });
    await next(ana);
    await next(cy);
    const rows = await prisma.experimentExposure.findMany();
    expect(Object.fromEntries(rows.map((r) => [r.userId, r.zeroCharges]))).toEqual({ [ana.userId]: true, [cy.userId]: false });
  });

  it('reads 24-hour return per arm: each real player once, back between 30 minutes and 24 hours, no-charge players apart', async () => {
    const t0 = new Date(Date.parse(NOW) - 3 * DAY);
    const at = (ms: number): Date => new Date(t0.getTime() + ms);
    const expose = (userId: string, arm: string, zeroCharges: boolean, when: Date, tenantId = TENANT_ID) =>
      platformRepo.experiments.expose({ experiment: platform.PULSE_EXPERIMENT, tenantId, userId, arm, zeroCharges, now: when });
    const visit = (userId: string, when: Date, tenantId = TENANT_ID) =>
      platformRepo.decisions.record({ tenantId, userId, surface: 'home', policy: 'baseline-1', action: 'none', candidates: [], policyVersions: [LEGACY_DECISIONS.id], now: when });
    const [a, b, c, d, e, s, f] = [await playerIn('pulse'), await playerIn('pulse'), await playerIn('pulse'), await playerIn('holdout'), await playerIn('holdout'), await playerIn('pulse'), await playerIn('pulse')];
    /** A placement by `who` at `when` (the log's own clock moved there). */
    const placeAt = async (who: Player, x: number, y: number, when: Date): Promise<void> => {
      await paint(who, [[x, y]]);
      await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
      try {
        await prisma.$executeRaw`UPDATE pixel_events SET created_at = ${when} WHERE user_id = ${who.userId}`;
      } finally {
        await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
      }
    };
    await expose(a.userId, 'pulse', true, at(0));
    await expose(a.userId, 'pulse', true, at(2 * HOUR)); // a second exposure: still one player
    await visit(a.userId, at(5 * HOUR)); // back: a visit 5 hours after the first exposure
    await expose(b.userId, 'pulse', false, at(0));
    await visit(b.userId, at(10 * MIN)); // too soon: the same visit, not a return
    await expose(c.userId, 'pulse', true, at(0));
    await visit(c.userId, at(DAY + MIN)); // too late
    await expose(d.userId, 'holdout', true, at(0));
    await placeAt(d, 7, 7, at(23 * HOUR)); // back: a placement 23 hours later
    await expose(f.userId, 'pulse', false, at(0));
    await placeAt(f, 8, 8, at(5 * MIN)); // a placement 5 minutes later: the same visit (followed the card), not a return
    await expose(e.userId, 'holdout', false, at(0));
    await visit(e.userId, at(3 * HOUR));
    // Left out: a load-test account, another campus's player, and an exposure under 24 hours old.
    await prisma.user.update({ where: { id: s.userId }, data: { isSynthetic: true } });
    await expose(s.userId, 'pulse', true, at(0));
    await visit(s.userId, at(HOUR));
    const olga = await outsider('olga');
    await expose(olga, 'pulse', true, at(0), 'ten_other');
    await visit(olga, at(HOUR), 'ten_other');
    await expose(e.userId, 'holdout', true, new Date(Date.parse(NOW) - HOUR));

    const dean = await signIn(world, 'dean');
    await promote(dean, 'admin');
    const report = await call<platform.StaffGrowthResponse>(world, dean, 'GET', '/api/v1/staff/growth');
    expect(report.status).toBe(200);
    expect(report.body.pulse).toEqual([
      { arm: 'holdout', players: 2, returned: 2, zeroPlayers: 1, zeroReturned: 1 },
      { arm: 'pulse', players: 4, returned: 1, zeroPlayers: 2, zeroReturned: 1 },
    ]);
  });

  it("never rebases a player's first exposure onto the report window: first exposed before it, they are not in it", async () => {
    const t0 = new Date(Date.parse(NOW) - 10 * DAY);
    const at = (ms: number): Date => new Date(t0.getTime() + ms);
    const a = await playerIn('pulse');
    const expose = (when: Date) =>
      platformRepo.experiments.expose({ experiment: platform.PULSE_EXPERIMENT, tenantId: TENANT_ID, userId: a.userId, arm: 'pulse', zeroCharges: false, now: when });
    await expose(at(0)); // first exposed before the window
    await expose(at(5 * DAY)); // exposed again inside it
    await platformRepo.decisions.record({ tenantId: TENANT_ID, userId: a.userId, surface: 'home', policy: 'baseline-1', action: 'none', candidates: [], policyVersions: [LEGACY_DECISIONS.id], now: at(5 * DAY + 2 * HOUR) });
    const read = (since: Date) =>
      platformRepo.experiments.returns({ experiment: platform.PULSE_EXPERIMENT, since, now: new Date(NOW), tenantId: TENANT_ID, gapMs: 30 * MIN, windowMs: DAY });
    // From before the first exposure: one player, not back within a day of that first exposure.
    expect(await read(at(-DAY))).toEqual([{ arm: 'pulse', players: 1, returned: 0, zeroPlayers: 0, zeroReturned: 0 }]);
    // A window starting after it does not move their first exposure to day 5 (where they would count as back).
    expect(await read(at(4 * DAY))).toEqual([]);
  });

  it('anchors the no-charge population on its own first no-charge exposure: charges before the window, none inside it', async () => {
    const t0 = new Date(Date.parse(NOW) - 10 * DAY);
    const at = (ms: number): Date => new Date(t0.getTime() + ms);
    const a = await playerIn('pulse');
    const expose = (when: Date, zeroCharges: boolean) =>
      platformRepo.experiments.expose({ experiment: platform.PULSE_EXPERIMENT, tenantId: TENANT_ID, userId: a.userId, arm: 'pulse', zeroCharges, now: when });
    await expose(at(0), false); // first seen with charges, before the window
    await expose(at(5 * DAY), true); // first seen with none, inside it
    await platformRepo.decisions.record({ tenantId: TENANT_ID, userId: a.userId, surface: 'home', policy: 'baseline-1', action: 'none', candidates: [], policyVersions: [LEGACY_DECISIONS.id], now: at(5 * DAY + 2 * HOUR) });
    const read = (since: Date) =>
      platformRepo.experiments.returns({ experiment: platform.PULSE_EXPERIMENT, since, now: new Date(NOW), tenantId: TENANT_ID, gapMs: 30 * MIN, windowMs: DAY });
    // Out of the all-players count (first exposed before the window), in the registered no-charge one, and back.
    expect(await read(at(4 * DAY))).toEqual([{ arm: 'pulse', players: 0, returned: 0, zeroPlayers: 1, zeroReturned: 1 }]);
  });

  it('deletes exposures 90 days after they were written', async () => {
    const [ana, bo] = [await playerIn('pulse'), await signIn(world, 'bob')];
    await paint(ana, [[1, 1]]);
    later(HOUR);
    await paint(bo, [[1, 1]]);
    later(HOUR);
    await next(ana);
    later(90 * DAY - HOUR);
    await world.app.runEvents?.();
    expect(await prisma.experimentExposure.count()).toBe(1);
    later(2 * HOUR);
    await world.app.runEvents?.();
    expect(await prisma.experimentExposure.count()).toBe(0);
  });
});
