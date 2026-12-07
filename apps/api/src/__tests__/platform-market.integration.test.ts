// The Workshop marketplace against a real Postgres and the real app (docs/WORKSHOP.md §8): escrow,
// settlement through the ledger, the order book, and every defense (self-trade, linked accounts, caps,
// price bounds, cooling period, staff freeze, synthetic accounts).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts } from '@quad/core';
import { call, give, makeWorld, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let mod: Player;
let cat: Player;
let ana: Player;
let ben: Player;
let dan: Player;
let keys = 0;

/** Most tests run with no cooling period: every account here is minutes old. */
async function start(market: Record<string, unknown> = { coolingDays: 0 }): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ rewards: { market } });
  mod = await signIn(world, 'moe');
  await promote(mod, 'moderator');
  cat = await signIn(world, 'cat');
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  dan = await signIn(world, 'dan');
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

type Err = { error?: { code: string; message: string; details?: { reason?: string; until?: string } } };
const DRAWING = { type: 'pixels', palette: ['#ffd635', '#0b0e1a'], rows: ['0110', '1001', '1001', '0110'] };

/** A Workshop item by cat, approved, bought from the shop by each of `owners`. */
async function workshopItem(owners: readonly Player[], name = 'Sun Hat'): Promise<string> {
  const sent = await call<{ id: string }>(world, cat, 'POST', '/api/v1/workshop', { kind: 'avatar', name, price: 100, art: DRAWING });
  expect(sent.status, sent.raw).toBe(201);
  expect((await call(world, mod, 'POST', `/api/v1/staff/workshop/${sent.body.id}/approve`, {})).status).toBe(200);
  for (const p of owners) {
    await give(p, 100);
    const bought = await call(world, p, 'POST', `/api/v1/shop/${sent.body.id}/buy`, undefined, { 'idempotency-key': `shop-${++keys}` });
    expect(bought.status, bought.raw).toBe(201);
  }
  return sent.body.id;
}

const list = (p: Player, itemId: string, price: number) => call<{ id: string; price: number; fee: number } & Err>(world, p, 'POST', '/api/v1/market/listings', { itemId, price });
const buy = (p: Player, itemId: string, maxPrice: number, key = `mk-${++keys}`) =>
  call<contracts.MarketBuyResponse & Err>(world, p, 'POST', '/api/v1/market/buy', { itemId, maxPrice }, { 'idempotency-key': key });
const view = async (p: Player) => (await call<contracts.MarketResponse>(world, p, 'GET', '/api/v1/market')).body;
const balance = async (p: Player) => (await prisma.wallet.findUnique({ where: { userId: p.userId } }))?.balance ?? 0;
const owner = async (itemId: string, p: Player) => prisma.inventoryItem.findUnique({ where: { userId_itemId: { userId: p.userId, itemId } }, select: { source: true } });
const staffAct = (p: Player, id: string, action: string) => call<{ status: string } & Err>(world, p, 'POST', `/api/v1/staff/market/${id}/${action}`, { reason: 'Looks like farming.' });
/** Every ticket the market moved: what buyers paid in, what sellers got out. */
const flows = async () => {
  const rows = await prisma.ledgerEntry.groupBy({ by: ['kind'], where: { kind: { in: ['market.buy', 'market.sale'] } }, _sum: { delta: true } });
  const sum = (kind: string) => rows.find((r) => r.kind === kind)?._sum.delta ?? 0;
  const fees = (await prisma.marketListing.aggregate({ where: { status: 'sold' }, _sum: { fee: true } }))._sum.fee ?? 0;
  return { paidIn: 0 - sum('market.buy') || 0, paidOut: sum('market.sale'), fees };
};

