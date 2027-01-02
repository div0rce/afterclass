// What a player tells us at first run (graduation year, the 18 and over line, an optional Instagram handle),
// what follows from it (an under-18 player is counted and never named on the feed; a handle is for
// adults and signed-in readers only), the week on the campus clock, and the staff hit bar.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform, type feed } from '@quad/core';
import { GAME_HOST, TENANT_ID, call, makeWorld, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// Tuesday of launch week, noon on campus (New York is five hours behind UTC in January).
const NOW = '2027-01-19T17:00:00Z';
const HOUR = 3_600_000;
const ITEM = 'details_test_item';

let world: World;
let ana: Player;
let ben: Player;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, texts: 'not_configured', sessionTtlSeconds: 90 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  await reset(); // the drop and the claim that hold the item
  await prisma.item.deleteMany({ where: { id: ITEM } });
  await world?.app.close();
  await prisma.$disconnect();
});

type Account = Extract<platform.AccountResponse, { authenticated: true }>;
const patch = (p: Player, body: unknown) => call<Account>(world, p, 'PATCH', '/api/v1/account', body);
const details = async (p: Player) => (await call<Account>(world, p, 'GET', '/api/v1/account')).body.details;
const complete = (p: Player) => call<platform.CompleteOnboardingResponse>(world, p, 'POST', '/api/v1/account/onboarding/complete', {});
const profile = (reader: Player | null, handle: string) => call<platform.PlayerProfile>(world, reader, 'GET', `/api/v1/players/${handle}`);

describe('graduation year and the 18 and over line', () => {
  it('are both behind a player before first run can finish', async () => {
    expect(await details(ana)).toEqual({ graduationYear: null, age: null, ageLine: false, instagram: null });
    const offer = await call<platform.OnboardingResponse>(world, ana, 'GET', '/api/v1/account/onboarding');
    expect(offer.body.years).toEqual([2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034]);

    const early = await complete(ana);
    expect([early.status, (early.body as unknown as { error: { details: unknown } }).error.details]).toEqual([409, { reason: 'details_required' }]);
    expect((await patch(ana, { graduationYear: 2029 })).status).toBe(200);
    expect((await complete(ana)).status).toBe(409); // the year alone is not enough
    expect((await patch(ana, { ageLine: true })).body.details).toEqual({ graduationYear: 2029, age: 'adult', ageLine: true, instagram: null });
    expect((await complete(ana)).body).toMatchObject({ onboarded: true, granted: 150 });
  });

  it('lets an app from before the line finish with the answer it still asks for', async () => {
    expect((await patch(ana, { graduationYear: 2029, adult: true })).body.details).toMatchObject({ age: 'adult', ageLine: false });
    expect((await complete(ana)).status).toBe(200);
  });

  it('takes only a year on the list, a true or false, and a line that was passed', async () => {
    for (const bad of [false, 'yes', 1, null]) expect((await patch(ana, { ageLine: bad })).status, String(bad)).toBe(422);
    for (const bad of [2026, 2035, '2028', 2028.5, null]) expect((await patch(ana, { graduationYear: bad })).status, String(bad)).toBe(422);
    for (const bad of ['yes', 1, null]) expect((await patch(ana, { adult: bad })).status, String(bad)).toBe(422);
    expect(await details(ana)).toEqual({ graduationYear: null, age: null, ageLine: false, instagram: null });
  });

  it('lets an account that finished first run before the questions existed carry on', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { onboardedAt: new Date(NOW) } });
    expect((await complete(ana)).status).toBe(200);
  });
});

