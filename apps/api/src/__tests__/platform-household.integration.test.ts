// The household through the real app and database (docs/HOUSEHOLD.md). The two that matter most: a chore
// pays once, and only the household can open a photo.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { household as rules } from '@quad/core';
import { ROOM_CATALOG, STARTER } from '../platform/catalog-room.js';
import { UCompute } from '../services/ucompute.js';
import { PHONE_PHOTO, TELLTALES } from './chore-photo.js';
import { PLATFORM_HOST, TENANT_ID, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'household-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ household: { enabled: true } }));
const turnOn = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

const NOW = '2027-02-03T17:00:00.000Z'; // noon on a Wednesday at Rutgers
const DAY = 86_400_000;
type Page = rules.HouseholdResponse & { error?: { message: string; details?: { reason?: string } } };

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

const at = (p: Player | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url = '', payload?: unknown) => call<Page & Partial<rules.DoneResponse>>(world, p, method, `/api/v1/household${url}`, method === 'POST' || method === 'PUT' ? (payload ?? {}) : undefined);
const home = async (p: Player): Promise<rules.HouseholdView> => (await at(p, 'GET')).body.home!;
const later = (ms: number): void => void (world.clock.now += ms);
const ask = (p: Player, handle: string) => at(p, 'POST', '/invites', { handle });
const say = async (p: Player, yes = true) => at(p, yes ? 'POST' : 'DELETE', `/invitations/${(await at(p, 'GET')).body.invites[0]!.id}`);
const moveIn = async (host: Player, guest: Player, name: string): Promise<void> => {
  expect((await ask(host, name)).status).toBe(200);
  expect((await say(guest)).status).toBe(200);
};
const done = (p: Player, id: string, helpers?: string[]) => at(p, 'POST', `/turns/${id}/done`, helpers ? { helpers } : {});
const paid = async (p: Player, kind: string): Promise<number> => (await prisma.ledgerEntry.aggregate({ where: { userId: p.userId, kind }, _sum: { delta: true } }))._sum.delta ?? 0;
const snap = (p: Player, turn: string, jpeg = PHONE_PHOTO) => at(p, 'PUT', `/turns/${turn}/photo`, { jpeg });
const open = (p: Player | null, id: string) => world.app.inject({ method: 'GET', url: `/api/v1/household/photos/${id}`, headers: { host: PLATFORM_HOST, ...(p ? { cookie: p.cookie } : {}) } });

async function start(over: Parameters<typeof makeWorld>[0] = {}): Promise<void> {
  await world?.app.close();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 24 * 3600, ...over });
}
beforeEach(async () => {
  await reset();
  await seedWorld();
  turnOn(true);
  await start();
  [ana, ben, cat] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat')];
});
afterEach(() => turnOn(false));
afterAll(async () => {
  await world.app.close();
  await reset();
});

describe('switched off', () => {
  it('answers 404 to everything, and still deletes old photos', async () => {
    await moveIn(ana, ben, 'ben');
    await at(ana, 'POST', '/list');
    await snap(ana, (await home(ana)).list.turns[0]!.id);
    turnOn(false);
    for (const [method, url] of [['GET', ''], ['GET', '/room'], ['POST', '/invites'], ['POST', '/list'], ['POST', '/costs'], ['GET', '/photos/x'], ['POST', '/leave']] as const) {
      expect((await at(ana, method, url)).status, `${method} ${url}`).toBe(404);
    }
    later(7 * DAY);
    await world.app.runEvents();
    expect(await prisma.householdPhoto.count()).toBe(0);
  });
  it('needs an account on every route when it is on', async () => {
    for (const [method, url] of [['GET', ''], ['GET', '/room'], ['POST', '/list'], ['GET', '/photos/x'], ['PUT', '/room/x'], ['POST', '/costs']] as const) {
      expect((await at(null, method, url)).status, `${method} ${url}`).toBe(401);
    }
  });
});