describe('listing', () => {
  it('locks the copy in escrow: shown on the book with its fee, off every slot, not listed twice', async () => {
    const hat = await workshopItem([ana]);
    expect((await call(world, ana, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: hat })).status).toBe(200);

    const listed = await list(ana, hat, 150);
    expect(listed.status, listed.raw).toBe(201);
    expect(listed.body).toEqual({ id: expect.any(String) as string, price: 150, fee: 15 });

    // Off the slot, and cannot be put back on while listed.
    expect(await prisma.equippedItem.count({ where: { userId: ana.userId, itemId: hat } })).toBe(0);
    const worn = await call<Err>(world, ana, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: hat });
    expect([worn.status, worn.body.error?.details?.reason]).toEqual([409, 'listed']);
    expect((await list(ana, hat, 120)).body.error?.details?.reason).toBe('listed');

    const seen = await view(ben);
    expect(seen.books).toEqual([{
      item: { id: hat, kind: 'avatar', name: 'Sun Hat', art: DRAWING, creator: 'cat' },
      listed: 1,
      asks: [{ id: listed.body.id, price: 150, fee: 15, seller: 'ana', at: expect.any(String) as string }],
    }]);
    expect(seen.rules).toEqual({ feeBps: 1000, minPrice: 10, maxPrice: 5000, listsPerDay: 10, buysPerDay: 20, coolingDays: 0 });
    expect((await view(ana)).books[0]?.asks[0]?.mine).toBe(true);
    expect((await view(ana)).sellable).toEqual([]);
    expect((await view(ana)).today).toEqual({ listed: 1, bought: 0 });
  });

  it('takes Workshop items you own only, within the price bounds', async () => {
    const hat = await workshopItem([ana]);
    for (const price of [9, 5001, 99.5, '100']) expect((await list(ana, hat, price as number)).status, String(price)).toBe(422);
    expect((await list(ben, hat, 100)).status).toBe(404);
    // A first-party catalog item stays account-bound.
    await prisma.item.create({ data: { id: 'av_plain', kind: 'avatar', name: 'Plain', price: 100, source: 'catalog', art: DRAWING } });
    await prisma.inventoryItem.create({ data: { userId: ana.userId, itemId: 'av_plain', source: 'grant' } });
    expect((await list(ana, 'av_plain', 100)).status).toBe(422);
    expect(await prisma.marketListing.count()).toBe(0);
  });

  it('keeps a Workshop copy won as a prize or reward, or given, account-bound; a bought or drawn copy sells', async () => {
    const hat = await workshopItem([ana]);
    for (const [p, source] of [[ben, 'reward'], [dan, 'grant']] as const) {
      await prisma.inventoryItem.create({ data: { userId: p.userId, itemId: hat, source, refId: 'evt_spring' } });
      expect((await list(p, hat, 100)).status, source).toBe(422);
      expect((await view(p)).sellable, source).toEqual([]);
    }
    expect((await list(ana, hat, 100)).status).toBe(201); // purchase
    expect((await list(cat, hat, 100)).status).toBe(201); // creator
    expect(await prisma.marketListing.count()).toBe(2);
  });

  it('gives the copy back on cancel, to wear again; a stranger cannot cancel it', async () => {
    const hat = await workshopItem([ana]);
    const listed = await list(ana, hat, 150);
    expect((await call(world, ben, 'DELETE', `/api/v1/market/listings/${listed.body.id}`)).status).toBe(404);
    expect((await call(world, ana, 'DELETE', `/api/v1/market/listings/${listed.body.id}`)).status).toBe(204);
    expect((await call(world, ana, 'DELETE', `/api/v1/market/listings/${listed.body.id}`)).status).toBe(409);
    expect((await call(world, ana, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: hat })).status).toBe(200);
    expect((await view(ben)).books).toEqual([]);
    expect((await view(ana)).sellable.map((i) => i.id)).toEqual([hat]);
  });

  it('always shows every held listing, however many closed ones came after it', async () => {
    const hat = await workshopItem([ana]);
    const owl = await workshopItem([ana], 'Night Owl');
    const listed = await list(ana, hat, 150);
    const later = Date.now() + 60_000;
    await prisma.marketListing.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        tenantId: 'ten_rutgers', itemId: owl, sellerId: ana.userId, price: 100, feeBps: 1000, status: 'cancelled', createdAt: new Date(later + i * 1000), closedAt: new Date(later + i * 1000),
      })),
    });
    const seen = await view(ana);
    expect(seen.listings.filter((l) => l.status === 'open').map((l) => l.id)).toEqual([listed.body.id]);
    expect(seen.listings.filter((l) => l.status === 'cancelled')).toHaveLength(50);
    expect(seen.sellable.map((i) => i.id)).toEqual([owl]); // the hat is in escrow
  });

  it('never leaves a listed copy worn when equipping races a listing', async () => {
    const hat = await workshopItem([ana]);
    let pending: Promise<{ status: number; body: Err }> | undefined;
    // The listing's own steps under the item lock (packages/db market.ts list), with an equip sent mid-way.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM items WHERE id = ${hat} FOR UPDATE`;
      await tx.equippedItem.deleteMany({ where: { userId: ana.userId, itemId: hat } });
      await tx.marketListing.create({ data: { tenantId: 'ten_rutgers', itemId: hat, sellerId: ana.userId, price: 100, feeBps: 1000 } });
      pending = call<Err>(world, ana, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: hat });
      await new Promise((r) => setTimeout(r, 500)); // the equip waits on the item lock until this commits
    });
    const worn = await pending;
    if (!worn) throw new Error('the equip was never sent');
    expect([worn.status, worn.body.error?.details?.reason]).toEqual([409, 'listed']);
    expect(await prisma.equippedItem.count({ where: { userId: ana.userId, itemId: hat } })).toBe(0);
  });
});

