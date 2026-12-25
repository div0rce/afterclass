// The decision contract's first loop (ADR-0021), end to end: the homepage "what next" card observed from
// real placements, sponsor lines and the money gate; every delivery stored with its id; acts attributed
// within 24 hours; and the timed pass closing everything else with an explicit no-outcome.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_DECISIONS } from '../platform/policies.js';
import type { platform } from '@quad/core';
import { createPlacementRepository } from '@quad/db';
import { TENANT_ID, call, makeWorld, outsider, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const NOW = '2026-12-10T15:00:00.000Z';
const HOUR = 3600_000;
const DAY = 24 * HOUR;

let world: World;

const next = (p: Player | null, body: Record<string, unknown> = {}) => call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', body);
const act = (p: Player, id: string) => call(world, p, 'POST', `/api/v1/next/${encodeURIComponent(id)}/acted`, {});
const later = (ms: number): void => {
  world.clock.now += ms;
};

/**
 * Place pixels at the test clock's time. The event log and the canvas stamp their times with the
 * database's own clock, so the new rows are moved to the test clock (the append-only trigger held off).
 */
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

/** A moderator takes the top placement off a cell, at the test clock's time. */
async function rollback(x: number, y: number): Promise<void> {
  const [last] = await prisma.$queryRaw<Array<{ seq: number }>>`SELECT coalesce(max(seq), 0)::int AS seq FROM pixel_events`;
  const canvas = await prisma.canvas.findFirstOrThrow({ where: { tenantId: TENANT_ID } });
  const mod = await signIn(world, 'moddy');
  const rolled = await createPlacementRepository(prisma).rollbackPixel({
    tenantId: TENANT_ID, canvasId: canvas.id, actorUserId: mod.userId, x, y, reason: 'vandalism', idempotencyKey: `next-rollback-${x}-${y}-${world.clock.now}`,
  });
  expect(rolled.kind).toBe('rolledBack');
  const at = new Date(world.clock.now);
  await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
  try {
    await prisma.$executeRaw`UPDATE pixel_events SET created_at = ${at} WHERE seq > ${last?.seq ?? 0}`;
    await prisma.$executeRaw`UPDATE pixels SET placed_at = ${at} WHERE seq > ${last?.seq ?? 0}`;
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
  }
}

/** A live, approved sponsor line for the game slot at this campus. */
async function liveSponsor(name = 'Hansel n Griddle'): Promise<string> {
  const sponsor = await prisma.sponsor.create({ data: { name, category: 'food', createdByUserId: 'staff-a' } });
  const row = await prisma.sponsorPlacement.create({
    data: {
      sponsorId: sponsor.id, tenantId: TENANT_ID, slot: 'game', text: 'Pancakes after class.', link: 'https://griddle.example.com',
      startsAt: new Date(Date.parse(NOW) - HOUR), endsAt: new Date(Date.parse(NOW) + 30 * DAY), createdByUserId: 'staff-a', status: 'approved', reviewedByUserId: 'staff-b',
    },
  });
  return row.id;
}
const closeSponsorsGate = () => prisma.moneyGate.deleteMany({ where: { surface: 'sponsors' } });

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 30 * 24 * 3600 });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('the homepage card', () => {
  it('asks a player to play Quad when they have not played today, and nothing once they have', async () => {
    const ana = await signIn(world, 'ana');
    const first = await next(ana);
    expect(first.status).toBe(200);
    expect(first.body.card).toEqual({ kind: 'play_quad' });
    await paint(ana, [[0, 0]]);
    const after = await next(ana);
    expect(after.body.card).toBeNull();
    expect(after.body.decisionId).toEqual(expect.any(String));
  });

  it('chooses NO_ACTION, shows nothing and still carries an id, when every candidate is ineligible', async () => {
    const ana = await signIn(world, 'ana');
    await paint(ana, [[0, 0]]); // played today: no play card
    await liveSponsor();
    await closeSponsorsGate(); // a live line, but the gate is closed: no sponsor offer
    const res = await next(ana);
    expect(res.body.card).toBeNull();
    const row = await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
    expect(row.action).toBe('none');
    const candidates = row.candidates as unknown as platform.Candidate[];
    expect(candidates.find((c) => c.action === 'none')).toMatchObject({ eligible: true });
    expect(candidates.filter((c) => c.action !== 'none').every((c) => !c.eligible)).toBe(true);
  });

  it('shows what changed on your territory, once, until someone paints over it again', async () => {
    const [bo, cy] = [await signIn(world, 'bob'), await signIn(world, 'cyd')];
    await paint(bo, [[1, 1], [2, 1], [3, 1]]);
    later(HOUR);
    await paint(cy, [[1, 1], [2, 1], [9, 9]]); // two of bo's cells, and one of cy's own
    later(HOUR);
    expect((await next(bo)).body.card).toMatchObject({ kind: 'territory', cells: 2 }); // with Pulse's regions too, in its arm
    // Seen: the next visit has nothing new on bo's territory (and bo played today).
    expect((await next(bo)).body.card).toBeNull();
    later(HOUR);
    await paint(cy, [[3, 1]]);
    later(HOUR);
    expect((await next(bo)).body.card).toMatchObject({ kind: 'territory', cells: 1 }); // with Pulse's regions too, in its arm
    // Painting over your own cells is not a change to anyone's territory; a load-test painter is not either.
    const syn = await signIn(world, 'syn');
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });
    later(HOUR);
    await paint(syn, [[9, 9]]);
    later(HOUR);
    expect((await next(cy)).body.card).toBeNull();
  });

  it("counts only cells the player held when they last looked, not ones someone else already had", async () => {
    const [ana, bo, cy] = [await signIn(world, 'ana'), await signIn(world, 'bob'), await signIn(world, 'cyd')];
    await paint(ana, [[1, 1], [2, 2]]); // September, say
    later(HOUR);
    await paint(bo, [[1, 1]]); // bo takes (1,1) from ana
    later(HOUR);
    await paint(ana, [[5, 5]]); // ana's "last looked" moves past bo's placement
    later(HOUR);
    await paint(cy, [[1, 1], [2, 2]]); // cy paints bo's cell and ana's cell
    later(HOUR);
    expect((await next(ana)).body.card).toMatchObject({ kind: 'territory', cells: 1 }); // with Pulse's regions too, in its arm
  });

  it('never counts a moderator rollback as someone painting over you', async () => {
    const [ana, bo] = [await signIn(world, 'ana'), await signIn(world, 'bob')];
    await paint(bo, [[1, 1]]);
    later(HOUR);
    await paint(ana, [[1, 1]]); // ana paints over bo...
    later(HOUR);
    await rollback(1, 1); // ...and a moderator takes ana's placement off: bo's pixel is back
    later(HOUR);
    const res = (await next(ana)).body;
    expect(res.card).toBeNull();
    expect(((await prisma.decision.findUniqueOrThrow({ where: { id: res.decisionId } })).candidates as unknown as platform.Candidate[]).find((c) => c.action === 'territory')).toMatchObject({ eligible: false });
  });

  it("reads 'today' on the campus clock, not UTC", async () => {
    const ana = await signIn(world, 'ana');
    world.clock.now = Date.parse('2026-12-10T23:00:00Z'); // 6 PM in New Brunswick
    await paint(ana, [[0, 0]]);
    world.clock.now = Date.parse('2026-12-11T00:30:00Z'); // 7:30 PM the same campus day, already tomorrow in UTC
    expect((await next(ana)).body.card).toBeNull();
    world.clock.now = Date.parse('2026-12-11T05:30:00Z'); // 12:30 AM: a new campus day
    expect((await next(ana)).body.card).toEqual({ kind: 'play_quad' });
  });

  it('chooses no Quad card when the page has no Quad link to show', async () => {
    const ana = await signIn(world, 'ana');
    const res = await call<platform.NextResponse>(world, ana, 'POST', '/api/v1/next', { quad: false });
    expect(res.body.card).toBeNull();
    expect((await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } })).action).toBe('none');
  });

  it('shares the card between sponsors booked into the slot together, as the slot does', async () => {
    const ana = await signIn(world, 'ana');
    await paint(ana, [[0, 0]]);
    const ids = [await liveSponsor('Hansel n Griddle'), await liveSponsor('RU Hungry')].sort();
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValue(0);
    expect((await next(ana)).body.card).toMatchObject({ kind: 'sponsor_offer', id: ids[0] });
    random.mockReturnValue(0.99);
    expect((await next(ana)).body.card).toMatchObject({ kind: 'sponsor_offer', id: ids[1] });
  });

  it('offers a live sponsor line only while the sponsors gate is open, through the click counter, and counts the view', async () => {
    const ana = await signIn(world, 'ana');
    await paint(ana, [[0, 0]]);
    const id = await liveSponsor();
    const res = await next(ana);
    expect(res.body.card).toEqual({ kind: 'sponsor_offer', id, sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: `/api/v1/slots/go/${id}` });
    const views = await prisma.dailyCounter.aggregate({ where: { metric: 'sponsor_view', key: id }, _sum: { n: true } });
    expect(views._sum.n).toBe(1);
    await closeSponsorsGate();
    expect((await next(ana)).body.card).toBeNull();
  });

  it('never repeats the sponsor line the page already shows in its game slot, and counts no extra view', async () => {
    const ana = await signIn(world, 'ana');
    await paint(ana, [[0, 0]]);
    const id = await liveSponsor();
    expect((await next(ana, { slot: true })).body.card).toBeNull();
    const views = await prisma.dailyCounter.aggregate({ where: { metric: 'sponsor_view', key: id }, _sum: { n: true } });
    expect(views._sum.n ?? 0).toBe(0);
    expect((await next(ana, { slot: false })).body.card).toMatchObject({ kind: 'sponsor_offer', id });
  });

  it('is for signed-in players only', async () => {
    expect((await next(null)).status).toBe(401);
  });
});

