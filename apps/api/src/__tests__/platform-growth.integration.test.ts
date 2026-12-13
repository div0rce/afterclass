// Growth measurement (docs/ANALYTICS.md §13): what a visit and an invite-link open add to the counts
// (and that the counts name nobody), the campaign tags saved on a new account, and who may read the
// staff Growth report, for which campus.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { playDay } from '../platform/play.js';
import { PLATFORM_HOST, TENANT_ID, call, makeWorld, outsider, place, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let code: string;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld();
  ana = await signIn(world, 'ana');
  code = (await prisma.user.findUniqueOrThrow({ where: { id: ana.userId }, select: { referralCode: true } })).referralCode ?? '';
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const visit = (tags: Record<string, string>, cookie?: string, player: Player | null = null) =>
  call(world, player, 'POST', '/api/v1/visits', tags, cookie ? { cookie: player ? `${player.cookie}; ${cookie}` : cookie } : {});
const counters = () => prisma.dailyCounter.findMany({ orderBy: [{ metric: 'asc' }, { key: 'asc' }] });
const growth = (p: Player, qs = '') => call<platform.StaffGrowthResponse>(world, p, 'GET', `/api/v1/staff/growth${qs}`);

/** A sign-in from a browser carrying cookies, as the web app would send it. */
async function signUpWith(cookie: string, email: string): Promise<{ userId: string; setCookie: readonly string[] }> {
  const headers = { host: PLATFORM_HOST, 'content-type': 'application/json', cookie };
  const requested = await world.app.inject({ method: 'POST', url: '/api/v1/auth/verify/request', headers, payload: { email } });
  expect(requested.statusCode).toBe(202);
  const confirmed = await world.app.inject({ method: 'POST', url: '/api/v1/auth/verify/confirm', headers, payload: { token: world.mail.sent.at(-1)?.token } });
  expect(confirmed.statusCode).toBe(200);
  const raw = confirmed.headers['set-cookie'];
  const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  return { userId: user.id, setCookie: raw === undefined ? [] : Array.isArray(raw) ? raw : [raw] };
}

describe('a visit', () => {
  it('adds one to the day count for its campaign tags, and keeps nothing about the visitor', async () => {
    expect((await visit({ source: 'Instagram', medium: 'social', campaign: 'launch' })).status).toBe(204);
    await visit({ source: 'instagram', medium: 'social', campaign: 'launch' });
    await visit({});
    await visit({ source: 'someone@rutgers.edu' }); // not a tag: counted as direct, the text dropped
    const rows = await counters();
    expect(rows.map((r) => [r.tenantId, r.metric, r.key, r.n])).toEqual([
      ['', 'visit', 'direct', 2],
      ['', 'visit', 'instagram/social/launch', 2],
    ]);
    // The table has no column that could hold a person: only the day, campus, metric, key and count.
    expect(Object.keys(rows[0]!).sort()).toEqual(['day', 'key', 'metric', 'n', 'tenantId']);
  });

  it('counts a browser once until it closes, across every Afterclass host', async () => {
    const first = await visit({ source: 'instagram' });
    const set = first.setCookie.join('\n');
    expect(set).toMatch(/ac_visit=1;/);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).not.toMatch(/Max-Age|Expires/i); // gone when the browser closes
    await visit({}, 'ac_visit=1'); // e.g. the game host after "Play now" on afterclass.lol
    expect((await counters()).map((r) => [r.key, r.n])).toEqual([['instagram', 1]]);
  });

  it('is not counted for a player who is signed in', async () => {
    await visit({ source: 'instagram' }, undefined, ana);
    expect(await counters()).toEqual([]);
  });

  it('through an invite link counts one open of that link, at the inviter\'s campus', async () => {
    await visit({ source: 'invite', medium: 'link' }, `ac_ref=${code}.quad`);
    await visit({ source: 'invite', medium: 'link' }, `ac_ref=${code}`);
    // A later page in the same browser still carries the cookie but not the landing tag: no new open.
    await visit({}, `ac_ref=${code}`);
    // An unknown code counts no open.
    await visit({ source: 'invite' }, 'ac_ref=ZZZZZZZZZZ');
    const opens = (await counters()).filter((r) => r.metric === 'invite_open');
    expect(opens.map((r) => [r.tenantId, r.key, r.n])).toEqual([[TENANT_ID, code, 2]]);
  });

  it('counts survive a restart of the API', async () => {
    await visit({ source: 'tiktok' });
    await world.app.close();
    world = await makeWorld();
    await visit({ source: 'tiktok' });
    expect((await counters()).map((r) => [r.key, r.n])).toEqual([['tiktok', 2]]);
  });
});