describe('buying', () => {
  it('settles in one transaction: tickets buyer to seller less the fee, the copy seller to buyer', async () => {
    const hat = await workshopItem([ana]);
    const listed = await list(ana, hat, 150);
    await give(ben, 200);
    const before = { ana: await balance(ana), ben: await balance(ben), cat: await balance(cat) };

    const key = 'ben-buys-hat';
    const bought = await buy(ben, hat, 150, key);
    expect(bought.status, bought.raw).toBe(201);
    expect(bought.body).toEqual({ listingId: listed.body.id, itemId: hat, price: 150, balance: before.ben - 150 });
    expect(await balance(ben)).toBe(before.ben - 150);
    expect(await balance(ana)).toBe(before.ana + 135);
    expect(await balance(cat)).toBe(before.cat); // no royalty on a resale
    expect(await owner(hat, ben)).toEqual({ source: 'market' });
    expect(await owner(hat, ana)).toBeNull();
    expect(await flows()).toEqual({ paidIn: 150, paidOut: 135, fees: 15 });
    expect(await prisma.marketListing.findUniqueOrThrow({ where: { id: listed.body.id }, select: { status: true, buyerId: true, fee: true } })).toEqual({ status: 'sold', buyerId: ben.userId, fee: 15 });
    const inbox = await call<contracts.NotificationsResponse>(world, ana, 'GET', '/api/v1/notifications');
    expect(inbox.body.items.find((n) => n.type === 'market.sold')?.data).toEqual({ name: 'Sun Hat', price: 150, fee: 15, earned: 135 });

    // The same key again is the same buy: nothing more is charged or moved.
    const again = await buy(ben, hat, 150, key);
    expect([again.status, again.body]).toEqual([201, bought.body]);
    expect(await balance(ben)).toBe(before.ben - 150);
    expect(await flows()).toEqual({ paidIn: 150, paidOut: 135, fees: 15 });
    // The same key for another item is a different buy: refused, nothing charged, nothing answered from the first.
    const owl = await workshopItem([dan], 'Night Owl');
    const owlListing = await list(dan, owl, 100);
    const reused = await buy(ben, owl, 100, key);
    expect([reused.status, reused.body.error?.details?.reason]).toEqual([409, 'key_reused']);
    expect(await balance(ben)).toBe(before.ben - 150);
    expect(await prisma.marketListing.findUniqueOrThrow({ where: { id: owlListing.body.id }, select: { status: true } })).toEqual({ status: 'open' });
    // The buyer can wear it, and list it again.
    expect((await call(world, ben, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: hat })).status).toBe(200);
    expect((await list(ben, hat, 200)).status).toBe(201);
  });

  it('takes the best ask: lowest price, then the oldest, at the ask’s own price', async () => {
    const hat = await workshopItem([ana, dan]); // cat holds the creator's copy
    const first = await list(ana, hat, 80);
    const second = await list(dan, hat, 80);
    await list(cat, hat, 60);
    await give(ben, 1000);

    expect((await buy(ben, hat, 50)).body.error?.details?.reason).toBe('none');
    const cheapest = await buy(ben, hat, 500);
    expect([cheapest.status, cheapest.body.price]).toEqual([201, 60]);
    // ben now owns one; mod buys next and gets the older of the two at 80.
    await give(mod, 1000);
    const tie = await buy(mod, hat, 80);
    expect([tie.body.listingId, tie.body.price]).toEqual([first.body.id, 80]);
    expect((await view(dan)).books[0]?.asks.map((a) => a.id)).toEqual([second.body.id]);
    expect(await flows()).toEqual({ paidIn: 140, paidOut: 140 - 6 - 8, fees: 14 });
  });

  it('refuses a buy with too few tickets and writes nothing', async () => {
    const hat = await workshopItem([ana]);
    await list(ana, hat, 300);
    const short = await buy(ben, hat, 300);
    expect([short.status, short.body.error?.details?.reason]).toEqual([409, 'insufficient']);
    expect(await flows()).toEqual({ paidIn: 0, paidOut: 0, fees: 0 });
    expect(await owner(hat, ana)).not.toBeNull();
  });

  it('lets exactly one of many simultaneous buyers have a listing', async () => {
    const hat = await workshopItem([ana]);
    const listed = await list(ana, hat, 100);
    const buyers = [ben, dan, mod, cat];
    // cat holds a creator copy: take it away so cat is a real contender.
    await prisma.inventoryItem.delete({ where: { userId_itemId: { userId: cat.userId, itemId: hat } } });
    for (const p of buyers) await give(p, 500);
    const before = await Promise.all(buyers.map(balance));
    const sellerBefore = await balance(ana);

    const results = await Promise.all(buyers.map((p) => buy(p, hat, 100)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    const winner = buyers[results.findIndex((r) => r.status === 201)] as Player;
    for (const r of results.filter((x) => x.status === 409)) expect(r.body.error?.details?.reason).toBe('none');

    const after = await Promise.all(buyers.map(balance));
    expect(after.reduce((a, b) => a + b, 0)).toBe(before.reduce((a, b) => a + b, 0) - 100);
    expect(await balance(ana)).toBe(sellerBefore + 90);
    expect(await owner(hat, winner)).toEqual({ source: 'market' });
    expect(await prisma.inventoryItem.count({ where: { itemId: hat, source: 'market' } })).toBe(1);
    expect(await prisma.marketListing.findUniqueOrThrow({ where: { id: listed.body.id }, select: { buyerId: true } })).toEqual({ buyerId: winner.userId });
    expect(await flows()).toEqual({ paidIn: 100, paidOut: 90, fees: 10 });
  });
});

describe('defenses', () => {
  it('refuses to sell to yourself', async () => {
    const hat = await workshopItem([ana]);
    await list(ana, hat, 100);
    await give(ana, 500);
    const self = await buy(ana, hat, 100);
    expect([self.status, self.body.error?.details?.reason]).toEqual([409, 'self']);
    expect(await flows()).toEqual({ paidIn: 0, paidOut: 0, fees: 0 });
  });

  it('refuses trades between linked accounts: the same student under two addresses, or a recent invite', async () => {
    const hat = await workshopItem([ana, ben]);
    await list(ana, hat, 100);
    // ana's second address (a +tag) is the same person.
    const alt = await signIn(world, 'anaalt', { email: ana.email.replace('@', '+alt@') });
    await give(alt, 500);
    expect((await buy(alt, hat, 100)).body.error?.details?.reason).toBe('linked');

    // dan invited ana a week ago: linked. After the link window it is an ordinary trade.
    const invite = await prisma.platformReferral.create({ data: { referrerUserId: dan.userId, referredUserId: ana.userId, createdAt: new Date(Date.now() - 7 * 86_400_000) } });
    await give(dan, 500);
    expect((await buy(dan, hat, 100)).body.error?.details?.reason).toBe('linked');
    await prisma.platformReferral.update({ where: { id: invite.id }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect((await buy(dan, hat, 100)).status).toBe(201);
  });

  it('tells the buyer which asks are linked to them, so the page offers the best one they can take', async () => {
    const hat = await workshopItem([ana, dan]);
    await prisma.platformReferral.create({ data: { referrerUserId: dan.userId, referredUserId: ben.userId } });
    await list(dan, hat, 80);
    const open = await list(ana, hat, 100);
    const book = (await view(ben)).books[0];
    expect(book?.asks.map((a) => [a.seller, a.linked ?? false])).toEqual([['dan', true], ['ana', false]]);
    expect((await view(mod)).books[0]?.asks.some((a) => a.linked)).toBe(false);
    // What the page sends: the first ask that is neither yours nor linked.
    const best = book?.asks.find((a) => !a.mine && !a.linked);
    await give(ben, 500);
    const bought = await buy(ben, hat, best?.price ?? 0);
    expect([bought.status, bought.body.listingId, bought.body.price]).toEqual([201, open.body.id, 100]);
  });

  it('caps listings and buys per account per day', async () => {
    await start({ coolingDays: 0, listsPerDay: 1, buysPerDay: 1 });
    const hat = await workshopItem([ana, dan]);
    const owl = await workshopItem([ana, dan], 'Night Owl');
    const listed = await list(ana, hat, 100);
    expect(listed.status).toBe(201);
    // A cancel does not give the slot back: the cap counts listings started today.
    expect((await call(world, ana, 'DELETE', `/api/v1/market/listings/${listed.body.id}`)).status).toBe(204);
    const over = await list(ana, owl, 100);
    expect([over.status, over.body.error?.details?.reason]).toEqual([429, 'cap']);

    expect((await list(dan, hat, 100)).status).toBe(201);
    expect((await list(cat, owl, 100)).status).toBe(201);
    await give(ben, 1000);
    expect((await buy(ben, hat, 100)).status).toBe(201);
    expect((await buy(ben, owl, 100)).body.error?.details?.reason).toBe('cap');
    expect((await view(ben)).today).toEqual({ listed: 0, bought: 1 });
  });

  it('keeps new accounts out until the cooling period ends', async () => {
    await start({ coolingDays: 7 });
    const hat = await workshopItem([ana]);
    const early = await list(ana, hat, 100);
    expect([early.status, early.body.error?.details?.reason]).toEqual([403, 'cooling']);
    expect((await view(ana)).coolingUntil).toEqual(early.body.error?.details?.until);

    await prisma.user.updateMany({ where: { id: { in: [ana.userId] } }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    expect((await list(ana, hat, 100)).status).toBe(201);
    await give(ben, 500);
    expect((await buy(ben, hat, 100)).body.error?.details?.reason).toBe('cooling');
    expect((await view(ana)).coolingUntil).toBeNull();
  });

  it('lets staff freeze a listing: nobody can buy it and the seller cannot pull it until it is released', async () => {
    const hat = await workshopItem([ana]);
    const listed = await list(ana, hat, 100);
    await give(ben, 500);
    expect((await staffAct(ana, listed.body.id, 'freeze')).status).toBe(403);
    expect((await call(world, mod, 'POST', `/api/v1/staff/market/${listed.body.id}/freeze`, {})).status).toBe(422);

    expect((await staffAct(mod, listed.body.id, 'freeze')).body).toEqual({ status: 'frozen' });
    expect((await buy(ben, hat, 100)).body.error?.details?.reason).toBe('none');
    expect((await view(ben)).books).toEqual([]);
    expect((await call<Err>(world, ana, 'DELETE', `/api/v1/market/listings/${listed.body.id}`)).body.error?.details?.reason).toBe('frozen');
    expect((await call(world, ana, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: hat })).status).toBe(409);
    const staffView = await call<{ listings: contracts.StaffMarketListing[] }>(world, mod, 'GET', '/api/v1/staff/market');
    expect(staffView.body.listings.map((l) => [l.seller, l.status])).toEqual([['ana', 'frozen']]);

    expect((await staffAct(mod, listed.body.id, 'release')).body).toEqual({ status: 'open' });
    expect((await buy(ben, hat, 100)).status).toBe(201);
    expect((await staffAct(mod, listed.body.id, 'cancel')).status).toBe(409);
    expect(await prisma.staffAction.findMany({ where: { targetType: 'listing' }, orderBy: { createdAt: 'asc' }, select: { action: true } })).toEqual([
      { action: 'market.freeze' }, { action: 'market.release' },
    ]);
  });

  it('never shows or counts a load-test account, and never lets one trade', async () => {
    const hat = await workshopItem([ana, dan]);
    await prisma.user.update({ where: { id: dan.userId }, data: { isSynthetic: true } });
    expect((await list(dan, hat, 100)).status).toBe(403);
    await give(dan, 500);
    const anaListing = await list(ana, hat, 100);
    expect((await buy(dan, hat, 100)).status).toBe(403);
    // A listing that slipped in before the account was marked is neither shown nor counted.
    await prisma.marketListing.create({ data: { tenantId: 'ten_rutgers', itemId: hat, sellerId: dan.userId, price: 20, feeBps: 1000 } });
    const seen = (await view(ben)).books[0];
    expect([seen?.listed, seen?.asks.map((a) => a.seller)]).toEqual([1, ['ana']]);
    // Nor is it ever taken: the cheaper load-test ask is passed over for the real one.
    await give(ben, 500);
    const bought = await buy(ben, hat, 100);
    expect([bought.status, bought.body.listingId, bought.body.price]).toEqual([201, anaListing.body.id, 100]);
    expect(await owner(hat, dan)).not.toBeNull();
  });

  it('ends listings of an item staff hide everywhere, and of a copy refunded', async () => {
    const hat = await workshopItem([ana, ben]);
    await list(ana, hat, 100);
    await list(ben, hat, 120);
    await promote(mod, 'admin');
    expect((await call(world, mod, 'POST', '/api/v1/staff/refunds', { handle: 'ben', itemId: hat, reason: 'Asked nicely.' })).status).toBe(200);
    expect(await prisma.marketListing.findMany({ where: { sellerId: ben.userId }, select: { status: true } })).toEqual([{ status: 'cancelled' }]);
    expect((await view(dan)).books[0]?.asks.map((a) => a.seller)).toEqual(['ana']);
    expect((await call(world, mod, 'POST', `/api/v1/staff/workshop/${hat}/remove`, { note: 'Copied art.', hide: true })).status).toBe(200);
    expect(await prisma.marketListing.count({ where: { status: { not: 'cancelled' } } })).toBe(0);
    expect((await view(dan)).books).toEqual([]);
  });

  it('does not exist while the switch is off', async () => {
    await start({ open: 0 });
    expect((await call(world, ana, 'GET', '/api/v1/market')).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/market/listings', { itemId: 'x', price: 100 })).status).toBe(404);
  });
});
