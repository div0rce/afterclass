// apps/api — what a shop's own register sold with its Afterclass discount (docs/SPONSORS.md §19).
//
//   POST /api/v1/partners/plan/:token/register             { url }: the register's own sign-in page.
//   GET  /api/v1/partners/register/callback                where the register sends the owner back.
//   POST /api/v1/partners/plan/:token/register/disconnect  signs us out there and forgets the sign-in.
//   POST /api/v1/staff/sponsors/:id/register-total         { month, orders, cents }: what a shop on another
//                                                          register counted itself, typed in by an admin.
//
// Reading is on our own clock: each pass asks for the orders that changed since the last one, an hour
// over, and stores each order once however often it is seen. Nothing here waits for, or believes, a
// message from the register, and nothing says which student an order was.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { PlanRow, RegisterRow } from '@quad/db';
import { decryptSecret, encryptSecret, type Keyring } from '../security/secrets.js';
import { body, fail, noStore, param, requireStaff } from './http.js';
import type { Platform } from './platform.js';
import { campusZone } from './streaks.js';
import { RegisterError, type RegisterReader, type RegisterTokens } from './square.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
export const REGISTER_READ_EVERY_MS = 15 * MINUTE;
/** Each read starts this far before the last one ended: an order can show up a little late. */
export const REGISTER_OVERLAP_MS = 60 * MINUTE;
/** The most one read covers, so a shop that was signed out for weeks is caught up a day at a time. */
const WINDOW_MS = DAY;
/** Square's access lasts 30 days. It is renewed once a week is gone, so three failed weeks lose nothing. */
const RENEW_BELOW_MS = 23 * DAY;
/** How long the last sales of a plan that is over are tried for while the register does not answer. */
const GIVE_UP_MS = 7 * DAY;
const PER_PASS = 20;
const COOKIE = 'ac_register';
const COOKIE_PATH = '/api/v1/partners/register';
const COOKIE_SECONDS = 600;

/** Registers a shop can connect here. Absent: none is offered, and typed-in totals still work. */
export interface Registers {
  readonly reader: RegisterReader;
  readonly ring: Keyring;
}

const same = (a: string, b: string): boolean => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const campusMonth = (at: Date, tenantId: string): string => contracts.localDay(at, campusZone(tenantId)).slice(0, 7);

const sealed = (ring: Keyring, t: RegisterTokens): { accessToken: string; refreshToken: string; tokenExpiresAt: Date } => ({
  accessToken: encryptSecret(ring, t.accessToken), refreshToken: encryptSecret(ring, t.refreshToken), tokenExpiresAt: t.expiresAt,
});

/** Where the shop stands with its register, or null when there is nothing to connect here. */
function registerView(platform: Platform, row: RegisterRow | null): contracts.ShopRegister | null {
  if (row) return { kind: row.kind, state: row.state === 'lost' ? 'lost' : row.discountIds.length === 0 ? 'no_discount' : 'on' };
  return platform.registers ? { kind: platform.registers.reader.kind, state: 'off' } : null;
}

/** The owner's two numbers for this campus month, and last month's when there were any. */
export async function shopMonths(platform: Platform, plan: PlanRow, now: Date): Promise<{ months: contracts.ShopMonth[]; register: contracts.ShopRegister | null }> {
  const month = campusMonth(now, plan.tenantId);
  const before = contracts.monthBefore(month);
  const since = `${before}-01`;
  const [counted, sold, row] = await Promise.all([
    platform.repo.sponsors.activated(plan.sponsor.id, since),
    platform.repo.registers.sales({ since, tenantId: null, sponsorId: plan.sponsor.id }),
    platform.repo.registers.get(plan.sponsor.id),
  ]);
  const register = registerView(platform, row);
  const view = (m: string): contracts.ShopMonth => {
    const s = sold.find((r) => r.month === m);
    // Connected and reading, with nothing yet this month: a real nought.
    const nought = register?.state === 'on' && m === month ? { orders: 0, cents: 0, source: 'register' as const } : null;
    return { month: m, activated: counted.get(m) ?? 0, sales: s ? { orders: s.orders, cents: s.cents, source: s.source } : nought };
  };
  const last = view(before);
  return { months: [view(month), ...(last.activated > 0 || last.sales ? [last] : [])], register };
}

/** Sign out at the register and forget the sign-in. Forgetting always happens: without the tokens nothing can be read. */
async function drop(platform: Platform, row: RegisterRow): Promise<void> {
  const { registers, repo } = platform;
  if (registers && registers.reader.kind === row.kind && row.state === 'on') {
    try {
      await registers.reader.revoke(decryptSecret(registers.ring, row.accessToken));
    } catch (err) {
      platform.warn('registers: a sign-in was forgotten here but could not be ended at the register', err);
    }
  }
  await repo.registers.disconnect(row.sponsorId);
}

