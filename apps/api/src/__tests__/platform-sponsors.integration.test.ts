// Sponsor and house slots (docs/SPONSORS.md): the draft -> approved pipeline and its two-person rule,
// banned categories, the window, the house fallback, and the aggregate view and click counts.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { PLATFORM_HOST, TENANT_ID, call, makeWorld, outsider, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const NOW = '2026-12-10T15:00:00.000Z';
const HOUR = 3600_000;

let world: World;
let ana: Player;
let dean: Player;
let rosa: Player;

const at = (offsetHours: number): string => new Date(Date.parse(NOW) + offsetHours * HOUR).toISOString();
const slot = (p: Player | null, name: string, payload: unknown = {}) => call<platform.SlotResponse>(world, p, 'POST', `/api/v1/slots/${name}`, payload);
const desk = (p: Player) => call<platform.StaffSponsorsResponse>(world, p, 'GET', '/api/v1/staff/sponsors');
const approve = (p: Player, id: string) => call(world, p, 'POST', `/api/v1/staff/sponsor-placements/${id}/approve`, {});
const end = (p: Player, id: string, reason = 'Sponsor asked to stop.') => call(world, p, 'POST', `/api/v1/staff/sponsor-placements/${id}/end`, { reason });
const counter = async (metric: string, key: string): Promise<number> =>
  (await prisma.dailyCounter.aggregate({ where: { metric, key }, _sum: { n: true } }))._sum.n ?? 0;

async function sponsor(by: Player, name = 'Hansel n Griddle', category = 'food'): Promise<string> {
  const made = await call<{ id: string }>(world, by, 'POST', '/api/v1/staff/sponsors', { name, category });
  expect(made.status).toBe(201);
  return made.body.id;
}

async function draft(by: Player, over: Record<string, unknown> = {}): Promise<string> {
  const made = await call<{ id: string; state: string }>(world, by, 'POST', '/api/v1/staff/sponsor-placements', {
    sponsorId: await sponsor(by), slot: 'game', text: 'Pancakes after class, every night.', link: 'https://griddle.example.com/menu',
    startsAt: at(-1), endsAt: at(24 * 7), ...over,
  });
  expect(made.status).toBe(201);
  expect(made.body.state).toBe('draft');
  return made.body.id;
}