describe('a share', () => {
  const share = (p: Player | null, surface: unknown) => call(world, p, 'POST', '/api/v1/shares', { surface });

  it('adds one to the day count for its surface, at the player\'s campus, and names nobody', async () => {
    expect((await share(ana, 'invite')).status).toBe(204);
    await share(ana, 'invite');
    await share(ana, 'session');
    const rows = (await counters()).filter((r) => r.metric === 'share');
    expect(rows.map((r) => [r.tenantId, r.key, r.n])).toEqual([[TENANT_ID, 'invite', 2], [TENANT_ID, 'session', 1]]);
    for (const r of rows) expect(JSON.stringify(r)).not.toContain(ana.userId);
  });

  it('is not counted for a synthetic load-test account', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    expect((await share(ana, 'session')).status).toBe(204);
    expect(await counters()).toEqual([]);
  });

  it('needs a signed-in player and a known surface', async () => {
    expect((await share(null, 'invite')).status).toBe(401);
    expect((await share(ana, 'someone@rutgers.edu')).status).toBe(422);
    expect((await share(ana, 'constructor')).status).toBe(422);
    expect(await counters()).toEqual([]);
  });

  it('shows in the staff Growth report as totals by surface', async () => {
    const ada = await signIn(world, 'ada');
    await promote(ada, 'admin');
    await share(ana, 'start');
    await share(ana, 'invite');
    expect((await growth(ada)).body.invites.shares).toEqual({ start: 1, invite: 1 });
  });
});

describe('a view', () => {
  const view = (p: Player | null, surface: unknown) => call(world, p, 'POST', '/api/v1/views', { surface });

  it('adds one to the day count for its surface, at the viewer\'s campus or none, and names nobody', async () => {
    expect((await view(null, 'home')).status).toBe(204);
    await view(ana, 'home');
    await view(ana, 'home');
    await view(ana, 'card.streak');
    const rows = (await counters()).filter((r) => r.metric === 'surface_view');
    expect(rows.map((r) => [r.tenantId, r.key, r.n]).sort()).toEqual([['', 'home', 1], [TENANT_ID, 'card.streak', 1], [TENANT_ID, 'home', 2]].sort());
    for (const r of rows) expect(JSON.stringify(r)).not.toContain(ana.userId);
  });

  it('is not counted for a synthetic load-test account', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    expect((await view(ana, 'home')).status).toBe(204);
    expect(await counters()).toEqual([]);
  });

  it('needs a known surface', async () => {
    expect((await view(null, '/u/ana')).status).toBe(422);
    expect((await view(ana, 'someone@rutgers.edu')).status).toBe(422);
    expect((await view(ana, 'constructor')).status).toBe(422);
    expect(await counters()).toEqual([]);
  });
});

describe('a new account', () => {
  it('keeps the campaign tags it arrived with, and the cookie is cleared', async () => {
    const { userId, setCookie } = await signUpWith('ac_src=instagram/social/launch', 'cam1@rutgers.edu');
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { signupSource: true, signupMedium: true, signupCampaign: true } }))
      .toEqual({ signupSource: 'instagram', signupMedium: 'social', signupCampaign: 'launch' });
    expect(setCookie.some((c) => /^ac_src=;/.test(c))).toBe(true);
  });

  it('records nothing from a junk cookie, and an existing account never gets tags', async () => {
    const junk = await signUpWith('ac_src=a b@c/d', 'cam2@rutgers.edu');
    const again = await signUpWith('ac_src=tiktok', 'cam2@rutgers.edu');
    expect(again.userId).toBe(junk.userId);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: junk.userId } })).signupSource).toBeNull();
  });
});

describe('the staff Growth report', () => {
  it('is for admins and the operator only', async () => {
    const mod = await signIn(world, 'moe');
    await promote(mod, 'moderator');
    expect((await call(world, null, 'GET', '/api/v1/staff/growth')).status).toBe(401);
    expect((await growth(ana)).status).toBe(403);
    expect((await growth(mod)).status).toBe(403);
  });

  it('shows a campus admin only their own campus, whatever they ask for', async () => {
    const ada = await signIn(world, 'ada');
    await promote(ada, 'admin');
    await outsider('olly'); // a sign-up at another university
    await visit({ source: 'instagram' });
    for (const qs of ['', '?campus=ten_other']) {
      const res = await growth(ada, qs);
      expect(res.status).toBe(200);
      expect(res.raw).not.toContain('@');
      expect(res.body.campus?.id).toBe(TENANT_ID);
      expect(res.body.campuses).toEqual([]);
      expect(res.body.funnel.signups).toBe(2); // ana and ada
      expect(res.body.funnel.visits).toBeNull(); // visits are not split by campus
    }
  });

  it('shows the operator every campus, or the one they pick', async () => {
    const op = await signIn(world, 'opal');
    await promote(op, 'operator');
    await outsider('olly');
    await visit({ source: 'instagram' });
    const every = await growth(op);
    expect(every.body.campus).toBeNull();
    expect(every.body.campuses.map((c) => c.id).sort()).toEqual(['ten_other', TENANT_ID]);
    expect(every.body.funnel.signups).toBe(3);
    expect(every.body.funnel.visits).toBe(1);
    const other = await growth(op, '?campus=ten_other');
    expect(other.body.campus).toEqual({ id: 'ten_other', title: 'Other U' });
    expect(other.body.funnel.signups).toBe(1);
  });

  it('follows an invite from the link to a first play', async () => {
    const ada = await signIn(world, 'ada');
    await promote(ada, 'admin');
    await visit({ source: 'invite' }, `ac_ref=${code}.quad`);
    const ben = await signIn(world, 'ben', { ref: `${code}.quad` });
    expect(await place(world, ben, 1, 1)).toBe(201);
    const { body, raw } = await growth(ada);
    expect(body.funnel.played).toMatchObject({ k: 1, n: 3, small: true });
    expect(body.invites).toMatchObject({ opens: 1, signups: 1, played: { k: 1, n: 1 } });
    expect(raw).not.toContain('ana'); // totals only: no inviter is named
    expect(body.sources.find((s) => s.source === 'invite')?.signups).toBe(1);
    // Everyone signed up today: no day 1 has ended, so no return is claimed.
    expect(body.funnel.d1).toMatchObject({ k: 0, n: 0, rate: null });
  });
});