describe('moving in', () => {
  it('takes a yes from each: an ask alone lets nobody in, and nothing starts with one person', async () => {
    expect((await at(ana, 'GET')).body).toEqual({ home: null, invites: [] });
    const asked = await ask(ana, '@Ben');
    expect(asked.body.home).toMatchObject({ me: 'ana', people: [{ handle: 'ana' }], asked: [{ handle: 'ben' }] });
    expect((await at(ben, 'GET')).body).toMatchObject({ home: null, invites: [{ by: { handle: 'ana' } }] });
    expect((await at(ana, 'POST', '/list')).body.error?.details?.reason).toBe('alone');
    expect((await prisma.notification.findFirst({ where: { userId: ben.userId } }))?.type).toBe('household.invite');
    expect((await say(ben)).body.home?.people.map((p) => p.handle)).toEqual(['ana', 'ben']);
    expect((await home(ana)).asked).toEqual([]);
  });

  it('a no holds: the same household cannot ask again for a month', async () => {
    await ask(ana, 'ben');
    expect((await say(ben, false)).body.invites).toEqual([]);
    expect((await ask(ana, 'ben')).status).toBe(409);
    expect((await at(ben, 'GET')).body.invites).toEqual([]);
    later(31 * DAY);
    expect((await ask(ana, 'ben')).status).toBe(200);
  });

  it('is one household at a time, and somebody waiting alone in their own can still say yes', async () => {
    await ask(ana, 'cat');
    await ask(ben, 'ana'); // ben and ana each started one
    later(1000);
    await say(ana); // ana's own had nobody in it: it ends
    expect((await home(ben)).people.map((p) => p.handle)).toEqual(['ben', 'ana']);
    expect(await prisma.household.count()).toBe(1);
    expect((await at(cat, 'GET')).body.invites).toEqual([]);
    const dan = await signIn(world, 'dan');
    await ask(dan, 'ana');
    expect((await say(ana)).body.error?.details?.reason).toBe('living');
  });

  it('holds eight, counting those still asked', async () => {
    const names = ['mate2', 'mate3', 'mate4', 'mate5', 'mate6', 'mate7', 'mate8', 'mate9'];
    for (const n of names) await signIn(world, n);
    for (const n of names.slice(0, 7)) expect((await ask(ana, n)).status).toBe(200);
    expect((await ask(ana, 'mate9')).body.error?.details?.reason).toBe('full');
  });

  it('never crosses a block, and never says there is one', async () => {
    await call(world, ben, 'PUT', '/api/v1/blocks/ana');
    const no = await ask(ana, 'ben');
    expect(no.status).toBe(409);
    expect(no.raw).not.toMatch(/block/i);
    await ask(ana, 'cat');
    await call(world, cat, 'PUT', '/api/v1/blocks/ana');
    expect((await at(cat, 'GET')).body.invites).toEqual([]);
  });

  it('asks nobody who is not there, and not yourself', async () => {
    expect((await ask(ana, 'nobodyhere')).status).toBe(404);
    expect((await ask(ana, 'ana')).status).toBe(409);
    expect((await at(ana, 'GET')).body.home).toBeNull();
  });
});

