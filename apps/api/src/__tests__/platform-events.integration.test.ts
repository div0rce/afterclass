// Competitive events against a real Postgres and the real app. Every score here is pixels placed
// through the API inside the test; the clock is the test's own, so "registration closes" and "the
// event ends" happen when the test says so. Nothing is ever charged: events are free.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform as contracts } from '@quad/core';
import { createPlatformRepository, createPrismaClient } from '@quad/db';
import { TENANTS } from '@quad/config';
import type { tenant } from '@quad/core';
import { TENANT_ID, call, give, makeWorld, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

/** Tuesday 1 December 2026, 13:00 in New York. */
const NOW = '2026-12-01T18:00:00.000Z';
const TIMES = {
  registrationOpensAt: '2026-12-02T00:00:00.000Z',
  registrationClosesAt: '2026-12-04T00:00:00.000Z',
  startsAt: '2026-12-05T00:00:00.000Z',
  endsAt: '2026-12-07T00:00:00.000Z',
};
const OPEN = '2026-12-03T12:00:00.000Z';
const CLOSED = '2026-12-04T12:00:00.000Z';
const LIVE = '2026-12-05T12:00:00.000Z';
const LIVE_DAY_2 = '2026-12-06T12:00:00.000Z';
const OVER = '2026-12-07T00:05:00.000Z';

let world: World;
let admin: Player;
let mod: Player;
let ana: Player;
let ben: Player;
let cat: Player;
let dan: Player;
let cell = 0;

async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ rewards, at: NOW, sessionTtlSeconds: 90 * 24 * 3600 });
  admin = await signIn(world, 'ada');
  mod = await signIn(world, 'moe');
  await promote(admin, 'admin');
  await promote(mod, 'moderator');
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
  dan = await signIn(world, 'dan');
  cell = 0;
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

// ---- Helpers -----------------------------------------------------------------------------------

type Err = { error?: { code: string; message: string; details?: { reason?: string } } };
type Detail = contracts.EventDetail & Err;

const goto = (iso: string): void => {
  world.clock.now = Date.parse(iso);
};

async function placeMany(p: Player, n: number): Promise<void> {
  for (let i = 0; i < n; i++, cell++) expect(await place(world, p, cell % 20, Math.floor(cell / 20) % 20)).toBe(201);
}

const definition = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: 'Pixel Rush', description: 'Place the most pixels while it runs.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad',
  ...TIMES, prizes: [{ rank: 1, tickets: 50 }, { rank: 2, tickets: 20 }], ...over,
});

const create = (over: Record<string, unknown> = {}, by: Player = admin) => call<{ slug: string } & Err>(world, by, 'POST', '/api/v1/staff/events', definition(over));

/** A published event; returns its address. */
async function publish(over: Record<string, unknown> = {}): Promise<string> {
  const made = await create(over);
  expect(made.status, made.raw).toBe(201);
  const res = await call(world, admin, 'POST', `/api/v1/staff/events/${made.body.slug}/publish`);
  expect(res.status, res.raw).toBe(200);
  return made.body.slug;
}

const enter = (p: Player, slug: string) => call<Err>(world, p, 'POST', `/api/v1/events/${slug}/enter`);
const withdraw = (p: Player, slug: string) => call<Err>(world, p, 'DELETE', `/api/v1/events/${slug}/enter`);
const detail = async (p: Player, slug: string): Promise<Detail> => {
  const res = await call<Detail>(world, p, 'GET', `/api/v1/events/${slug}`);
  expect(res.status, res.raw).toBe(200);
  return res.body;
};
const finalize = (slug: string, by: Player = mod) => call<{ status: string; already: boolean } & Err>(world, by, 'POST', `/api/v1/staff/events/${slug}/finalize`);
const setEntry = (slug: string, entryId: string, status: string, note = 'Staff decision.', by: Player = mod) =>
  call<Err>(world, by, 'POST', `/api/v1/staff/events/${slug}/entries/${entryId}`, { status, note });
const reportMatch = (slug: string, round: number, slot: number, winner: string, by: Player = mod) =>
  call<{ done: boolean } & Err>(world, by, 'POST', `/api/v1/staff/events/${slug}/matches/${round}/${slot}`, { winner });

/** Standings as [name, rank, score]; a name is a username or a guild's address. */
const table = (d: Detail): Array<[string, number | null, number | null]> =>
  d.entrants.map((e) => [e.card?.handle ?? e.guild?.slug ?? '?', e.rank ?? null, e.score ?? null]);
const entryOf = (d: Detail, name: string): string => d.entrants.find((e) => (e.card?.handle ?? e.guild?.slug) === name)?.id ?? '';

const prizesPaid = async (): Promise<Array<[string, number]>> => {
  const rows = await prisma.ledgerEntry.findMany({ where: { kind: 'event.prize' }, select: { userId: true, delta: true } });
  const names = new Map([admin, mod, ana, ben, cat, dan].map((p) => [p.userId, p.handle]));
  return rows.map((r): [string, number] => [names.get(r.userId) ?? r.userId, r.delta]).sort();
};
const inbox = async (p: Player): Promise<string[]> =>
  (await call<contracts.NotificationsResponse>(world, p, 'GET', '/api/v1/notifications')).body.items.map((n) => n.type).filter((t) => t.startsWith('event.'));
const actions = async (): Promise<string[]> =>
  (await prisma.staffAction.findMany({ where: { targetType: 'event' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { action: true } })).map((a) => a.action);

/** The database stamps a roster row with its own clock; put it on the test's. */
const stampRoster = async (p: Player): Promise<void> => {
  await prisma.guildMember.updateMany({ where: { userId: p.userId }, data: { joinedAt: new Date(world.clock.now) } });
};
const foundGuild = async (owner: Player, name: string, tag: string): Promise<string> => {
  await give(owner, 100);
  const res = await call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name, tag });
  expect(res.status, res.raw).toBe(201);
  await stampRoster(owner);
  return res.body.slug;
};
const joinGuild = async (p: Player, slug: string): Promise<void> => {
  const res = await call(world, p, 'POST', `/api/v1/guilds/${slug}/join`);
  expect(res.status, res.raw).toBe(200);
  await stampRoster(p);
};

// ---- Tests -------------------------------------------------------------------------------------

