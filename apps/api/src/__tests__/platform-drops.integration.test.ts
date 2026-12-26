// Drops through the real app and database (docs/DROPS.md): a code made by an admin, the page a scan
// opens, one claim per account inside the window, the item it gives, the sponsor's offer beside it,
// counts that leave load-test accounts out, and one campus never claiming or seeing another's drop.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { drops, platform } from '@quad/core';
import { TENANT_ID, call, makeWorld, outsider, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-15T15:00:00.000Z';
const HOUR = 3600_000;
const at = (hours: number): string => new Date(Date.parse(NOW) + hours * HOUR).toISOString();

let world: World;
let ana: Player;
let dean: Player;
let rosa: Player;

const ITEM = 'drop-easton-s27';
async function items(): Promise<void> {
  await prisma.item.deleteMany({ where: { id: { in: [ITEM, 'for-sale', 'retired-pin'] } } });
  await prisma.item.createMany({
    data: [
      { id: ITEM, kind: 'collectible', name: 'Easton Ave pin, Spring 2027', rarity: 'rare', price: null, art: { kind: 'pixels', size: 1, rows: ['#'] } },
      { id: 'for-sale', kind: 'collectible', name: 'Shop pin', price: 50, art: {} },
      { id: 'retired-pin', kind: 'collectible', name: 'Old pin', price: null, status: 'retired', art: {} },
    ],
  });
}

const base = () => ({ name: 'Launch week: Easton Ave', place: 'The counter at a shop on Easton Ave', itemId: ITEM, startsAt: at(-1), endsAt: at(24 * 7) });
const make = (by: Player, over: Record<string, unknown> = {}) => call<{ id: string; code: string; path: string; state: string }>(world, by, 'POST', '/api/v1/staff/drops', { ...base(), ...over });
const see = (p: Player | null, code: string) => call<drops.DropView>(world, p, 'GET', `/api/v1/drops/${code}`);
const claim = (p: Player | null, code: string) => call<drops.DropClaimResponse>(world, p, 'POST', `/api/v1/drops/${code}/claim`, {});
const counter = async (): Promise<number> => (await prisma.dailyCounter.aggregate({ where: { metric: 'drops', key: 'claimed' }, _sum: { n: true } }))._sum.n ?? 0;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  await items();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  dean = await signIn(world, 'dean');
  rosa = await signIn(world, 'rosa');
  await promote(dean, 'admin');
  await promote(rosa, 'admin');
});
afterAll(async () => {
  await prisma.item.deleteMany({ where: { id: { in: [ITEM, 'for-sale', 'retired-pin'] } } });
  await world?.app.close();
  await prisma.$disconnect();
});

describe('making a drop', () => {
  it('is an admin\'s call, and gives back a code that reads off a sticker', async () => {
    expect((await make(ana)).status).toBe(403);
    const mod = await signIn(world, 'modster');
    await promote(mod, 'moderator');
    expect((await make(mod)).status).toBe(403);
    const made = await make(dean);
    expect(made.status, made.raw).toBe(201);
    expect(made.body.code).toMatch(/^[0-9a-hjkmnp-tv-z]{12}$/);
    expect(made.body.path).toBe(`/d/${made.body.code}`);
    expect(made.body.state).toBe('live');
    expect(new Set([made.body.code, (await make(dean)).body.code]).size).toBe(2);
  });

  it('refuses a bad window, a missing name, and an item that can be bought, is retired or does not exist', async () => {
    for (const over of [
      { endsAt: at(-2) }, { startsAt: at(5), endsAt: at(4) }, { startsAt: 'soon' }, { endsAt: at(24 * 200) },
      { name: '' }, { place: '   ' }, { itemId: 'for-sale' }, { itemId: 'retired-pin' }, { itemId: 'nothing' }, { placementId: 'nothing' },
    ]) {
      expect((await make(dean, over)).status, JSON.stringify(over)).toBe(422);
    }
    expect(await prisma.drop.count()).toBe(0);
  });

  it('lists a campus\'s drops for staff with their real claim counts, and ends one once', async () => {
    const a = (await make(dean)).body;
    const later = (await make(dean, { name: 'Next week', startsAt: at(24 * 8), endsAt: at(24 * 9) })).body;
    await claim(ana, a.code);
    expect((await call(world, ana, 'GET', '/api/v1/staff/drops')).status).toBe(403);
    const list = await call<drops.StaffDropsResponse>(world, rosa, 'GET', '/api/v1/staff/drops');
    // The picker offers only what a drop may give: live, earned only. Never the one for sale or the retired one.
    expect(list.body.items.map((i) => i.id)).toEqual([ITEM]);
    expect(list.body.drops.map((d) => [d.name, d.state, d.claimed, d.code])).toEqual([['Next week', 'upcoming', 0, later.code], ['Launch week: Easton Ave', 'live', 1, a.code]]);
    expect(list.body.drops[1]?.item).toEqual({ id: ITEM, name: 'Easton Ave pin, Spring 2027' });
    expect((await call(world, ana, 'POST', `/api/v1/staff/drops/${a.id}/end`, {})).status).toBe(403);
    expect((await call(world, rosa, 'POST', `/api/v1/staff/drops/${a.id}/end`, {})).status).toBe(200);
    expect((await call(world, rosa, 'POST', `/api/v1/staff/drops/${a.id}/end`, {})).status).toBe(409);
    expect((await call(world, rosa, 'POST', '/api/v1/staff/drops/nothing/end', {})).status).toBe(404);
    expect((await see(ana, a.code)).body.state).toBe('ended');
  });
});

