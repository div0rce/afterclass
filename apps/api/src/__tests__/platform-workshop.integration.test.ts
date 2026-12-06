// The creator workshop against a real Postgres and the real app: what a player may submit, what
// staff decide, and what a sale pays. No file ever leaves or enters: a submission is a JSON drawing.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts } from '@quad/core';
import { PLATFORM_HOST, TENANT_ID, call, give, makeWorld, outsider, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let admin: Player;
let mod: Player;
let ana: Player;
let ben: Player;
let cat: Player;
let keys = 0;

async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ rewards });
  admin = await signIn(world, 'ada');
  mod = await signIn(world, 'moe');
  await promote(admin, 'admin');
  await promote(mod, 'moderator');
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

type Err = { error?: { code: string; message: string; details?: { reason?: string } } };

const DRAWING = { type: 'pixels', palette: ['#ffd635', '#0b0e1a'], rows: ['0110', '1001', '1001', '0110'] };
const hat = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ kind: 'avatar', name: 'Sun Hat', description: 'A hat for sunny days.', price: 120, art: DRAWING, ...over });

const submit = (p: Player | null, over: Record<string, unknown> = {}) => call<{ id: string; status: string } & Err>(world, p, 'POST', '/api/v1/workshop', hat(over));
const mine = async (p: Player) => (await call<contracts.WorkshopResponse>(world, p, 'GET', '/api/v1/workshop')).body;
const queue = async (p: Player, status = 'pending') => (await call<contracts.StaffWorkshopResponse>(world, p, 'GET', `/api/v1/staff/workshop?status=${status}`)).body.items;
const decide = (p: Player | null, id: string, action: string, payload: Record<string, unknown> = {}) =>
  call<{ status: string; refunded?: number } & Err>(world, p, 'POST', `/api/v1/staff/workshop/${id}/${action}`, payload);
const shop = async (p: Player) => (await call<contracts.ShopResponse>(world, p, 'GET', '/api/v1/shop')).body.items;
const buy = (p: Player, itemId: string, key = `key-${++keys}`) => call<contracts.BuyItemResponse & Err>(world, p, 'POST', `/api/v1/shop/${itemId}/buy`, undefined, { 'idempotency-key': key });
/** What buying, refunds and creator shares did to a player's tickets (achievements pay tickets too, and are not this file's subject). */
const net = async (p: Player): Promise<number> =>
  (await prisma.ledgerEntry.aggregate({ where: { userId: p.userId, kind: { in: ['shop.purchase', 'shop.refund', 'creator.sale'] } }, _sum: { delta: true } }))._sum.delta ?? 0;
const inbox = async (p: Player) =>
  (await call<contracts.NotificationsResponse>(world, p, 'GET', '/api/v1/notifications')).body.items.filter((n) => n.type.startsWith('workshop.')).map((n) => ({ type: n.type, ...n.data }));
const owners = async (itemId: string): Promise<Array<[string, string]>> =>
  (await prisma.inventoryItem.findMany({ where: { itemId }, select: { userId: true, source: true } }))
    .map((r): [string, string] => [[admin, mod, ana, ben, cat].find((p) => p.userId === r.userId)?.handle ?? r.userId, r.source])
    .sort();
const sales = () => prisma.ledgerEntry.findMany({ where: { kind: 'creator.sale' }, select: { userId: true, delta: true, refId: true } });

/** A submission that staff approved; returns its id. */
async function published(by: Player = ana, over: Record<string, unknown> = {}): Promise<string> {
  const sent = await submit(by, over);
  expect(sent.status, sent.raw).toBe(201);
  const res = await decide(mod, sent.body.id, 'approve');
  expect(res.status, res.raw).toBe(200);
  return sent.body.id;
}