/**
 * How far a shop's register is read: to now, or, once its plan is over, an hour past its end, when an
 * order closed in the last minutes has shown up too.
 */
const readUntil = (row: RegisterRow, now: Date): Date => (row.endsAt ? new Date(Math.min(now.getTime(), row.endsAt.getTime() + REGISTER_OVERLAP_MS)) : now);

/** Whether a register whose plan is over has nothing more to tell, or no way to tell it. */
const finished = (row: RegisterRow, endsAt: Date, now: Date): boolean =>
  row.state === 'lost' || row.readTo.getTime() >= endsAt.getTime() + REGISTER_OVERLAP_MS || now.getTime() >= endsAt.getTime() + GIVE_UP_MS;

/** One read of one shop's register. */
async function read(platform: Platform, { reader, ring }: Registers, start: RegisterRow): Promise<void> {
  const { registers } = platform.repo;
  const now = platform.now();
  let row = start;
  if (row.tokenExpiresAt.getTime() - now.getTime() < RENEW_BELOW_MS) {
    // Both tokens are written again, so a weekly renewal also moves them to the active key.
    const next = sealed(ring, await reader.refresh(decryptSecret(ring, row.refreshToken)));
    if (!(await registers.renew(row, next))) return;
    row = { ...row, ...next };
  }
  const token = decryptSecret(ring, row.accessToken);
  // Each discount it ever had counts, so one made again under the same name loses no sale.
  const discountIds = [...new Set([...row.discountIds, ...(await reader.discountIds(token))])];
  const until = readUntil(row, now);
  const to = new Date(Math.min(until.getTime(), row.readTo.getTime() + WINDOW_MS));
  const orders = discountIds.length === 0 ? [] : await reader.orders(token, new Date(row.readTo.getTime() - REGISTER_OVERLAP_MS), to);
  const ours = new Set(discountIds);
  // Two orders with one id in one read would be one row twice in one statement: the later one stands.
  const sales = new Map(orders.filter((o) => o.closedAt >= row.connectedAt && (!row.endsAt || o.closedAt < row.endsAt) && o.discountIds.some((d) => ours.has(d))).map((o) => [o.id, { orderId: o.id, day: contracts.localDay(o.closedAt, campusZone(row.tenantId)), cents: o.cents }]));
  const returns = new Map(orders.flatMap((o) => o.returns.map((r) => [`${r.orderId} ${o.id}`, { orderId: r.orderId, returnId: o.id, cents: r.cents }] as const)));
  const behind = to.getTime() < until.getTime();
  // The plan's end itself is not counted, so one that falls on a month's first moment leaves that month alone.
  const last = row.endsAt && row.endsAt <= to ? new Date(row.endsAt.getTime() - 1) : to;
  const months = [...new Set([row.readTo < last ? row.readTo : last, last].map((at) => campusMonth(at, row.tenantId)))];
  await registers.record(row, { discountIds, sales: [...sales.values()], returns: [...returns.values()], readTo: to, nextReadAt: behind ? now : new Date(now.getTime() + REGISTER_READ_EVERY_MS), months, caughtUp: !behind });
}

/** The listener's timed pass: read every register that is due, and forget those of shops whose plan is over once its last sales are in. */
export async function readRegisters(platform: Platform): Promise<void> {
  const { repo, registers } = platform;
  const now = platform.now();
  for (const row of await repo.registers.over(now)) if (!registers || !row.endsAt || finished(row, row.endsAt, now)) await drop(platform, row);
  if (!registers) return;
  for (const row of await repo.registers.due(now, PER_PASS)) {
    try {
      await read(platform, registers, row);
    } catch (err) {
      // One shop's trouble is that shop's alone. Signed out there: stop, and its page asks to connect again.
      if (err instanceof RegisterError && err.signedOut) await repo.registers.lost(row);
      else {
        platform.warn('registers: a read failed and will be tried again', err);
        await repo.registers.later(row, new Date(now.getTime() + REGISTER_READ_EVERY_MS));
      }
    }
  }
}

export interface RegisterRouteDeps {
  readonly cookieSecure: boolean;
  /** The plan a shop's address opens, or null after a 404 was sent (sponsor-plans.ts). */
  readonly shopPlan: (request: FastifyRequest, reply: FastifyReply) => Promise<{ plan: PlanRow; token: string } | null>;
  readonly planOf: (token: string) => Promise<PlanRow | null>;
  readonly view: (plan: PlanRow, now: Date) => Promise<contracts.ShopPlanResponse>;
}