describe('chores', () => {
  beforeEach(async () => {
    await moveIn(ana, ben, 'ben');
    expect((await at(ana, 'POST', '/list')).status).toBe(200);
  });
  const first = async (): Promise<string> => (await home(ana)).list.turns[0]!.id;

  it('one tap gives each a fair share of eight, the first one due today', async () => {
    const { list } = await home(ben);
    expect(list).toMatchObject({ done: 0, total: 8, canBeWhole: true, next: '2027-02-10' });
    expect(list.turns[0]).toMatchObject({ name: 'Dishes', day: '2027-02-03', done: null });
    expect(['ana', 'ben'].map((h) => list.turns.filter((t) => t.who === h).length)).toEqual([4, 4]);
    expect((await at(ben, 'POST', '/list')).status).toBe(409);
  });

  it('pays everyone who helped 10 tickets, once, however often and by whoever it is ticked', async () => {
    const id = await first();
    const one = await done(ana, id, ['ana', 'ben']);
    expect(one.body).toMatchObject({ tickets: 10, whole: false });
    const again = await Promise.all([done(ana, id), done(ben, id), done(ana, id, ['ben'])]);
    expect(again.map((r) => r.status)).toEqual([409, 409, 409]);
    expect([await paid(ana, 'household.chore'), await paid(ben, 'household.chore')]).toEqual([10, 10]);
  });

  it('pays once when two roommates tick it at the same moment', async () => {
    const id = await first();
    const both = await Promise.all([done(ana, id), done(ben, id), done(ana, id), done(ben, id)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    expect((await paid(ana, 'household.chore')) + (await paid(ben, 'household.chore'))).toBe(10);
  });

  it('pays three a day each, and counts the rest as done', async () => {
    const { list } = await home(ana);
    for (const t of list.turns.slice(0, 5)) expect((await done(ana, t.id)).status).toBe(200);
    expect(await paid(ana, 'household.chore')).toBe(30);
    expect((await home(ana)).list.done).toBe(5);
    later(DAY);
    expect((await done(ana, list.turns[5]!.id)).body.tickets).toBe(10);
  });

  it('does not pay again for a chore taken off and put back the same day', async () => {
    const chore = (await home(ana)).list.chores[0]!;
    await done(ana, await first());
    await at(ana, 'DELETE', `/chores/${chore.id}`);
    expect((await at(ana, 'POST', '/chores', { common: 'dishes', weekday: chore.weekday })).status).toBe(200);
    expect((await home(ana)).list.turns.filter((t) => t.name === 'Dishes')).toHaveLength(1);
    expect((await home(ana)).list.turns.find((t) => t.name === 'Dishes')!.done).toEqual(['ana']);
  });

  it('does not start the day’s count over in another household', async () => {
    const { list } = await home(ana);
    for (const t of list.turns.slice(0, 3)) await done(ana, t.id);
    await at(ana, 'POST', '/leave');
    await moveIn(ana, cat, 'cat');
    await at(ana, 'POST', '/list');
    expect((await done(ana, (await home(ana)).list.turns[0]!.id)).body.tickets).toBe(0);
    expect(await paid(ana, 'household.chore')).toBe(30);
  });

  it('is due until midnight on campus, not in London', async () => {
    const id = await first();
    later(11.9 * 3_600_000); // 11:54 at night at Rutgers, and the next day in UTC
    expect((await home(ana)).today).toBe('2027-02-03');
    later(0.2 * 3_600_000);
    expect((await done(ana, id)).body.error?.details?.reason).toBe('closed');
  });

  it('never says who is behind: a chore that slipped is dust in the room and no name', async () => {
    later(DAY);
    const page = await at(ana, 'GET');
    expect(page.body.home!.list).toMatchObject({ total: 8, done: 0, canBeWhole: false });
    expect(page.body.home!.list.turns.some((t) => t.day < '2027-02-04')).toBe(false);
    expect(page.raw).not.toMatch(/late|missed|behind|overdue|slipped/i);
    expect((await call<rules.SharedRoom>(world, ana, 'GET', '/api/v1/household/room')).body).toMatchObject({ dust: 1, shine: false });
  });

  it('comes round again next week, to somebody else, and a week nobody opened gathers no dust', async () => {
    const was = (await home(ana)).list.turns[0]!;
    later(7 * DAY);
    const { list } = await home(ana);
    expect(list.turns).toHaveLength(8);
    expect(list.turns[0]).toMatchObject({ name: 'Dishes', day: '2027-02-10', done: null });
    expect(list.turns[0]!.who).not.toBe(was.who);
    later(28 * DAY);
    expect((await call<rules.SharedRoom>(world, ana, 'GET', '/api/v1/household/room')).body.dust).toBe(0);
  });

  it('the whole list done earns everybody 10% more from playing for seven days, and the room shines', async () => {
    const turns = (await home(ana)).list.turns;
    for (const t of turns.slice(0, 7)) expect((await done(ana, t.id)).body.whole).toBe(false);
    expect((await done(ben, turns[7]!.id)).body).toMatchObject({ whole: true, home: { buff: { percent: 10, until: '2027-02-10T17:00:00.000Z' } } });
    expect((await call<rules.SharedRoom>(world, ben, 'GET', '/api/v1/household/room')).body).toMatchObject({ dust: 0, shine: true });
    expect(await prisma.notification.count({ where: { type: 'household.whole' } })).toBe(1); // ana, who was not there
    const earn = (p: Player, delta: number, kind: string, key: string) => platformRepo.economy.apply({ userId: p.userId, delta, kind, idempotencyKey: key }, undefined, new Date(world.clock.now));
    for (let i = 0; i < 10; i++) await earn(ana, 5, 'quad.place', `px${i}`);
    expect(await paid(ana, 'household.buff')).toBe(5);
    const before = (await platformRepo.economy.wallet(ana.userId)).balance;
    expect(await earn(ana, 30, 'daily.play', 'd1')).toMatchObject({ delta: 30, balance: before + 33 });
    await earn(ana, 30, 'daily.play', 'd1'); // the same play twice
    await earn(ana, 100, 'achievement', 'a1'); // not playing
    await earn(cat, 100, 'daily.play', 'd1'); // not a roommate
    expect([await paid(ana, 'household.buff'), await paid(cat, 'household.buff')]).toEqual([8, 0]);
    later(7 * DAY);
    await earn(ana, 100, 'daily.play', 'd2');
    expect(await paid(ana, 'household.buff')).toBe(8);
    expect(await prisma.dailyCounter.findMany({ where: { metric: 'household', key: { in: ['three_in_week_one', 'week_whole'] } }, select: { key: true, n: true }, orderBy: { key: 'asc' } })).toEqual([{ key: 'three_in_week_one', n: 1 }, { key: 'week_whole', n: 1 }]);
  });

  it('adds and removes a chore, and refuses one with no name or day', async () => {
    const plants = await at(ben, 'POST', '/chores', { name: '  Water the plants ', weekday: 3 });
    const turn = plants.body.home!.list.turns.find((t) => t.name === 'Water the plants')!;
    expect(turn).toMatchObject({ day: '2027-02-03', common: null });
    expect((await at(ben, 'POST', '/chores', { name: 'water the PLANTS', weekday: 3 })).status).toBe(409);
    for (const bad of [{ name: '', weekday: 1 }, { name: 'x', weekday: 7 }, { name: 'x' }, { common: 'nope', weekday: 1 }]) expect((await at(ben, 'POST', '/chores', bad)).status).toBe(422);
    const chore = plants.body.home!.list.chores.find((c) => c.name === 'Water the plants')!;
    expect((await at(ana, 'DELETE', `/chores/${chore.id}`)).body.home!.list.total).toBe(8);
  });

  it('swaps two turns only once the other says yes', async () => {
    const { turns } = (await home(ana)).list;
    const [mine, theirs] = [turns.find((t) => t.who === 'ana')!, turns.find((t) => t.who === 'ben')!];
    expect((await at(ana, 'POST', `/turns/${mine.id}/swap`, { for: theirs.id })).status).toBe(404); // not hers to offer
    expect((await at(ana, 'POST', `/turns/${theirs.id}/swap`, { for: mine.id })).status).toBe(200);
    expect((await at(ana, 'PUT', `/turns/${theirs.id}/swap`)).status).toBe(404); // nor hers to accept
    const seen = (await home(ben)).list.turns.find((t) => t.id === theirs.id)!;
    expect(seen).toMatchObject({ who: 'ben', swap: { by: 'ana', forName: mine.name } });
    const after = (await at(ben, 'PUT', `/turns/${theirs.id}/swap`)).body.home!.list.turns;
    expect([after.find((t) => t.id === theirs.id)!.who, after.find((t) => t.id === mine.id)!.who]).toEqual(['ana', 'ben']);
    expect(after.every((t) => t.swap === null)).toBe(true);
  });

  it('belongs to the household: somebody else can neither see, tick, swap nor remove it', async () => {
    const id = await first();
    const chore = (await home(ana)).list.chores[0]!.id;
    expect((await done(cat, id)).status).toBe(409);
    await moveIn(cat, await signIn(world, 'dan'), 'dan');
    expect((await done(cat, id)).status).toBe(404);
    expect((await done(ana, id, ['ana', 'cat'])).status).toBe(422);
    expect((await at(cat, 'DELETE', `/chores/${chore}`)).status).toBe(404);
    expect(await paid(cat, 'household.chore')).toBe(0);
  });
});

describe('a photo of a chore', () => {
  let turn: string;
  beforeEach(async () => {
    await moveIn(ana, ben, 'ben');
    await at(ana, 'POST', '/list');
    turn = (await home(ana)).list.turns[0]!.id;
  });
  const photo = async (): Promise<rules.PhotoView> => (await home(ana)).list.turns.find((t) => t.id === turn)!.photo!;

  it('opens for the household and for nobody else, signed in or out, moved out or never in', async () => {
    expect((await snap(ana, turn)).status).toBe(200);
    const { id } = await photo();
    for (const p of [ana, ben]) {
      const seen = await open(p, id);
      expect([seen.statusCode, seen.headers['content-type'], seen.headers['cache-control']]).toEqual([200, 'image/jpeg', 'no-store']);
    }
    expect((await open(null, id)).statusCode).toBe(401);
    expect((await open(cat, id)).statusCode).toBe(404);
    await moveIn(cat, await signIn(world, 'dan'), 'dan'); // a household, but not this one
    expect((await open(cat, id)).statusCode).toBe(404);
    expect((await at(cat, 'PUT', `/photos/${id}/thumb`)).status).toBe(404);
    await at(ben, 'POST', '/leave');
    expect((await open(ben, id)).statusCode).toBe(404);
  });

  it('is stored and sent without where it was taken', async () => {
    await snap(ana, turn);
    const sent = (await open(ben, (await photo()).id)).rawPayload.toString('latin1');
    const kept = Buffer.from((await prisma.householdPhoto.findFirstOrThrow()).bytes).toString('latin1');
    for (const t of TELLTALES) for (const where of [sent, kept]) expect(where).not.toContain(t);
  });

  it('is gone seven days later, and the moment whoever took it moves out', async () => {
    await snap(ana, turn);
    const { id } = await photo();
    later(7 * DAY - 1000);
    expect((await open(ben, id)).statusCode).toBe(200);
    later(1000);
    expect((await open(ben, id)).statusCode).toBe(404); // before any sweep has run
    await world.app.runEvents();
    expect(await prisma.householdPhoto.count()).toBe(0);
    await snap(ben, (await home(ben)).list.turns[0]!.id);
    await at(ben, 'POST', '/leave');
    expect(await prisma.householdPhoto.count()).toBe(0);
  });

  it('is never needed, and takes a thumb from a roommate but not from whoever took it', async () => {
    expect((await done(ben, turn)).body.tickets).toBe(10);
    await snap(ana, turn);
    const { id } = await photo();
    expect((await at(ana, 'PUT', `/photos/${id}/thumb`)).status).toBe(404);
    await at(ben, 'PUT', `/photos/${id}/thumb`);
    await at(ben, 'PUT', `/photos/${id}/thumb`);
    expect(await photo()).toMatchObject({ thumbs: 1, mine: true, says: null });
    expect((await snap(ben, turn)).body.error?.details?.reason).toBe('taken');
    expect((await at(ben, 'DELETE', `/photos/${id}`)).status).toBe(404);
    expect((await at(ana, 'DELETE', `/photos/${id}`)).status).toBe(200);
  });

  it('is refused when it is not a photo', async () => {
    for (const bad of ['', 'not base64 at all', Buffer.from('<svg/>').toString('base64')]) expect((await snap(ana, turn, bad)).status).toBe(422);
    expect((await snap(ana, turn, 'A'.repeat(900_000))).status).toBe(413);
  });

  it('is looked at only by a model on this machine, whose no is a joke and still pays', async () => {
    const asked: Array<{ url: string; body: string }> = [];
    const model = new UCompute({
      url: 'http://127.0.0.1:9', chatModel: 'words', visionModel: 'eyes',
      fetch: (async (url: unknown, init: { body: string }) => {
        asked.push({ url: String(url), body: init.body });
        return new Response(JSON.stringify({ choices: [{ message: { content: 'No.' } }] }));
      }) as unknown as typeof fetch,
    });
    await reset();
    await seedWorld();
    await start({ ucompute: model });
    [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    await moveIn(ana, ben, 'ben');
    await at(ana, 'POST', '/list');
    turn = (await home(ana)).list.turns[0]!.id;
    await snap(ana, turn);
    await expect.poll(async () => (await photo()).says).toBe('Is that from October?');
    const look = asked.filter((a) => a.body.includes('image_url'));
    expect(look).toHaveLength(1);
    expect(look[0]!.url).toMatch(/^http:\/\/127\.0\.0\.1/);
    expect(JSON.parse(look[0]!.body)).toMatchObject({ model: 'eyes', target: 'local' });
    expect((await done(ana, turn)).body.tickets).toBe(10);
  });
});

describe('groceries', () => {
  beforeEach(() => moveIn(ana, ben, 'ben'));
  it('is one list for everyone: add, tick off, and what is bought again and again comes back', async () => {
    for (let i = 0; i < 2; i++) {
      const { id } = (await at(ana, 'POST', '/groceries', { name: 'Oat milk' })).body.home!.groceries.open[0]!;
      await at(ana, 'POST', '/groceries', { name: 'oat  milk' }); // on the list already
      const got = (await at(ben, 'PUT', `/groceries/${id}`, { got: true })).body.home!.groceries;
      expect([got.open.length, got.got.length]).toEqual([0, 1 + i]);
      expect(got.often).toEqual(i === 1 ? ['Oat milk'] : []);
    }
    const back = (await home(ana)).groceries.got[0]!.id;
    expect((await at(ana, 'PUT', `/groceries/${back}`, { got: false })).body.home!.groceries).toMatchObject({ open: [{ name: 'Oat milk' }], often: [] });
    expect((await at(ana, 'DELETE', `/groceries/${back}`)).body.home!.groceries.open).toEqual([]);
    expect((await at(ana, 'POST', '/groceries', { name: '   ' })).status).toBe(422);
  });
  it('is the household’s own', async () => {
    const { id } = (await at(ana, 'POST', '/groceries', { name: 'Eggs' })).body.home!.groceries.open[0]!;
    await moveIn(cat, await signIn(world, 'dan'), 'dan');
    expect((await at(cat, 'PUT', `/groceries/${id}`, { got: true })).status).toBe(404);
    expect((await at(cat, 'GET')).raw).not.toContain('Eggs');
  });
});

describe('money', () => {
  let n = 0;
  const key = (): string => `key-${String(++n).padStart(6, '0')}`;
  const spend = (p: Player, cents: number, more: object = {}) => at(p, 'POST', '/costs', { what: 'Groceries', jar: 'food', cents, key: key(), ...more });
  beforeEach(async () => {
    await moveIn(ana, ben, 'ben');
    await moveIn(ana, cat, 'cat');
  });

  it('shows the fewest payments that settle everyone, and a payment back takes it down', async () => {
    await spend(ana, 3000);
    await spend(ben, 1500, { for: ['cat'] });
    // ana is owed 20, ben 5 (15 for cat less his 10), cat owes 25.
    expect((await home(cat)).money.settle).toEqual(expect.arrayContaining([{ from: 'cat', to: 'ana', cents: 2000 }, { from: 'cat', to: 'ben', cents: 500 }]));
    const k = key();
    for (let i = 0; i < 2; i++) expect((await at(cat, 'POST', '/paybacks', { from: 'cat', to: 'ana', cents: 2000, key: k })).status).toBe(200);
    expect((await home(ana)).money.settle).toEqual([{ from: 'cat', to: 'ben', cents: 500 }]);
    expect((await at(ana, 'POST', '/paybacks', { from: 'cat', to: 'ben', cents: 500, key: key() })).status).toBe(404); // not one of the two
  });

  it('takes what it says is owed, however many costs that is, and from the last one living there', async () => {
    for (let i = 0; i < 4; i++) await spend(ana, 1_000_000, { for: ['ana', 'ben'] });
    const owed = { from: 'ben', to: 'ana', cents: 2_000_000 };
    expect((await home(ben)).money.settle).toEqual([owed]);
    await at(ben, 'POST', '/leave');
    await at(cat, 'POST', '/leave');
    expect((await home(ana)).money.settle).toEqual([owed]);
    for (const cents of [0, 1.5, 2_147_483_648]) expect((await at(ana, 'POST', '/paybacks', { ...owed, cents, key: key() })).status, String(cents)).toBe(422);
    expect((await at(ana, 'POST', '/paybacks', { ...owed, key: key() })).status).toBe(200);
    expect((await home(ana)).money.settle).toEqual([]);
  });

  it('writes a cost sent twice once, and takes it off only for who paid or wrote it', async () => {
    const k = key();
    await spend(ana, 999, { key: k });
    const costs = (await spend(ana, 999, { key: k })).body.home!.money.costs;
    expect(costs).toHaveLength(1);
    expect((await at(ben, 'DELETE', `/costs/${costs[0]!.id}`)).status).toBe(404);
    expect((await at(ana, 'DELETE', `/costs/${costs[0]!.id}`)).body.home!.money).toMatchObject({ costs: [], settle: [] });
  });

  it('empties the jars with the month and fills them with the next', async () => {
    await at(ben, 'PUT', '/jars/food', { cents: 40000 });
    await spend(ana, 10000);
    expect((await home(ben)).money.jars[0]).toEqual({ jar: 'food', budget: 40000, spent: 10000 });
    later(28 * DAY);
    expect((await home(ben)).money.jars[0]).toEqual({ jar: 'food', budget: 40000, spent: 0 });
  });

  it('touches no tickets and refuses nonsense', async () => {
    const before = await prisma.ledgerEntry.count();
    await spend(ana, 5000);
    expect(await prisma.ledgerEntry.count()).toBe(before);
    for (const bad of [{ cents: 0 }, { cents: -1 }, { cents: 1.5 }, { cents: 1_000_001 }, { jar: 'rent' }, { what: '' }, { key: 'x' }, { for: [] }, { for: ['dan'] }, { paidBy: 'nobody' }]) {
      expect((await spend(ana, 100, bad)).status, JSON.stringify(bad)).toBe(422);
    }
  });
});

describe('the shared room', () => {
  const FERN = 'fur_fern';
  const give = (p: Player, itemId: string) => prisma.inventoryItem.create({ data: { userId: p.userId, itemId, source: 'grant' } });
  const room = async (p: Player): Promise<rules.SharedRoom> => (await call<rules.SharedRoom>(world, p, 'GET', '/api/v1/household/room')).body;
  const put = (p: Player, item: string, spot: object = {}) => call<rules.SharedRoom & { error?: { details?: { reason?: string } } }>(world, p, 'PUT', `/api/v1/household/room/${item}`, spot);
  beforeEach(async () => {
    await moveIn(ana, ben, 'ben');
    await platformRepo.economy.syncCatalog(ROOM_CATALOG);
    await give(ana, FERN);
    await give(ben, FERN);
  });

  it('has everybody in it, and two of the same piece when two roommates brought one', async () => {
    expect((await put(ana, FERN)).status).toBe(200);
    const both = await put(ben, FERN);
    expect(both.body.standing.map((s) => s.itemId)).toEqual([`ana:${FERN}`, `ben:${FERN}`]);
    expect(both.body.people.map((p) => p.handle)).toEqual(['ana', 'ben']);
    const spot = both.body.standing[0]!;
    expect((await put(ben, FERN, { surface: spot.surface, x: spot.x, y: spot.y })).body.error?.details?.reason).toBe('taken');
  });

  it('gives a roommate who never opened their own room the starter pieces to bring', async () => {
    await prisma.inventoryItem.deleteMany({ where: { userId: ben.userId } });
    expect(await prisma.room.count({ where: { userId: ben.userId } })).toBe(0);
    expect((await room(ben)).mine.map((i) => i.id).sort()).toEqual([...STARTER.grant].sort());
    expect((await put(ben, 'fur_twin_xl')).status).toBe(200);
  });

  it('lets each move only their own things, and those leave with them', async () => {
    await put(ana, FERN);
    expect((await call(world, ben, 'DELETE', `/api/v1/household/room/${FERN}`)).status).toBe(404);
    expect((await put(ben, 'fur_not_his')).status).toBe(404);
    await at(ana, 'POST', '/leave');
    expect((await room(ben)).standing).toEqual([]);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: FERN } })).toBe(1);
  });
});

