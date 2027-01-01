// Push through the real app and database (docs/NOTIFICATIONS.md §14): nothing is asked, kept or sent
// without keys; the ask is refused until a first result; one browser's subscription is kept and moves
// with the phone; off is one request and every device; the settle sends each player who turned it on
// one push with their real score and placing, once, and never for an old day; a browser that is gone
// is forgotten; and the rows go with the account.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daily, push } from '@quad/core';
import type { PushOutcome, PushTargetKeys, PushTransport } from '../platform/push/transport.js';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'push-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ daily: { enabled: true } }));

// 10:00 on Tuesday Jan 19, 2027 in New York (the campus clock), and 01:00 the next two mornings.
// A game finished at 10:00 is told about at 09:30 the next morning (DUE).
const MORNING = '2027-01-19T15:00:00.000Z';
const NEXT_NIGHT = Date.parse('2027-01-20T06:00:00.000Z');
const NIGHT_AFTER = Date.parse('2027-01-21T06:00:00.000Z');
const DUE = Date.parse('2027-01-20T14:30:00.000Z');
const NAMES = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima', 'mike'];

/** A push service that keeps what it was handed, and answers as told. */
class CapturePush implements PushTransport {
  readonly publicKey = `B${'k'.repeat(86)}`;
  readonly sent: Array<{ endpoint: string; message: Record<string, string>; ttlSeconds: number; topic?: string }> = [];
  answer: (endpoint: string) => PushOutcome = () => 'sent';
  /** Runs as each push is handed over, before the answer: what the world looked like at that moment. */
  before: () => Promise<void> = async () => undefined;
  async send(target: PushTargetKeys, payload: string, options: { ttlSeconds: number; topic?: string }): Promise<PushOutcome> {
    await this.before();
    this.sent.push({ endpoint: target.endpoint, message: JSON.parse(payload) as Record<string, string>, ...options });
    return this.answer(target.endpoint);
  }
}

let world: World;
let service: CapturePush;
let staff: Player;
let logged: string[];

const device = (name: string): push.SubscribeCommand => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'A'.repeat(22) } });
const state = async (p: Player): Promise<push.PushState> => (await call<push.PushState>(world, p, 'GET', '/api/v1/push')).body;
const turnOn = (p: Player | null, command: unknown = device('one')) => call<push.PushState>(world, p, 'POST', '/api/v1/push', command as Record<string, unknown>);
const turnOff = (p: Player | null) => call<push.PushState>(world, p, 'DELETE', '/api/v1/push');
const counter = async (key: string): Promise<number> => (await prisma.dailyCounter.findMany({ where: { metric: 'app', key } })).reduce((sum, row) => sum + row.n, 0);

async function bank(days = 1): Promise<void> {
  const drafts: daily.DailyPromptDraft[] = [];
  for (let d = 0; d < days; d++) {
    for (let i = 0; i < 5; i++) drafts.push({ kind: i === 4 ? 'opinion' : 'fact', text: `Day ${d} prompt ${i}: name one`, answers: NAMES.map((n) => ({ label: `${n} station`, aliases: [n] })) });
  }
  const ids = await platformRepo.daily.createPrompts(TENANT_ID, drafts, staff.userId);
  for (const [i, id] of ids.entries()) await platformRepo.daily.setStatus(TENANT_ID, id, 'approved', staff.userId, new Date(Date.parse(MORNING) - 100_000 + i));
}

async function playDay(p: Player, answers: readonly string[]): Promise<void> {
  expect((await call(world, p, 'POST', '/api/v1/daily/start', {})).status).toBe(200);
  for (const [i, text] of answers.entries()) expect((await call(world, p, 'POST', '/api/v1/daily/answer', { position: i + 1, text })).status).toBe(200);
}
const ALL = ['alpha', 'alpha', 'alpha', 'alpha', 'alpha'];
const RARE = ['bravo', 'charlie', 'delta', 'echo', 'foxtrot'];

