// What a shop's register sold with its Afterclass discount (docs/SPONSORS.md §16), through the real app,
// database and Square client, against a Square that lives in the test.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { planTokenHash } from '../platform/sponsor-plans.js';
import { FakeSquare, type FakeOrder } from './fake-square.js';
import { PLATFORM_HOST, call, makeWorld, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-02-10T18:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TOKEN = 'k'.repeat(43);
const US = 'DISC_AFTERCLASS';

let world: World;
let square: FakeSquare;
let dean: Player;
let ana: Player;
let shopId: string;

const iso = (ms: number): string => new Date(world.clock.now + ms).toISOString();
const base = `/api/v1/partners/plan/${TOKEN}`;
const view = async (): Promise<platform.ShopPlanResponse> => (await call<platform.ShopPlanResponse>(world, null, 'GET', base)).body;
const month = async (): Promise<platform.ShopMonth | undefined> => (await view()).months[0];
const pass = (): Promise<void> => (world.app as unknown as { runRegisters: () => Promise<void> }).runRegisters();
const later = async (ms: number): Promise<void> => { world.clock.now += ms; await pass(); };
const sale = (id: string, total: number, over: Partial<FakeOrder> = {}): FakeOrder => ({ id, closedAt: iso(0), total, discounts: [US], ...over });

async function start(): Promise<{ state: string; cookie: string }> {
  const res = await world.app.inject({ method: 'POST', url: `${base}/register`, headers: { host: PLATFORM_HOST, 'content-type': 'application/json' }, payload: '{}' });
  expect(res.statusCode, res.body).toBe(200);
  const url = new URL(res.json<{ url: string }>().url);
  expect(url.origin + url.pathname).toBe('https://connect.squareupsandbox.com/oauth2/authorize');
  expect(url.searchParams.get('scope')).toBe('ORDERS_READ ITEMS_READ MERCHANT_PROFILE_READ');
  const set = res.cookies.find((c) => c.name === 'ac_register');
  expect(set).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api/v1/partners/register' });
  return { state: url.searchParams.get('state') ?? '', cookie: `ac_register=${set?.value}` };
}
const comeBack = async (query: Record<string, string>, cookie: string): Promise<string> => {
  const res = await world.app.inject({ method: 'GET', url: `/api/v1/partners/register/callback?${new URLSearchParams(query)}`, headers: { host: PLATFORM_HOST, cookie } });
  expect(res.statusCode).toBe(303);
  return String(res.headers['location']);
};
async function connect(): Promise<void> {
  const { state, cookie } = await start();
  expect(await comeBack({ state, code: square.code() }, cookie)).toBe(`/partners/plan/${TOKEN}?register=on`);
}

async function fresh(over: { registers?: false } = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  square = new FakeSquare();
  square.discounts = [{ id: US, name: 'Afterclass' }, { id: 'DISC_STAFF', name: 'Staff meal' }];
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 24 * 3600, ...(over.registers === false ? {} : { registers: square.registers() }) });
  square.now = () => new Date(world.clock.now);
  dean = await signIn(world, 'dean');
  ana = await signIn(world, 'ana');
  await promote(dean, 'admin');
  const tenantId = 'ten_rutgers';
  const now = new Date(world.clock.now);
  shopId = (await prisma.sponsor.create({ data: { name: 'Griddle House', category: 'food', createdByUserId: dean.userId } })).id;
  await prisma.sponsorPlan.create({ data: { sponsorId: shopId, tenantId, interval: 'month', status: 'active', stripeSubscriptionId: 'sub_made_up', amountCents: 4900, currency: 'usd', startedAt: now, liveUntil: new Date(now.getTime() + 60 * DAY), periodEnd: new Date(now.getTime() + 60 * DAY), manageHash: planTokenHash(TOKEN), createdAt: now, createdByUserId: dean.userId, updatedAt: now } });
}

