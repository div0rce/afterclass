// Clubs, what's on, the hall race and the top played row through the real app and database (docs/CLUBS.md):
// each part off by default, staff deciding the mark, officers posting, one number for Going, reports and
// removal, the members' card, and a race that never says who lives where.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hall, type clubs, type feed, type platform } from '@quad/core';
import { ROOM_CATALOG } from '../platform/catalog-room.js';
import { TENANT_ID, call, give, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const dir = mkdtempSync(path.join(tmpdir(), 'clubs-'));
const turnOn = (...parts: string[]): void => {
  const file = path.join(dir, `${parts.join('-') || 'none'}.json`);
  writeFileSync(file, JSON.stringify(Object.fromEntries(parts.map((p) => [p, { enabled: true }]))));
  process.env['AFTERCLASS_GAMES_FILE'] = file;
};
const ALL = ['clubs', 'halls', 'top', 'list'];

let world: World;
let ana: Player;
let ben: Player;
let staff: Player;
const SLUG = 'chess-night';
const later = (ms: number): void => void (world.clock.now += ms);
const DAY = 86_400_000;
const on = async (p: Player | null) => call<clubs.WhatsOnResponse>(world, p, 'GET', '/api/v1/whats-on');
const ask = (p: Player, kind: unknown, slug = SLUG) => call(world, p, 'POST', `/api/v1/clubs/${slug}/ask`, { kind });
const decide = (p: Player, kind: unknown, reason: unknown = 'On the student life list.', slug = SLUG) => call(world, p, 'POST', `/api/v1/staff/clubs/${slug}`, { kind, reason });
const EVENT = { title: 'Blitz night', place: 'Lucy Stone Hall, room 104', at: '2027-02-12T19:00', picture: 'games' };
const post = (p: Player, over: Record<string, unknown> = {}, slug = SLUG) => call<{ id: string; error?: { message: string } }>(world, p, 'POST', `/api/v1/clubs/${slug}/events`, { ...EVENT, ...over });
const going = (p: Player, id: string, yes: unknown) => call<{ going: number; mine: boolean }>(world, p, 'PUT', `/api/v1/clubs/events/${id}/going`, { going: yes });
const page = async (p: Player) => (await call<platform.GuildDetail>(world, p, 'GET', `/api/v1/guilds/${SLUG}`)).body;
const all = (r: clubs.WhatsOnResponse) => r.days!.flatMap((d) => d.events);

async function start(at: string): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  turnOn(...ALL);
  // Wednesday Feb 10, 2027, 6 PM in New York, unless a test needs another day.
  world = await makeWorld({ at, sessionTtlSeconds: 90 * 24 * 60 * 60 });
  [ana, ben, staff] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'staffer')];
  await promote(staff, 'moderator');
  await give(ana, 100);
  await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Chess Night', tag: 'chs' });
}
beforeEach(() => start('2027-02-10T23:00:00.000Z'));
afterEach(() => void delete process.env['AFTERCLASS_GAMES_FILE']);
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const guildId = async (): Promise<string> => (await prisma.guild.findFirstOrThrow({ where: { slug: SLUG } })).id;
const join = async (p: Player, role = 'member'): Promise<void> => void (await prisma.guildMember.create({ data: { tenantId: TENANT_ID, guildId: await guildId(), userId: p.userId, role } }));

describe('the switches', () => {
  it('each part answers 404 on its own while it is off, and the crew page and feed say nothing of it', async () => {
    await ask(ana, 'club');
    await decide(staff, 'club');
    const { id } = (await post(ana)).body;
    turnOn();
    for (const res of [await on(ana), await ask(ana, 'house'), await post(ana), await going(ben, id, true), await call(world, ana, 'PUT', `/api/v1/clubs/${SLUG}/door`, { on: true }), await call(world, ana, 'PUT', '/api/v1/halls/count', { on: true })]) expect(res.status).toBe(404);
    expect((await call(world, ana, 'GET', '/api/v1/arcade/top')).body).toEqual({ games: [], whatsOn: false });
    expect(await page(ana)).not.toHaveProperty('club');
    turnOn('clubs');
    expect((await on(ana)).body).toMatchObject({ race: null });
    turnOn('halls');
    expect((await on(ana)).body).toMatchObject({ days: null, post: null });
  });

  it('asks a visitor to sign in', async () => {
    expect((await on(null)).status).toBe(401);
  });
});