const settle = async (at = NEXT_NIGHT): Promise<void> => {
  world.clock.now = at;
  await world.app.runDaily?.();
};

/** The pass that runs once the players' own time has come round. */
const tell = (at = DUE): Promise<void> => settle(at);

async function open(withPush = true, admin = 'staffer'): Promise<void> {
  await world?.app.close();
  service = new CapturePush();
  logged = [];
  world = await makeWorld({ logs: logged, at: MORNING, sessionTtlSeconds: 7 * 24 * 60 * 60, ...(withPush ? { pushTransport: service } : {}) });
  staff = await signIn(world, admin);
  await promote(staff, 'admin');
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  await open();
});
afterEach(() => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('without keys', () => {
  it('asks nothing, keeps nothing and sends nothing', async () => {
    await open(false, 'staffer2');
    await bank();
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    expect(await state(ana)).toEqual({ available: false, publicKey: null, on: false, earned: false });
    expect((await turnOn(ana)).status).toBe(503);
    expect(await prisma.pushSubscription.count()).toBe(0);
    await settle();
    expect(await prisma.pushSend.count()).toBe(0);
    // Off is never refused.
    expect((await turnOff(ana)).status).toBe(200);
  });

  it('still shows a subscription kept from before, and still turns it off', async () => {
    await open(false, 'staffer2');
    const ana = await signIn(world, 'ana');
    const kept = device('from-before');
    await prisma.pushSubscription.create({ data: { userId: ana.userId, endpoint: kept.endpoint, p256dh: kept.keys.p256dh, auth: kept.keys.auth } });
    expect(await state(ana)).toEqual({ available: false, publicKey: null, on: true, earned: false });
    const off = await turnOff(ana);
    expect(off.status).toBe(200);
    expect(off.body.on).toBe(false);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it('prunes the cap on its own clock, with no game on', async () => {
    delete process.env['AFTERCLASS_GAMES_FILE'];
    await open(true, 'staffer2');
    const ana = await signIn(world, 'ana');
    await prisma.pushSend.create({ data: { userId: ana.userId, day: '2026-12-01', kind: 'daily.settled', createdAt: new Date('2026-12-01T06:00:00.000Z') } });
    await world.app.runDaily?.();
    expect(await prisma.pushSend.count()).toBe(0);
  });
});

describe('turning it on', () => {
  it('needs an account', async () => {
    expect((await call(world, null, 'GET', '/api/v1/push')).status).toBe(401);
    expect((await turnOn(null)).status).toBe(401);
    expect((await turnOff(null)).status).toBe(401);
    expect((await call(world, null, 'POST', '/api/v1/app/installed')).status).toBe(401);
  });

  it('is refused until the player has finished a game, then kept', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    expect(await state(ana)).toEqual({ available: true, publicKey: service.publicKey, on: false, earned: false });
    const early = await turnOn(ana);
    expect(early.status, early.raw).toBe(409);
    expect(await prisma.pushSubscription.count()).toBe(0);

    await playDay(ana, ALL);
    expect((await state(ana)).earned).toBe(true);
    const on = await turnOn(ana);
    expect(on.status, on.raw).toBe(200);
    expect(on.body).toEqual({ available: true, publicKey: service.publicKey, on: true, earned: true });
    expect(await prisma.pushSubscription.findMany({ select: { userId: true, endpoint: true } })).toEqual([{ userId: ana.userId, endpoint: device('one').endpoint }]);
    // The same browser again is the same row, and "turned on" is counted once.
    expect((await turnOn(ana)).status).toBe(200);
    expect(await prisma.pushSubscription.count()).toBe(1);
    await vi.waitFor(async () => expect(await counter('push_on')).toBe(1));
  });

  it('refuses an address that is not a push service and keys that are not keys', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    for (const bad of [
      { ...device('x'), endpoint: 'https://evil.example/hook' },
      { ...device('x'), endpoint: 'http://127.0.0.1:6379/' },
      { ...device('x'), endpoint: 'https://fcm.googleapis.com@evil.example/x' },
      { endpoint: device('x').endpoint },
      { endpoint: device('x').endpoint, keys: { p256dh: 'short', auth: 'A'.repeat(22) } },
      { endpoint: device('x').endpoint, keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'short' } },
      {},
    ]) expect((await turnOn(ana, bad)).status, JSON.stringify(bad)).toBe(422);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it('keeps five devices at most, and a phone signed in as someone else moves to them', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    await playDay(ana, ALL);
    await playDay(ben, ALL);
    for (let i = 1; i <= push.MAX_DEVICES + 1; i++) {
      world.clock.now += 1000;
      expect((await turnOn(ana, device(`d${i}`))).status).toBe(200);
    }
    const kept = (await prisma.pushSubscription.findMany({ where: { userId: ana.userId }, orderBy: { createdAt: 'asc' } })).map((r) => r.endpoint);
    expect(kept).toEqual([2, 3, 4, 5, 6].map((i) => device(`d${i}`).endpoint));

    expect((await turnOn(ben, device('d6'))).status).toBe(200);
    expect((await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: device('d6').endpoint } })).userId).toBe(ben.userId);
    expect(await prisma.pushSubscription.count({ where: { userId: ana.userId } })).toBe(4);
  });
});