describe('the life of an event', () => {
  it('is a draft only staff can see until it is published', async () => {
    const made = await create();
    expect(made.status, made.raw).toBe(201);
    const slug = made.body.slug;
    expect(slug).toBe('pixel-rush');

    expect((await call(world, ana, 'GET', `/api/v1/events/${slug}`)).status).toBe(404);
    expect((await enter(ana, slug)).status).toBe(404);
    const listed = await call<contracts.EventsResponse>(world, ana, 'GET', '/api/v1/events');
    expect(listed.body).toEqual({ upcoming: [], live: [], past: [] });
    expect((await detail(mod, slug)).state).toBe('draft');

    // A draft can be edited; a second event with the same title gets the next address.
    const edited = await call(world, admin, 'PATCH', `/api/v1/staff/events/${slug}`, definition({ title: 'Pixel Rush', description: 'Two days. Most pixels wins.', capacity: 32 }));
    expect(edited.status, edited.raw).toBe(200);
    expect(await detail(mod, slug)).toMatchObject({ description: 'Two days. Most pixels wins.', capacity: 32 });
    expect((await create()).body.slug).toBe('pixel-rush-2');

    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/publish`)).status).toBe(200);
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/publish`)).status).toBe(409);
    // Once published it is what players signed up for: no more edits.
    expect((await call(world, admin, 'PATCH', `/api/v1/staff/events/${slug}`, definition({ capacity: 2 }))).status).toBe(409);
    expect((await detail(ana, slug)).capacity).toBe(32);
  });

  it('moves through its states by the server clock alone', async () => {
    const slug = await publish();
    const list = async () => {
      const res = await call<contracts.EventsResponse>(world, ana, 'GET', '/api/v1/events');
      return Object.fromEntries(Object.entries(res.body).map(([k, v]) => [k, (v as contracts.EventSummary[]).map((e) => e.state)]));
    };
    expect((await detail(ana, slug)).state).toBe('upcoming');
    expect((await enter(ana, slug)).body.error?.details?.reason).toBe('not_open');
    expect(await list()).toEqual({ upcoming: ['upcoming'], live: [], past: [] });

    goto(OPEN);
    expect(await detail(ana, slug)).toMatchObject({ state: 'registration', viewer: { canEnter: true, canWithdraw: false } });
    expect((await enter(ana, slug)).status).toBe(201);
    expect(await detail(ana, slug)).toMatchObject({ entered: true, entries: 1, viewer: { canEnter: false, refusal: 'entered', canWithdraw: true, status: 'registered' } });

    goto(CLOSED);
    expect(await detail(ben, slug)).toMatchObject({ state: 'closed', viewer: { canEnter: false, refusal: 'not_open' } });
    expect((await enter(ben, slug)).status).toBe(409);
    expect((await withdraw(ana, slug)).status).toBe(409);

    goto(LIVE);
    expect((await detail(ana, slug)).state).toBe('live');
    expect(await list()).toEqual({ upcoming: [], live: ['live'], past: [] });

    goto(OVER);
    expect((await detail(ana, slug)).state).toBe('ended');
    expect((await finalize(slug)).body).toEqual({ status: 'completed', already: false });
    const done = await detail(ana, slug);
    expect(done.state).toBe('completed');
    expect(done.finalizedAt).toBe(OVER);
    expect(await list()).toEqual({ upcoming: [], live: [], past: ['completed'] });
  });

  it('refuses times that are out of order, a game nobody knows and a leaderboard with nothing to count', async () => {
    const bad = async (over: Record<string, unknown>): Promise<number> => (await create(over)).status;
    expect(await bad({ registrationClosesAt: TIMES.registrationOpensAt })).toBe(422);
    expect(await bad({ startsAt: '2026-12-03T00:00:00.000Z' })).toBe(422);
    expect(await bad({ endsAt: TIMES.startsAt })).toBe(422);
    expect(await bad({ endsAt: 'soon' })).toBe(422);
    expect(await bad({ gameId: 'nope' })).toBe(422);
    expect(await bad({ gameId: undefined })).toBe(422);
    expect(await bad({ format: 'swiss' })).toBe(422);
    expect(await bad({ entryKind: 'team' })).toBe(422);
    expect(await bad({ capacity: 1 })).toBe(422);
    expect(await bad({ format: 'bracket', capacity: 257 })).toBe(422);
    expect(await bad({ title: '<b>Rush</b>' })).toBe(422);
    expect(await bad({ prizes: [{ rank: 1, tickets: 5 }, { rank: 1, tickets: 3 }] })).toBe(422);
    expect(await bad({ prizes: [{ rank: 1, tickets: 100_001 }] })).toBe(422);
    expect(await bad({ prizes: [{ rank: 1, tickets: 0 }] })).toBe(422);
    expect(await bad({ prizes: [{ rank: 1, tickets: 5, itemId: 'no_such_item' }] })).toBe(422);
    // A bracket shares places by the round a player went out in: 4th or 6th never happens.
    for (const rank of [4, 6, 7, 8]) expect(await bad({ format: 'bracket', prizes: [{ rank, tickets: 5 }] }), `place ${rank}`).toBe(422);
    expect(await prisma.event.count()).toBe(0);
    expect((await create({ format: 'bracket', prizes: [{ rank: 3, tickets: 5 }, { rank: 5, tickets: 2 }, { rank: 9, tickets: 1 }] })).status).toBe(201);
  });

  it('has a ceiling even when staff leave the capacity empty', async () => {
    const made = await create();
    expect((await detail(mod, made.body.slug)).capacity).toBe(5000);
  });

  it('cannot publish an event whose registration is already over', async () => {
    const made = await create();
    goto(CLOSED);
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${made.body.slug}/publish`)).status).toBe(409);
  });
});

describe('a game the campus does not offer', () => {
  /** Runs `body` while this campus lists only another game. */
  async function offering<T>(games: string[], body: () => Promise<T>): Promise<T> {
    const campuses = TENANTS as tenant.TenantConfig[];
    const i = campuses.findIndex((t) => t.id === TENANT_ID);
    const campus = campuses[i]!;
    campuses[i] = { ...campus, games };
    try {
      return await body();
    } finally {
      campuses[i] = campus;
    }
  }

  it('cannot hold an event, and is not offered to staff', async () => {
    await offering(['rps'], async () => {
      const made = await create();
      expect([made.status, made.body.error?.message]).toEqual([422, 'This campus does not offer that game.']);
      const list = await call<contracts.StaffEventsResponse>(world, admin, 'GET', '/api/v1/staff/events');
      expect(list.body.games.map((g) => g.id)).toEqual(['rps']);
    });
  });

  it('pays nothing and counts nothing for a play', async () => {
    await offering(['rps'], () => placeMany(ana, 1));
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await prisma.gameParticipation.count({ where: { userId: ana.userId } })).toBe(0);
    await placeMany(ana, 1);
    expect(await prisma.gameParticipation.count({ where: { userId: ana.userId } })).toBe(1);
  });
});

describe('events are free', () => {
  it('refuses any entry fee or cash prize, on create and on edit', async () => {
    for (const over of [{ entryFeeCents: 500 }, { cashPrizeCents: 10_000 }, { entryFeeCents: -1 }, { cashPrizeCents: '100' }, { entryFeeCents: 1, cashPrizeCents: 1 }]) {
      const res = await create(over);
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(res.body.error?.details?.reason).toBe('paid_events_disabled');
    }
    expect(await prisma.event.count()).toBe(0);

    // Zero is what every event has; saying so is allowed.
    const made = await create({ entryFeeCents: 0, cashPrizeCents: 0 });
    expect(made.status, made.raw).toBe(201);
    const url = `/api/v1/staff/events/${made.body.slug}`;
    for (const over of [{ entryFeeCents: 500 }, { cashPrizeCents: 1 }]) {
      const res = await call<Err>(world, admin, 'PATCH', url, definition(over));
      expect(res.status).toBe(422);
      expect(res.body.error?.details?.reason).toBe('paid_events_disabled');
    }
    expect(await prisma.event.findFirstOrThrow({ select: { entryFeeCents: true, cashPrizeCents: true } })).toEqual({ entryFeeCents: 0, cashPrizeCents: 0 });
  });

  it('says so to staff, and the database refuses the columns even to a direct write', async () => {
    const res = await call<contracts.StaffEventsResponse>(world, mod, 'GET', '/api/v1/staff/events');
    expect(res.body.paidEventsEnabled).toBe(false);
    await create();
    await expect(prisma.event.updateMany({ data: { entryFeeCents: 100 } })).rejects.toThrow();
    await expect(prisma.event.updateMany({ data: { cashPrizeCents: 100 } })).rejects.toThrow();
  });
});

describe('entering', () => {
  it('never lets more in than the capacity, however many arrive at once', async () => {
    const slug = await publish({ capacity: 3 });
    const crowd: Player[] = [ana, ben, cat, dan];
    for (const name of ['eve', 'fay', 'gus', 'hal']) crowd.push(await signIn(world, name));
    goto(OPEN);
    const results = await Promise.all(crowd.map((p) => enter(p, slug)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 409, 409, 409, 409, 409]);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error?.details?.reason === 'full')).toBe(true);
    expect(await prisma.eventEntry.count({ where: { status: 'registered' } })).toBe(3);
    expect((await detail(ana, slug)).entries).toBe(3);

    // A place opens when someone withdraws, and one player takes it.
    const inside = crowd.filter((_, i) => results[i]?.status === 201);
    const outside = crowd.filter((_, i) => results[i]?.status === 409);
    expect((await withdraw(inside[0] as Player, slug)).status).toBe(200);
    const again = await Promise.all(outside.map((p) => enter(p, slug)));
    expect(again.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await prisma.eventEntry.count({ where: { status: 'registered' } })).toBe(3);
  });

  it('holds one entry per player, even when they ask twice at once', async () => {
    const slug = await publish();
    goto(OPEN);
    const results = await Promise.all([enter(ana, slug), enter(ana, slug), enter(ana, slug)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await prisma.eventEntry.count()).toBe(1);
    // Out and back in is still one entry.
    expect((await withdraw(ana, slug)).status).toBe(200);
    expect((await withdraw(ana, slug)).status).toBe(404);
    expect((await detail(ana, slug)).entrants).toEqual([]);
    expect((await enter(ana, slug)).status).toBe(201);
    expect(await prisma.eventEntry.count()).toBe(1);
  });

  it('checks account age and having played on the server', async () => {
    const slug = await publish({ eligibility: { minAccountAgeDays: 5, mustHavePlayed: true } });
    goto(OPEN);
    // Ana joined ten days ago and has played; ben joined ten days ago and has not; cat played but joined yesterday.
    const daysAgo = (n: number): Date => new Date(Date.parse(OPEN) - n * 24 * 3600 * 1000);
    await prisma.user.updateMany({ where: { id: { in: [ana.userId, ben.userId] } }, data: { createdAt: daysAgo(10) } });
    await prisma.user.updateMany({ where: { id: cat.userId }, data: { createdAt: daysAgo(1) } });
    await placeMany(ana, 1);
    await placeMany(cat, 1);

    expect(await detail(ben, slug)).toMatchObject({ eligibility: { minAccountAgeDays: 5, mustHavePlayed: true }, viewer: { canEnter: false, refusal: 'not_played' } });
    const refusedBen = await enter(ben, slug);
    expect([refusedBen.status, refusedBen.body.error?.details?.reason]).toEqual([403, 'not_played']);
    const refusedCat = await enter(cat, slug);
    expect([refusedCat.status, refusedCat.body.error?.details?.reason]).toEqual([403, 'too_new']);
    expect((await enter(ana, slug)).status).toBe(201);

    await placeMany(ben, 1);
    expect((await enter(ben, slug)).status).toBe(201);
    expect(await prisma.eventEntry.count()).toBe(2);
  });

  it('counts an entry toward the achievement for entering', async () => {
    const slug = await publish();
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'event.enter' } })).toBe(1);
  });
});

describe('guild events', () => {
  it('are entered and withdrawn by an owner or officer only, once per guild', async () => {
    const slug = await publish({ entryKind: 'guild' });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    await joinGuild(ben, owls);
    await joinGuild(dan, owls);
    goto(OPEN);

    const noGuild = await enter(cat, slug);
    expect([noGuild.status, noGuild.body.error?.details?.reason]).toEqual([409, 'no_guild']);
    const member = await enter(ben, slug);
    expect([member.status, member.body.error?.details?.reason]).toEqual([403, 'not_officer']);
    expect(await detail(ben, slug)).toMatchObject({ viewer: { canEnter: false, refusal: 'not_officer', guild: { slug: owls, role: 'member' } } });

    expect((await enter(ana, slug)).status).toBe(201);
    expect((await enter(ana, slug)).body.error?.details?.reason).toBe('entered');
    // The whole guild is in: every member sees it, only officers can pull it.
    expect(await detail(ben, slug)).toMatchObject({ entered: true, viewer: { canWithdraw: false, status: 'registered' } });
    expect((await detail(ben, slug)).entrants.map((e) => e.guild?.slug)).toEqual([owls]);
    expect((await withdraw(ben, slug)).status).toBe(403);
    expect((await withdraw(cat, slug)).status).toBe(404);

    expect((await call(world, ana, 'PUT', `/api/v1/guilds/${owls}/members/ben/role`, { role: 'officer' })).status).toBe(200);
    expect((await enter(ben, slug)).body.error?.details?.reason).toBe('entered');
    expect((await withdraw(ben, slug)).status).toBe(200);
    expect((await enter(ben, slug)).status).toBe(201);
    expect(await prisma.eventEntry.findMany({ select: { guildId: true, userId: true, status: true, registeredByUserId: true } })).toEqual([
      { guildId: expect.any(String) as string, userId: null, status: 'registered', registeredByUserId: ben.userId },
    ]);
  });

  it('do not take a suspended guild', async () => {
    const slug = await publish({ entryKind: 'guild' });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${owls}/suspend`, { reason: 'Under review.' })).status).toBe(200);
    goto(OPEN);
    expect((await enter(ana, slug)).body.error?.details?.reason).toBe('no_guild');
  });

  it('score a guild by its best members inside the window, and pay the roster it had when registration closed', async () => {
    await start({ guild: { scoreTop: 2, scoreMemberCap: 3 } });
    const eve = await signIn(world, 'eve');
    const slug = await publish({ entryKind: 'guild', prizes: [{ rank: 1, tickets: 40 }] });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    await joinGuild(ben, owls);
    await joinGuild(cat, owls);
    const larks = await foundGuild(dan, 'Day Larks', 'LARK');
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    expect((await enter(dan, slug)).status).toBe(201);
    // Before the window: counts for nothing.
    await placeMany(dan, 6);

    goto(CLOSED);
    await joinGuild(eve, larks);

    goto(LIVE);
    await placeMany(ana, 5); // capped at 3
    await placeMany(ben, 2);
    await placeMany(cat, 1); // third best: outside the top 2
    await placeMany(dan, 2);
    await placeMany(eve, 3); // joined after registration closed: does not count
    const live = await detail(cat, slug);
    expect(live.guildScoring).toEqual({ top: 2, memberCap: 3 });
    expect(table(live)).toEqual([[owls, 1, 5], [larks, 2, 2]]);

    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect(table(await detail(cat, slug))).toEqual([[owls, 1, 5], [larks, 2, 2]]);
    expect(await prizesPaid()).toEqual([['ana', 40], ['ben', 40], ['cat', 40]]);
    expect(await inbox(cat)).toEqual(expect.arrayContaining(['event.results', 'event.prize']));
    expect(await inbox(eve)).toEqual([]);
    // The guild's entry and its win count for every member on the roster, once; not for a late joiner.
    const holders = async (id: string): Promise<string[]> => {
      const names = new Map([ana, ben, cat, dan, eve].map((p) => [p.userId, p.handle]));
      return (await prisma.userAchievement.findMany({ where: { achievementId: id }, select: { userId: true } })).map((r) => names.get(r.userId) ?? '?').sort();
    };
    expect(await holders('event.enter')).toEqual(['ana', 'ben', 'cat', 'dan']);
    expect(await holders('event.win')).toEqual(['ana', 'ben', 'cat']);
    expect((await finalize(slug)).body.already).toBe(true);
    expect(await holders('event.win')).toEqual(['ana', 'ben', 'cat']);
  });

  it('take no guild in once the rosters are stored, whatever the entering server\'s clock says', async () => {
    await start({ guild: { scoreTop: 3, scoreMemberCap: 10 } });
    const slug = await publish({ entryKind: 'guild' });
    await foundGuild(ana, 'Night Owls', 'OWL');
    await foundGuild(dan, 'Day Larks', 'LARK');
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    goto(CLOSED);
    await world.app.runEvents?.();
    // A request that read its clock just before the close, and got the lock after the pass stored the rosters.
    goto(OPEN);
    const late = await enter(dan, slug);
    expect([late.status, late.body.error?.details?.reason]).toEqual([409, 'not_open']);
    expect(await prisma.eventEntry.count()).toBe(1);
  });

  it('keep the roster they had when registration closed, whoever leaves or comes back after', async () => {
    await start({ guild: { scoreTop: 3, scoreMemberCap: 10 } });
    const slug = await publish({ entryKind: 'guild', prizes: [{ rank: 1, tickets: 40 }] });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    await joinGuild(ben, owls);
    await joinGuild(cat, owls);
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);

    goto(CLOSED);
    await world.app.runEvents?.();
    expect(await prisma.eventEntryMember.count()).toBe(3);
    goto(LIVE);
    await placeMany(ana, 1);
    await placeMany(ben, 4);
    await placeMany(cat, 2);
    // After the event, before staff make it final: ben leaves, cat leaves and joins again.
    goto(OVER);
    for (const p of [ben, cat]) expect((await call(world, p, 'POST', '/api/v1/guilds/leave')).status).toBe(200);
    await joinGuild(cat, owls);
    expect(table(await detail(ana, slug))).toEqual([[owls, 1, 7]]);
    expect((await finalize(slug)).status).toBe(200);
    expect(table(await detail(ana, slug))).toEqual([[owls, 1, 7]]);
    expect(await prizesPaid()).toEqual([['ana', 40], ['ben', 40], ['cat', 40]]);
    expect(await inbox(ben)).toEqual(expect.arrayContaining(['event.results', 'event.prize']));
    const stats = await platformRepo.progress.stats(TENANT_ID, ben.userId);
    expect([stats.eventsEntered, stats.eventWins]).toEqual([1, 1]);
  });
});