describe('moving out', () => {
  it('is at once: they see nothing more, and what was theirs to do goes to the others', async () => {
    await moveIn(ana, ben, 'ben');
    await moveIn(ana, cat, 'cat');
    await at(ana, 'POST', '/list');
    await at(ana, 'POST', '/costs', { what: 'Internet', jar: 'bills', cents: 6000, key: 'internet-1' });
    expect((await at(ben, 'POST', '/leave')).body).toEqual({ home: null, invites: [] });
    const left = await home(ana);
    expect(left.people.map((p) => p.handle)).toEqual(['ana', 'cat']);
    expect(['ana', 'cat'].map((h) => left.list.turns.filter((t) => t.who === h).length)).toEqual([4, 4]);
    // What he still owes is counted, and he is named there and nowhere else.
    expect(left.money.settle).toContainEqual({ from: 'ben', to: 'ana', cents: 2000 });
    expect(left.moved.map((p) => p.handle)).toEqual(['ben']);
    await at(cat, 'POST', '/leave');
    expect((await at(ana, 'POST', '/groceries', { name: 'Eggs' })).body.error?.details?.reason).toBe('alone');
    await at(ana, 'POST', '/leave');
    for (const table of ['household', 'householdChore', 'householdTurn', 'householdCost', 'householdShare'] as const) expect(await (prisma[table] as { count(): Promise<number> }).count(), table).toBe(0);
  });

  it('deleting an account takes all of it out, and leaves the others their home', async () => {
    await moveIn(ana, ben, 'ben');
    await at(ana, 'POST', '/list');
    const turn = (await home(ben)).list.turns[0]!.id;
    await snap(ben, turn);
    await done(ben, turn);
    await at(ben, 'POST', '/groceries', { name: 'Eggs' });
    await at(ben, 'POST', '/costs', { what: 'Pizza', jar: 'fun', cents: 2000, key: 'pizza-001' });
    await at(ben, 'POST', '/costs', { what: 'Water', jar: 'bills', cents: 2000, key: 'water-001', paidBy: 'ana' });
    expect(await platformRepo.erasure.erase(ben.userId, new Date(world.clock.now), [])).toBe('ok');
    const left = await home(ana);
    expect(left).toMatchObject({ people: [{ handle: 'ana' }], moved: [], groceries: { open: [] }, money: { settle: [] } });
    expect(left.money.costs.map((c) => c.what)).toEqual(['Water']);
    expect(await prisma.householdPhoto.count()).toBe(0);
    expect(left.list.turns.every((t) => t.who === 'ana' || t.done !== null)).toBe(true);
  });
});

describe('what is sent', () => {
  it('holds no id, address or private word of anybody', async () => {
    await moveIn(ana, ben, 'ben');
    await at(ana, 'POST', '/list');
    for (const url of ['', '/room']) {
      const { raw } = await at(ana, 'GET', url);
      for (const secret of [ana.userId, ben.userId, '@rutgers.edu', TENANT_ID]) expect(raw, `${url} ${secret}`).not.toContain(secret);
    }
  });
});