describe('the mark', () => {
  it('is asked for by an officer, given by staff alone with a reason, and the officers are told', async () => {
    await join(ben);
    expect((await ask(ben, 'club')).status).toBe(403);
    expect((await ask(ana, 'league')).status).toBe(422);
    expect((await ask(ana, 'club')).status).toBe(202);
    expect((await ask(ana, 'club')).status).toBe(409);
    expect((await page(ana)).club).toMatchObject({ kind: 'crew', asked: 'club', officer: true });
    expect((await page(ben)).club).not.toHaveProperty('asked');
    expect((await call<{ asks: clubs.ClubAsk[] }>(world, staff, 'GET', '/api/v1/staff/clubs')).body.asks).toMatchObject([{ slug: SLUG, kind: 'club', members: 2 }]);
    expect((await call(world, ana, 'GET', '/api/v1/staff/clubs')).status).toBe(403);
    expect((await decide(ana, 'club')).status).toBe(403);
    expect((await decide(staff, 'club', '')).status).toBe(422);
    expect((await decide(staff, 'club')).status).toBe(200);
    expect((await page(ben)).club).toMatchObject({ kind: 'club', officer: false, door: null });
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'club.decided' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: ben.userId, type: 'club.decided' } })).toBe(0);
    expect(await prisma.staffAction.count({ where: { action: 'club.mark' } })).toBe(1);
  });

  it('is lost when the crew takes another name, until staff look again', async () => {
    await ask(ana, 'house');
    await decide(staff, 'house');
    await call(world, ana, 'PUT', `/api/v1/clubs/${SLUG}/door`, { on: true });
    expect((await call(world, ana, 'PATCH', `/api/v1/guilds/${SLUG}`, { name: 'Night Chess' })).status).toBeLessThan(300);
    expect(await prisma.guild.findFirstOrThrow({ where: { tenantId: TENANT_ID } })).toMatchObject({ kind: 'crew', kindAsked: 'house', doorOpen: false });
  });

  it('is asked for and worked from What’s on too, by its officers alone', async () => {
    await join(ben);
    expect((await on(ana)).body.crew).toEqual({ slug: SLUG, name: 'Chess Night', kind: 'crew', door: null });
    expect((await on(ben)).body.crew).toBeNull();
    await ask(ana, 'house');
    expect((await on(ana)).body.crew).toMatchObject({ kind: 'crew', asked: 'house' });
    await decide(staff, 'house');
    expect((await on(ana)).body.crew).toEqual({ slug: SLUG, name: 'Chess Night', kind: 'house', door: false });
    expect((await call(world, null, 'GET', '/api/v1/arcade/top')).body).toMatchObject({ whatsOn: true });
  });

  it('opens a door only for a house, and only by its officers', async () => {
    const door = (p: Player, yes: unknown) => call(world, p, 'PUT', `/api/v1/clubs/${SLUG}/door`, { on: yes });
    await join(ben);
    expect((await door(ana, true)).status).toBe(409);
    await decide(staff, 'house');
    expect((await door(ben, true)).status).toBe(403);
    expect((await door(ana, 'yes')).status).toBe(422);
    expect((await door(ana, true)).status).toBe(200);
    expect((await page(ana)).club).toMatchObject({ kind: 'house', door: true });
    await decide(staff, 'club');
    expect((await page(ana)).club).toMatchObject({ kind: 'club', door: null });
    expect((await prisma.guild.findFirstOrThrow({ where: { slug: SLUG } })).doorOpen).toBe(false);
  });
});

