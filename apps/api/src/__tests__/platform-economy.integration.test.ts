// Tickets, the shop and the locker: earning by playing, buying, wearing, and what staff can do.
// After every scenario the books are audited: each wallet equals the sum of its ledger, line by
// line, and no response carried an email address.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { art, character } from '@quad/core';
import type { platform } from '@quad/core';
import type { CatalogItem } from '@quad/db';
import { CATALOG, DROPS } from '../platform/catalog.js';
import { recordPlay } from '../platform/play.js';
import { mergeRewards } from '../platform/rewards.js';
import {
  GAME_HOST, TENANT_ID, call, give, makeWorld, outsider, place, platformRepo, prisma, promote, quad, reset, seedWorld, signIn, useGameHost,
  type Player, type World,
} from './harness.js';

useGameHost();

// Achievements pay tickets too, and have scenarios of their own (platform-achievements). Here
// nothing unlocks, so every number below is the economy's alone.
vi.mock('../platform/achievements.js', async (original) => ({ ...(await original<object>()), checkAchievements: async () => undefined }));

const DAY = 24 * 60 * 60 * 1000;
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const PIXELS = { type: 'pixels', palette: ['#ffd635'], rows: ['00', '00'] };
const GLOW = { type: 'frame', style: 'glow', color: '#51e9f4' };
const WAVES = { type: 'pattern', pattern: 'waves', colors: ['#1e2456', '#ff6b6b'] };
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;

interface Refused {
  readonly error?: { readonly code: string; readonly message: string; readonly details?: Record<string, unknown> };
}
type Signed = Extract<platform.AccountResponse, { authenticated: true }>;

let world: World;
let canvasId: string;
let ana: Player;
let ben: Player;
/** Every response body of the scenario, to prove none of them carries an email address. */
const said: string[] = [];
let keys = 0;

/** Tomorrow at noon UTC: far from midnight, so a scenario never straddles a day by accident. */
function noonTomorrow(): number {
  const d = new Date();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 12);
}

/** A card with nothing on it: the handle and the character the player was given. */
const bare = (who: Player, handle: string) => ({ handle, look: character.starter(who.userId) });

/** What the test shop sells. The real catalog is code and changes; these scenarios need fixed prices. */
function shelf(): CatalogItem[] {
  return [
    { id: 'hat', kind: 'banner', name: 'Hat', rarity: 'common', price: 100, art: PIXELS },
    { id: 'cap', kind: 'banner', name: 'Cap', rarity: 'common', price: 90, art: { ...PIXELS, palette: ['#51e9f4'] } },
    { id: 'ring', kind: 'frame', name: 'Ring', rarity: 'rare', price: 150, featured: true, art: GLOW },
    { id: 'sky', kind: 'banner', name: 'Sky', rarity: 'common', price: 120, art: WAVES },
    { id: 'owl', kind: 'title', name: 'Night owl', rarity: 'common', price: 80, art: { type: 'title', text: 'Night owl' } },
    { id: 'gift', kind: 'title', name: 'Freshman', rarity: 'common', price: 0, art: { type: 'title', text: 'Freshman' } },
    { id: 'frm_ringleader', kind: 'frame', name: 'Ringleader', rarity: 'rare', price: null, art: { type: 'frame', style: 'double', color: '#ffd635' } },
    { id: 'rare3', kind: 'collectible', name: 'One of three', rarity: 'legendary', price: 50, maxSupply: 3, art: PIXELS },
    { id: 'snow', kind: 'collectible', name: 'Snow globe', rarity: 'rare', price: 60, availableUntil: new Date(world.clock.now + 2 * DAY).toISOString(), art: PIXELS },
    { id: 'bolt', kind: 'emblem', name: 'Bolt', rarity: 'uncommon', price: 150, art: PIXELS },
    { id: 'aim', kind: 'reticle', name: 'Viewfinder', rarity: 'uncommon', price: 100, gameId: 'quad', art: { type: 'reticle', style: 'corners', color: '#ffd635' } },
  ];
}

/** A fresh university, two students and a stocked shop. `rewards` overrides the reward table. */
async function open(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  // Dailies pay for play too, and have scenarios of their own (platform-streaks): off here.
  world = await makeWorld({ rewards: { retention: { dailiesPerDay: 0 }, ...(rewards as object) }, sessionTtlSeconds: WEEK_SECONDS });
  world.clock.now = noonTomorrow();
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  await platformRepo.economy.syncCatalog(shelf());
}

/**
 * The books balance: every wallet is the sum of its ledger and what it ever took in, every entry's
 * running balance follows from the one before it, nothing is below zero, and an item's `sold` is the
 * number of players who hold it from a purchase.
 */
async function audit(): Promise<void> {
  const wallets = await prisma.$queryRaw<unknown[]>`
    SELECT u.id FROM "User" u
    LEFT JOIN wallets w ON w.user_id = u.id
    LEFT JOIN (SELECT user_id, SUM(delta) AS total, SUM(GREATEST(delta, 0)) AS earned FROM ledger_entries GROUP BY user_id) l ON l.user_id = u.id
    WHERE COALESCE(w.balance, 0) <> COALESCE(l.total, 0) OR COALESCE(w.lifetime_earned, 0) <> COALESCE(l.earned, 0) OR COALESCE(w.balance, 0) < 0`;
  expect(wallets, 'wallets that do not match their ledger').toEqual([]);
  const lines = await prisma.$queryRaw<unknown[]>`
    SELECT id FROM (
      SELECT id, delta, balance_after, SUM(delta) OVER (PARTITION BY user_id ORDER BY created_at, id) AS running FROM ledger_entries
    ) e WHERE balance_after <> running OR balance_after < 0 OR delta = 0`;
  expect(lines, 'ledger lines whose running balance is off').toEqual([]);
  const supply = await prisma.$queryRaw<unknown[]>`
    SELECT i.id FROM items i
    LEFT JOIN (SELECT item_id, COUNT(*) AS held FROM inventory_items WHERE source = 'purchase' GROUP BY item_id) o ON o.item_id = i.id
    WHERE i.sold <> COALESCE(o.held, 0) OR (i.max_supply IS NOT NULL AND i.sold > i.max_supply)`;
  expect(supply, 'items whose sold count is off').toEqual([]);
}