describe('attribution', () => {
  it('100% of delivered recommendations carry a decision id and close as acted or an explicit no-outcome after the sweep at 24 hours', async () => {
    const players = await Promise.all(['ana', 'bob', 'cyd', 'dia', 'eddy', 'fay'].map((n) => signIn(world, n)));
    await liveSponsor();
    const [ana, bo, cy, di, ed, fay] = players as [Player, Player, Player, Player, Player, Player];
    await paint(bo, [[1, 1]]);
    later(HOUR);
    await paint(cy, [[1, 1], [2, 2]]); // bo's cell painted over; cy played
    await paint(di, [[3, 3]]);
    await paint(ed, [[4, 4]]);
    await closeSponsorsGate();
    await paint(fay, [[5, 5]]);
    later(HOUR);
    // ana: play Quad. bo: territory. cy, di, ed, fay: played and no territory, gate closed: NO_ACTION.
    const delivered: Array<{ who: Player; res: platform.NextResponse }> = [];
    for (const who of players) for (let i = 0; i < 3; i++) delivered.push({ who, res: (await next(who)).body });
    // Every delivery carries an id, and each id is a stored decision of that player's.
    expect(delivered.every((d) => typeof d.res.decisionId === 'string' && d.res.decisionId.length > 0)).toBe(true);
    const ids = delivered.map((d) => d.res.decisionId);
    expect(new Set(ids).size).toBe(ids.length);
    const stored = await prisma.decision.findMany({ where: { id: { in: ids } } });
    expect(stored).toHaveLength(ids.length);
    for (const d of delivered) expect(stored.find((s) => s.id === d.res.decisionId)).toMatchObject({ userId: d.who.userId, tenantId: TENANT_ID, outcome: null });
    expect(delivered.filter((d) => d.res.card === null).length).toBeGreaterThan(0);
    expect(delivered.filter((d) => d.who === ana).map((d) => d.res.card?.kind)).toEqual(['play_quad', 'play_quad', 'play_quad']);
    expect(delivered.filter((d) => d.who === bo).map((d) => d.res.card?.kind)).toEqual(['territory', undefined, undefined]);

    // ana acts on her first card at once; bo on his first after 23 hours, inside the window.
    const anaFirst = delivered.find((d) => d.who === ana && d.res.card)?.res.decisionId ?? '';
    const boFirst = delivered.find((d) => d.who === bo && d.res.card)?.res.decisionId ?? '';
    expect((await act(ana, anaFirst)).status).toBe(204);
    expect((await act(ana, anaFirst)).status).toBe(404); // terminal: once
    later(23 * HOUR);
    expect((await act(bo, boFirst)).status).toBe(204);

    // The sweep has nothing to close before 24 hours.
    await world.app.runEvents?.();
    const anaLater = delivered.filter((d) => d.who === ana && d.res.card).map((d) => d.res.decisionId)[1] ?? '';
    expect(await prisma.decision.count({ where: { id: { in: ids }, outcome: 'none' } })).toBe(0);

    // Past 24 hours the window has closed: a late act is refused, and the sweep writes the no-outcome.
    later(HOUR + 1);
    expect((await act(ana, anaLater)).status).toBe(404);
    await world.app.runEvents?.();
    const closed = await prisma.decision.findMany({ where: { id: { in: ids } } });
    expect(closed.every((d) => d.outcome !== null && d.outcomeAt !== null)).toBe(true);
    for (const d of closed) {
      if (d.outcome === 'acted') expect((d.outcomeAt as Date).getTime() - d.createdAt.getTime()).toBeLessThanOrEqual(DAY);
    }
    expect(closed.filter((d) => d.outcome === 'acted').map((d) => d.id).sort()).toEqual([anaFirst, boFirst].sort());
    expect(closed.filter((d) => d.action === 'none').every((d) => d.outcome === 'none')).toBe(true);
    // The sweep is safe to repeat: nothing changes.
    await world.app.runEvents?.();
    expect(await prisma.decision.findMany({ where: { id: { in: ids } } })).toEqual(closed);
  });

  it("never attributes another player's decision, a NO_ACTION one, or one at another campus", async () => {
    const [ana, bo] = [await signIn(world, 'ana'), await signIn(world, 'bob')];
    const card = (await next(ana)).body;
    expect(card.card).not.toBeNull();
    expect((await act(bo, card.decisionId)).status).toBe(404);
    expect(await platformRepo.decisions.act({ id: card.decisionId, tenantId: 'ten_other', userId: ana.userId, now: new Date(world.clock.now), windowMs: DAY })).toBe(false);
    await paint(bo, [[0, 0]]);
    const none = (await next(bo)).body;
    expect(none.card).toBeNull();
    expect((await act(bo, none.decisionId)).status).toBe(404);
    // The database refuses an acted NO_ACTION whatever the code does.
    await expect(prisma.decision.update({ where: { id: none.decisionId }, data: { outcome: 'acted', outcomeAt: new Date() } })).rejects.toThrow(/decisions_outcome_check/);
    expect((await prisma.decision.findUniqueOrThrow({ where: { id: card.decisionId } })).outcome).toBeNull();
  });

  it('deletes decisions 90 days after delivery', async () => {
    const ana = await signIn(world, 'ana');
    const { decisionId } = (await next(ana)).body;
    later(90 * DAY - HOUR);
    await world.app.runEvents?.();
    expect(await prisma.decision.count({ where: { id: decisionId } })).toBe(1);
    later(2 * HOUR);
    await world.app.runEvents?.();
    expect(await prisma.decision.count({ where: { id: decisionId } })).toBe(0);
  });

  it('staff see how each action closed, real players only, at their own campus', async () => {
    const [ana, bo, dean] = [await signIn(world, 'ana'), await signIn(world, 'bob'), await signIn(world, 'dean')];
    await promote(dean, 'admin');
    await prisma.user.update({ where: { id: bo.userId }, data: { isSynthetic: true } });
    const mine = (await next(ana)).body.decisionId;
    await next(ana);
    await next(bo);
    await act(ana, mine);
    // Another campus's decision is not in this campus's counts.
    const olga = await outsider('olga');
    await platformRepo.decisions.record({ tenantId: 'ten_other', userId: olga, surface: 'home', policy: 'baseline-1', action: 'play_quad', candidates: [], policyVersions: [LEGACY_DECISIONS.id], now: new Date(world.clock.now) });
    const report = await call<platform.StaffGrowthResponse>(world, dean, 'GET', '/api/v1/staff/growth');
    expect(report.status).toBe(200);
    expect(report.body.nextCard).toEqual([{ action: 'play_quad', delivered: 2, acted: 1, none: 0, open: 1, policies: [expect.stringMatching(/^next-baseline@[0-9a-f]{12}$/)] }]);
  });
});