describe('scanning and claiming', () => {
  it('shows a visitor what the drop is and that they must sign in, and claims nothing for them', async () => {
    const { code } = (await make(dean)).body;
    const page = await see(null, code);
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ name: 'Launch week: Easton Ave', place: 'The counter at a shop on Easton Ave', campus: 'Rutgers', state: 'live', claimed: 0, mine: null, coupon: null, blocked: 'signed_out' });
    expect(page.body.item).toMatchObject({ id: ITEM, name: 'Easton Ave pin, Spring 2027', kind: 'collectible', rarity: 'rare' });
    expect((await claim(null, code)).status).toBe(401);
    expect(await prisma.dropClaim.count()).toBe(0);
  });

  it('gives the item once per account, however often the code is scanned, and counts each account once', async () => {
    const { code } = (await make(dean)).body;
    const first = await claim(ana, code);
    expect(first.status, first.raw).toBe(201);
    expect(first.body.created).toBe(true);
    expect(first.body.drop).toMatchObject({ claimed: 1, mine: { claimedAt: NOW } });
    expect(first.body.drop.blocked).toBeUndefined();
    world.clock.now += HOUR;
    const again = await claim(ana, code);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: false, drop: { claimed: 1, mine: { claimedAt: NOW } } });
    // Two scans at the same moment are one claim.
    const both = await Promise.all([claim(dean, code), claim(dean, code)]);
    expect(both.map((r) => r.body.created).sort()).toEqual([false, true]);
    expect((await see(null, code)).body.claimed).toBe(2);
    expect(await prisma.inventoryItem.findMany({ where: { itemId: ITEM }, select: { userId: true, source: true }, orderBy: { acquiredAt: 'asc' } })).toEqual([
      { userId: ana.userId, source: 'reward' },
      { userId: dean.userId, source: 'reward' },
    ]);
    expect(await counter()).toBe(2);
  });

  it('reads a code however it is typed, and answers 404 for one that is not a drop', async () => {
    const { code } = (await make(dean)).body;
    expect((await see(ana, `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`.toUpperCase())).status).toBe(200);
    for (const bad of ['0'.repeat(12), 'short', 'x'.repeat(40), '..%2Fadmin']) {
      expect((await see(ana, bad)).status, bad).toBe(404);
      expect((await claim(ana, bad)).status, bad).toBe(404);
    }
  });

  it('claims only inside the window, and a claim already made stands after it', async () => {
    const soon = (await make(dean, { startsAt: at(2), endsAt: at(4) })).body;
    expect((await see(ana, soon.code)).body.state).toBe('upcoming');
    const early = await claim(ana, soon.code);
    expect(early.status).toBe(409);
    world.clock.now += 3 * HOUR;
    expect((await claim(ana, soon.code)).status).toBe(201);
    world.clock.now += 2 * HOUR;
    expect((await see(ana, soon.code)).body).toMatchObject({ state: 'ended', claimed: 1 });
    expect((await claim(ana, soon.code)).body.created).toBe(false);
    expect((await claim(rosa, soon.code)).status).toBe(409);
    // Ended by staff before its time: the same.
    const live = (await make(dean)).body;
    await call(world, dean, 'POST', `/api/v1/staff/drops/${live.id}/end`, {});
    expect((await claim(rosa, live.code)).status).toBe(409);
    expect(await prisma.dropClaim.count()).toBe(1);
  });

  it('leaves a load-test account out of every count', async () => {
    const { code } = (await make(dean)).body;
    const bot = await signIn(world, 'bot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    expect((await claim(bot, code)).body).toMatchObject({ created: true, drop: { claimed: 0 } });
    await claim(ana, code);
    expect((await see(ana, code)).body.claimed).toBe(1);
    expect((await call<{ drops: drops.StaffDropRow[] }>(world, dean, 'GET', '/api/v1/staff/drops')).body.drops[0]?.claimed).toBe(1);
    expect(await counter()).toBe(1);
  });
});