beforeEach(() => fresh());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('connecting a register', () => {
  it('REGISTER-1: one yes at Square connects it, and its tokens are stored encrypted and shown nowhere', async () => {
    expect(await view()).toMatchObject({ register: { kind: 'square', state: 'off' }, months: [{ month: '2027-02', activated: 0, sales: null }] });
    await connect();
    expect(await view()).toMatchObject({ register: { kind: 'square', state: 'on' }, months: [{ sales: { orders: 0, cents: 0, source: 'register' } }] });
    const row = await prisma.sponsorRegister.findUniqueOrThrow({ where: { sponsorId: shopId } });
    expect(row.accessToken).toMatch(/^v1\.t1\./);
    expect(row.refreshToken).toMatch(/^v1\.t1\./);
    const said = JSON.stringify(await view()) + JSON.stringify(row);
    for (const secret of square.issued) expect(said).not.toContain(secret);
  });

  it('REGISTER-2: only the browser that asked can finish it, with the answer to its own question', async () => {
    const { state, cookie } = await start();
    expect(await comeBack({ state, code: square.code() }, '')).toBe('/partners');
    expect(await comeBack({ state: `${state}x`, code: square.code() }, cookie)).toBe('/partners');
    expect(await comeBack({ code: square.code() }, 'ac_register=')).toBe('/partners');
    expect(await comeBack({ state, code: square.code() }, `ac_register=${state}.${'z'.repeat(43)}`)).toBe('/partners');
    expect(await prisma.sponsorRegister.count()).toBe(0);
    expect(await comeBack({ state, error: 'access_denied' }, cookie)).toContain('?register=no');
    expect(await comeBack({ state, code: 'made_up' }, cookie)).toContain('?register=failed');
    expect(await prisma.sponsorRegister.count()).toBe(0);
  });

  it('REGISTER-3: a plan that is not running connects nothing, and with no Square app set up nothing is offered', async () => {
    await prisma.sponsorPlan.updateMany({ data: { status: 'ended', endedAt: new Date(world.clock.now) } });
    expect((await call(world, null, 'POST', `${base}/register`, {})).status).toBe(409);
    await fresh({ registers: false });
    expect((await view()).register).toBeNull();
    expect((await call(world, null, 'POST', `${base}/register`, {})).status).toBe(503);
  });

  it('REGISTER-4: disconnecting ends it at Square, forgets the tokens and keeps the sales', async () => {
    await connect();
    world.clock.now += HOUR;
    square.orders = [sale('o1', 1500)];
    await pass();
    const res = await call<platform.ShopPlanResponse>(world, null, 'POST', `${base}/register/disconnect`, {});
    expect(res.body).toMatchObject({ register: { state: 'off' }, months: [{ sales: { orders: 1, cents: 1500 } }] });
    expect(square.revoked).toHaveLength(1);
    expect(await prisma.sponsorRegister.count()).toBe(0);
  });

  it('REGISTER-5: the sign-in is dropped by itself once the plan is over', async () => {
    await connect();
    await prisma.sponsorPlan.updateMany({ data: { status: 'ended', endedAt: new Date(world.clock.now) } });
    await pass();
    expect(await prisma.sponsorRegister.count()).toBe(1);
    await later(61 * DAY);
    expect(await prisma.sponsorRegister.count()).toBe(0);
  });
});