describe('active players, release-week return and MRR (§13.5-§13.7)', () => {
  // Release weeks exist only once launch is set; this suite sets it and puts back what was there.
  const savedWeek1 = process.env['AFTERCLASS_WEEK1_AT'];
  beforeAll(() => {
    process.env['AFTERCLASS_WEEK1_AT'] = '2026-12-01T22:00:00.000Z';
  });
  afterAll(() => {
    if (savedWeek1 === undefined) delete process.env['AFTERCLASS_WEEK1_AT'];
    else process.env['AFTERCLASS_WEEK1_AT'] = savedWeek1;
  });

  it('a play files its campus day, with its first and last play', async () => {
    const at = new Date(world.clock.now);
    expect(await place(world, ana, 1, 1)).toBe(201);
    world.clock.now += 60_000;
    expect(await place(world, ana, 2, 2)).toBe(201);
    const rows = await prisma.activeDay.findMany({ where: { userId: ana.userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.day.toISOString().slice(0, 10)).toBe(playDay({ tenantId: TENANT_ID, at }));
    expect(rows[0]!.lastAt.getTime() - rows[0]!.firstAt.getTime()).toBe(60_000);
  });

  it('never counts a synthetic load-test account in any of them', async () => {
    const sy = await signIn(world, 'synth');
    await prisma.user.update({ where: { id: sy.userId }, data: { isSynthetic: true } });
    // Both play in release weeks 1 and 2 (Week 01 is 2026-12-01T22:00Z) and on the last ended day, and both subscribe.
    for (const userId of [ana.userId, sy.userId]) {
      for (const at of ['2026-12-02T15:00:00Z', '2026-12-10T15:00:00Z', '2026-12-15T15:00:00Z']) {
        await prisma.activeDay.create({ data: { tenantId: TENANT_ID, day: new Date(`${at.slice(0, 10)}T00:00:00Z`), userId, firstAt: new Date(at), lastAt: new Date(at) } });
      }
      await prisma.plusSubscription.create({
        data: { id: `sub_${userId}`, userId, customerId: `cus_${userId}`, status: 'active', currentPeriodStart: new Date('2026-12-01T00:00:00Z'), currentPeriodEnd: new Date('2027-01-01T00:00:00Z'), amountCents: 499, currency: 'usd' },
      });
    }
    world.clock.now = Date.parse('2026-12-16T12:00:00Z'); // week 2 has ended
    const op = await signIn(world, 'opal');
    await promote(op, 'operator');
    const ada = await signIn(world, 'ada');
    await promote(ada, 'admin');
    for (const viewer of [op, ada]) {
      const { body, raw } = await growth(viewer);
      expect(body.activity).toMatchObject({ day: '2026-12-15', dau: 1, wau: 1, mau: 1, stickiness: { k: 1, n: 1 } });
      const week1 = body.releaseReturns.find((w) => w.week === 1);
      expect(week1).toMatchObject({ active: 1, back: { k: 1, n: 1 } });
      expect(body.revenue).toEqual({ cents: { usd: 499 }, subscriptions: 1, unpriced: 0 });
      expect(raw).not.toContain(ana.userId); // counts only: the player key never leaves the API
    }
  });

  it('lists no release weeks before launch is set', async () => {
    const op = await signIn(world, 'opal');
    await promote(op, 'operator');
    process.env['AFTERCLASS_WEEK1_AT'] = '';
    try {
      expect((await growth(op)).body.releaseReturns).toEqual([]);
    } finally {
      process.env['AFTERCLASS_WEEK1_AT'] = '2026-12-01T22:00:00.000Z';
    }
  });
});