describe('events', () => {
  beforeEach(async () => void (await decide(staff, 'club')));

  it('are posted by officers of a real club, on the campus clock, and a whole campus sees them', async () => {
    await join(ben);
    expect((await post(ben)).status).toBe(403);
    expect((await post(ana)).status).toBe(201);
    const seen = (await on(staff)).body;
    expect(seen.today).toBe('2027-02-10');
    expect(seen.days!.map((d) => [d.day, d.events.length])).toEqual([['2027-02-10', 0], ['2027-02-12', 1]]);
    expect(all(seen)[0]).toMatchObject({ title: EVENT.title, at: '2027-02-13T00:00:00.000Z', picture: 'games', club: { slug: SLUG, kind: 'club' }, going: 0, mine: false, yours: false });
    expect(seen.post).toBeNull();
    expect((await on(ana)).body.post).toEqual({ slug: SLUG, name: 'Chess Night' });
  });

  it('are refused for a crew nobody checked, a past or far day, no title, a picture of their own and a slur', async () => {
    await decide(staff, 'crew');
    expect((await post(ana)).status).toBe(409);
    await decide(staff, 'club');
    for (const bad of [{ at: '2027-02-10T17:59' }, { at: '2027-06-01T19:00' }, { at: 'soon' }, { title: ' ' }, { place: '' }, { picture: 'https://x.test/a.png' }, { title: 'nazi night' }, { place: 'n4zi house' }]) expect((await post(ana, bad)).status, JSON.stringify(bad)).toBe(422);
    expect(await prisma.clubEvent.count()).toBe(0);
  });

  it('are five a club a week, also when five officers press at once, and one staff took down still counts', async () => {
    const made = await Promise.all(Array.from({ length: 7 }, (_, i) => post(ana, { title: `Night ${i}` })));
    expect(made.map((m) => m.status).sort()).toEqual([201, 201, 201, 201, 201, 409, 409]);
    const ids = made.filter((m) => m.status === 201).map((m) => m.body.id);
    await call(world, staff, 'POST', `/api/v1/staff/club-events/${ids[0]}/remove`, { reason: 'Not an event.' });
    expect((await post(ana)).status).toBe(409);
    expect((await post(ana, { at: '2027-02-16T19:00' })).status).toBe(201);
    // The club's own change of mind gives the place back.
    expect((await call(world, ana, 'DELETE', `/api/v1/clubs/events/${ids[1]}`)).status).toBe(204);
    expect((await post(ana)).status).toBe(201);
  });

  it('show how many are going and never who, to anyone', async () => {
    const { id } = (await post(ana)).body;
    expect((await going(ben, id, true)).body).toEqual({ going: 1, mine: true });
    expect((await going(ben, id, true)).body.going).toBe(1);
    await going(staff, id, true);
    for (const p of [ana, staff]) {
      const res = await on(p);
      expect(all(res.body)[0]!.going).toBe(2);
      expect(res.raw).not.toContain(ben.userId);
      expect(res.raw).not.toContain('"ben"');
    }
    expect((await call(world, ana, 'GET', `/api/v1/guilds/${SLUG}`)).raw).not.toContain('"ben"');
    expect((await going(ben, id, false)).body).toEqual({ going: 1, mine: false });
    expect((await going(ben, id, 'yes')).status).toBe(422);
    expect((await going(ben, 'nope', true)).status).toBe(404);
  });

  it('leave the page three hours after they start, and who was going is deleted after 30 days', async () => {
    const { id } = (await post(ana, { at: '2027-02-10T19:00' })).body;
    await going(ben, id, true);
    later(2 * 3_600_000);
    expect(all((await on(ben)).body)).toHaveLength(1);
    later(2.1 * 3_600_000);
    expect(all((await on(ben)).body)).toHaveLength(0);
    expect((await going(ben, id, true)).status).toBe(409);
    later(29 * DAY);
    await world.app.runEvents!();
    expect(await prisma.clubReply.count()).toBe(1);
    later(DAY);
    await world.app.runEvents!();
    expect(await prisma.clubReply.count()).toBe(0);
    expect(await prisma.clubEvent.count()).toBe(1);
  });

  it('can be reported by anyone, and staff taking one down answers the report and is on the record', async () => {
    const { id } = (await post(ana)).body;
    const res = await call(world, ben, 'POST', '/api/v1/reports/content', { targetType: 'club_event', target: id, reason: 'spam' });
    expect(res.status, res.raw).toBeLessThan(300);
    const reports = await call<{ reports: platform.StaffReport[] }>(world, staff, 'GET', '/api/v1/staff/reports');
    expect(reports.raw).toContain('Blitz night');
    expect((await call(world, ben, 'POST', `/api/v1/staff/club-events/${id}/remove`, { reason: 'x' })).status).toBe(403);
    expect((await call(world, staff, 'POST', `/api/v1/staff/club-events/${id}/remove`, {})).status).toBe(422);
    expect((await call(world, staff, 'POST', `/api/v1/staff/club-events/${id}/remove`, { reason: 'Spam.' })).status).toBe(200);
    expect(all((await on(ben)).body)).toHaveLength(0);
    expect(await prisma.contentReport.count({ where: { targetType: 'club_event', status: 'open' } })).toBe(0);
    expect(await prisma.staffAction.count({ where: { action: 'club_event.remove', targetId: id } })).toBe(1);
  });

  it("are on the members' feed the day before and on the day, and on nobody else's", async () => {
    await post(ana);
    const card = async (p: Player) => (await call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed')).body.cards.find((c) => c.kind === 'club');
    expect(await card(ana)).toBeUndefined();
    later(DAY);
    expect(await card(ana)).toMatchObject({ title: 'Blitz night', club: 'Chess Night', day: 'tomorrow', zone: 'America/New_York' });
    expect(await card(ben)).toBeUndefined();
    later(DAY - 3_600_000);
    expect(await card(ana)).toMatchObject({ day: 'today' });
    later(DAY);
    expect(await card(ana)).toBeUndefined();
  });

  it('leave with the account that said Going', async () => {
    const { id } = (await post(ana)).body;
    await going(ben, id, true);
    expect(await platformRepo.erasure.erase(ben.userId, new Date(world.clock.now), [])).toBe('ok');
    expect(await prisma.clubReply.count()).toBe(0);
    expect(all((await on(ana)).body)[0]!.going).toBe(0);
  });
});

describe('the hall race', () => {
  const count = (p: Player, yes: unknown) => call<clubs.HallRace>(world, p, 'PUT', '/api/v1/halls/count', { on: yes });
  const live = (p: Player, id: string) => call(world, p, 'PUT', '/api/v1/room/hall', { hall: id });
  const race = async (p: Player) => (await on(p)).body.race!;
  let grants = 0;
  const earn = (userId: string, delta: number, kind = 'daily.play', at = world.clock.now) => prisma.ledgerEntry.create({ data: { userId, delta, balanceAfter: delta, kind, idempotencyKey: `race:${++grants}`, createdAt: new Date(at) } });
  /** `n` more people in a hall who chose to count, each with `tickets`. */
  async function crowd(n: number, hallId: string, tickets: number): Promise<void> {
    const ids = Array.from({ length: n }, (_, i) => `${hallId}_${i}`);
    await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@rutgers.edu`, status: 'active', hall: hallId })) });
    await prisma.membership.createMany({ data: ids.map((userId) => ({ tenantId: TENANT_ID, userId, role: 'participant', status: 'active' })) });
    await prisma.hallCount.createMany({ data: ids.map((userId) => ({ userId, tenantId: TENANT_ID, firstDay: '2027-01-19', at: new Date(world.clock.now) })) });
    for (const id of ids) await earn(id, tickets);
  }
  // Wednesday Jan 20, 2027: the second day of the spring semester.
  beforeEach(async () => {
    await start('2027-01-20T17:00:00.000Z');
    await platformRepo.economy.syncCatalog(ROOM_CATALOG);
  });

  it('counts nobody who did not turn it on, and needs a hall first', async () => {
    await live(ana, 'tinsley');
    await earn(ana.userId, 500);
    await crowd(9, 'tinsley', 10);
    expect(await race(ana)).toMatchObject({ state: 'on', firstDay: '2027-01-19', lastDay: '2027-01-25', halls: [], mine: { counting: false, place: null, tickets: 0 } });
    expect((await count(ben, true)).status).toBe(409);
    expect((await count(ana, 'yes')).status).toBe(422);
    const mine = (await count(ana, true)).body;
    expect(mine.halls).toEqual([{ id: 'tinsley', name: 'Tinsley Hall', total: 590, players: 10, rank: 1 }]);
    expect(mine.mine).toMatchObject({ counting: true, place: 1, tickets: 500 });
    // And it leaves with one tap, which takes the hall off the board again.
    expect((await count(ana, false)).body).toMatchObject({ halls: [], mine: { counting: false, place: null } });
  });

  it('lets someone whose building is not listed race too', async () => {
    expect((await live(ben, hall.OTHER_HALL)).status).toBe(200);
    expect((await count(ben, true)).body.mine).toMatchObject({ counting: true, hall: { id: hall.OTHER_HALL, name: 'Somewhere else' } });
    await crowd(9, hall.OTHER_HALL, 4);
    expect((await race(ana)).halls).toMatchObject([{ name: 'Somewhere else', players: 10, total: 36 }]);
  });

  it('counts every house off campus as one place, whichever look was picked', async () => {
    await live(ana, 'house-brick');
    await live(ben, 'house');
    await earn(ana.userId, 20);
    expect((await count(ana, true)).body.mine).toMatchObject({ counting: true, hall: { id: 'house', name: 'Houses' }, place: null });
    await count(ben, true);
    await crowd(8, 'house-tall', 10);
    expect((await race(ana)).halls).toEqual([{ id: 'house', name: 'Houses', total: 100, players: 10, rank: 1 }]);
    expect((await race(ben)).mine).toMatchObject({ place: 10, hall: { name: 'Houses' } });
  });

  it('never says who: no name, no id, and a place only to the player it is about', async () => {
    await live(ana, 'tinsley');
    await live(ben, 'tinsley');
    await count(ana, true);
    await count(ben, true);
    await earn(ana.userId, 30);
    // Seven more is nine: too few to say anything, a place included.
    await crowd(7, 'tinsley', 10);
    expect(await race(ana)).toMatchObject({ halls: [], mine: { place: null } });
    await crowd(12, 'demarest', 1);
    await prisma.user.update({ where: { id: 'demarest_0' }, data: { hall: 'tinsley' } });
    const res = await on(ana);
    expect(res.body.race).toMatchObject({ halls: [{ id: 'tinsley', total: 101, players: 10 }, { id: 'demarest', total: 11, players: 11 }], mine: { place: 1 } });
    expect((await race(ben)).mine).toMatchObject({ place: 10, tickets: 0 });
    for (const secret of ['"ben"', ben.userId, 'tinsley_', 'demarest_']) expect(res.raw).not.toContain(secret);
  });

  it('counts tickets from playing that week only: nothing bought, given or earned outside it', async () => {
    await live(ana, 'tinsley');
    await count(ana, true);
    await earn(ana.userId, 5);
    for (const kind of ['purchase.tickets', 'market.sale', 'test.grant', 'guild.create']) await earn(ana.userId, 1000, kind);
    await earn(ana.userId, 1000, 'daily.play', Date.parse('2027-01-19T04:59:59.000Z'));
    await earn(ana.userId, 1000, 'daily.play', Date.parse('2027-01-26T05:00:00.000Z'));
    expect((await race(ana)).mine!.tickets).toBe(5);
  });

  it('closes after a week, and who counted is deleted once the result is down', async () => {
    await live(ana, 'tinsley');
    await live(ben, 'tinsley');
    await count(ana, true);
    later(7 * DAY);
    expect((await race(ana)).state).toBe('over');
    expect((await count(ben, true)).status).toBe(409);
    await world.app.runEvents!();
    expect(await prisma.hallCount.count()).toBe(1);
    later(9 * DAY);
    expect((await on(ana)).body.race).toBeNull();
    await world.app.runEvents!();
    expect(await prisma.hallCount.count()).toBe(0);
  });
});

describe('top played this week', () => {
  const top = async (url = '/api/v1/arcade/top?campus=rutgers') => (await call<{ games: clubs.Played[] }>(world, null, 'GET', url)).body.games;
  async function players(gameId: string, n: number, day = '2027-02-10'): Promise<void> {
    const ids = Array.from({ length: n }, (_, i) => `p_${i}`);
    await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@rutgers.edu`, status: 'active' })), skipDuplicates: true });
    for (const userId of ids) await platformRepo.progress.played({ tenantId: TENANT_ID, userId, gameId, instanceId: day, score: 1, now: new Date(world.clock.now), localDay: day });
  }

  it('is empty until three games have twenty players each, then orders them by different people', async () => {
    await players('quad', 25);
    await players('daily', 22);
    await players('rps', 19);
    expect(await top()).toEqual([]);
    await players('rps', 20);
    // The same people again are not more people.
    await players('rps', 20, '2027-02-09');
    expect(await top()).toEqual([{ id: 'quad', players: 25 }, { id: 'daily', players: 22 }, { id: 'rps', players: 20 }]);
    expect(await top('/api/v1/arcade/top?campus=nowhere')).toEqual([]);
    // Everybody is sent this row, so a game for adults is not on it, however many played (ADR-0050).
    await players('deadline', 30);
    expect((await top()).map((g) => g.id)).toEqual(['quad', 'daily', 'rps']);
    later(7 * DAY);
    expect(await top()).toEqual([]);
  });
});