describe('counting its sales', () => {
  it('REGISTER-6: counts finished orders with the discount, before tax and tip, once however often they are read', async () => {
    await connect();
    world.clock.now += HOUR;
    square.orders = [
      sale('o1', 2160, { tax: 133, tip: 300 }), sale('o2', 1200), sale('o3', 900, { discounts: ['DISC_STAFF'] }),
      sale('o4', 5000, { discounts: [] }), sale('o5', 700, { state: 'OPEN' }), sale('old', 800, { closedAt: iso(-2 * DAY), updatedAt: iso(0) }),
    ];
    await pass();
    const want = { orders: 2, cents: 1727 + 1200, source: 'register' };
    expect((await month())?.sales).toEqual(want);
    // The next reads go an hour back over the same orders.
    await later(16 * 60_000);
    await later(16 * 60_000);
    expect((await month())?.sales).toEqual(want);
  });

  it('REGISTER-7: an order that shows up late is still counted, and every location and page is read', async () => {
    square.locations = Array.from({ length: 12 }, (_, i) => `L${i + 1}`);
    await connect();
    await later(HOUR);
    square.orders = [
      ...Array.from({ length: 5 }, (_, i) => sale(`p${i}`, 1000)), sale('far', 1000, { location: 'L12' }),
      // Closed while the register was offline; Square learns of it 40 minutes on.
      sale('late', 1000, { closedAt: iso(-30 * 60_000), updatedAt: iso(-20 * 60_000) }),
    ];
    await later(16 * 60_000);
    expect((await month())?.sales).toMatchObject({ orders: 7, cents: 7000 });
  });

  it('REGISTER-8: a return comes off once, whole or in part, and one of an order that is not ours changes nothing', async () => {
    await connect();
    world.clock.now += HOUR;
    square.orders = [sale('o1', 2000), sale('o2', 1500)];
    await pass();
    square.orders.push(
      { id: 'r1', closedAt: iso(HOUR), total: 0, returns: { from: 'o1', total: 540, tax: 40 } },
      { id: 'r2', closedAt: iso(HOUR), total: 0, returns: { from: 'o2', total: 1500 } },
      { id: 'r3', closedAt: iso(HOUR), total: 0, returns: { from: 'someone_elses', total: 9900 } },
    );
    await later(HOUR);
    await later(16 * 60_000);
    expect((await month())?.sales).toEqual({ orders: 1, cents: 1500, source: 'register' });
  });

  it('REGISTER-9: without a discount named Afterclass the page says so, and it is picked up once made, or made again', async () => {
    square.discounts = [];
    await connect();
    expect(await view()).toMatchObject({ register: { state: 'no_discount' }, months: [{ sales: null }] });
    square.discounts = [{ id: US, name: ' afterclass '.trim() }];
    world.clock.now += 15 * 60_000;
    square.orders = [sale('o1', 1000)];
    await pass();
    expect(await view()).toMatchObject({ register: { state: 'on' }, months: [{ sales: { orders: 1, cents: 1000 } }] });
    square.discounts = [{ id: 'DISC_AGAIN', name: 'Afterclass' }];
    world.clock.now += 15 * 60_000;
    square.orders.push(sale('o2', 1100, { discounts: ['DISC_AGAIN'] }), sale('o3', 1200));
    await pass();
    expect((await month())?.sales).toMatchObject({ orders: 3, cents: 3300 });
  });

  it('REGISTER-10: signed out at Square, the page asks to connect again; the same account back fills the gap', async () => {
    await connect();
    square.signOut();
    await later(HOUR);
    expect((await view()).register?.state).toBe('lost');
    world.clock.now += 3 * DAY;
    square.orders = [sale('gap', 1300, { closedAt: iso(-2 * DAY) }), sale('o1', 1000)];
    await connect();
    for (let i = 0; i < 5; i++) await pass();
    expect(await view()).toMatchObject({ register: { state: 'on' }, months: [{ sales: { orders: 2, cents: 2300 } }] });
  });

  it('REGISTER-11: Square being down loses nothing, and the 30-day access is renewed before it ends', async () => {
    await connect();
    square.down = 503;
    world.clock.now += HOUR;
    square.orders = [sale('o1', 1000)];
    await pass();
    expect((await view()).register?.state).toBe('on');
    square.down = null;
    await later(16 * 60_000);
    expect((await month())?.sales).toMatchObject({ orders: 1 });
    const before = (await prisma.sponsorRegister.findFirstOrThrow()).accessToken;
    await later(8 * DAY);
    expect((await prisma.sponsorRegister.findFirstOrThrow()).accessToken).not.toBe(before);
    expect(square.calls.filter((c) => c.body?.['grant_type'] === 'refresh_token')).toHaveLength(1);
  });

  it('REGISTER-12: a sale is filed under its campus day, so 11 PM on the last of the month stays in that month', async () => {
    world.clock.now = Date.parse('2027-02-28T22:00:00.000Z');
    await connect();
    world.clock.now = Date.parse('2027-03-01T04:30:00.000Z');
    square.orders = [sale('o1', 1000)];
    await pass();
    world.clock.now = Date.parse('2027-03-01T18:00:00.000Z');
    expect((await view()).months).toEqual([
      { month: '2027-03', activated: 0, sales: { orders: 0, cents: 0, source: 'register' } },
      { month: '2027-02', activated: 0, sales: { orders: 1, cents: 1000, source: 'register' } },
    ]);
  });
});