describe('submitting', () => {
  it('puts a drawing in the review queue, and nowhere else', async () => {
    const sent = await submit(ana);
    expect(sent.status, sent.raw).toBe(201);
    expect(sent.body).toEqual({ id: expect.stringMatching(/^ws_[0-9a-f]{20}$/) as string, status: 'pending' });

    const dashboard = await mine(ana);
    expect(dashboard.limits).toEqual({ minPrice: 50, maxPrice: 2000, maxPending: 3, shareBps: 7000 });
    expect(dashboard.pending).toBe(1);
    expect(dashboard.items).toEqual([{
      id: sent.body.id, kind: 'avatar', name: 'Sun Hat', description: 'A hat for sunny days.', price: 120, art: DRAWING, status: 'pending',
      submittedAt: expect.any(String) as string, sold: 0, earned: 0,
    }]);
    expect((await mine(ben)).items).toEqual([]);

    // Not for sale, not visible, not ownable until staff say so.
    expect((await shop(ben)).map((i) => i.id)).not.toContain(sent.body.id);
    await give(ben, 500);
    expect((await buy(ben, sent.body.id)).status).toBe(404);
    expect(await owners(sent.body.id)).toEqual([]);

    expect(await queue(mod)).toEqual([expect.objectContaining({ id: sent.body.id, name: 'Sun Hat', creator: 'ana', status: 'pending', reports: 0, owners: 0 })]);
    expect(await prisma.item.findUniqueOrThrow({ where: { id: sent.body.id }, select: { source: true, tenantId: true, creatorUserId: true, rarity: true } })).toEqual({
      source: 'community', tenantId: TENANT_ID, creatorUserId: ana.userId, rarity: 'common',
    });
  });

  it('refuses malformed and oversized art, and stores none of it', async () => {
    const bad: unknown[] = [
      undefined, null, 'pixels', [], {},
      { ...DRAWING, rows: ['0110', '10'] },
      { ...DRAWING, rows: ['0120', '1001'] },
      { ...DRAWING, rows: Array.from({ length: 17 }, () => '0110') },
      { ...DRAWING, rows: ['0'.repeat(17)] },
      { ...DRAWING, rows: ['....'] },
      { ...DRAWING, palette: Array.from({ length: 17 }, () => '#ffd635') },
      { ...DRAWING, palette: ['yellow', '#0b0e1a'] },
      { ...DRAWING, rows: Array.from({ length: 40 }, () => '0'.repeat(100)) },
      { ...DRAWING, url: 'https://example.invalid/hat.png' },
      { ...DRAWING, src: 'data:image/png;base64,AAAA' },
      { type: 'svg', svg: '<svg onload="alert(1)"/>' },
      { type: 'image', url: 'https://example.invalid/hat.png' },
      { type: 'pattern', pattern: 'stripes', colors: ['#ffd635'] },
    ];
    const senders = [ana, ben, cat, mod, admin]; // spread out, so the hourly limit on submissions is not what answers
    for (const [i, art] of bad.entries()) expect((await submit(senders[i % 5] ?? ana, { art })).status, JSON.stringify(art)?.slice(0, 80)).toBe(422);
    // Something the size of a real image never reaches the validator at all.
    expect((await submit(ana, { art: { ...DRAWING, rows: Array.from({ length: 20_000 }, () => '0'.repeat(100)) } })).status).toBe(413);
    for (const over of [{ kind: 'frame' }, { kind: 'title' }, { kind: 'reticle' }, { price: 49 }, { price: 2001 }, { price: 99.5 }, { price: '120' }]) {
      expect((await submit(ben, over)).status, JSON.stringify(over)).toBe(422);
    }
    expect((await submit(null)).status).toBe(401);
    expect(await prisma.item.count({ where: { source: 'community' } })).toBe(0);
  });

  it('refuses markup, links and blocked words in the name and the description', async () => {
    for (const name of ['<b>Hat</b>', '<script>alert(1)</script>', 'Hat <img src=x onerror=1>', 'https://x.io/hat', 'nazi hat', 'admin', 'x']) {
      expect((await submit(ana, { name })).status, name).toBe(422);
    }
    for (const description of ['<i>nice</i>', '<script>alert(1)</script>', 'buy at https://example.invalid', 'www.example.invalid', 'a hitler hat']) {
      expect((await submit(ana, { description })).status, description).toBe(422);
    }
    expect(await prisma.item.count({ where: { source: 'community' } })).toBe(0);
  });

  it('takes no upload of any kind', async () => {
    const send = (contentType: string, payload: string) =>
      world.app.inject({ method: 'POST', url: '/api/v1/workshop', headers: { host: PLATFORM_HOST, cookie: ana.cookie, 'content-type': contentType }, payload });
    const boundary = '----x';
    const form = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="hat.png"\r\nContent-Type: image/png\r\n\r\n\x89PNG\r\n--${boundary}--\r\n`;
    expect((await send(`multipart/form-data; boundary=${boundary}`, form)).statusCode).toBe(415);
    expect((await send('image/png', '\x89PNG')).statusCode).toBe(415);
    expect((await send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>')).statusCode).toBe(415);
    expect((await send('application/octet-stream', 'binary')).statusCode).toBe(415);
    expect(await prisma.item.count({ where: { source: 'community' } })).toBe(0);
  });

  it('holds at most three waiting at a time, however they arrive', async () => {
    const results = await Promise.all(['One', 'Two', 'Three', 'Four', 'Five'].map((n) => submit(ana, { name: `Hat ${n}` })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 409, 409]);
    expect(results.find((r) => r.status === 409)?.body.error?.details?.reason).toBe('too_many_pending');
    expect((await mine(ana)).pending).toBe(3);
    // Someone else's queue is their own.
    expect((await submit(ben)).status).toBe(201);

    // A decision frees a place.
    const first = results.find((r) => r.status === 201)?.body.id ?? '';
    expect((await decide(mod, first, 'reject', { note: 'Too close to an existing item.' })).status).toBe(200);
    expect((await submit(ana, { name: 'Hat Six' })).status).toBe(201);
    expect((await submit(ana, { name: 'Hat Seven' })).status).toBe(409);
  });

  it('follows the configured price limits', async () => {
    await start({ creator: { minPrice: 10, maxPrice: 20, maxPending: 1 } });
    expect((await submit(ana, { price: 120 })).status).toBe(422);
    expect((await submit(ana, { price: 15 })).status).toBe(201);
    expect((await submit(ana, { price: 15, name: 'Second Hat' })).status).toBe(409);
    expect((await mine(ana)).limits).toMatchObject({ minPrice: 10, maxPrice: 20, maxPending: 1 });
  });
});

describe('review', () => {
  it('approves a submission onto the Community shelf and tells the creator', async () => {
    const id = (await submit(ana)).body.id;
    expect((await decide(mod, id, 'approve')).body).toEqual({ status: 'active' });

    const listed = (await shop(ben)).find((i) => i.id === id);
    expect(listed).toMatchObject({ name: 'Sun Hat', price: 120, creator: 'ana', art: DRAWING });
    expect(listed?.shelves).toContain('community');
    expect((await mine(ana)).items[0]).toMatchObject({ status: 'active', reviewedAt: expect.any(String) as string });
    expect(await inbox(ana)).toEqual([{ type: 'workshop.approve', name: 'Sun Hat' }]);
    // The creator owns a copy of their own work, and gets the achievement for publishing.
    expect(await owners(id)).toEqual([['ana', 'creator']]);
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'shop.published' } })).toBe(1);
    expect(await prisma.staffAction.findMany({ where: { targetType: 'item' }, select: { action: true, actorId: true, targetId: true } })).toEqual([
      { action: 'workshop.approve', actorId: mod.userId, targetId: id },
    ]);
    expect(await queue(mod)).toEqual([]);
    expect((await queue(mod, 'active')).map((i) => i.id)).toEqual([id]);

    // Decided once.
    expect((await decide(mod, id, 'approve')).status).toBe(409);
    expect((await decide(mod, id, 'reject', { note: 'Changed my mind.' })).status).toBe(409);
  });

  it('rejects with a note the creator reads', async () => {
    const id = (await submit(ana)).body.id;
    expect((await decide(mod, id, 'reject')).status).toBe(422);
    expect((await decide(mod, id, 'reject', { note: 'This copies a logo. Draw your own.' })).body).toEqual({ status: 'rejected' });
    expect((await mine(ana)).items[0]).toMatchObject({ status: 'rejected', note: 'This copies a logo. Draw your own.' });
    expect(await inbox(ana)).toEqual([{ type: 'workshop.reject', name: 'Sun Hat', note: 'This copies a logo. Draw your own.' }]);
    expect((await shop(ben)).map((i) => i.id)).not.toContain(id);
    await give(ben, 500);
    expect((await buy(ben, id)).status).toBe(404);
    expect(await owners(id)).toEqual([]);
    expect((await decide(mod, id, 'approve')).status).toBe(409);
  });

  it('never lets staff review their own submission', async () => {
    const id = (await submit(mod)).body.id;
    expect((await decide(mod, id, 'approve')).status).toBe(403);
    expect((await decide(mod, id, 'reject', { note: 'No.' })).status).toBe(403);
    expect((await decide(admin, id, 'approve')).status).toBe(200);
    expect((await decide(mod, id, 'remove', { note: 'Mine to pull?' })).status).toBe(403);
  });

  it('is for staff only, and only inside their own university', async () => {
    const id = (await submit(ana)).body.id;
    for (const who of [null, ben, ana]) {
      const want = who ? 403 : 401;
      expect((await call(world, who, 'GET', '/api/v1/staff/workshop')).status).toBe(want);
      expect((await decide(who, id, 'approve')).status).toBe(want);
      expect((await decide(who, id, 'reject', { note: 'No.' })).status).toBe(want);
      expect((await decide(who, id, 'remove', { note: 'No.' })).status).toBe(want);
    }
    expect((await mine(ana)).items[0]?.status).toBe('pending');
    expect((await decide(mod, id, 'publish')).status).toBe(404);
    expect((await decide(mod, 'ws_nope', 'approve')).status).toBe(404);

    const stranger = await outsider('zed');
    await prisma.item.create({ data: { id: 'ws_theirs', kind: 'avatar', name: 'Their Hat', price: 100, source: 'community', status: 'pending', tenantId: 'ten_other', creatorUserId: stranger, art: DRAWING } });
    expect((await decide(admin, 'ws_theirs', 'approve')).status).toBe(404);
    expect(await queue(admin)).toEqual([expect.objectContaining({ id })]);
    // A first-party catalog item is not a submission.
    await prisma.item.create({ data: { id: 'cat_item', kind: 'avatar', name: 'Catalog Hat', price: 100, source: 'catalog', status: 'active', art: DRAWING } });
    expect((await decide(admin, 'cat_item', 'remove', { note: 'Not ours to pull here.' })).status).toBe(404);
  });
});

describe('sales', () => {
  it('pay the creator their share once per sale, and nothing on a replay', async () => {
    const id = await published();
    await give(ben, 500);
    await give(cat, 500);

    const bought = await buy(ben, id, 'ben-1');
    expect(bought.status, bought.raw).toBe(201);
    expect(bought.body).toEqual({ itemId: id, price: 120, balance: 380 });
    expect(await net(ana)).toBe(84); // 70% of 120
    // The same request again is the same purchase.
    expect((await buy(ben, id, 'ben-1')).body).toEqual(bought.body);
    expect((await buy(ben, id, 'ben-2')).body.error?.details?.reason).toBe('owned');
    expect(await net(ben)).toBe(-120);
    expect(await net(ana)).toBe(84);
    expect(await sales()).toEqual([{ userId: ana.userId, delta: 84, refId: id }]);

    expect((await buy(cat, id)).status).toBe(201);
    expect(await net(ana)).toBe(168);
    expect((await mine(ana)).items[0]).toMatchObject({ sold: 2, earned: 168 });
    expect((await queue(mod, 'active'))[0]).toMatchObject({ sold: 2, earned: 168, owners: 3 });
  });

  it('pay a creator nothing for their own item', async () => {
    const id = await published();
    await give(ana, 500);
    // They already own the copy they were given on approval.
    const own = await buy(ana, id);
    expect([own.status, own.body.error?.details?.reason]).toEqual([409, 'owned']);
    expect(await net(ana)).toBe(0);
    expect(await sales()).toEqual([]);

    // Even without that copy, buying your own work pays the price and no share.
    await prisma.inventoryItem.deleteMany({ where: { itemId: id, userId: ana.userId } });
    expect((await buy(ana, id)).status).toBe(201);
    expect(await net(ana)).toBe(-120);
    expect(await sales()).toEqual([]);
    expect((await mine(ana)).items[0]).toMatchObject({ sold: 0, earned: 0 });
  });

  it('follow the configured share', async () => {
    await start({ creator: { shareBps: 2500 } });
    const id = await published();
    await give(ben, 500);
    expect((await buy(ben, id)).status).toBe(201);
    expect(await sales()).toEqual([{ userId: ana.userId, delta: 30, refId: id }]);
    expect((await mine(ana)).limits.shareBps).toBe(2500);
  });
});

describe('taking a live item down', () => {
  it('takes it off the shelf, leaves it with its owners, and tells the creator why', async () => {
    const id = await published();
    await give(ben, 500);
    expect((await buy(ben, id)).status).toBe(201);
    expect((await decide(mod, id, 'remove')).status).toBe(422);
    expect((await decide(mod, id, 'remove', { note: 'Reported as a copy of a brand logo.' })).body).toEqual({ status: 'retired' });

    expect((await shop(cat)).map((i) => i.id)).not.toContain(id);
    await give(cat, 500);
    expect((await buy(cat, id)).status).not.toBe(201);
    expect(await owners(id)).toEqual([['ana', 'creator'], ['ben', 'purchase']]);
    expect(await net(ben)).toBe(-120);
    expect((await mine(ana)).items[0]).toMatchObject({ status: 'retired', note: 'Reported as a copy of a brand logo.', sold: 1, earned: 84 });
    expect(await inbox(ana)).toEqual(expect.arrayContaining([{ type: 'workshop.remove', name: 'Sun Hat', note: 'Reported as a copy of a brand logo.' }]));
    expect((await decide(mod, id, 'remove', { note: 'Again.' })).status).toBe(409);

    // Hiding it everywhere is a second, stronger step.
    expect((await decide(mod, id, 'remove', { note: 'Must not be shown at all.', hide: true })).body).toEqual({ status: 'removed' });
    expect((await mine(ana)).items[0]?.status).toBe('removed');
    expect(await owners(id)).toEqual([['ana', 'creator'], ['ben', 'purchase']]);
  });

  it('refunds buyers only when an admin chooses to', async () => {
    const id = await published();
    await give(ben, 500);
    await give(cat, 500);
    expect((await buy(ben, id)).status).toBe(201);
    expect((await buy(cat, id)).status).toBe(201);

    expect((await decide(mod, id, 'remove', { note: 'Stolen art.', refund: true })).status).toBe(403);
    expect((await shop(ben)).map((i) => i.id)).toContain(id);
    const res = await decide(admin, id, 'remove', { note: 'Stolen art.', refund: true });
    expect(res.body).toEqual({ status: 'retired', refunded: 2 });
    expect(await net(ben)).toBe(0);
    expect(await net(cat)).toBe(0);
    expect(await owners(id)).toEqual([['ana', 'creator']]);
    // The share already paid stays where it is: taking it back is a separate, deliberate adjustment.
    expect(await net(ana)).toBe(168);
    expect(await prisma.ledgerEntry.count({ where: { kind: 'shop.refund' } })).toBe(2);
    // The record says how many were refunded, with the take-down, in one row.
    const records = () => prisma.staffAction.findMany({ where: { action: 'workshop.remove' }, select: { tenantId: true, details: true } });
    expect(await records()).toEqual([{ tenantId: TENANT_ID, details: expect.objectContaining({ to: 'retired', refunded: 2 }) as unknown }]);

    // A retry (a lost answer, a double tap) is not an error, refunds nobody twice and records nothing new.
    expect((await decide(admin, id, 'remove', { note: 'Stolen art.', refund: true })).body).toEqual({ status: 'retired', refunded: 0 });
    expect(await net(ben)).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { kind: 'shop.refund' } })).toBe(2);
    expect(await records()).toHaveLength(1);
  });

  it('refunds what a plain take-down left, when an admin asks afterwards', async () => {
    const id = await published();
    await give(ben, 500);
    expect((await buy(ben, id)).status).toBe(201);
    expect((await decide(mod, id, 'remove', { note: 'Stolen art.' })).body).toEqual({ status: 'retired' });
    expect((await decide(admin, id, 'remove', { note: 'Refund the buyers.', refund: true })).body).toEqual({ status: 'retired', refunded: 1 });
    expect(await net(ben)).toBe(0);
    expect((await prisma.staffAction.findMany({ where: { action: 'workshop.remove' }, orderBy: { createdAt: 'asc' }, select: { details: true } })).map((r) => (r.details as { refunded?: number }).refunded ?? null))
      .toEqual([null, 1]);
  });

  it('answers the reports about it, copyright included', async () => {
    const id = await published();
    const report = (p: Player, reason: string, note?: string) => call(world, p, 'POST', '/api/v1/reports/content', { targetType: 'item', target: id, reason, ...(note ? { note } : {}) });
    expect((await report(ben, 'copyright', 'This is the logo of a real company.')).status).toBe(202);
    expect((await report(cat, 'abuse')).status).toBe(202);
    expect((await report(cat, 'theft')).status).toBe(422);

    const open = await call<contracts.StaffReportsResponse>(world, mod, 'GET', '/api/v1/staff/reports');
    expect(open.body.reports.map((r) => [r.reason, r.reporter, r.target])).toEqual([['copyright', 'ben', id], ['abuse', 'cat', id]]);
    // The item itself is in the queue, so staff judge the drawing and not a name.
    for (const r of open.body.reports) {
      expect(r.item).toEqual({ kind: 'avatar', name: 'Sun Hat', description: 'A hat for sunny days.', art: DRAWING, status: 'active', source: 'community', creator: 'ana' });
    }
    expect(open.body.reports[0]?.note).toBe('This is the logo of a real company.');
    expect((await queue(mod, 'active'))[0]?.reports).toBe(2);

    expect((await decide(mod, id, 'remove', { note: 'Copyright report upheld.' })).status).toBe(200);
    expect((await call<contracts.StaffReportsResponse>(world, mod, 'GET', '/api/v1/staff/reports')).body.reports).toEqual([]);
    const closed = await call<contracts.StaffReportsResponse>(world, mod, 'GET', '/api/v1/staff/reports?status=resolved');
    expect(closed.body.reports.map((r) => r.item?.status)).toEqual(['retired', 'retired']);
  });
});