/** Follow a slot link the way a browser would, without following the redirect. */
const click = async (p: Player | null, href: string) =>
  world.app.inject({ method: 'GET', url: href, headers: { host: PLATFORM_HOST, ...(p ? { cookie: p.cookie } : {}) } });

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 30 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  dean = await signIn(world, 'dean');
  rosa = await signIn(world, 'rosa');
  await promote(dean, 'admin');
  await promote(rosa, 'admin');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the pipeline', () => {
  it('only admins reach the desk; a draft shows nobody anything', async () => {
    const mona = await signIn(world, 'mona');
    await promote(mona, 'moderator');
    for (const who of [ana, mona]) {
      expect((await desk(who)).status).toBe(403);
      expect((await call(world, who, 'POST', '/api/v1/staff/sponsors', { name: 'X', category: 'food' })).status).toBe(403);
    }
    const id = await draft(dean);
    expect((await slot(ana, 'game')).body.line.kind).toBe('house');
    const row = (await desk(rosa)).body.placements.find((p) => p.id === id);
    expect(row).toMatchObject({ state: 'draft', createdBy: 'dean', mine: false, reviewedBy: null, campus: TENANT_ID });
  });

  it('the maker never approves their own; a second admin does, once', async () => {
    const id = await draft(dean);
    expect((await desk(dean)).body.placements[0]?.mine).toBe(true);
    expect((await approve(dean, id)).status).toBe(409);
    expect((await approve(rosa, id)).body).toEqual({ state: 'live' });
    expect((await approve(rosa, id)).status).toBe(409);
    expect((await desk(dean)).body.placements[0]).toMatchObject({ state: 'live', reviewedBy: 'rosa' });
    // The database holds the rule too, whatever the code above does.
    await expect(prisma.sponsorPlacement.update({ where: { id }, data: { reviewedByUserId: dean.userId } })).rejects.toThrow();
    const actions = await prisma.staffAction.findMany({ where: { targetId: id }, orderBy: { createdAt: 'asc' } });
    expect(actions.map((a) => [a.action, a.actorId])).toEqual([['sponsor.placement.create', dean.userId], ['sponsor.placement.approve', rosa.userId]]);
  });

  it('ending takes it off at once and needs a reason', async () => {
    const id = await draft(dean);
    await approve(rosa, id);
    expect((await slot(ana, 'game')).body.line).toMatchObject({ kind: 'sponsor', id });
    expect((await end(dean, id, '')).status).toBe(422);
    expect((await end(dean, id)).status).toBe(200);
    expect((await end(dean, id)).status).toBe(409);
    expect((await slot(ana, 'game')).body.line.kind).toBe('house');
    expect((await approve(rosa, id)).status).toBe(409); // an ended one cannot come back
  });

  it("another campus's admin cannot see or act on it", async () => {
    await outsider('olga'); // makes the other campus
    const theirs = await prisma.sponsor.create({ data: { name: 'Their Diner', category: 'food', createdByUserId: 'someone' } });
    const { id } = await prisma.sponsorPlacement.create({
      data: { sponsorId: theirs.id, tenantId: 'ten_other', slot: 'game', text: 'Elsewhere.', link: 'https://diner.example.com', startsAt: new Date(at(-1)), endsAt: new Date(at(5)), createdByUserId: 'someone' },
    });
    expect((await approve(dean, id)).status).toBe(404);
    expect((await end(dean, id)).status).toBe(404);
    expect((await desk(dean)).body.placements.some((p) => p.id === id)).toBe(false);
    await prisma.sponsorPlacement.update({ where: { id }, data: { status: 'approved', reviewedByUserId: 'another' } });
    expect((await slot(ana, 'game')).body.line.kind).toBe('house');
  });

  it('an all-campus placement is the operator’s to approve', async () => {
    const op = await signIn(world, 'opal');
    await promote(op, 'operator');
    const id = await draft(op, { campus: '' });
    expect((await desk(dean)).body.placements.find((p) => p.id === id)?.campus).toBeNull();
    expect((await approve(dean, id)).status).toBe(404);
    const op2 = await signIn(world, 'otto');
    await promote(op2, 'operator');
    expect((await approve(op2, id)).status).toBe(200);
    // Signed out, the homepage card shows it: it is for every campus.
    expect((await slot(null, 'game')).body.line).toMatchObject({ kind: 'sponsor', id, sponsor: 'Hansel n Griddle' });
  });
});

describe('a shop\'s look', () => {
  it('an admin sets what a shop sells, its color and its logo; a sponsor nobody set gets a default from its name', async () => {
    const id = await sponsor(dean);
    const look = (p: Player | null, payload: Record<string, unknown>) => call<{ look: platform.ShopLook }>(world, p, 'POST', `/api/v1/staff/sponsors/${id}/look`, payload);
    const seen = async () => (await call<platform.StaffSponsorsResponse>(world, dean, 'GET', '/api/v1/staff/sponsors')).body.sponsors.find((s) => s.id === id);
    expect(await seen()).toMatchObject({ lookSet: false, look: { kind: 'shop', logo: null } });
    expect((await look(ana, { kind: 'pancakes' })).status).toBe(403);
    expect((await look(null, { kind: 'pancakes' })).status).toBe(401);
    expect((await look(dean, { kind: 'casino' })).status).toBe(422);
    expect((await look(dean, { color: 'red' })).status).toBe(422);
    // A logo is a file of ours: nothing is ever loaded from a shop's own server.
    expect((await look(dean, { logo: 'https://griddle.example.com/logo.png' })).status).toBe(422);
    expect(await seen()).toMatchObject({ lookSet: false });
    const set = await look(dean, { kind: 'pancakes', color: '#E5484D', logo: '/sponsors/griddle.png' });
    expect(set.status, set.raw).toBe(200);
    expect(set.body.look).toEqual({ kind: 'pancakes', color: '#e5484d', logo: '/sponsors/griddle.png' });
    expect(await seen()).toMatchObject({ lookSet: true, look: { kind: 'pancakes', color: '#e5484d', logo: '/sponsors/griddle.png' } });
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.look', targetId: id } })).toBe(1);
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsors/nope/look', { kind: 'pizza' })).status).toBe(404);
  });
});