beforeEach(() => open());
afterEach(async () => {
  vi.restoreAllMocks();
  await audit();
  for (const raw of said.splice(0)) expect(raw).not.toMatch(EMAIL);
});
afterAll(async () => {
  await world?.app.close();
  await reset(); // leave no synthetic rows behind in a shared database
  await prisma.$disconnect();
});

async function req<T = Record<string, unknown>>(player: Player | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const res = await call<T & Refused>(world, player, method, url, payload, headers);
  said.push(res.raw);
  return res;
}

const reason = (res: { body: Refused } | undefined): unknown => res?.body.error?.details?.['reason'];
/** Buy with a fresh key, a given key, or (null) no key at all. */
const buy = (player: Player | null, itemId: string, key: string | null = `key-${++keys}`, payload?: unknown) =>
  req<platform.BuyItemResponse>(player, 'POST', `/api/v1/shop/${itemId}/buy`, payload, key === null ? {} : { 'idempotency-key': key });
const wallet = async (player: Player) => (await req<platform.WalletResponse>(player, 'GET', '/api/v1/wallet')).body;
const balance = async (player: Player) => (await wallet(player)).balance;
const history = (player: Player | null, q = '') => req<platform.WalletHistoryResponse>(player, 'GET', `/api/v1/wallet/history${q}`);
const shop = async (player: Player | null, host?: string) => (await req<platform.ShopResponse>(player, 'GET', '/api/v1/shop', undefined, host ? { host } : {})).body.items;
const locker = async (player: Player) => (await req<platform.LockerResponse>(player, 'GET', '/api/v1/locker')).body;
const wear = (player: Player | null, slot: string, itemId?: unknown) =>
  req<platform.LockerResponse>(player, 'PUT', `/api/v1/locker/equipped/${slot}`, itemId === undefined ? {} : { itemId });
const takeOff = (player: Player | null, slot: string) => req<platform.LockerResponse>(player, 'DELETE', `/api/v1/locker/equipped/${slot}`);
const account = (player: Player, host?: string) => req<Signed>(player, 'GET', '/api/v1/account', undefined, host ? { host } : {});
const communityItem = (id: string, tenantId: string, creatorUserId: string, status = 'active') =>
  prisma.item.create({ data: { id, kind: 'banner', name: `Made by hand (${id})`, price: 200, source: 'community', status, tenantId, creatorUserId, art: PIXELS } });

describe('earning by playing', () => {
  it('pays for a placement once, with a bonus for the first of the day', async () => {
    expect(await place(world, ana, 1, 1)).toBe(201);
    expect(await balance(ana)).toBe(25);
    expect(await place(world, ana, 2, 1)).toBe(201);
    expect(await balance(ana)).toBe(30);
    const lines = (await history(ana)).body.data;
    expect(lines.map((l) => [l.kind, l.amount, l.balance, l.memo])).toEqual([
      ['quad.place', 5, 30, 'Placed a pixel on Quad'],
      ['quad.first_of_day', 20, 25, 'First pixel of the day on Quad'],
      ['quad.place', 5, 5, 'Placed a pixel on Quad'],
    ]);
    expect(await balance(ben)).toBe(0);
  });

  it('pays the first-of-day bonus once a day, and again the next day', async () => {
    for (const x of [1, 2, 3]) expect(await place(world, ana, x, 1)).toBe(201);
    expect(await balance(ana)).toBe(20 + 3 * 5);
    world.clock.now += DAY;
    for (const x of [4, 5]) expect(await place(world, ana, x, 1)).toBe(201);
    expect(await balance(ana)).toBe(35 + 20 + 2 * 5);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'quad.first_of_day' } })).toBe(2);
  });

  it('stops at the daily cap, exactly, and starts over the next day', async () => {
    await open({ quad: { placement: 5, firstOfDay: 20, dailyCap: 42 } });
    const seen: number[] = [];
    for (let x = 0; x < 7; x++) {
      expect(await place(world, ana, x, 0)).toBe(201); // the move always stands, paid or not
      seen.push(await balance(ana));
    }
    expect(seen).toEqual([25, 30, 35, 40, 42, 42, 42]);
    expect((await wallet(ana)).today).toMatchObject({ earned: 42, cap: 42 });
    world.clock.now += DAY;
    expect(await place(world, ana, 9, 9)).toBe(201);
    expect(await balance(ana)).toBe(42 + 25);
    expect((await wallet(ana)).today).toMatchObject({ earned: 25, cap: 42 });
  });

  it('holds the cap when many placements land at once', async () => {
    await open({ quad: { placement: 5, firstOfDay: 20, dailyCap: 60 } });
    const statuses = await Promise.all(Array.from({ length: 16 }, (_, x) => place(world, ana, x, 3)));
    const placed = statuses.filter((s) => s === 201).length;
    expect(placed).toBeGreaterThanOrEqual(10); // enough to run past the cap: 20 + 5 * 8 = 60
    expect(await balance(ana)).toBe(60);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'quad.first_of_day' } })).toBe(1);
  });

  it('pays nothing for a placement that is sent again, or for a follow-up that runs again', async () => {
    const send = () => req(ana, 'POST', '/api/v1/canvas/current/pixels', { at: { x: 4, y: 4 }, color: 3 }, { host: GAME_HOST, 'idempotency-key': 'one-move' });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(201);
    expect(await balance(ana)).toBe(25);

    const platformLike = { repo: platformRepo, quad, rewards: mergeRewards({ retention: { dailiesPerDay: 0 } }), now: () => new Date(world.clock.now), warn: () => undefined, limit: () => () => Promise.resolve() };
    const play = { tenantId: TENANT_ID, userId: ben.userId, gameId: 'quad', instanceId: canvasId, key: `quad:${canvasId}:77`, score: 1, at: new Date(world.clock.now) };
    await recordPlay(platformLike, play);
    await recordPlay(platformLike, play);
    expect(await balance(ben)).toBe(25);
    // A game with no entry in the pay table pays nothing.
    await recordPlay(platformLike, { ...play, gameId: 'chess', key: 'chess:1:1' });
    expect(await balance(ben)).toBe(25);
  });

  it('never fails a placement because the payment failed', async () => {
    const down = vi.spyOn(platformRepo.economy, 'apply').mockRejectedValue(new Error('the ledger is down'));
    expect(await place(world, ana, 1, 1)).toBe(201);
    expect(down).toHaveBeenCalled();
    down.mockRestore();
    expect(await balance(ana)).toBe(0);
    // The move stands, and the next one is paid as usual, with the bonus the failed one never got.
    expect(await place(world, ana, 2, 1)).toBe(201);
    expect(await balance(ana)).toBe(25);
  });
});