describe('guild prizes', () => {
  it('go only to members still on the game\'s boards and the guilds board', async () => {
    const slug = await publish({ entryKind: 'guild', prizes: [{ rank: 1, tickets: 40 }] });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    await joinGuild(ben, owls);
    await joinGuild(cat, owls);
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    goto(LIVE);
    await placeMany(ana, 2);
    await placeMany(ben, 1);
    await placeMany(cat, 3);
    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/cat', { board: 'quad.placed', reason: 'Scripted placements.' })).status).toBe(200);
    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ben', { board: 'guilds', reason: 'Joined to farm prizes.' })).status).toBe(200);
    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect(await prizesPaid()).toEqual([['ana', 40]]);
    expect(await inbox(ben)).not.toContain('event.prize');
    expect(await inbox(cat)).not.toContain('event.prize');
  });
});

describe('a leaderboard event', () => {
  it('counts only plays inside its window, by its entrants, and shares a rank on a tie', async () => {
    const slug = await publish();
    const eve = await signIn(world, 'eve');
    goto(OPEN);
    for (const p of [ana, ben, cat, dan]) expect((await enter(p, slug)).status).toBe(201);
    // The day before it starts.
    await placeMany(ana, 4);
    goto('2026-12-04T23:59:00.000Z');
    await placeMany(cat, 2);
    expect(table(await detail(ana, slug)).every(([, rank, score]) => rank === null && score === null)).toBe(true);

    goto(LIVE);
    await placeMany(ana, 2);
    await placeMany(ben, 3);
    await placeMany(eve, 9); // never entered
    goto(LIVE_DAY_2);
    await placeMany(ana, 1);
    await placeMany(cat, 1);
    const live = await detail(dan, slug);
    expect(live).toMatchObject({ state: 'live', window: { from: '2026-12-05', to: '2026-12-06' }, unit: 'pixels' });
    // Ana and ben are level on 3; dan entered and has not scored, so he has no rank.
    expect(table(live)).toEqual([['ana', 1, 3], ['ben', 1, 3], ['cat', 3, 1], ['dan', null, null]]);

    // After the last moment of the window.
    goto(OVER);
    await placeMany(cat, 6);
    expect(table(await detail(dan, slug))).toEqual([['ana', 1, 3], ['ben', 1, 3], ['cat', 3, 1], ['dan', null, null]]);

    expect((await finalize(slug)).status).toBe(200);
    const done = await detail(dan, slug);
    expect(table(done)).toEqual([['ana', 1, 3], ['ben', 1, 3], ['cat', 3, 1], ['dan', null, null]]);
    // Both who tied for first take the first prize; nobody finished second.
    expect(await prizesPaid()).toEqual([['ana', 50], ['ben', 50]]);
    expect(await prisma.eventEntry.findMany({ where: { rank: { not: null } }, orderBy: { score: 'desc' }, select: { rank: true, score: true } })).toEqual([
      { rank: 1, score: 3 }, { rank: 1, score: 3 }, { rank: 3, score: 1 },
    ]);
  });

  it('leaves out a player staff removed from the game\'s boards', async () => {
    const slug = await publish();
    goto(OPEN);
    for (const p of [ana, ben]) expect((await enter(p, slug)).status).toBe(201);
    goto(LIVE);
    await placeMany(ana, 5);
    await placeMany(ben, 2);
    expect(table(await detail(ben, slug))).toEqual([['ana', 1, 5], ['ben', 2, 2]]);

    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ana', { board: 'quad.placed', reason: 'Scripted placements.' })).status).toBe(200);
    expect(table(await detail(ben, slug))).toEqual([['ben', 1, 2], ['ana', null, null]]);
    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect(await prizesPaid()).toEqual([['ben', 50]]);

    // A removal from some other board says nothing about this game.
    await start();
    const other = await publish();
    goto(OPEN);
    expect((await enter(ana, other)).status).toBe(201);
    goto(LIVE);
    await placeMany(ana, 2);
    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ana', { board: 'invites', reason: 'Fake invites.' })).status).toBe(200);
    expect(table(await detail(ana, other))).toEqual([['ana', 1, 2]]);
  });

  it('cannot be made final before it ends', async () => {
    const slug = await publish();
    goto(LIVE);
    expect((await finalize(slug)).status).toBe(409);
    expect((await detail(ana, slug)).state).toBe('live');
  });
});