describe('banned categories', () => {
  it('refuses alcohol, gambling, crypto and loot boxes, and a banned business under an allowed category', async () => {
    for (const category of ['alcohol', 'gambling', 'crypto', 'loot_boxes']) {
      const res = await call(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Anything', category });
      expect(res.status).toBe(422);
      expect(res.raw).toMatch(/not accepted/);
    }
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'No category' })).status).toBe(422);
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Scarlet Brewery', category: 'food' })).status).toBe(422);
    const ok = await sponsor(dean, 'Corner Deli');
    const line = await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
      sponsorId: ok, slot: 'game', text: 'Two-for-one beers tonight', link: 'https://deli.example.com', startsAt: at(0), endsAt: at(5),
    });
    expect(line.status).toBe(422);
    // The database refuses a banned category even if code skipped the check.
    await expect(prisma.sponsor.create({ data: { name: 'Raw', category: 'alcohol', createdByUserId: dean.userId } })).rejects.toThrow();
    expect(await prisma.sponsor.count()).toBe(1);
  });

  it('checks again at approval: a draft that became a banned business is never approved', async () => {
    const id = await draft(dean);
    const row = await prisma.sponsorPlacement.findUniqueOrThrow({ where: { id } });
    await prisma.sponsor.update({ where: { id: row.sponsorId }, data: { name: 'Scarlet Brewery' } });
    const res = await approve(rosa, id);
    expect(res.status).toBe(422);
    expect(res.raw).toMatch(/Brewery/);
    expect((await prisma.sponsorPlacement.findUniqueOrThrow({ where: { id } })).status).toBe('draft');
  });

  it('checks the creative: https link, own-host image, a window that is not over', async () => {
    const id = await sponsor(dean);
    const base = { sponsorId: id, slot: 'game', text: 'Pancakes', link: 'https://griddle.example.com', startsAt: at(0), endsAt: at(5) };
    const post = (over: Record<string, unknown>) => call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, ...over });
    expect((await post({ link: 'http://griddle.example.com' })).status).toBe(422);
    expect((await post({ image: 'https://cdn.example.com/x.png' })).status).toBe(422);
    expect((await post({ startsAt: at(5), endsAt: at(1) })).status).toBe(422);
    expect((await post({ startsAt: at(-5), endsAt: at(-1) })).status).toBe(422);
    expect((await post({ slot: 'event', event: 'no-such-event' })).status).toBe(422);
    expect((await post({ image: '/sponsors/griddle.png' })).status).toBe(201);
  });
});