describe('a balance', () => {
  it('can never go below zero, by a direct spend or by a race', async () => {
    const spend = (key: string, delta: number) => platformRepo.economy.apply({ userId: ana.userId, delta, kind: 'test.spend', idempotencyKey: key });
    expect(await spend('broke', -1)).toEqual({ kind: 'insufficient', balance: 0 });
    await give(ana, 100);
    const spends = await Promise.all(Array.from({ length: 20 }, (_, i) => spend(`race-${i}`, -30)));
    expect(spends.filter((s) => s.kind === 'applied')).toHaveLength(3);
    expect(spends.filter((s) => s.kind === 'insufficient')).toHaveLength(17);
    expect(await balance(ana)).toBe(10);
    // The database refuses it too, and the ledger cannot be rewritten.
    await expect(prisma.wallet.update({ where: { userId: ana.userId }, data: { balance: -1 } })).rejects.toThrow();
    await expect(prisma.ledgerEntry.updateMany({ where: { userId: ana.userId }, data: { delta: 1_000_000 } })).rejects.toThrow();
    await expect(prisma.ledgerEntry.deleteMany({ where: { userId: ana.userId } })).rejects.toThrow();
    expect(await balance(ana)).toBe(10);
  });
});

describe('buying', () => {
  it('needs an idempotency key and an account', async () => {
    await give(ana, 500);
    expect((await buy(ana, 'hat', null)).status).toBe(422);
    expect((await buy(null, 'hat')).status).toBe(401);
    expect(await balance(ana)).toBe(500);
    expect((await locker(ana)).items.banner).toEqual([]);
  });

  it('charges the price on the shelf and hands over the item', async () => {
    await give(ana, 500);
    const bought = await buy(ana, 'hat');
    expect(bought.status).toBe(201);
    expect(bought.body).toEqual({ itemId: 'hat', price: 100, balance: 400 });
    expect((await locker(ana)).items.banner).toMatchObject([{ id: 'hat', kind: 'banner', name: 'Hat', source: 'purchase' }]);
    expect((await history(ana)).body.data[0]).toMatchObject({ kind: 'shop.purchase', amount: -100, balance: 400, memo: 'Hat' });
  });

  it('answers a repeated key with the first result and charges once', async () => {
    await give(ana, 500);
    const first = await buy(ana, 'hat', 'same-key');
    expect((await buy(ana, 'owl', 'other-key')).body.balance).toBe(320);
    const again = await buy(ana, 'hat', 'same-key');
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(first.body).toEqual({ itemId: 'hat', price: 100, balance: 400 });
    expect(again.body).toEqual(first.body);
    expect(await balance(ana)).toBe(320);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'shop.purchase', refId: 'hat' } })).toBe(1);
  });

  it('sells an item to a player once, whatever keys the requests carry', async () => {
    await give(ana, 500);
    const both = await Promise.all([buy(ana, 'hat', 'a'), buy(ana, 'hat', 'b')]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(reason(both.find((r) => r.status === 409))).toBe('owned');
    const later = await buy(ana, 'hat', 'c');
    expect([later.status, reason(later)]).toEqual([409, 'owned']);
    expect(await balance(ana)).toBe(400);
    expect((await locker(ana)).items.banner).toHaveLength(1);
  });

  it('lets 20 purchases at once succeed only as far as the balance goes', async () => {
    const pins = Array.from({ length: 5 }, (_, i): CatalogItem => ({ id: `pin${i}`, kind: 'collectible', name: `Pin ${i}`, rarity: 'common', price: 100, art: PIXELS }));
    await platformRepo.economy.syncCatalog([...shelf(), ...pins]);
    await give(ana, 350);
    const tries = await Promise.all(Array.from({ length: 20 }, (_, i) => buy(ana, `pin${i % 5}`)));
    expect(tries.filter((r) => r.status === 201)).toHaveLength(3);
    const refused = tries.filter((r) => r.status !== 201);
    expect(refused).toHaveLength(17);
    for (const r of refused) {
      expect(r.status).toBe(409);
      expect(['owned', 'insufficient']).toContain(reason(r));
    }
    expect(await balance(ana)).toBe(50);
    expect((await locker(ana)).items.collectible).toHaveLength(3);
  });

  it('sells a limited item exactly as many times as there are', async () => {
    const crowd: Player[] = [];
    for (let i = 0; i < 10; i++) crowd.push(await signIn(world, `fan${i}`));
    for (const fan of crowd) await give(fan, 100);
    const tries = await Promise.all(crowd.map((fan) => buy(fan, 'rare3')));
    expect(tries.filter((r) => r.status === 201)).toHaveLength(3);
    const missed = tries.filter((r) => r.status !== 201);
    expect(missed).toHaveLength(7);
    for (const r of missed) expect([r.status, reason(r)]).toEqual([409, 'sold_out']);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: 'rare3' } })).sold).toBe(3);
    expect((await shop(ben)).find((i) => i.id === 'rare3')).toMatchObject({ left: 0, owned: false });
    // The seven who missed out kept their tickets.
    const balances = await Promise.all(crowd.map((fan) => balance(fan)));
    expect(balances.sort((a, b) => a - b)).toEqual([50, 50, 50, 100, 100, 100, 100, 100, 100, 100]);
  });

  it('never takes a price, a balance or a buyer from the client', async () => {
    await give(ana, 500);
    await give(ben, 500);
    const cheat = await buy(ana, 'hat', 'cheat', { price: 1, cost: 0, tickets: 1, free: true, balance: 99_999, userId: ben.userId, paymentToken: 'tok_123' });
    expect(cheat.body).toEqual({ itemId: 'hat', price: 100, balance: 400 });
    expect(await balance(ben)).toBe(500);
    // A price the player was not shown is refused, with the real one.
    const stale = await buy(ana, 'ring', 'stale', { expectedPrice: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.details).toEqual({ reason: 'price_changed', price: 150 });
    for (const junk of [-5, 1.5, '150', null]) expect((await buy(ana, 'ring', 'junk', { expectedPrice: junk })).status).toBe(422);
    expect(await balance(ana)).toBe(400);
    expect((await buy(ana, 'ring', 'shown', { expectedPrice: 150 })).body).toEqual({ itemId: 'ring', price: 150, balance: 250 });
  });

  it('says how many tickets are missing and takes none', async () => {
    await give(ana, 30);
    const short = await buy(ana, 'hat');
    expect(short.status).toBe(409);
    expect(short.body.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'insufficient', balance: 30, price: 100 } });
    expect(await balance(ana)).toBe(30);
    expect((await locker(ana)).items.banner).toEqual([]);
  });

  it("refuses what is not for sale: earned-only, closed, taken down, retired, unpublished, another university's, unknown", async () => {
    await give(ana, 1000);
    const earned = await buy(ana, 'frm_ringleader');
    expect([earned.status, reason(earned)]).toEqual([409, 'earned_only']);
    world.clock.now += 3 * DAY; // the snow globe closed a day ago
    await prisma.item.update({ where: { id: 'owl' }, data: { status: 'removed' } });
    await prisma.item.update({ where: { id: 'sky' }, data: { status: 'retired' } });
    for (const id of ['snow', 'owl', 'sky']) expect((await buy(ana, id)).status, id).toBe(410);
    await communityItem('theirs', 'ten_other', await outsider('zed'));
    await communityItem('draft', TENANT_ID, ben.userId, 'pending');
    for (const id of ['theirs', 'draft', 'no-such-item']) expect((await buy(ana, id)).status, id).toBe(404);
    expect(await balance(ana)).toBe(1000);
    expect(Object.values((await locker(ana)).items).flat()).toEqual([]);
  });

  it('gives away a free item through the same call, once', async () => {
    const got = await buy(ana, 'gift', 'free-1');
    expect(got.status).toBe(201);
    expect(got.body).toEqual({ itemId: 'gift', price: 0, balance: 0 });
    expect((await buy(ana, 'gift', 'free-1')).body).toEqual(got.body);
    expect(reason(await buy(ana, 'gift', 'free-2'))).toBe('owned');
    expect((await locker(ana)).items.title).toHaveLength(1);
    expect((await history(ana)).body.data).toEqual([]);
  });

  it("pays a community item's maker their share in the same purchase, and nothing for their own", async () => {
    await communityItem('c_ana', TENANT_ID, ana.userId);
    await give(ben, 300);
    await give(ana, 300);
    expect((await buy(ben, 'c_ana')).body).toEqual({ itemId: 'c_ana', price: 200, balance: 100 });
    expect(await balance(ana)).toBe(300 + 140); // 70% of 200
    expect((await history(ana)).body.data[0]).toMatchObject({ kind: 'creator.sale', amount: 140, memo: 'Made by hand (c_ana)' });
    expect((await buy(ana, 'c_ana')).body).toEqual({ itemId: 'c_ana', price: 200, balance: 240 });
    expect(await prisma.ledgerEntry.count({ where: { kind: 'creator.sale' } })).toBe(1);
  });

  it('is rate limited', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await buy(ana, 'no-such-item')).status);
    expect(statuses.slice(0, 30)).toEqual(Array<number>(30).fill(404));
    expect(statuses.slice(30)).toEqual([429, 429]);
  });
});