describe('making results final', () => {
  async function played(): Promise<string> {
    await platformRepo.economy.syncCatalog([{ id: 'trophy', kind: 'collectible', name: 'Trophy', rarity: 'rare', price: null, art: { type: 'pixels', palette: ['#ffd635'], rows: ['0'] } }]);
    const slug = await publish({ prizes: [{ rank: 1, tickets: 50, itemId: 'trophy' }, { rank: 2, tickets: 20 }, { rank: 3, tickets: 5 }] });
    goto(OPEN);
    for (const p of [ana, ben, cat, dan]) expect((await enter(p, slug)).status).toBe(201);
    goto(LIVE);
    await placeMany(ana, 4);
    await placeMany(ben, 3);
    await placeMany(cat, 2);
    await placeMany(dan, 1);
    return slug;
  }

  it('pays each prize once, and a replay pays nothing more', async () => {
    const slug = await played();
    goto(OVER);
    const before = async (p: Player): Promise<number> => (await call<{ tickets: number }>(world, p, 'GET', '/api/v1/account')).body.tickets;
    const had = await before(ben);

    const results = await Promise.all([finalize(slug), finalize(slug), finalize(slug, admin)]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(results.filter((r) => !r.body.already)).toHaveLength(1);
    expect((await finalize(slug)).body).toEqual({ status: 'completed', already: true });

    expect(await prizesPaid()).toEqual([['ana', 50], ['ben', 20], ['cat', 5]]);
    expect(await before(ben)).toBe(had + 20);
    expect(await prisma.inventoryItem.findMany({ where: { itemId: 'trophy' }, select: { userId: true, source: true } })).toEqual([{ userId: ana.userId, source: 'reward' }]);
    // One line each in the inbox, not one per attempt.
    expect((await inbox(ana)).filter((t) => t !== 'event.started').sort()).toEqual(['event.prize', 'event.results']);
    expect((await inbox(dan)).filter((t) => t !== 'event.started')).toEqual(['event.results']);
    expect((await actions()).filter((a) => a === 'event.finalize')).toHaveLength(1);
    // Winning counts toward the achievement, once.
    expect(await prisma.userAchievement.count({ where: { achievementId: 'event.win' } })).toBe(1);
    expect(await prisma.userAchievement.count({ where: { achievementId: 'event.win', userId: ana.userId } })).toBe(1);

    const done = await detail(dan, slug);
    expect(done.prizes[0]).toMatchObject({ rank: 1, tickets: 50, item: { id: 'trophy', name: 'Trophy' } });
    // Results stay frozen whatever is played afterwards.
    await placeMany(dan, 9);
    expect(table(await detail(dan, slug))).toEqual([['ana', 1, 4], ['ben', 2, 3], ['cat', 3, 2], ['dan', 4, 1]]);
  });

  it('settles the collector achievement for a prize item that is not first place', async () => {
    const shelf = Array.from({ length: 10 }, (_, i) => ({ id: `pin${i}`, kind: 'collectible' as const, name: `Pin ${i}`, rarity: 'common' as const, price: null, art: { type: 'pixels' as const, palette: ['#ffd635'], rows: ['0'] } }));
    await platformRepo.economy.syncCatalog(shelf);
    // Nine items already, written straight to the database with no trigger: the tenth is the prize.
    await prisma.inventoryItem.createMany({ data: shelf.slice(1).map((i) => ({ userId: ben.userId, itemId: i.id, source: 'grant' })) });
    const slug = await publish({ prizes: [{ rank: 1, tickets: 10 }, { rank: 2, tickets: 0, itemId: 'pin0' }] });
    goto(OPEN);
    for (const p of [ana, ben]) expect((await enter(p, slug)).status).toBe(201);
    goto(LIVE);
    await placeMany(ana, 2);
    await placeMany(ben, 1);
    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect(await prisma.userAchievement.count({ where: { userId: ben.userId, achievementId: 'shop.collector' } })).toBe(1);
  });

  it('pays nothing to an entry that was disqualified, forfeited or withdrawn', async () => {
    const slug = await played();
    const live = await detail(mod, slug);
    // A reason is required, and only a real entry can be removed.
    expect((await call(world, mod, 'POST', `/api/v1/staff/events/${slug}/entries/${entryOf(live, 'ana')}`, { status: 'disqualified' })).status).toBe(422);
    expect((await setEntry(slug, 'no-such-entry', 'disqualified')).status).toBe(404);
    expect((await setEntry(slug, entryOf(live, 'ana'), 'banned')).status).toBe(422);

    expect((await setEntry(slug, entryOf(live, 'ana'), 'disqualified', 'Used a script.')).status).toBe(200);
    expect((await setEntry(slug, entryOf(live, 'ben'), 'forfeit', 'Asked to leave.')).status).toBe(200);
    const after = await detail(ana, slug);
    expect(table(after)).toEqual([['cat', 1, 2], ['dan', 2, 1], ['ana', null, null], ['ben', null, null]]);
    // The player it concerns sees why; other players do not.
    expect(after.entrants.find((e) => e.card?.handle === 'ana')).toMatchObject({ status: 'disqualified', note: 'Used a script.' });
    expect(after.entrants.find((e) => e.card?.handle === 'ben')?.note).toBeUndefined();
    expect((await detail(mod, slug)).entrants.find((e) => e.card?.handle === 'ben')?.note).toBe('Asked to leave.');

    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect(await prizesPaid()).toEqual([['cat', 50], ['dan', 20]]);
    expect(await prisma.inventoryItem.findMany({ where: { itemId: 'trophy' }, select: { userId: true } })).toEqual([{ userId: cat.userId }]);
    expect(await inbox(ana)).not.toContain('event.prize');
    expect(await actions()).toEqual(['event.create', 'event.publish', 'event.disqualify', 'event.forfeit', 'event.finalize']);
    // Final is final.
    expect((await setEntry(slug, entryOf(live, 'ana'), 'registered', 'Mistake.')).status).toBe(409);
  });

  it('ranks from standings read under the same lock that pays', async () => {
    const slug = await played();
    const anaEntry = entryOf(await detail(mod, slug), 'ana');
    goto(OVER);
    let pending: ReturnType<typeof finalize> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM events WHERE slug = ${slug} FOR UPDATE`;
      pending = finalize(slug);
      // Wait until the finalize is queued behind this lock, then change who stands.
      for (let i = 0; i < 400; i++) {
        const [row] = await tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
        if ((row?.n ?? 0) > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await tx.eventEntry.update({ where: { id: anaEntry }, data: { status: 'disqualified', note: 'Used a script.' } });
    }, { timeout: 20_000 });
    expect((await pending)?.status).toBe(200);
    expect(await prizesPaid()).toEqual([['ben', 50], ['cat', 20], ['dan', 5]]);
  });

  /** Holds `lock`, starts a finalize, and once it waits, says whose wallets it already holds. */
  async function heldWhileWaiting(slug: string, lock: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<unknown>): Promise<string[]> {
    const held: string[] = [];
    let pending: ReturnType<typeof finalize> | undefined;
    await prisma.$transaction(async (tx) => {
      await lock(tx);
      pending = finalize(slug);
      for (let i = 0; i < 400; i++) {
        const [row] = await tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
        if ((row?.n ?? 0) > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      for (const p of [ana, ben, cat]) {
        await prisma.$queryRaw`SELECT 1 FROM wallets WHERE user_id = ${p.userId} FOR UPDATE NOWAIT`.catch(() => held.push(p.handle));
      }
    }, { timeout: 20_000 });
    expect((await pending)?.status).toBe(200);
    return held;
  }

  it('takes a prize item before any wallet, so it cannot deadlock with a take-down refunding that item', async () => {
    const slug = await played();
    for (const p of [ana, ben, cat]) await give(p, 1);
    goto(OVER);
    // A take-down holds the item while it refunds each buyer's wallet: finalize waits on it holding no wallet.
    expect(await heldWhileWaiting(slug, (tx) => tx.$queryRaw`SELECT id FROM items WHERE id = 'trophy' FOR UPDATE`)).toEqual([]);
    expect(await prizesPaid()).toEqual([['ana', 50], ['ben', 20], ['cat', 5]]);
  });

  it('locks every prize wallet up front in id order, not one by one as it pays', async () => {
    // The player with the last id enters first and wins, so entry and rank order differ from id order.
    const [low, mid, high] = [ana, ben, cat].sort((a, b) => (a.userId < b.userId ? -1 : 1)) as [Player, Player, Player];
    const slug = await publish({ prizes: [{ rank: 1, tickets: 50 }, { rank: 2, tickets: 20 }, { rank: 3, tickets: 5 }] });
    goto(OPEN);
    for (const p of [high, mid, low]) expect((await enter(p, slug)).status).toBe(201);
    goto(LIVE);
    await placeMany(high, 3);
    await placeMany(mid, 2);
    await placeMany(low, 1);
    for (const p of [ana, ben, cat]) await give(p, 1);
    goto(OVER);
    // Waiting on the winner's wallet (held here), it already holds the two before it in id order.
    expect((await heldWhileWaiting(slug, (tx) => tx.$queryRaw`SELECT 1 FROM wallets WHERE user_id = ${high.userId} FOR UPDATE`)).sort()).toEqual([ana.handle, ben.handle, cat.handle].sort());
    expect(await prizesPaid()).toEqual([[high.handle, 50], [low.handle, 5], [mid.handle, 20]].sort() as Array<[string, number]>);
  });

  it('hands out the tickets but not a prize item removed from the catalog since', async () => {
    const slug = await played();
    await prisma.item.update({ where: { id: 'trophy' }, data: { status: 'removed' } });
    expect((await detail(dan, slug)).prizes[0]).toEqual({ rank: 1, tickets: 50 });
    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect((await finalize(slug)).body.already).toBe(true);
    expect(await prizesPaid()).toEqual([['ana', 50], ['ben', 20], ['cat', 5]]);
    expect(await prisma.inventoryItem.count({ where: { itemId: 'trophy' } })).toBe(0);
    expect((await inbox(ana)).filter((t) => t === 'event.prize')).toHaveLength(1);
    // Nor can it be named as a prize again.
    expect((await create({ title: 'Next Rush', prizes: [{ rank: 1, tickets: 5, itemId: 'trophy' }] })).status).toBe(422);
  });

  it('puts an entry back only while there is room for it', async () => {
    const slug = await publish({ capacity: 2 });
    goto(OPEN);
    for (const p of [ana, ben]) expect((await enter(p, slug)).status).toBe(201);
    const anaEntry = entryOf(await detail(mod, slug), 'ana');
    expect((await setEntry(slug, anaEntry, 'disqualified')).status).toBe(200);
    expect((await enter(cat, slug)).status).toBe(201);
    expect((await setEntry(slug, anaEntry, 'registered', 'Cleared on review.')).status).toBe(409);
    expect(await prisma.eventEntry.count({ where: { status: 'registered' } })).toBe(2);
  });

  it('lets staff put an entry back before the end', async () => {
    const slug = await played();
    const live = await detail(mod, slug);
    expect((await setEntry(slug, entryOf(live, 'ana'), 'disqualified')).status).toBe(200);
    expect((await setEntry(slug, entryOf(live, 'ana'), 'registered', 'Cleared on review.')).status).toBe(200);
    expect(table(await detail(ana, slug))[0]).toEqual(['ana', 1, 4]);
    expect((await detail(ana, slug)).entrants[0]?.note).toBeUndefined();
  });

  it('pays nothing for a cancelled event, and a cancelled event cannot be made final', async () => {
    const slug = await played();
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/cancel`, {})).status).toBe(422);
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/cancel`, { reason: 'The game was down.' })).status).toBe(200);
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/cancel`, { reason: 'Again.' })).status).toBe(200);
    goto(OVER);
    expect((await finalize(slug)).status).toBe(409);
    expect(await prizesPaid()).toEqual([]);
    expect(await prisma.inventoryItem.count({ where: { itemId: 'trophy' } })).toBe(0);
    expect((await detail(ana, slug)).state).toBe('cancelled');
    expect((await inbox(ana)).filter((t) => t === 'event.cancelled')).toHaveLength(1);
    expect((await actions()).filter((a) => a === 'event.cancel')).toHaveLength(1);
    const listed = await call<contracts.EventsResponse>(world, ana, 'GET', '/api/v1/events');
    expect(listed.body.past.map((e) => [e.slug, e.state])).toEqual([[slug, 'cancelled']]);
  });

  it('cannot cancel an event whose results are final', async () => {
    const slug = await played();
    goto(OVER);
    expect((await finalize(slug)).status).toBe(200);
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/cancel`, { reason: 'Too late.' })).status).toBe(409);
    expect(await prizesPaid()).toHaveLength(3);
  });
});

describe('a bracket event', () => {
  const bracket = (over: Record<string, unknown> = {}) => publish({ format: 'bracket', title: 'Cup', prizes: [{ rank: 1, tickets: 100 }, { rank: 2, tickets: 40 }, { rank: 3, tickets: 10 }], ...over });
  const nameOf = (d: Detail, id: string | undefined): string | null => d.entrants.find((e) => e.id === id)?.card?.handle ?? null;
  const match = (d: Detail, round: number, slot: number): contracts.EventMatch => {
    const found = d.bracket?.matches.find((m) => m.round === round && m.slot === slot);
    if (!found) throw new Error(`no match ${round}:${slot}`);
    return found;
  };

  it('is drawn once when registration closes, with byes for the top seeds', async () => {
    const slug = await bracket();
    const eve = await signIn(world, 'eve');
    goto(OPEN);
    for (const p of [ana, ben, cat, dan, eve]) expect((await enter(p, slug)).status).toBe(201);
    expect((await detail(ana, slug)).bracket).toBeUndefined();

    goto(CLOSED);
    const [first, second] = await Promise.all([detail(ana, slug), detail(ben, slug)]);
    const drawn = await detail(cat, slug);
    expect(drawn.bracket?.rounds).toBe(3);
    expect(drawn.bracket?.matches).toHaveLength(7);
    expect(drawn.entrants.map((e) => e.seed)).toEqual([1, 2, 3, 4, 5]);
    // Two readers at the same moment did not draw it twice or differently.
    for (const seen of [first, second]) if (seen.bracket) expect(seen.bracket.matches).toEqual(drawn.bracket?.matches);
    const seeds = new Map(drawn.entrants.map((e) => [e.id, e.seed]));
    const round1 = [0, 1, 2, 3].map((slot) => match(drawn, 1, slot));
    expect(round1.map((m) => [seeds.get(m.a ?? '') ?? null, seeds.get(m.b ?? '') ?? null, m.status])).toEqual([
      [1, null, 'decided'], [4, 5, 'ready'], [2, null, 'decided'], [3, null, 'decided'],
    ]);
    expect(round1.map((m) => seeds.get(m.winner ?? '') ?? null)).toEqual([1, null, 2, 3]);
    expect(match(drawn, 2, 1)).toMatchObject({ status: 'ready' });
    expect(await prisma.event.count({ where: { seededAt: { not: null } } })).toBe(1);
  });

  it('advances winners as staff report, hands a forfeit to the opponent, and pays by finishing round', async () => {
    const slug = await bracket();
    goto(OPEN);
    for (const p of [ana, ben, cat, dan]) expect((await enter(p, slug)).status).toBe(201);
    goto(CLOSED);
    let d = await detail(mod, slug);
    const bySeed = (seed: number): string => d.entrants.find((e) => e.seed === seed)?.id ?? '';
    const [s1, s2, s3, s4] = [1, 2, 3, 4].map(bySeed) as [string, string, string, string];
    expect([match(d, 1, 0).a, match(d, 1, 0).b, match(d, 1, 1).a, match(d, 1, 1).b]).toEqual([s1, s4, s2, s3]);

    // Only staff report, only a match that is ready, only someone who is in it.
    expect((await reportMatch(slug, 1, 0, s1, ana)).status).toBe(403);
    expect((await reportMatch(slug, 2, 0, s1)).status).toBe(409);
    expect((await reportMatch(slug, 1, 0, s2)).status).toBe(422);
    expect((await reportMatch(slug, 9, 0, s1)).status).toBe(404);
    expect((await finalize(slug)).status).toBe(409);

    goto(LIVE);
    expect((await reportMatch(slug, 1, 0, s1)).body).toMatchObject({ reported: true, done: false });
    d = await detail(mod, slug);
    expect(match(d, 1, 0)).toMatchObject({ status: 'decided', winner: s1 });
    expect(match(d, 2, 0)).toMatchObject({ a: s1, status: 'pending' });

    // Seed 2 forfeits before playing: seed 3 goes through without a report.
    expect((await setEntry(slug, s2, 'forfeit', 'Could not make it.')).status).toBe(200);
    d = await detail(mod, slug);
    expect(match(d, 1, 1)).toMatchObject({ status: 'decided', winner: s3 });
    expect(match(d, 2, 0)).toMatchObject({ a: s1, b: s3, status: 'ready' });
    // Once drawn, an entry that left cannot come back.
    expect((await setEntry(slug, s2, 'registered', 'Changed their mind.')).status).toBe(409);
    expect((await reportMatch(slug, 1, 1, s2)).status).toBe(409);

    expect((await finalize(slug)).status).toBe(409);
    expect((await reportMatch(slug, 2, 0, s3)).body).toMatchObject({ reported: true, done: true });
    // The final can be corrected until results are made final.
    expect((await reportMatch(slug, 2, 0, s1)).status).toBe(200);
    expect((await finalize(slug)).body).toEqual({ status: 'completed', already: false });

    d = await detail(ana, slug);
    const ranks = new Map(d.entrants.map((e) => [e.id, e.rank ?? null]));
    expect([ranks.get(s1), ranks.get(s3), ranks.get(s4), ranks.get(s2)]).toEqual([1, 2, 3, null]);
    const paid = Object.fromEntries(await prizesPaid());
    expect(paid).toEqual({ [nameOf(d, s1) ?? '']: 100, [nameOf(d, s3) ?? '']: 40, [nameOf(d, s4) ?? '']: 10 });
    expect((await reportMatch(slug, 2, 0, s3)).status).toBe(409);
    expect((await finalize(slug)).body.already).toBe(true);
    expect(Object.fromEntries(await prizesPaid())).toEqual(paid);
    expect((await actions()).filter((a) => a === 'event.report')).toHaveLength(3);
  });

  it('takes nobody in or out once it is drawn', async () => {
    const slug = await bracket();
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    // Another server, its clock a little ahead, has drawn it already.
    await prisma.event.updateMany({ data: { seededAt: new Date(OPEN) } });
    const late = await enter(ben, slug);
    expect([late.status, late.body.error?.details?.reason]).toEqual([409, 'not_open']);
    expect((await withdraw(ana, slug)).status).toBe(409);
    expect(await prisma.eventEntry.findMany({ select: { userId: true, status: true } })).toEqual([{ userId: ana.userId, status: 'registered' }]);
  });

  it('asks for a major bracket\'s texts just before it starts, not when it is drawn', async () => {
    const slug = await bracket({ major: true });
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    const stamps = () => prisma.event.findFirstOrThrow({ select: { seededAt: true, remindedAt: true } });
    goto(CLOSED);
    await world.app.runEvents?.();
    expect(await stamps()).toEqual({ seededAt: new Date(CLOSED), remindedAt: null });
    goto('2026-12-04T23:50:00.000Z');
    await world.app.runEvents?.();
    expect((await stamps()).remindedAt).toEqual(new Date('2026-12-04T23:50:00.000Z'));
  });

  it('gives a field of one the win without a match', async () => {
    const slug = await bracket();
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    goto(CLOSED);
    expect((await detail(ana, slug)).bracket).toEqual({ rounds: 0, matches: [] });
    // Not before it starts, finished bracket or not.
    expect((await finalize(slug)).status).toBe(409);
    goto(LIVE);
    expect((await finalize(slug)).status).toBe(200);
    expect(await prizesPaid()).toEqual([['ana', 100]]);
  });
});

describe('telling entrants', () => {
  it('puts one line in the inbox when an entered event starts', async () => {
    const slug = await publish();
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    goto(CLOSED);
    await detail(ben, slug);
    expect(await inbox(ana)).toEqual([]);
    goto(LIVE);
    await Promise.all([detail(ben, slug), detail(cat, slug), call(world, dan, 'GET', '/api/v1/events')]);
    await world.app.runEvents?.();
    expect(await inbox(ana)).toEqual(['event.started']);
    expect(await inbox(ben)).toEqual([]);
  });

  it('counts a guild\'s roster in UTC whatever zone the database session is in', async () => {
    const slug = await publish({ entryKind: 'guild' });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    // Ben joined two hours before registration closed: read in New York's zone, his join would fall
    // after it. The roster compares two timestamp columns, so the session's zone never moves the line.
    goto('2026-12-03T22:00:00.000Z');
    await joinGuild(ben, owls);
    const url = new URL(process.env['DATABASE_URL'] ?? 'postgresql://quad:quad@127.0.0.1:5432/quad');
    url.searchParams.set('options', '-c TimeZone=America/New_York');
    const zoned = createPrismaClient({ connectionString: url.toString() });
    try {
      const { id } = await prisma.event.findUniqueOrThrow({ where: { tenantId_slug: { tenantId: TENANT_ID, slug } }, select: { id: true } });
      const players = await createPlatformRepository(zoned).events.players(id);
      expect(players.sort()).toEqual([ana.userId, ben.userId].sort());
    } finally {
      await zoned.$disconnect();
    }
  });

  it('sends the start notices on the next pass when a pass fails before they are written', async () => {
    const slug = await publish();
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    expect((await enter(ben, slug)).status).toBe(201);
    goto(LIVE);
    // The database refuses the first write of notices (a sequence counts outside the transaction it
    // rolls back): the pass fails after it has taken the step, before the notices land.
    await prisma.$executeRawUnsafe('CREATE SEQUENCE refuse_once_seq');
    await prisma.$executeRawUnsafe(`CREATE FUNCTION refuse_once() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF nextval('refuse_once_seq') = 1 THEN RAISE EXCEPTION 'refused'; END IF; RETURN NULL; END $$`);
    await prisma.$executeRawUnsafe('CREATE TRIGGER refuse_once BEFORE INSERT ON notifications FOR EACH STATEMENT EXECUTE FUNCTION refuse_once()');
    try {
      await world.app.runEvents?.();
      expect((await prisma.event.findFirstOrThrow({ select: { startedAt: true } })).startedAt).toBeNull();
      expect([await inbox(ana), await inbox(ben)]).toEqual([[], []]);
      await world.app.runEvents?.();
      await world.app.runEvents?.();
      expect([await inbox(ana), await inbox(ben)]).toEqual([['event.started'], ['event.started']]);
      expect((await prisma.event.findFirstOrThrow({ select: { startedAt: true } })).startedAt).toEqual(new Date(LIVE));
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS refuse_once ON notifications');
      await prisma.$executeRawUnsafe('DROP FUNCTION refuse_once()');
      await prisma.$executeRawUnsafe('DROP SEQUENCE refuse_once_seq');
    }
  });

  it('sends no start notices for an event cancelled while the pass runs', async () => {
    const slug = await publish();
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    const { id } = await prisma.event.findFirstOrThrow({ select: { id: true } });
    const took = await platformRepo.events.once(id, 'startedAt', new Date(LIVE), async (players, notify) => {
      // Staff cancel on another connection: the pass has counted the event as open, and holds no row lock.
      await prisma.event.update({ where: { id }, data: { status: 'cancelled' } });
      await notify(players, 'event.started', { slug });
    });
    expect(took).toBe(false);
    expect(await inbox(ana)).toEqual([]);
    expect((await prisma.event.findFirstOrThrow({ select: { startedAt: true } })).startedAt).toBeNull();
  });

  it('asks for a reminder text again when a pass fails partway, and sends each once', async () => {
    const soon = { registrationOpensAt: '2026-12-01T18:30:00.000Z', registrationClosesAt: '2026-12-02T19:00:00.000Z', startsAt: '2026-12-02T20:00:00.000Z', endsAt: '2026-12-03T20:00:00.000Z' };
    const slug = await publish({ ...soon, title: 'Frenzy', major: true });
    goto('2026-12-02T18:00:00.000Z');
    for (const [p, phone] of [[ana, '+12015550101'], [ben, '+12015550102']] as const) {
      expect((await call(world, p, 'POST', '/api/v1/account/phone', { phone })).status).toBe(200);
      const code = /code: (\d{6})/.exec(world.sms.sent.at(-1)?.body ?? '')?.[1] ?? '';
      expect((await call(world, p, 'POST', '/api/v1/account/phone/verify', { code })).status).toBe(200);
      expect((await call(world, p, 'PUT', '/api/v1/notifications/preferences', { texts: { event: true }, consent: true, disclosure: contracts.TEXT_DISCLOSURE.version })).status).toBe(200);
      expect((await enter(p, slug)).status).toBe(201);
    }
    world.sms.sent.length = 0;
    // The first request of the first pass goes through; the second cannot be recorded.
    const request = world.texts.request;
    let calls = 0;
    (world.texts as { request: typeof request }).request = async (input) => (++calls === 2 ? { status: 'suppressed', reason: 'error' } : request(input));
    goto('2026-12-02T19:50:00.000Z');
    await world.app.runEvents?.();
    expect((await prisma.event.findFirstOrThrow({ select: { remindedAt: true } })).remindedAt).toBeNull();
    await world.app.runEvents?.();
    await world.app.runEvents?.();
    expect((await prisma.event.findFirstOrThrow({ select: { remindedAt: true } })).remindedAt).toEqual(new Date('2026-12-02T19:50:00.000Z'));
    const queued = await prisma.textMessage.findMany({ where: { category: 'event' }, select: { userId: true, status: true } });
    expect(queued.map((t) => [t.userId, t.status]).sort()).toEqual([[ana.userId, 'queued'], [ben.userId, 'queued']].sort());
    await world.texts.tick();
    expect(world.sms.sent.map((m) => m.to).sort()).toEqual(['+12015550101', '+12015550102']);
  });

  it('asks for a text only for a major event, only for people in it, once', async () => {
    const soon = { registrationOpensAt: '2026-12-01T18:30:00.000Z', registrationClosesAt: '2026-12-02T19:00:00.000Z', startsAt: '2026-12-02T20:00:00.000Z', endsAt: '2026-12-03T20:00:00.000Z' };
    const major = await publish({ ...soon, title: 'Frenzy', major: true });
    const minor = await publish({ ...soon, title: 'Side Quest' });
    goto('2026-12-02T18:00:00.000Z');
    // Ana and ben verified a number (from the range set aside for examples) and turned event texts on. Cat did neither.
    for (const [p, phone] of [[ana, '+12015550101'], [ben, '+12015550102']] as const) {
      expect((await call(world, p, 'POST', '/api/v1/account/phone', { phone })).status).toBe(200);
      const code = /code: (\d{6})/.exec(world.sms.sent.at(-1)?.body ?? '')?.[1] ?? '';
      expect((await call(world, p, 'POST', '/api/v1/account/phone/verify', { code })).status).toBe(200);
      const on = await call(world, p, 'PUT', '/api/v1/notifications/preferences', { texts: { event: true }, consent: true, disclosure: contracts.TEXT_DISCLOSURE.version });
      expect(on.status, on.raw).toBe(200);
    }
    expect((await enter(ana, major)).status).toBe(201);
    expect((await enter(cat, major)).status).toBe(201);
    expect((await enter(ben, minor)).status).toBe(201);
    world.sms.sent.length = 0;
    const texts = () => prisma.textMessage.findMany({ where: { category: 'event' }, orderBy: { status: 'asc' }, select: { userId: true, kind: true, status: true, body: true, path: true } });

    // An hour out: too early.
    goto('2026-12-02T19:00:00.000Z');
    await world.app.runEvents?.();
    expect(await texts()).toEqual([]);

    goto('2026-12-02T19:50:00.000Z');
    await Promise.all([world.app.runEvents?.(), world.app.runEvents?.(), call(world, dan, 'GET', '/api/v1/events')]);
    await world.app.runEvents?.();
    // One request per player in the major event: queued for ana, refused for cat, who never agreed
    // to texts. Ben is in an event that is not major, so nothing was asked for him at all.
    expect(await texts()).toEqual([
      { userId: ana.userId, kind: 'event_starting', status: 'queued', body: 'Frenzy hits QUAD in 10 min. You are in.', path: `/events/${major}` },
      { userId: cat.userId, kind: 'event_starting', status: 'suppressed', body: null, path: null },
    ]);
    await world.texts.tick();
    expect(world.sms.sent.map((m) => m.to)).toEqual(['+12015550101']);
    expect(world.sms.sent[0]?.body).toContain('Frenzy hits QUAD in 10 min. You are in.');
  });
});

describe('only staff', () => {
  it('reach the staff endpoints, and only admins define, publish or cancel', async () => {
    const draft = (await create()).body.slug;
    const live = await publish({ title: 'Running' });
    goto(OPEN);
    expect((await enter(ana, live)).status).toBe(201);
    const entry = entryOf(await detail(mod, live), 'ana');
    goto(LIVE);

    type Try = readonly ['GET' | 'POST' | 'PATCH', string, unknown, 'moderator' | 'admin'];
    const tries: Try[] = [
      ['GET', '/api/v1/staff/events', undefined, 'moderator'],
      ['POST', '/api/v1/staff/events', definition({ title: 'Another' }), 'admin'],
      ['PATCH', `/api/v1/staff/events/${draft}`, definition({ description: 'Edited.' }), 'admin'],
      ['POST', `/api/v1/staff/events/${draft}/publish`, undefined, 'admin'],
      ['POST', `/api/v1/staff/events/${draft}/cancel`, { reason: 'Never mind.' }, 'admin'],
      ['POST', `/api/v1/staff/events/${live}/entries/${entry}`, { status: 'forfeit', note: 'Left.' }, 'moderator'],
      ['POST', `/api/v1/staff/events/${live}/matches/1/0`, { winner: entry }, 'moderator'],
      ['POST', `/api/v1/staff/events/${live}/finalize`, undefined, 'moderator'],
    ];
    for (const [method, url, payload, need] of tries) {
      expect((await call(world, null, method, url, payload)).status, `signed out ${method} ${url}`).toBe(401);
      expect((await call(world, ben, method, url, payload)).status, `player ${method} ${url}`).toBe(403);
      if (need === 'admin') expect((await call(world, mod, method, url, payload)).status, `moderator ${method} ${url}`).toBe(403);
    }
    // Nothing a refused request asked for happened.
    expect(await prisma.event.count()).toBe(2);
    expect(await prisma.event.findMany({ orderBy: { title: 'asc' }, select: { title: true, status: true, description: true } })).toEqual([
      { title: 'Pixel Rush', status: 'draft', description: 'Place the most pixels while it runs.' },
      { title: 'Running', status: 'published', description: 'Place the most pixels while it runs.' },
    ]);
    expect(await prisma.eventEntry.findMany({ select: { status: true } })).toEqual([{ status: 'registered' }]);

    // The same requests from someone allowed are not refused for who they are.
    for (const [method, url, payload, need] of tries) {
      const res = await call(world, need === 'admin' ? admin : mod, method, url, payload);
      expect([401, 403], `${need} ${method} ${url}: ${res.raw}`).not.toContain(res.status);
    }
  });

  it('do not run an event they are in themselves', async () => {
    const slug = await publish();
    goto(OPEN);
    for (const p of [mod, ana]) expect((await enter(p, slug)).status).toBe(201);
    const anaEntry = entryOf(await detail(admin, slug), 'ana');
    goto(LIVE);
    expect((await setEntry(slug, anaEntry, 'disqualified')).status).toBe(403);
    expect((await reportMatch(slug, 1, 0, anaEntry)).status).toBe(403);
    goto(OVER);
    expect((await finalize(slug)).status).toBe(403);
    expect(await prisma.event.findFirstOrThrow({ select: { status: true } })).toEqual({ status: 'published' });
    // Someone who is not in it can.
    expect((await setEntry(slug, anaEntry, 'disqualified', 'Used a script.', admin)).status).toBe(200);
    expect((await finalize(slug, admin)).status).toBe(200);
  });

  it('do not run a guild event their old guild is in, once its roster holds them', async () => {
    const slug = await publish({ entryKind: 'guild' });
    const owls = await foundGuild(ana, 'Night Owls', 'OWL');
    await joinGuild(mod, owls);
    goto(OPEN);
    expect((await enter(ana, slug)).status).toBe(201);
    goto(CLOSED);
    await world.app.runEvents?.();
    // Leaving after the close does not take them off the roster the prizes follow.
    expect((await call(world, mod, 'POST', '/api/v1/guilds/leave')).status).toBe(200);
    goto(OVER);
    expect((await finalize(slug)).status).toBe(403);
    expect((await finalize(slug, admin)).status).toBe(200);
  });

  it('keep registration open when a finalize comes too early', async () => {
    const slug = await publish();
    goto(OPEN);
    expect((await finalize(slug, admin)).status).toBe(409);
    expect(await prisma.event.findFirstOrThrow({ select: { rosteredAt: true } })).toEqual({ rosteredAt: null });
    expect((await enter(ana, slug)).status).toBe(201);
  });

  it('can cancel a draft without players ever seeing it', async () => {
    const slug = (await create()).body.slug;
    expect((await call(world, admin, 'POST', `/api/v1/staff/events/${slug}/cancel`, { reason: 'Never mind.' })).status).toBe(200);
    expect((await call(world, ana, 'GET', `/api/v1/events/${slug}`)).status).toBe(404);
    expect((await call<contracts.EventsResponse>(world, ana, 'GET', '/api/v1/events')).body).toEqual({ upcoming: [], live: [], past: [] });
    expect((await detail(mod, slug)).state).toBe('cancelled');
  });

  it('see drafts in the staff list, and players never do', async () => {
    await create();
    const live = await publish({ title: 'Running' });
    const res = await call<contracts.StaffEventsResponse>(world, mod, 'GET', '/api/v1/staff/events');
    expect(res.body.events.map((e) => [e.slug, e.state]).sort()).toEqual([['pixel-rush', 'draft'], [live, 'upcoming']]);
    expect(res.body.games.map((g) => g.id)).toContain('quad');
    const listed = await call<contracts.EventsResponse>(world, ana, 'GET', '/api/v1/events');
    expect(listed.body.upcoming.map((e) => e.slug)).toEqual([live]);
  });

  it('never see another university\'s event', async () => {
    await prisma.tenant.create({ data: { id: 'ten_other', slug: 'other', publicTitle: 'Other U', status: 'active' } });
    await prisma.event.create({
      data: {
        tenantId: 'ten_other', slug: 'their-cup', title: 'Their Cup', description: 'Elsewhere.', format: 'leaderboard', entryKind: 'solo', status: 'published', gameId: 'quad',
        registrationOpensAt: new Date(TIMES.registrationOpensAt), registrationClosesAt: new Date(TIMES.registrationClosesAt), startsAt: new Date(TIMES.startsAt), endsAt: new Date(TIMES.endsAt),
        createdByUserId: admin.userId, scoring: {}, prizes: [],
      },
    });
    goto(OPEN);
    expect((await call(world, ana, 'GET', '/api/v1/events/their-cup')).status).toBe(404);
    expect((await enter(ana, 'their-cup')).status).toBe(404);
    expect((await finalize('their-cup', admin)).status).toBe(404);
    expect((await call(world, admin, 'POST', '/api/v1/staff/events/their-cup/cancel', { reason: 'Not ours.' })).status).toBe(404);
    expect((await call<contracts.StaffEventsResponse>(world, admin, 'GET', '/api/v1/staff/events')).body.events).toEqual([]);
    expect(await prisma.event.findFirstOrThrow({ where: { tenantId: 'ten_other' }, select: { status: true } })).toEqual({ status: 'published' });
    expect(TENANT_ID).not.toBe('ten_other');
  });
});
