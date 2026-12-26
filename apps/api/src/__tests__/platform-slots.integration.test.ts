// The slot book, end to end (ADR-0043, docs/SPONSORS.md §18): shut under eight paying shops, one sale a
// week, bids until the week begins on the campus clock, and the same answer from the log ever after.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { TENANT_ID, call, makeWorld, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

/** A Wednesday. The next Monday in New Brunswick is February 8. */
const NOW = '2027-02-03T17:00:00.000Z';
const NEXT = '2027-02-08';

let world: World;
let dean: Player;
let ana: Player;

const read = (p: Player | null) => call<feed.SlotBookResponse>(world, p, 'GET', '/api/v1/staff/slot-book');
const sell = (p: Player | null, shares: unknown, least: unknown) => call<feed.SlotBookResponse>(world, p, 'POST', '/api/v1/staff/slot-book', { shares, least });
const bid = (p: Player | null, sponsorId: string, shares: unknown, cents: unknown) => call<feed.SlotBookResponse>(world, p, 'PUT', '/api/v1/staff/slot-book/bids', { sponsorId, shares, cents });
const gets = (w: feed.SlotWeek | null) => w?.lines.map((l) => [l.sponsor.name, l.gets, l.pays]);

/** `n` shops whose monthly plan is paid until March. */
async function shops(n: number): Promise<void> {
  for (let i = 1; i <= n; i += 1) {
    await prisma.sponsor.create({ data: { id: `s${i}`, name: `Shop ${i}`, category: 'food', createdByUserId: dean.userId } });
    await prisma.sponsorPlan.create({ data: { sponsorId: `s${i}`, tenantId: TENANT_ID, interval: 'month', status: 'active', stripeSubscriptionId: `sub_${i}`, liveUntil: new Date('2027-03-01T00:00:00Z'), manageHash: `h${i}`, createdAt: new Date(NOW), createdByUserId: dean.userId, updatedAt: new Date(NOW) } });
  }
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600 });
  [dean, ana] = [await signIn(world, 'dean'), await signIn(world, 'ana')];
  await promote(dean, 'admin');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the slot book', () => {
  it('is staff’s, and stays shut until eight shops on the campus pay', async () => {
    await shops(7);
    for (const [who, status] of [[null, 401], [ana, 403]] as const) {
      expect([(await read(who)).status, (await sell(who, 10, 500)).status, (await bid(who, 's1', 1, 500)).status]).toEqual([status, status, status]);
    }
    expect((await read(dean)).body).toEqual({ open: false, paying: 7, nextWeek: NEXT, next: null, running: null });
    const shut = await sell(dean, 10, 500);
    expect([shut.status, shut.raw.includes('This campus has 7.')]).toEqual([409, true]);
    // An eighth shop paying at another campus does not open this one.
    await prisma.tenant.create({ data: { id: 'ten_other', slug: 'other', publicTitle: 'Other', status: 'active' } });
    await prisma.sponsor.create({ data: { id: 's8', name: 'Shop 8', category: 'food', createdByUserId: dean.userId } });
    await prisma.sponsorPlan.create({ data: { sponsorId: 's8', tenantId: 'ten_other', interval: 'month', status: 'active', stripeSubscriptionId: 'sub_8', liveUntil: new Date('2027-03-01T00:00:00Z'), manageHash: 'h8', createdAt: new Date(NOW), createdByUserId: dean.userId, updatedAt: new Date(NOW) } });
    expect((await bid(dean, 's1', 1, 500)).status).toBe(409);
    expect(await prisma.slotLog.count()).toBe(0);
  });

  it('sells next week once, to the best bids, each at its own price', async () => {
    await shops(8);
    expect((await bid(dean, 's1', 1, 500)).status).toBe(409); // not on sale yet
    for (const [shares, least] of [[0, 500], [41, 500], [10, 0], [2.5, 500], [undefined, 500]]) expect((await sell(dean, shares, least)).status).toBe(422);
    expect((await sell(dean, 10, 500)).status).toBe(201);
    expect((await sell(dean, 20, 100)).status).toBe(409);
    for (const [id, shares, cents] of [['nobody', 1, 500], ['s1', 11, 500], ['s1', 1, 499], ['s1', null, 500]] as const) expect((await bid(dean, id, shares, cents)).status).toBe(422);

    await bid(dean, 's1', 6, 700);
    await bid(dean, 's2', 6, 700);
    await bid(dean, 's3', 2, 900);
    const after = await bid(dean, 's4', 5, 500);
    expect(after.status, after.raw).toBe(200);
    expect(gets(after.body.next)).toEqual([['Shop 3', 2, 1_800], ['Shop 1', 6, 4_200], ['Shop 2', 2, 1_400], ['Shop 4', 0, 0]]);
    expect(await prisma.staffAction.count({ where: { action: { in: ['sponsor.slots.sell', 'sponsor.slots.bid'] } } })).toBe(5);
  });

  it('stops taking bids when the week begins on campus, and says the same thing after', async () => {
    await shops(8);
    await sell(dean, 4, 500);
    // A minute before midnight on Sunday in New Brunswick: still next week.
    world.clock.now = Date.parse('2027-02-08T04:59:00.000Z');
    const last = (await bid(dean, 's1', 3, 800)).body.next;
    expect(last?.closesAt).toBe('2027-02-08T05:00:00.000Z');
    world.clock.now = Date.parse('2027-02-08T05:00:00.000Z');
    expect((await bid(dean, 's2', 3, 900)).status).toBe(409); // the week after is not on sale
    const now = (await read(dean)).body;
    expect([now.nextWeek, now.next, now.running]).toEqual(['2027-02-15', null, last]);
    // The log cannot be changed behind it.
    await expect(prisma.slotLog.updateMany({ data: { cents: 1 } })).rejects.toThrow();
    await expect(prisma.slotLog.deleteMany({})).rejects.toThrow();
  });
});