describe('the 18 and over line (ADR-0059)', () => {
  const session = async (p: Player) => (await call<{ onboarded: boolean; ageLine: boolean }>(world, p, 'GET', '/api/v1/session', undefined, { host: GAME_HOST })).body;
  const age = (p: Player) => prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { adultAttestedAt: true, ageLineAt: true, minorSaidAt: true } });

  it('leaves an account that said it is under 18 under 18, and counts it as told', async () => {
    await patch(ana, { adult: false });
    const before = await age(ana);
    expect((await patch(ana, { ageLine: true })).body.details).toMatchObject({ age: 'minor', ageLine: true });
    expect(await age(ana)).toEqual({ ...before, ageLineAt: new Date(NOW) });
    // Still none of what is for adults: no handle, no passing, no game for players of 18 or over.
    expect((await patch(ana, { instagram: 'ana.paints' })).status).toBe(403);
    expect(await platformRepo.passing.turnOn(ana.userId, new Date(NOW))).toBe(false);
    expect((await call<{ shelf: unknown[] }>(world, ana, 'GET', '/api/v1/arcade/adults')).body.shelf).toEqual([]);
    expect(await platformRepo.feed.hiddenAmong([ana.userId])).toEqual(new Set([ana.userId]));
  });

  it('lets everyone else into what is for adults, and says nothing to a shop', async () => {
    expect((await session(ana)).ageLine).toBe(false);
    await patch(ana, { ageLine: true });
    expect((await session(ana)).ageLine).toBe(true);
    expect((await patch(ana, { instagram: 'ana.paints' })).body.details).toMatchObject({ age: 'adult', instagram: 'ana.paints' });
    expect(await platformRepo.passing.turnOn(ana.userId, new Date(NOW))).toBe(true);
    // The box at checkout is the only thing an offer or a payment reads (ADR-0023): the line writes nothing there.
    expect((await age(ana)).adultAttestedAt).toBeNull();
    expect(await platformRepo.plus.age(ana.userId)).toBeNull();
    expect(await platformRepo.plus.attestedAt(ana.userId)).toBeNull();
    expect((await call(world, ana, 'POST', '/api/v1/plus/checkout', {})).status).not.toBe(200);
  });

  it('is undone by saying under 18 afterwards, and goes with a deleted account', async () => {
    await patch(ana, { ageLine: true, instagram: null });
    expect((await patch(ana, { adult: false })).body.details).toMatchObject({ age: 'minor', instagram: null });
    await platformRepo.erasure.erase(ana.userId, new Date(NOW), []);
    expect(await age(ana)).toEqual({ adultAttestedAt: null, ageLineAt: null, minorSaidAt: null });
  });
});

describe('an Instagram handle', () => {
  it('is off by default, and only an account that is 18 or older can add one', async () => {
    const unasked = await patch(ana, { instagram: 'ana.paints' });
    expect([unasked.status, (unasked.body as unknown as { error: { details: unknown } }).error.details]).toEqual([403, { reason: 'adult_required' }]);
    await patch(ana, { adult: false });
    expect((await patch(ana, { instagram: 'ana.paints' })).status).toBe(403);
    expect((await patch(ana, { adult: true, instagram: '@Ana.Paints' })).body.details).toMatchObject({ age: 'adult', instagram: 'ana.paints' });
    for (const bad of ['https://instagram.com/ana', 'two words', '.ana', 'a'.repeat(31), 7]) expect((await patch(ana, { instagram: bad })).status, String(bad)).toBe(422);
    expect((await details(ana)).instagram).toBe('ana.paints');
    // Taking it off needs nothing.
    expect((await patch(ana, { instagram: null })).body.details.instagram).toBeNull();
  });

  it('cannot come back through a write that raced an "under 18" answer', async () => {
    await patch(ana, { adult: true, instagram: 'ana.paints' });
    await patch(ana, { adult: false });
    // The write a request would make after checking the age just before the answer changed.
    expect(await platformRepo.accounts.update(ana.userId, { instagram: 'ana.paints' }, new Date(NOW))).toEqual({ kind: 'adult_required' });
    expect((await patch(ana, { adult: true })).body.details).toMatchObject({ age: 'adult', instagram: null });
  });

  it('shows on the profile to signed-in players only, and never once the owner says under 18', async () => {
    await patch(ana, { adult: true, instagram: 'ana.paints' });
    expect((await profile(ben, 'ana')).body.instagram).toBe('ana.paints');
    expect((await profile(ana, 'ana')).body.instagram).toBe('ana.paints');
    expect((await profile(null, 'ana')).status).toBe(401);
    // A profile closed to this reader sends the card alone.
    await patch(ana, { privacy: { profileVisibility: 'private' } });
    expect((await profile(ben, 'ana')).body).toMatchObject({ limited: true });
    expect((await profile(ben, 'ana')).raw).not.toContain('ana.paints');
    await patch(ana, { privacy: { profileVisibility: 'public' } });

    // Saying under 18 removes the handle in the same write.
    expect((await patch(ana, { adult: false })).body.details).toMatchObject({ age: 'minor', instagram: null });
    expect((await profile(ben, 'ana')).body.instagram).toBeUndefined();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId }, select: { instagramHandle: true, adultAttestedAt: true } }))).toEqual({ instagramHandle: null, adultAttestedAt: null });
    // A handle left behind by any other path is still not sent while the account says under 18.
    await prisma.user.update({ where: { id: ana.userId }, data: { instagramHandle: 'ana.paints' } });
    expect((await profile(ben, 'ana')).raw).not.toContain('ana.paints');
  });

  it('is never on the account of anyone else, the feed or a board', async () => {
    await patch(ana, { adult: true, instagram: 'ana.paints' });
    await place(world, ana, 1, 1);
    await platformRepo.feed.add({ tenantId: TENANT_ID, kind: 'daily.finished', actorUserId: ana.userId, ref: '2027-01-19', at: new Date(Date.parse(NOW) - HOUR) });
    for (const url of ['/api/v1/account', '/api/v1/feed', '/api/v1/scores?board=quad.placed&period=week', '/api/v1/friends']) {
      const res = await call(world, ben, 'GET', url);
      expect(res.status, url).toBe(200);
      expect(res.raw, url).not.toContain('ana.paints');
    }
  });
});