describe('the shop', () => {
  it('lists what is on the shelves, and which shelves', async () => {
    const items = await shop(ana);
    const by = new Map(items.map((i) => [i.id, i]));
    expect(items[0]?.id).toBe('ring'); // featured first
    expect(by.get('ring')).toEqual({ id: 'ring', kind: 'frame', name: 'Ring', rarity: 'rare', price: 150, art: GLOW, owned: false, slot: 'frame', shelves: ['featured', 'new', 'profile'] });
    expect(by.get('rare3')).toMatchObject({ left: 3, shelves: ['new', 'limited', 'collectibles'] });
    expect(by.get('snow')).toMatchObject({ until: new Date(world.clock.now + 2 * DAY).toISOString(), shelves: ['new', 'limited', 'collectibles'] });
    expect(by.get('aim')).toMatchObject({ gameId: 'quad', slot: 'quad.reticle', shelves: ['new', 'game'] });
    expect(by.get('rare3')).not.toHaveProperty('slot'); // kept, never worn
    expect(by.get('bolt')?.shelves).toEqual(['new', 'guild']);
    expect(by.get('gift')?.price).toBe(0);
    // Earned, not sold: listed with how it is earned, which comes from the reward table.
    expect(by.get('frm_ringleader')).toMatchObject({ price: null, earnedBy: 'Invite 3 friends who play' });
    expect(items).toHaveLength(shelf().length);
  });

  it('marks what the player owns and counts a limited item down', async () => {
    await give(ana, 500);
    await buy(ana, 'rare3');
    expect((await shop(ana)).find((i) => i.id === 'rare3')).toMatchObject({ owned: true, left: 2 });
    expect((await shop(ben)).find((i) => i.id === 'rare3')).toMatchObject({ owned: false, left: 2 });
  });

  it("shows community items to their own university only, with the maker's name", async () => {
    await communityItem('c_ana', TENANT_ID, ana.userId);
    await communityItem('theirs', 'ten_other', await outsider('zed'));
    await communityItem('draft', TENANT_ID, ben.userId, 'pending');
    const items = await shop(ben);
    expect(items.find((i) => i.id === 'c_ana')).toMatchObject({ creator: 'ana', price: 200, shelves: ['new', 'community', 'profile'] });
    expect(items.map((i) => i.id)).not.toContain('theirs');
    expect(items.map((i) => i.id)).not.toContain('draft');
  });

  it('is open to a visitor: no ownership, and community items only on their own university', async () => {
    await communityItem('c_ana', TENANT_ID, ana.userId);
    const res = await req<platform.ShopResponse>(null, 'GET', '/api/v1/shop');
    expect(res.status).toBe(200);
    expect(res.body.items.map((i) => i.id).sort()).toEqual(shelf().map((i) => i.id).sort());
    for (const item of res.body.items) expect(item).not.toHaveProperty('owned');
    expect((await shop(null, GAME_HOST)).map((i) => i.id)).toContain('c_ana');
  });

  it('drops an item when its time is up or it is taken down', async () => {
    world.clock.now += 3 * DAY;
    await prisma.item.update({ where: { id: 'owl' }, data: { status: 'removed' } });
    const ids = (await shop(ana)).map((i) => i.id);
    expect(ids).not.toContain('snow');
    expect(ids).not.toContain('owl');
    expect(ids).toContain('hat');
  });
});