describe('turning it off', () => {
  it('is one request, takes every device, and stops the push', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    await turnOn(ana, device('phone'));
    await turnOn(ana, device('laptop'));
    const off = await turnOff(ana);
    expect(off.status, off.raw).toBe(200);
    expect(off.body.on).toBe(false);
    expect(await prisma.pushSubscription.count()).toBe(0);
    await vi.waitFor(async () => expect(await counter('push_off')).toBe(1));
    await settle();
    expect(service.sent).toEqual([]);
    expect(await prisma.pushSend.count()).toBe(0);
  });
});

describe('the settle', () => {
  it('tells each player who turned it on their real score and placing, once', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cal = await signIn(world, 'cal');
    await playDay(ana, RARE);
    await playDay(ben, ALL);
    await playDay(cal, ALL);
    await turnOn(ana, device('ana-phone'));
    await turnOn(ana, device('ana-laptop'));
    await turnOn(ben, device('ben-phone'));
    // Nothing before midnight.
    await world.app.runDaily?.();
    expect(service.sent).toEqual([]);

    await settle();
    // Settled at midnight, and still nothing: they played at ten, so they hear at half past nine.
    expect(service.sent).toEqual([]);
    await tell(DUE - 60_000);
    expect(service.sent).toEqual([]);
    await tell();
    const mine = (await call<daily.DailyResult>(world, ana, 'GET', '/api/v1/daily/results/2027-01-19')).body;
    const bens = (await call<daily.DailyResult>(world, ben, 'GET', '/api/v1/daily/results/2027-01-19')).body;
    expect(mine.settled).toBe(true);
    expect(mine.score).toBeGreaterThan(bens.score);
    // First of three is in the better half; the others are told no share, never "Top 100%".
    expect([mine.topPercent, bens.topPercent]).toEqual([34, undefined]);
    const said = (r: daily.DailyResult, lead: string) => ({ title: `Jan 19: ${r.score}`, body: `${lead} Today's game is open.`, path: '/daily', tag: 'daily-settled' });
    const anas = said(mine, 'Top 34% at Rutgers yesterday.');
    expect(service.sent.filter((s) => s.endpoint.includes('ana-')).map((s) => s.message)).toEqual([anas, anas]);
    expect(service.sent.filter((s) => s.endpoint.includes('ben-')).map((s) => s.message)).toEqual([said(bens, "Yesterday's score is in.")]);
    expect(service.sent).toHaveLength(3);
    expect(service.sent.every((s) => s.ttlSeconds === 12 * 3600 && s.topic === 'daily-settled')).toBe(true);
    // One push per player for the campus day, whoever asks and however often the pass runs.
    expect(await prisma.pushSend.findMany({ orderBy: { userId: 'asc' }, select: { userId: true, day: true, kind: true } })).toEqual(
      [ana.userId, ben.userId].sort().map((userId) => ({ userId, day: '2027-01-20', kind: 'daily.settled' })),
    );
    await vi.waitFor(async () => expect(await counter('push_sent')).toBe(2));
    await world.app.runDaily?.();
    world.clock.now += 3600_000;
    await world.app.runDaily?.();
    expect(service.sent).toHaveLength(3);
    expect(await platformRepo.push.take(ana.userId, '2027-01-20', 'anything.else', new Date(world.clock.now))).toBe(false);
  });

  it('sends nothing for a day that settled late: old news is not a push', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    await turnOn(ana);
    // The listener was down the first night; Jan 19 settles a day late.
    await settle(NIGHT_AFTER);
    await tell(DUE + 24 * 3600_000);
    expect((await call<daily.DailyResult>(world, ana, 'GET', '/api/v1/daily/results/2027-01-19')).body.settled).toBe(true);
    expect(service.sent).toEqual([]);
    expect(await prisma.pushSend.count()).toBe(0);
  });

  it('forgets a browser the push service says is gone, and keeps one that only failed', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    await turnOn(ana, device('gone'));
    await turnOn(ana, device('flaky'));
    await turnOn(ana, device('fine'));
    service.answer = (endpoint) => (endpoint.endsWith('gone') ? 'gone' : endpoint.endsWith('flaky') ? 'failed' : 'sent');
    await settle();
    await tell();
    expect(service.sent).toHaveLength(3);
    const left = await prisma.pushSubscription.findMany({ orderBy: { endpoint: 'asc' }, select: { endpoint: true, sentAt: true } });
    expect(left.map((r) => r.endpoint)).toEqual([device('fine').endpoint, device('flaky').endpoint]);
    expect(left.map((r) => r.sentAt !== null)).toEqual([true, false]);
  });

  it('pays every score before the first push leaves, even in one late pass, and says so when a push service refuses', async () => {
    await bank(3);
    const players = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cal')];
    for (const [i, p] of players.entries()) {
      await playDay(p, ALL);
      await turnOn(p, device(`phone-${i}`));
    }
    const unpaidAtSend: number[] = [];
    service.before = async () => void unpaidAtSend.push((await platformRepo.daily.unpaid(TENANT_ID)).length);
    service.answer = (endpoint) => (endpoint.endsWith('phone-0') ? 'failed' : 'sent');
    // The listener was down until the morning: the day settles, pays and tells in the one pass.
    await settle(DUE);
    expect(unpaidAtSend).toEqual([0, 0, 0]);
    // The refused one is in the log by kind and count, never by address.
    const said = logged.filter((line) => line.includes('did not take'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('daily.settled');
    expect(said[0]).not.toContain('fcm.googleapis.com');
  });

  it('never throws out of the settle when the push service does', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    await turnOn(ana);
    service.answer = () => {
      throw new Error('push service on fire');
    };
    await settle(DUE);
    // The score is settled and paid whatever happened to the push.
    expect((await call<daily.DailyResult>(world, ana, 'GET', '/api/v1/daily/results/2027-01-19')).body.tickets.score).not.toBeNull();
  });

  it('leaves out that today is open for a player who has already played it', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    await playDay(ana, ALL);
    await playDay(ben, ALL);
    await turnOn(ana, device('ana'));
    await turnOn(ben, device('ben'));
    await settle();
    // Ben is up early and plays the 20th before his push is due.
    world.clock.now = DUE - 3600_000;
    await playDay(ben, ALL);
    await tell();
    const body = (who: string): string | undefined => service.sent.find((s) => s.endpoint.endsWith(who))?.message.body;
    expect(body('ana')).toMatch(/Today's game is open\.$/);
    expect(body('ben')).toMatch(/yesterday\.$/);
  });

  it('starts tomorrow for a player who turns it on after their time has passed', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    await settle();
    world.clock.now = DUE + 3600_000;
    await playDay(ana, ALL);
    await turnOn(ana);
    await tell(DUE + 2 * 3600_000);
    expect(service.sent).toEqual([]);
    // The 20th's game ended at 10:30, so the 21st's push leaves at 10:00.
    await settle(NIGHT_AFTER);
    await tell(DUE + 24 * 3600_000);
    expect(service.sent).toEqual([]);
    await tell(DUE + 24.5 * 3600_000);
    expect(service.sent.map((s) => s.message['title'])).toEqual([expect.stringMatching(/^Jan 20: /)]);
  });

  it('keeps quiet from one to nine in the morning', async () => {
    await bank(3);
    const owl = await signIn(world, 'owl');
    const lark = await signIn(world, 'lark');
    // 02:30 and 06:00 on the 19th, campus time: half an hour short of a day later is 02:00 and 05:30.
    world.clock.now = Date.parse('2027-01-19T07:30:00.000Z');
    await playDay(owl, ALL);
    await turnOn(owl, device('owl'));
    world.clock.now = Date.parse('2027-01-19T11:00:00.000Z');
    await playDay(lark, ALL);
    await turnOn(lark, device('lark'));
    const who = (): string[] => service.sent.map((s) => s.endpoint.split('/').pop() as string);
    await settle(Date.parse('2027-01-20T05:01:00.000Z')); // 00:01
    expect(who()).toEqual([]);
    await tell(Date.parse('2027-01-20T05:50:00.000Z')); // 00:50: the night owl, before the quiet hours
    expect(who()).toEqual(['owl']);
    for (const at of ['2027-01-20T07:00:00.000Z', '2027-01-20T10:30:00.000Z', '2027-01-20T13:59:00.000Z']) await tell(Date.parse(at));
    expect(who()).toEqual(['owl']);
    await tell(Date.parse('2027-01-20T14:00:00.000Z')); // 09:00
    expect(who()).toEqual(['owl', 'lark']);
  });

  it('holds a push it missed before the quiet hours until they end', async () => {
    await bank(3);
    const owl = await signIn(world, 'owl');
    world.clock.now = Date.parse('2027-01-19T07:30:00.000Z'); // 02:30, so due at 00:50
    await playDay(owl, ALL);
    await turnOn(owl);
    // The listener was down from midnight to two.
    await settle(Date.parse('2027-01-20T07:00:00.000Z'));
    expect((await call<daily.DailyResult>(world, owl, 'GET', '/api/v1/daily/results/2027-01-19')).body.settled).toBe(true);
    await tell(Date.parse('2027-01-20T13:59:00.000Z'));
    expect(service.sent).toEqual([]);
    await tell(Date.parse('2027-01-20T14:00:00.000Z'));
    expect(service.sent).toHaveLength(1);
  });

  it('does not say today is open when the bank has run dry', async () => {
    await bank(1);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ALL);
    await turnOn(ana);
    await settle();
    await tell();
    expect(service.sent.map((s) => s.message['body'])).toEqual(["Yesterday's score is in."]);
    expect((await call<{ status: string }>(world, ana, 'POST', '/api/v1/daily/start', {})).body.status).toBe('closed');
  });

  it('sends a load-test account nothing and counts it nowhere', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    const bot = await signIn(world, 'bot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await playDay(ana, ALL);
    await playDay(bot, ALL);
    await turnOn(bot, device('bot'));
    expect((await call(world, bot, 'POST', '/api/v1/app/installed')).status).toBe(204);
    await settle();
    await tell();
    expect(service.sent).toEqual([]);
    expect(await counter('push_on')).toBe(0);
    expect(await counter('installed')).toBe(0);
  });

  it('prunes the cap once it is no use', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    await prisma.pushSend.create({ data: { userId: ana.userId, day: '2026-12-01', kind: 'daily.settled', createdAt: new Date('2026-12-01T06:00:00.000Z') } });
    await playDay(ana, ALL);
    await settle();
    expect(await prisma.pushSend.count()).toBe(0);
  });
});