describe('a player who says they are under 18', () => {
  const feedOf = async (reader: Player) => (await call<feed.FeedResponse>(world, reader, 'GET', '/api/v1/feed')).raw;

  it('is counted and ranked, and named on nobody’s feed until they say otherwise', async () => {
    const at = new Date(Date.parse(NOW) - HOUR);
    await platformRepo.feed.add({ tenantId: TENANT_ID, kind: 'daily.finished', actorUserId: ana.userId, ref: '2027-01-19', at });
    await place(world, ana, 2, 2);
    expect(await feedOf(ben)).toContain('"ana"');

    await patch(ana, { adult: false });
    expect(await feedOf(ben)).not.toContain('"ana"');
    expect(await platformRepo.feed.hiddenAmong([ana.userId, ben.userId])).toEqual(new Set([ana.userId]));
    // Still on the board, by handle, with the same points: a result is public (docs/FEED.md).
    const board = await call<platform.ScoresResponse>(world, ben, 'GET', '/api/v1/scores?board=quad.placed&period=week');
    expect(board.body.rows.map((r) => [r.card?.handle, r.score])).toEqual([['ana', 1]]);
    // Their own "hide me" switch is untouched: this is a separate rule, lifted by the age answer alone.
    expect((await call<feed.FeedPrefs>(world, ana, 'GET', '/api/v1/feed/me')).body.hidden).toBe(false);

    await patch(ana, { adult: true });
    expect(await feedOf(ben)).toContain('"ana"');
  });
});

describe('the week on the campus clock', () => {
  const week = async () => (await call<platform.ScoresResponse>(world, ana, 'GET', '/api/v1/scores?board=quad.placed&period=week')).body.rows.map((r) => [r.card?.handle, r.score]);

  it('keeps Sunday night on campus in the week that is ending', async () => {
    // Sunday Jan 24, 9 pm in New York: already Monday in UTC.
    world.clock.now = Date.parse('2027-01-25T02:00:00Z');
    expect(await place(world, ana, 3, 3)).toBe(201);
    expect(await week()).toEqual([['ana', 1]]);
    expect(await prisma.campusDay.findMany({ select: { day: true, score: true } })).toEqual([{ day: new Date('2027-01-24'), score: 1 }]);
    expect(await prisma.gameDay.findMany({ select: { day: true, score: true } })).toEqual([{ day: new Date('2027-01-25'), score: 1 }]);

    // Monday 12:30 am on campus: a new week, and the board starts over.
    world.clock.now = Date.parse('2027-01-25T05:30:00Z');
    expect(await week()).toEqual([]);
    expect(await place(world, ben, 4, 4)).toBe(201);
    expect(await week()).toEqual([['ben', 1]]);
  });

  it('rebuilds the campus days from Quad’s event log on each campus’s own clock', async () => {
    await place(world, ana, 5, 5);
    // The log stamps an event with the database's time, not the test clock: read the day from it.
    const { createdAt } = await prisma.pixelEvent.findFirstOrThrow({ where: { actorUserId: ana.userId, type: 'PixelPlaced' }, select: { createdAt: true } });
    const dayIn = (zone: string): Date => new Date(platform.localDay(createdAt, zone));
    const days = async () => (await prisma.campusDay.findMany({ select: { day: true, score: true } }));
    // Two clocks a day apart at every instant: the same play falls on different campus days.
    const [east, west] = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'] as const;
    expect(dayIn(east)).not.toEqual(dayIn(west));
    await platformRepo.scores.recountQuad(new Map([[TENANT_ID, east]]));
    expect(await days()).toEqual([{ day: dayIn(east), score: 1 }]);
    // One row moved: the right day added and the wrong one removed. The UTC tally is left alone.
    expect(await platformRepo.scores.recountQuad(new Map([[TENANT_ID, west]]))).toEqual({ days: 2, seasons: 0 });
    expect(await days()).toEqual([{ day: dayIn(west), score: 1 }]);
    expect(await prisma.gameDay.findMany({ select: { day: true } })).toEqual([{ day: dayIn('UTC') }]);
    expect(await platformRepo.scores.recountQuad(new Map([[TENANT_ID, west]]))).toEqual({ days: 0, seasons: 0 });
  });
});