describe('the locker', () => {
  it('holds what a player owns, by kind and newest first, with how each was obtained', async () => {
    await give(ana, 1000);
    for (const id of ['hat', 'owl', 'gift']) expect((await buy(ana, id)).status).toBe(201);
    await platformRepo.economy.grant(ana.userId, 'frm_ringleader', 'reward', 'referral:3');
    const mine = await locker(ana);
    expect(Object.keys(mine.items).sort()).toEqual([...art.ITEM_KINDS].sort());
    expect(mine.items.title.map((i) => i.id)).toEqual(['gift', 'owl']);
    expect(mine.items.banner).toMatchObject([{ id: 'hat', name: 'Hat', rarity: 'common', art: PIXELS, source: 'purchase', slot: 'banner' }]);
    expect(mine.items.frame).toMatchObject([{ id: 'frm_ringleader', source: 'reward' }]);
    expect(Number.isNaN(Date.parse(mine.items.banner[0]?.at ?? ''))).toBe(false);
    expect(mine.equipped).toEqual({});
    expect(mine.card).toEqual(bare(ana, 'ana'));
    expect((await req(null, 'GET', '/api/v1/locker')).status).toBe(401);
    expect(Object.values((await locker(ben)).items).flat()).toEqual([]);
  });

  it('wears only what the player owns, in the slot it is made for', async () => {
    await give(ana, 1000);
    await give(ben, 1000);
    for (const id of ['hat', 'ring', 'bolt']) await buy(ana, id);
    await buy(ben, 'owl');
    expect((await wear(null, 'banner', 'hat')).status).toBe(401);
    expect((await wear(ana, 'title', 'owl')).status).toBe(404); // it is ben's
    expect((await wear(ana, 'banner', 'no-such-item')).status).toBe(404);
    expect((await wear(ana, 'banner', 'ring')).status).toBe(422); // a frame is not a banner
    expect((await wear(ana, 'frame', 'bolt')).status).toBe(422); // an emblem is flown by a guild, not worn
    expect((await wear(ana, 'hands', 'hat')).status).toBe(404);
    expect((await wear(ana, 'banner')).status).toBe(422);
    expect((await wear(ana, 'banner', 7)).status).toBe(422);
    expect((await locker(ana)).equipped).toEqual({});

    const worn = await wear(ana, 'banner', 'hat');
    expect(worn.status).toBe(200);
    expect(worn.body.equipped).toEqual({ banner: 'hat' });
    expect(worn.body.banner).toEqual(PIXELS);
    expect(worn.body.card).toEqual(bare(ana, 'ana'));
    expect(worn.body.items.banner[0]).toMatchObject({ id: 'hat', equipped: 'banner' });
  });

  it('shows what is worn on the account card and on the profile, on every host', async () => {
    await give(ana, 1000);
    const outfit = [['frame', 'ring'], ['banner', 'sky'], ['title', 'owl'], ['quad.reticle', 'aim']] as const;
    for (const [slot, itemId] of outfit) {
      expect((await buy(ana, itemId)).status).toBe(201);
      expect((await wear(ana, slot, itemId)).status).toBe(200);
    }
    const card = { ...bare(ana, 'ana'), frame: GLOW, title: 'Night owl' };
    expect((await account(ana)).body.card).toEqual(card);
    const seen = await req<platform.PlayerProfile>(ben, 'GET', '/api/v1/players/ana');
    expect(seen.body.card).toEqual(card);
    expect(seen.body.banner).toEqual(WAVES);
    // One account across games: the same card and the same locker on a game's own host.
    expect((await account(ana, GAME_HOST)).body.card).toEqual(card);
    const there = await req<platform.LockerResponse>(ana, 'GET', '/api/v1/locker', undefined, { host: GAME_HOST });
    expect(there.body.equipped).toEqual(Object.fromEntries(outfit));
    expect(there.body.banner).toEqual(WAVES);
  });

  it('takes an item off, and a slot holds one item at a time', async () => {
    await give(ana, 1000);
    await buy(ana, 'hat');
    await buy(ana, 'cap');
    await wear(ana, 'banner', 'hat');
    expect((await wear(ana, 'banner', 'cap')).body.equipped).toEqual({ banner: 'cap' });
    const off = await takeOff(ana, 'banner');
    expect(off.status).toBe(200);
    expect(off.body.equipped).toEqual({});
    expect(off.body.card).toEqual(bare(ana, 'ana'));
    expect((await account(ana)).body.card).toEqual(bare(ana, 'ana'));
    expect((await takeOff(ana, 'banner')).status).toBe(200); // nothing on is not an error
    expect((await takeOff(ana, 'hands')).status).toBe(404);
    expect((await takeOff(null, 'banner')).status).toBe(401);
    expect((await locker(ana)).items.banner).toHaveLength(2); // taking off is not giving up
  });

  it('stops showing an item that moderation took down', async () => {
    await give(ana, 1000);
    await buy(ana, 'hat');
    await wear(ana, 'banner', 'hat');
    await prisma.item.update({ where: { id: 'hat' }, data: { status: 'removed' } });
    expect((await account(ana)).body.card).toEqual(bare(ana, 'ana'));
    expect((await req<platform.PlayerProfile>(ben, 'GET', '/api/v1/players/ana')).body.card).toEqual(bare(ana, 'ana'));
    const mine = await locker(ana);
    expect(mine.items.banner).toEqual([]);
    expect(mine.equipped).toEqual({});
    expect((await wear(ana, 'banner', 'hat')).status).toBe(404);
  });

  it('keeps what is owned and worn across sessions and restarts', async () => {
    await give(ana, 1000);
    await buy(ana, 'hat');
    await wear(ana, 'banner', 'hat');
    const at = world.clock.now;
    await world.app.close();
    world = await makeWorld({ sessionTtlSeconds: WEEK_SECONDS });
    world.clock.now = at;
    const back = await signIn(world, 'ana', { email: ana.email });
    expect(back.userId).toBe(ana.userId);
    expect((await locker(back)).equipped).toEqual({ banner: 'hat' });
    expect(await balance(back)).toBe(900);
  });
});