describe('a second device', () => {
  it('can find out that off somewhere else took it along', async () => {
    await bank(1);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    await playDay(ana, ALL);
    await turnOn(ana, device('ana-phone'));
    await turnOn(ana, device('ana-laptop'));
    const here = async (p: Player | null, name: string) => call<{ here: boolean }>(world, p, 'POST', '/api/v1/push/here', { endpoint: device(name).endpoint });
    expect((await here(ana, 'ana-phone')).body.here).toBe(true);
    // Nobody learns about anyone else's browser.
    expect((await here(ben, 'ana-phone')).body.here).toBe(false);
    expect((await here(null, 'ana-phone')).status).toBe(401);
    expect((await call(world, ana, 'POST', '/api/v1/push/here', {})).status).toBe(422);
    // Off on the laptop, then on again there: the phone is no longer one of them.
    await turnOff(ana);
    await turnOn(ana, device('ana-laptop'));
    expect((await here(ana, 'ana-phone')).body.here).toBe(false);
    expect((await here(ana, 'ana-laptop')).body.here).toBe(true);
  });
});

describe('signing out', () => {
  it('takes this browser off the account and leaves the others, and everywhere takes them all', async () => {
    await bank(3);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    await playDay(ana, ALL);
    await playDay(ben, ALL);
    await turnOn(ana, device('ana-phone'));
    await turnOn(ana, device('ana-laptop'));
    await turnOn(ben, device('ben-phone'));
    // Only the account's own browser, and only a real address.
    expect((await call(world, ben, 'POST', '/api/v1/push/leave', { endpoint: device('ana-phone').endpoint })).status).toBe(204);
    expect((await call(world, ana, 'POST', '/api/v1/push/leave', {})).status).toBe(422);
    expect((await call(world, null, 'POST', '/api/v1/push/leave', { endpoint: device('ana-phone').endpoint })).status).toBe(401);
    expect(await prisma.pushSubscription.count()).toBe(3);
    expect((await call(world, ana, 'POST', '/api/v1/push/leave', { endpoint: device('ana-phone').endpoint })).status).toBe(204);
    expect((await prisma.pushSubscription.findMany({ orderBy: { endpoint: 'asc' }, select: { endpoint: true } })).map((r) => r.endpoint)).toEqual([device('ana-laptop').endpoint, device('ben-phone').endpoint]);
    // Leaving is not "off": nobody asked for that.
    expect(await counter('push_off')).toBe(0);
    expect((await call(world, ana, 'POST', '/api/v1/auth/signout-all')).status).toBe(200);
    expect((await prisma.pushSubscription.findMany({ select: { endpoint: true } })).map((r) => r.endpoint)).toEqual([device('ben-phone').endpoint]);
    await settle();
    await tell();
    expect(service.sent.map((s) => s.endpoint)).toEqual([device('ben-phone').endpoint]);
  });
});

describe('an installed app', () => {
  it('is counted for the campus day, where and never who', async () => {
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'POST', '/api/v1/app/installed')).status).toBe(204);
    // The counter is written beside the answer, not before it.
    await vi.waitFor(async () => expect(await prisma.dailyCounter.findMany({ where: { metric: 'app' }, select: { tenantId: true, key: true, n: true } })).toEqual([{ tenantId: TENANT_ID, key: 'installed', n: 1 }]));
  });
});

describe('the account', () => {
  it('takes its subscriptions and sends with it', async () => {
    const rules = await prisma.$queryRaw<{ table: string; rule: string }[]>`
      SELECT c.conrelid::regclass::text AS "table", c.confdeltype::text AS rule FROM pg_constraint c
      WHERE c.contype = 'f' AND c.conrelid::regclass::text IN ('push_subscriptions', 'push_sends') AND c.confrelid::regclass::text = '"User"'
      ORDER BY 1`;
    expect(rules).toEqual([{ table: 'push_sends', rule: 'c' }, { table: 'push_subscriptions', rule: 'c' }]);
  });
});