describe('the staff hit bar', () => {
  const bar = (p: Player | null, qs = '') => call<platform.StaffBarResponse>(world, p, 'GET', `/api/v1/staff/bar${qs}`);

  it('is for admins, and reads their own campus whatever they ask for', async () => {
    expect((await bar(null)).status).toBe(401);
    expect((await bar(ana)).status).toBe(403);
    await promote(ana, 'moderator');
    expect((await bar(ana)).status).toBe(403);
    await promote(ana, 'admin');
    const res = await bar(ana, '?campus=ten_other');
    expect(res.status, res.raw).toBe(200);
    expect(res.body).toMatchObject({ campus: { id: TENANT_ID }, campuses: [], launch: { day: '2027-01-19', readDay: '2027-02-15' }, today: '2027-01-19' });
    expect(res.body.measures.map((m) => m.id)).toEqual(['next_day', 'week4', 'sticky', 'weekly', 'caught_up', 'room_setup', 'room_visits', 'share', 'invite', 'drops', 'players']);
  });

  it('counts players, the feed, chalk zones and drop spots from what is stored, and names nobody', async () => {
    await promote(ana, 'admin');
    // Two players on launch day; one is back the next day.
    await place(world, ana, 1, 1);
    await place(world, ben, 2, 2);
    // A visitor arrives by the Busch chalk address twice (two browsers), and one of them signs up and plays.
    for (let i = 0; i < 2; i += 1) expect((await call(world, null, 'POST', '/api/v1/visits', { source: 'chalk', medium: 'street', campaign: 'busch' })).status).toBe(204);
    const cyd = await signIn(world, 'cyd');
    await prisma.user.update({ where: { id: cyd.userId }, data: { signupSource: 'chalk', signupMedium: 'street', signupCampaign: 'busch', createdAt: new Date(world.clock.now) } }); // an account is stamped with the database's time, not the test clock
    await place(world, cyd, 3, 3);
    // The feed: ben opens it and reaches the end.
    await call(world, ben, 'GET', '/api/v1/feed');
    await call(world, ben, 'POST', '/api/v1/feed/seen', { until: new Date(world.clock.now).toISOString() });
    // A drop at a shop, claimed by ben.
    await prisma.item.deleteMany({ where: { id: ITEM } });
    await prisma.item.create({ data: { id: ITEM, kind: 'collectible', name: 'Easton pin', rarity: 'rare', price: null, art: { kind: 'pixels', size: 1, rows: ['#'] } } });
    const made = await call<{ code: string }>(world, ana, 'POST', '/api/v1/staff/drops', { name: 'The Easton drop', place: 'Easton Ave counter', itemId: ITEM, startsAt: new Date(world.clock.now - HOUR).toISOString(), endsAt: new Date(world.clock.now + 20 * 24 * HOUR).toISOString() });
    expect(made.status, made.raw).toBe(201);
    expect((await call(world, ben, 'POST', `/api/v1/drops/${made.body.code}/claim`, {})).status).toBe(201);

    world.clock.now += 24 * HOUR;
    await place(world, ana, 4, 4);
    world.clock.now += 24 * HOUR; // Jan 21: the 20th is over

    const res = await bar(ana);
    expect(res.status, res.raw).toBe(200);
    const m = Object.fromEntries(res.body.measures.map((x) => [x.id, x]));
    expect([m['next_day']?.rate?.k, m['next_day']?.rate?.n]).toEqual([1, 3]);
    expect(m['players']).toMatchObject({ value: 3, hit: 150, worry: 75, status: 'watch', note: '150 by Jan 31' });
    expect([m['caught_up']?.rate?.k, m['caught_up']?.rate?.n, m['caught_up']?.status]).toEqual([1, 1, 'hit']);
    expect(m['week4']).toMatchObject({ value: null, status: 'wait' });
    expect(m['room_setup']).toMatchObject({ value: null, status: 'wait', note: 'The room is not counting yet' });
    expect(m['drops']).toMatchObject({ value: 1, status: 'worry' });
    expect(res.body.shops).toEqual([{ name: 'Easton Ave counter', claims: 1 }]);
    expect(res.body.season).toEqual({ from: '2027-01-19', to: '2027-02-15' });
    expect(res.body.zones).toEqual([
      { path: 'busch', name: 'Busch', visits: 2, signups: 1, played: 1 },
      { path: 'livi', name: 'Livingston', visits: 0, signups: 0, played: 0 },
      { path: 'cac', name: 'College Ave', visits: 0, signups: 0, played: 0 },
      { path: 'cook', name: 'Cook/Douglass', visits: 0, signups: 0, played: 0 },
    ]);
    expect(res.body.counts).toContainEqual({ label: 'Feed opened', n: 1 });
    expect(res.body.counts).toContainEqual({ label: 'Drop claimed', n: 1 });
    // Aggregate only: no handle, id or address of any player is in the answer.
    for (const p of [ana, ben, cyd]) for (const secret of [p.handle === 'ana' ? '"ana"' : p.handle, p.userId, p.email]) expect(res.raw).not.toContain(secret);
  });
});