describe('the wallet', () => {
  it('shows the balance, what playing earned today against the cap, and how to earn', async () => {
    await open({ quad: { placement: 7, firstOfDay: 11, dailyCap: 90 } });
    await give(ana, 40);
    for (const x of [1, 2]) expect(await place(world, ana, x, 1)).toBe(201);
    expect(await wallet(ana)).toEqual({
      balance: 65,
      lifetimeEarned: 65,
      // A grant is not play: only the 7 + 11 + 7 count toward the day.
      today: { earned: 25, cap: 90, resetsAt: new Date(world.clock.now + DAY / 2).toISOString() },
      earn: [
        { id: 'quad.place', label: 'Place a pixel on Quad', tickets: 7 },
        { id: 'quad.first_of_day', label: 'First pixel of the day on Quad', tickets: 11 },
      ],
    });
    expect((await req(null, 'GET', '/api/v1/wallet')).status).toBe(401);
  });

  it("pages through the whole history, newest first, and only ever the caller's own", async () => {
    for (let i = 1; i <= 7; i++) await give(ana, i * 10);
    await give(ben, 999);
    await buy(ana, 'hat');
    const walk = async (limit: number): Promise<platform.LedgerLine[][]> => {
      const pages: platform.LedgerLine[][] = [];
      let before = '';
      for (let guard = 0; guard < 10; guard++) {
        const res = await history(ana, `?limit=${limit}${before}`);
        expect(res.status).toBe(200);
        expect(res.body.page.limit).toBe(limit);
        pages.push([...res.body.data]);
        if (res.body.page.nextCursor === null) break;
        before = `&before=${encodeURIComponent(res.body.page.nextCursor)}`;
      }
      return pages;
    };
    const pages = await walk(3);
    expect(pages.map((p) => p.length)).toEqual([3, 3, 2]);
    const all = pages.flat();
    const stored = await prisma.ledgerEntry.findMany({ where: { userId: ana.userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
    expect(all.map((l) => l.id)).toEqual(stored.map((e) => e.id));
    expect(all.map((l) => l.amount)).toEqual([-100, 70, 60, 50, 40, 30, 20, 10]);
    expect(all.map((l) => l.balance)).toEqual([180, 280, 210, 150, 100, 60, 30, 10]);
    expect(all[0]).toEqual({ id: expect.any(String), amount: -100, balance: 180, kind: 'shop.purchase', memo: 'Hat', at: expect.any(String) });
    // A page that ends exactly at the end says so.
    expect((await walk(4)).map((p) => p.length)).toEqual([4, 4]);

    expect((await history(ana)).body.page).toEqual({ nextCursor: null, limit: 20 });
    expect((await history(ana, '?limit=9999')).body.page.limit).toBe(50);
    expect((await history(ana, '?before=not-a-cursor')).status).toBe(422);
    expect((await history(null)).status).toBe(401);
    // A cursor made from another player's line is no way into their ledger.
    const bens = (await history(ben)).body.data;
    expect(bens.map((l) => l.amount)).toEqual([999]);
    const peek = await history(ana, `?before=${encodeURIComponent(`${new Date(Date.parse(bens[0]?.at ?? '') + 1).toISOString()}|${bens[0]?.id ?? ''}`)}`);
    expect(peek.status).toBe(200);
    expect(peek.body.data.map((l) => l.amount)).not.toContain(999);
  });
});

describe('staff', () => {
  let dean: Player;
  let moe: Player;
  beforeEach(async () => {
    dean = await signIn(world, 'dean');
    moe = await signIn(world, 'moe');
    await promote(dean, 'admin');
    await promote(moe, 'moderator');
  });

  const adjust = (by: Player | null, input: unknown, key: string | null = `adjust-${++keys}`) =>
    req<platform.AdjustTicketsResponse>(by, 'POST', '/api/v1/staff/tickets', input, key === null ? {} : { 'idempotency-key': key });
  const refund = (by: Player | null, input: unknown) => req<platform.RefundItemResponse>(by, 'POST', '/api/v1/staff/refunds', input);
  const ledgerOf = (by: Player | null, handle: string) => req<platform.StaffLedgerResponse>(by, 'GET', `/api/v1/staff/ledger?handle=${handle}`);

  it('is for admins only', async () => {
    await give(ana, 500);
    await buy(ana, 'hat');
    for (const [who, status] of [[null, 401], [ben, 403], [moe, 403]] as const) {
      expect((await adjust(who, { handle: 'ana', delta: 50, reason: 'Because' })).status).toBe(status);
      expect((await refund(who, { handle: 'ana', itemId: 'hat', reason: 'Because' })).status).toBe(status);
      expect((await ledgerOf(who, 'ana')).status).toBe(status);
    }
    expect(await balance(ana)).toBe(400);
    expect((await locker(ana)).items.banner).toHaveLength(1);
  });

  it('adjusts a balance either way, on the record, and never below zero', async () => {
    const up = await adjust(dean, { handle: 'ana', delta: 120, reason: 'Make-good for the outage' });
    expect(up.status).toBe(200);
    expect(up.body).toEqual({ handle: 'ana', delta: 120, balance: 120 });
    expect((await adjust(dean, { handle: '@Ana', delta: -20, reason: 'Duplicate grant' })).body).toEqual({ handle: 'ana', delta: -20, balance: 100 });
    const over = await adjust(dean, { handle: 'ana', delta: -101, reason: 'Too much' });
    expect(over.status).toBe(409);
    expect(over.body.error?.details).toEqual({ balance: 100 });
    expect(await balance(ana)).toBe(100);

    const entries = await prisma.ledgerEntry.findMany({ where: { userId: ana.userId }, orderBy: { createdAt: 'asc' } });
    expect(entries.map((e) => [e.kind, e.delta, e.refType, e.refId, e.memo])).toEqual([
      ['adjustment', 120, 'staff', dean.userId, 'Make-good for the outage'],
      ['adjustment', -20, 'staff', dean.userId, 'Duplicate grant'],
    ]);
    // The player sees the reason, not who.
    const mine = await history(ana);
    expect(mine.body.data[0]).toEqual({ id: expect.any(String), amount: -20, balance: 100, kind: 'adjustment', memo: 'Duplicate grant', at: expect.any(String) });
    expect(mine.raw).not.toContain('dean');
    // Support sees who.
    const support = await ledgerOf(dean, 'ana');
    expect(support.body).toMatchObject({ handle: 'ana', balance: 100, lifetimeEarned: 120, page: { nextCursor: null, limit: 20 } });
    expect(support.body.data.map((l) => [l.kind, l.amount, l.by])).toEqual([['adjustment', -20, 'dean'], ['adjustment', 120, 'dean']]);
  });

  it('adjusts once per key, and only on a sound request', async () => {
    const first = await adjust(dean, { handle: 'ana', delta: 50, reason: 'Welcome' }, 'once');
    const again = await adjust(dean, { handle: 'ana', delta: 50, reason: 'Welcome' }, 'once');
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.body).toEqual(first.body);
    expect(await balance(ana)).toBe(50);
    expect((await adjust(dean, { handle: 'ana', delta: 50, reason: 'No key' }, null)).status).toBe(422);
    const unsound = [
      { handle: 'ana', delta: 0, reason: 'Nothing' },
      { handle: 'ana', delta: 1.5, reason: 'Half a ticket' },
      { handle: 'ana', delta: '5', reason: 'A string' },
      { handle: 'ana', delta: 100_001, reason: 'Too large' },
      { handle: 'ana', delta: 5 },
      { handle: 'ana', delta: 5, reason: '   ' },
      { delta: 5, reason: 'For nobody' },
    ];
    for (const input of unsound) expect((await adjust(dean, input)).status, JSON.stringify(input)).toBe(422);
    await outsider('zed');
    for (const handle of ['nobody', 'zed']) expect((await adjust(dean, { handle, delta: 5, reason: 'Not ours' })).status).toBe(404);
    expect(await balance(ana)).toBe(50);
    expect((await ledgerOf(dean, 'zed')).status).toBe(404);
  });

  it('refunds a purchase once: the item comes off and goes back, the tickets return', async () => {
    await give(ana, 500);
    await buy(ana, 'hat', 'first-buy');
    await wear(ana, 'banner', 'hat');
    const input = { handle: 'ana', itemId: 'hat', reason: 'Bought by mistake' };
    const both = await Promise.all([refund(dean, input), refund(dean, input)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(both.find((r) => r.status === 200)?.body).toEqual({ handle: 'ana', itemId: 'hat', refunded: 100, balance: 500 });
    expect((await refund(dean, input)).status).toBe(404);
    expect(await balance(ana)).toBe(500);

    const mine = await locker(ana);
    expect(mine.items.banner).toEqual([]);
    expect(mine.equipped).toEqual({});
    expect(mine.card).toEqual(bare(ana, 'ana'));
    expect((await history(ana)).body.data[0]).toMatchObject({ kind: 'shop.refund', amount: 100, balance: 500, memo: 'Hat: Bought by mistake' });
    // Support sees which item a purchase line bought, so a refund can name it.
    expect((await ledgerOf(dean, 'ana')).body.data.slice(0, 2)).toMatchObject([{ kind: 'shop.refund', by: 'dean' }, { kind: 'shop.purchase', itemId: 'hat' }]);

    // The old purchase is spent: its key cannot bring the item back for nothing.
    const replay = await buy(ana, 'hat', 'first-buy');
    expect([replay.status, reason(replay)]).toEqual([409, 'refunded']);
    expect((await locker(ana)).items.banner).toEqual([]);
    // Buying again is a new purchase: charged again, and refundable again.
    expect((await buy(ana, 'hat', 'second-buy')).body).toEqual({ itemId: 'hat', price: 100, balance: 400 });
    expect((await refund(dean, { ...input, reason: 'Again' })).body).toMatchObject({ refunded: 100, balance: 500 });
  });

  it('puts a refunded limited item back on the shelf', async () => {
    await give(ana, 500);
    await buy(ana, 'rare3');
    expect((await shop(ben)).find((i) => i.id === 'rare3')?.left).toBe(2);
    expect((await refund(dean, { handle: 'ana', itemId: 'rare3', reason: 'Changed their mind' })).status).toBe(200);
    expect((await shop(ben)).find((i) => i.id === 'rare3')?.left).toBe(3);
  });

  it('refuses to refund what was not bought', async () => {
    await platformRepo.economy.grant(ana.userId, 'frm_ringleader', 'reward', 'referral:3');
    await buy(ana, 'gift');
    const reward = await refund(dean, { handle: 'ana', itemId: 'frm_ringleader', reason: 'Not a purchase' });
    expect([reward.status, reason(reward)]).toEqual([409, 'not_bought']);
    const free = await refund(dean, { handle: 'ana', itemId: 'gift', reason: 'Cost nothing' });
    expect([free.status, reason(free)]).toEqual([409, 'nothing_paid']);
    for (const itemId of ['hat', 'no-such-item']) expect((await refund(dean, { handle: 'ana', itemId, reason: 'Never theirs' })).status).toBe(404);
    expect((await refund(dean, { handle: 'nobody', itemId: 'hat', reason: 'No such player' })).status).toBe(404);
    expect((await refund(dean, { handle: 'ana', itemId: 'gift' })).status).toBe(422);
    expect((await locker(ana)).items.frame).toHaveLength(1);
    expect(await balance(ana)).toBe(0);
  });

  it('commits an adjustment and its record together, or neither', async () => {
    // A record that cannot be written (no such staff member) takes the adjustment down with it.
    const broken = { tenantId: TENANT_ID, actorId: 'usr_missing', action: 'tickets.adjust', targetType: 'player', targetId: ana.userId };
    const input = { userId: ana.userId, delta: 50, kind: 'adjustment', idempotencyKey: 'adjust:atomic', refType: 'staff', refId: dean.userId, memo: 'Test' };
    await expect(platformRepo.economy.apply(input, undefined, new Date(), broken)).rejects.toThrow();
    expect(await balance(ana)).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'adjustment' } })).toBe(0);

    expect((await adjust(dean, { handle: 'ana', delta: 50, reason: 'Make-good' })).status).toBe(200);
    expect(await prisma.staffAction.findMany({ where: { action: 'tickets.adjust' }, select: { tenantId: true, actorId: true } })).toEqual([{ tenantId: TENANT_ID, actorId: dean.userId }]);
  });
});