describe('the window and the house line', () => {
  it('is scheduled before its start, live inside, house again after its end', async () => {
    const id = await draft(dean, { startsAt: at(2), endsAt: at(4) });
    expect((await approve(rosa, id)).body).toEqual({ state: 'scheduled' });
    expect((await slot(ana, 'game')).body.line.kind).toBe('house');
    world.clock.now = Date.parse(at(2));
    expect((await slot(ana, 'game')).body.line).toMatchObject({ kind: 'sponsor', id, text: 'Pancakes after class, every night.', href: `/api/v1/slots/go/${id}` });
    world.clock.now = Date.parse(at(4));
    expect((await slot(ana, 'game')).body.line.kind).toBe('house');
    expect((await desk(dean)).body.placements[0]?.state).toBe('ended');
  });

  it('an event placement shows on that event only, and the game card keeps its house line', async () => {
    await prisma.event.create({
      data: {
        tenantId: TENANT_ID, slug: 'finals-cup', title: 'Finals Cup', description: 'A cup.', format: 'leaderboard', entryKind: 'solo', status: 'published', gameId: 'quad',
        registrationOpensAt: new Date(at(-48)), registrationClosesAt: new Date(at(24)), startsAt: new Date(at(24)), endsAt: new Date(at(48)),
        createdByUserId: dean.userId, scoring: {}, prizes: [],
      },
    });
    const id = await draft(dean, { slot: 'event', event: 'finals-cup' });
    await approve(rosa, id);
    expect((await slot(ana, 'event', { event: 'finals-cup' })).body.line).toMatchObject({ kind: 'sponsor', id });
    expect((await slot(ana, 'event', { event: 'other-cup' })).body.line.kind).toBe('house');
    expect((await slot(ana, 'game')).body.line.kind).toBe('house');
    // A campus placement is not shown signed out or at another campus.
    expect((await slot(null, 'event', { event: 'finals-cup' })).body.line.kind).toBe('house');
    expect((await slot(ana, 'event')).status).toBe(422);
    expect((await slot(ana, 'banner')).status).toBe(404);
  });

  it('a house line is labelled as ours and links to a page of ours', async () => {
    const { line } = (await slot(null, 'game')).body;
    expect(line.kind).toBe('house');
    if (line.kind !== 'house') return;
    const res = await click(null, line.href);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toMatch(/^\/[a-z]+$/);
  });
});

describe('counts', () => {
  it('counts each view and click on the placement, and the desk shows the true totals', async () => {
    const id = await draft(dean);
    await approve(rosa, id);
    for (let i = 0; i < 3; i++) await slot(ana, 'game');
    await slot(rosa, 'game');
    await slot(null, 'game'); // signed out: a campus placement is not shown, so not counted
    expect(await counter('sponsor_view', id)).toBe(4);
    const res = await click(ana, `/api/v1/slots/go/${id}`);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('https://griddle.example.com/menu');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(await counter('sponsor_click', id)).toBe(1);
    expect((await desk(dean)).body.placements[0]).toMatchObject({ views: 4, clicks: 1 });
    // Aggregate only: the campus and the day, never who.
    const rows = await prisma.dailyCounter.findMany({ where: { key: id }, orderBy: [{ metric: 'asc' }, { tenantId: 'asc' }] });
    expect(rows.map((r) => [r.metric, r.tenantId, r.n])).toEqual([['sponsor_click', TENANT_ID, 1], ['sponsor_view', TENANT_ID, 4]]);
  });

  it('a load-test account is shown the line but never counted', async () => {
    const id = await draft(dean);
    await approve(rosa, id);
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    expect((await slot(ana, 'game')).body.line).toMatchObject({ kind: 'sponsor', id });
    expect((await click(ana, `/api/v1/slots/go/${id}`)).statusCode).toBe(302);
    expect(await counter('sponsor_view', id)).toBe(0);
    expect(await counter('sponsor_click', id)).toBe(0);
  });

  it('counts the house line under its own key; a click outside the window goes home uncounted', async () => {
    const { line } = (await slot(ana, 'game')).body;
    expect(await counter('sponsor_view', `house.${line.id}`)).toBe(1);
    expect((await desk(dean)).body.house.find((h) => h.id === line.id)).toMatchObject({ views: 1, clicks: 0 });

    const id = await draft(dean, { startsAt: at(1), endsAt: at(2) });
    expect((await click(ana, `/api/v1/slots/go/${id}`)).statusCode).toBe(404); // a draft is no link at all
    await approve(rosa, id);
    const early = await click(ana, `/api/v1/slots/go/${id}`);
    expect([early.statusCode, early.headers.location]).toEqual([302, '/']);
    expect(await counter('sponsor_click', id)).toBe(0);
  });
});