export function makeRegisterRoutes(platform: Platform, deps: RegisterRouteDeps): FastifyPluginAsync {
  const { repo } = platform;
  const shopAct = { preHandler: platform.limit('shop-plan-act', 20, 600, 'ip') };
  const back = { preHandler: platform.limit('register-callback', 20, 600, 'ip') };
  const staffAct = { preHandler: platform.limit('staff-act', 60, 60) };

  return async (app) => {
    app.post('/api/v1/partners/plan/:token/register', shopAct, async (request, reply) => {
      const found = await deps.shopPlan(request, reply);
      if (!found) return reply;
      if (!platform.registers) return fail(reply, request, 503, 'INTERNAL', 'Connecting a register is not open yet.');
      if (found.plan.status === 'pending' || found.plan.status === 'ended') return fail(reply, request, 409, 'CONFLICT', 'Connect it once your plan is running.');
      const state = randomBytes(32).toString('base64url');
      // This browser alone can finish it: the answer has to come back with the state only its cookie holds,
      // so nobody can put their own register on a shop's page with a link. The cookie also says which page.
      void reply.setCookie(COOKIE, `${state}.${found.token}`, { httpOnly: true, secure: deps.cookieSecure, sameSite: 'lax', path: COOKIE_PATH, maxAge: COOKIE_SECONDS });
      noStore(reply);
      return reply.send({ url: platform.registers.reader.authorizeUrl(state) } satisfies contracts.PlanGoResponse);
    });

    app.get('/api/v1/partners/register/callback', back, async (request, reply) => {
      const [state = '', token = ''] = (request.cookies?.[COOKIE] ?? '').split('.');
      const query = (request.query ?? {}) as Record<string, unknown>;
      void reply.clearCookie(COOKIE, { path: COOKIE_PATH });
      noStore(reply);
      void reply.header('referrer-policy', 'no-referrer');
      const asked = typeof query['state'] === 'string' ? query['state'] : '';
      const plan = state && same(state, asked) && contracts.isPlanToken(token) ? await deps.planOf(token) : null;
      if (!plan) return reply.redirect('/partners', 303);
      const to = (said: 'on' | 'no' | 'failed' | 'taken'): FastifyReply => reply.redirect(`/partners/plan/${token}?register=${said}`, 303);
      const code = typeof query['code'] === 'string' ? query['code'] : '';
      if (!code) return to(query['error'] === 'access_denied' ? 'no' : 'failed');
      if (!platform.registers || plan.status === 'pending' || plan.status === 'ended') return to('failed');
      const { reader, ring } = platform.registers;
      try {
        const { merchantId, ...tokens } = await reader.exchange(code);
        // Not ended at the register: that would sign the other shop out too. These tokens are kept nowhere.
        if (await repo.registers.taken(reader.kind, merchantId, plan.sponsor.id)) return to('taken');
        const had = await repo.registers.get(plan.sponsor.id);
        // Another account in its place: the old one is signed out first.
        if (had && had.merchantId !== merchantId) await drop(platform, had);
        const now = platform.now();
        if (!(await repo.registers.connect({ sponsorId: plan.sponsor.id, tenantId: plan.tenantId, kind: reader.kind, merchantId, ...sealed(ring, tokens), now }))) return to('taken');
        // Read at once, so the page can say whether the discount is there.
        const row = await repo.registers.get(plan.sponsor.id);
        if (row) await read(platform, platform.registers, row).catch((err: unknown) => platform.warn('registers: the first read failed and will be tried again', err));
        return to('on');
      } catch (err) {
        if (!(err instanceof RegisterError)) throw err;
        platform.warn('registers: a sign-in could not be finished', err);
        return to('failed');
      }
    });

    app.post('/api/v1/partners/plan/:token/register/disconnect', shopAct, async (request, reply) => {
      const found = await deps.shopPlan(request, reply);
      if (!found) return reply;
      const row = await repo.registers.get(found.plan.sponsor.id);
      if (row) await drop(platform, row);
      noStore(reply);
      return reply.send(await deps.view(found.plan, platform.now()));
    });

    app.post('/api/v1/staff/sponsors/:id/register-total', staffAct, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const now = platform.now();
      const { month } = input;
      if (!contracts.isReportMonth(month) || month > campusMonth(now, account.tenantId)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a month that has started.');
      const total = contracts.readRegisterTotal(input);
      if (!total) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Give whole numbers: the orders and what they came to.');
      const sponsorId = param(request, 'id');
      const row = await repo.registers.get(sponsorId);
      if (row && month >= campusMonth(row.connectedAt, row.tenantId)) return fail(reply, request, 409, 'CONFLICT', `This shop's ${contracts.REGISTER_LABEL[row.kind]} is connected and counts that month itself.`);
      if (await repo.registers.counted(sponsorId, month)) return fail(reply, request, 409, 'CONFLICT', "This shop's own register counted that month.");
      if (!(await repo.registers.setTotal({ sponsorId, tenantId: account.tenantId, month, ...total, byUserId: account.userId, now }))) return fail(reply, request, 404, 'NOT_FOUND', 'No shop by that id.');
      return reply.send({ month, ...total });
    });
  };
}