// The look of a profile page (docs/PROFILES.md §5b): Afterclass+ puts it on, the server decides, and
// it shows only while the subscription is paid up.
describe('a profile look', () => {
  const subscribe = (p: Player, status = 'active') =>
    prisma.plusSubscription.upsert({
      where: { id: `sub_look_${p.userId}` },
      create: { id: `sub_look_${p.userId}`, userId: p.userId, customerId: `cus_look_${p.userId}`, status, currentPeriodStart: new Date(Date.parse(NOW) - 24 * HOUR), currentPeriodEnd: new Date(Date.parse(NOW) + 24 * HOUR) },
      update: { status },
    });
  const reason = (res: { body: unknown }) => (res.body as { error: { details: unknown } }).error.details;

  it('is refused without Afterclass+, with nothing written', async () => {
    const res = await patch(ana, { look: { color: 'rose', card: 'ticket' } });
    expect([res.status, reason(res)]).toEqual([403, { reason: 'plus_required' }]);
    expect(await prisma.user.findUnique({ where: { id: ana.userId }, select: { profileColor: true, profileCard: true } })).toEqual({ profileColor: null, profileCard: null });
    expect((await profile(ana, 'ana')).body.look).toBeUndefined();
  });

  it('takes only a color and a card from the lists', async () => {
    await subscribe(ana);
    for (const bad of [{ color: '#ff0000' }, { color: 'toString' }, { card: 'gold' }, { card: 3 }, 'rose', null, []]) expect((await patch(ana, { look: bad })).status, JSON.stringify(bad)).toBe(422);
    expect((await profile(ana, 'ana')).body.look).toBeUndefined();
  });

  it('shows to every reader while the owner subscribes, and waits, stored, when they do not', async () => {
    await subscribe(ana);
    expect((await patch(ana, { look: { color: 'rose', card: 'ticket' } })).status).toBe(200);
    expect((await profile(ben, 'ana')).body).toMatchObject({ plus: true, look: { color: 'rose', card: 'ticket' } });
    // One choice changes and the other stays.
    await patch(ana, { look: { card: 'marquee' } });
    expect((await profile(ana, 'ana')).body.look).toEqual({ color: 'rose', card: 'marquee' });

    await subscribe(ana, 'canceled');
    const lapsed = (await profile(ben, 'ana')).body;
    expect([lapsed.plus, lapsed.look]).toEqual([undefined, undefined]);
    // Nothing new goes on while lapsed, but what was picked is kept for when it is paid again.
    expect((await patch(ana, { look: { color: 'ice' } })).status).toBe(403);
    await subscribe(ana);
    expect((await profile(ben, 'ana')).body.look).toEqual({ color: 'rose', card: 'marquee' });
  });

  it('comes off without Afterclass+', async () => {
    await subscribe(ana);
    await patch(ana, { look: { color: 'rose', card: 'photo' } });
    await subscribe(ana, 'canceled');
    expect((await patch(ana, { look: { color: null, card: null } })).status).toBe(200);
    await subscribe(ana);
    expect((await profile(ana, 'ana')).body.look).toBeUndefined();
  });

  it('is not sent with a profile closed to the reader', async () => {
    await subscribe(ana);
    await patch(ana, { look: { color: 'rose' }, privacy: { profileVisibility: 'private' } });
    const closed = await profile(ben, 'ana');
    expect(closed.body).toMatchObject({ limited: true });
    expect(closed.raw).not.toContain('rose');
  });
});