describe('the sponsor\'s offer', () => {
  async function placement(over: Record<string, unknown> = {}): Promise<string> {
    const sponsor = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Hansel n Griddle', category: 'food' });
    const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
      sponsorId: sponsor.body.id, slot: 'game', text: 'Pancakes after class.', link: 'https://griddle.example.com/menu', startsAt: at(-1), endsAt: at(24 * 3), coupon: 'Free coffee with any order', couponMinCents: 1000, ...over,
    });
    expect(made.status, made.raw).toBe(201);
    return made.body.id;
  }

  it('is offered beside the drop only while its placement is approved and live, and only to someone who can claim', async () => {
    const id = await placement();
    const { code } = (await make(dean, { placementId: id })).body;
    // A draft placement offers nothing.
    expect((await see(ana, code)).body.coupon).toBeNull();
    expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${id}/approve`, {})).status).toBe(200);
    const shop = (await call<{ sponsors: { id: string; name: string }[] }>(world, dean, 'GET', '/api/v1/staff/sponsors')).body.sponsors.find((s) => s.name === 'Hansel n Griddle');
    expect((await see(ana, code)).body.coupon).toEqual({ placementId: id, offer: 'Free coffee with any order, $10 or more', sponsor: 'Hansel n Griddle', look: platform.shopLook('Hansel n Griddle') });
    // The shop's own look, once staff set it, is the one drawn beside its offer.
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsors/${shop?.id ?? ''}/look`, { kind: 'pancakes', color: '#e5484d' })).status).toBe(200);
    expect((await see(ana, code)).body.coupon?.look).toEqual({ kind: 'pancakes', color: '#e5484d', logo: null });
    expect((await see(null, code)).body.coupon).toBeNull();
    // The code itself is claimed through the sponsor route that already exists.
    expect((await call(world, ana, 'POST', `/api/v1/slots/coupon/${id}`, {})).status).toBe(201);
    world.clock.now += 24 * 4 * HOUR;
    expect((await see(ana, code)).body).toMatchObject({ state: 'live', coupon: null });
  });

  it('cannot point at a placement with no coupon', async () => {
    expect((await make(dean, { placementId: await placement({ coupon: undefined, couponMinCents: undefined }) })).status).toBe(422);
  });
});

describe('campus isolation and deletion', () => {
  it('never lets one campus claim, list or end another\'s drop', async () => {
    const { code, id } = (await make(dean)).body;
    const theirs = await prisma.drop.create({ data: { tenantId: (await outsider('zed'), 'ten_other'), code: 'zzzzzzzzzzzz', name: 'Other campus', place: 'Elsewhere', itemId: ITEM, startsAt: new Date(at(-1)), endsAt: new Date(at(5)), createdByUserId: dean.userId } });
    expect((await claim(ana, theirs.code)).status).toBe(404);
    expect((await see(ana, theirs.code)).body).toMatchObject({ blocked: 'other_campus', mine: null, coupon: null });
    expect((await call<{ drops: drops.StaffDropRow[] }>(world, dean, 'GET', '/api/v1/staff/drops')).body.drops.map((d) => d.id)).toEqual([id]);
    expect((await call(world, dean, 'POST', `/api/v1/staff/drops/${theirs.id}/end`, {})).status).toBe(404);
    expect(await prisma.dropClaim.count({ where: { dropId: theirs.id } })).toBe(0);
    expect((await prisma.drop.findUniqueOrThrow({ where: { id: theirs.id } })).endedAt).toBeNull();
    expect((await see(ana, code)).body.campus).toBe('Rutgers');
    expect(TENANT_ID).toBe('ten_rutgers');
  });

  it('deletes a player\'s claims with their account', async () => {
    const rules = await prisma.$queryRaw<{ on: string; rule: string }[]>`
      SELECT c.confrelid::regclass::text AS "on", c.confdeltype::text AS rule FROM pg_constraint c
      WHERE c.contype = 'f' AND c.conrelid::regclass::text = 'drop_claims' ORDER BY 1`;
    expect(rules).toEqual([{ on: '"User"', rule: 'c' }, { on: 'drops', rule: 'c' }]);
  });
});