describe('the two numbers', () => {
  const total = (p: Player, payload: Record<string, unknown>) => call(world, p, 'POST', `/api/v1/staff/sponsors/${shopId}/register-total`, payload);
  const report = async (): Promise<readonly platform.SponsorMonth[]> => (await call<platform.SponsorReportResponse>(world, dean, 'GET', '/api/v1/staff/sponsor-report')).body.rows;

  it('REGISTER-13: activated and sold are kept apart: neither is ever added to, or made from, the other', async () => {
    await connect();
    const card = await prisma.sponsorPlacement.create({ data: { sponsorId: shopId, slot: 'feed', text: 'Pancakes', link: 'https://griddle.example.com', startsAt: new Date(world.clock.now), endsAt: new Date(world.clock.now + 30 * DAY), createdByUserId: dean.userId } });
    const { tenantId } = await prisma.sponsorPlan.findFirstOrThrow();
    await prisma.dailyCounter.create({ data: { day: new Date('2027-02-10'), tenantId, metric: 'coupon_redeem', key: card.id, n: 5 } });
    world.clock.now += HOUR;
    square.orders = [sale('o1', 1000), sale('o2', 1000)];
    await pass();
    expect(await month()).toEqual({ month: '2027-02', activated: 5, sales: { orders: 2, cents: 2000, source: 'register' } });
    expect((await report())[0]).toMatchObject({ redeemed: 5, sales: { orders: 2, cents: 2000, source: 'register' } });
    const csv = (await call(world, dean, 'GET', '/api/v1/staff/sponsor-report?format=csv')).raw;
    expect(csv).toContain('register_orders,register_dollars,register_counted_by');
    expect(csv).toContain(',5,0,0,2,20.00,register');
  });

  it('REGISTER-14: a shop on another register: an admin types in its month, and typing it again replaces it', async () => {
    expect((await total(ana, { month: '2027-01', orders: 9, cents: 12_000 })).status).toBe(403);
    for (const bad of [{ month: '2027-13', orders: 1, cents: 1 }, { month: '2027-03', orders: 1, cents: 1 }, { month: '2027-01', orders: 1.5, cents: 1 }, { month: '2027-01', orders: 0, cents: 5 }, { month: '2027-01', orders: -1, cents: 0 }]) {
      expect((await total(dean, bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect((await total(dean, { month: '2027-01', orders: 9, cents: 12_000 })).status).toBe(200);
    expect((await total(dean, { month: '2027-01', orders: 10, cents: 13_000 })).status).toBe(200);
    expect((await view()).months[1]).toEqual({ month: '2027-01', activated: 0, sales: { orders: 10, cents: 13_000, source: 'shop' } });
    // A month nothing else counted still has its row.
    expect(await report()).toEqual([expect.objectContaining({ month: '2027-01', redeemed: 0, sales: { orders: 10, cents: 13_000, source: 'shop' } })]);
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.register_total' } })).toBe(2);
  });

  it('REGISTER-15: a month the register counts is never typed over', async () => {
    expect((await total(dean, { month: '2027-02', orders: 3, cents: 3000 })).status).toBe(200);
    await connect();
    world.clock.now += HOUR;
    square.orders = [sale('o1', 1000)];
    await pass();
    expect((await month())?.sales).toEqual({ orders: 1, cents: 1000, source: 'register' });
    expect((await total(dean, { month: '2027-02', orders: 99, cents: 99_000 })).status).toBe(409);
    expect((await total(dean, { month: '2027-01', orders: 4, cents: 4000 })).status).toBe(200);
  });
});