describe('the catalog', () => {
  it('goes on the shelves from the code, again and again, and retires what leaves it', async () => {
    await give(ana, 500);
    await buy(ana, 'hat');
    // An item that leaves the list is retired: off the shelves, still its owner's to wear.
    await platformRepo.economy.syncCatalog(shelf().filter((i) => i.id !== 'hat'));
    expect((await shop(ana)).map((i) => i.id)).not.toContain('hat');
    expect((await buy(ben, 'hat')).status).toBe(410);
    expect((await wear(ana, 'banner', 'hat')).status).toBe(200);

    await platformRepo.economy.syncCatalog(CATALOG);
    await platformRepo.economy.syncCatalog(CATALOG);
    const onSale = CATALOG.filter((i) => !art.isShelved(i.kind) && !DROPS.includes(i.id) && (!i.availableFrom || Date.parse(i.availableFrom) <= world.clock.now) && (!i.availableUntil || Date.parse(i.availableUntil) > world.clock.now));
    expect((await shop(null)).map((i) => i.id).sort()).toEqual(onSale.map((i) => i.id).sort());
    expect((await locker(ana)).equipped).toEqual({ banner: 'hat' });
  });
});

describe('payments', () => {
  it('do not exist: tickets cannot be bought, cashed out or sent to someone', async () => {
    await give(ana, 100);
    const guesses = ['wallet', 'wallet/deposit', 'wallet/topup', 'wallet/withdraw', 'wallet/transfer', 'tickets', 'tickets/buy', 'payments', 'checkout', 'shop/checkout'];
    for (const path of guesses) {
      expect((await req(ana, 'POST', `/api/v1/${path}`, { amount: 1000, tickets: 1000, to: 'ben' })).status, path).toBe(404);
    }
    expect(await balance(ana)).toBe(100);
    expect(await balance(ben)).toBe(0);
  });
});
