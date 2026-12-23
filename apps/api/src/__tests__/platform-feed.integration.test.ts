// The feed through the real app and database (docs/FEED.md): a claimed drop reaches the campus an
// hour on by handle, your own news comes first, and nobody is named who is hidden, blocked, a
// load-test account or from another campus. The catch-up starts where the reader last caught up.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { TENANT_ID, befriend, call, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-20T18:00:00.000Z';
const HOUR = 3600_000;
const at = (hours: number): Date => new Date(Date.parse(NOW) + hours * HOUR);
const ITEM = 'feed-pin';

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

const read = (p: Player | null, qs = '') => call<feed.FeedResponse>(world, p, 'GET', `/api/v1/feed${qs}`);
const kinds = (r: { body: feed.FeedResponse }): string[] => r.body.cards.map((c) => c.kind);
const knockout = (winner: Player, loser: Player, ref: string, hours: number) =>
  platformRepo.feed.add({ tenantId: TENANT_ID, kind: 'knockout.rps', actorUserId: winner.userId, subjectUserId: loser.userId, ref, round: 2, at: at(hours) });
const finished = (who: Player, hours: number) => platformRepo.feed.add({ tenantId: TENANT_ID, kind: 'daily.finished', actorUserId: who.userId, ref: '2027-01-20', at: at(hours) });
const counter = async (key: string): Promise<number> => (await prisma.dailyCounter.aggregate({ where: { metric: 'feed', key }, _sum: { n: true } }))._sum.n ?? 0;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  await prisma.item.deleteMany({ where: { id: ITEM } });
  await prisma.item.create({ data: { id: ITEM, kind: 'collectible', name: 'George St pin', rarity: 'rare', price: null, art: { kind: 'pixels', size: 1, rows: ['#'] } } });
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
});
afterAll(async () => {
  await prisma.item.deleteMany({ where: { id: ITEM } });
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the feed', () => {
  it('always opens on the Today card, and needs a campus when signed out', async () => {
    const mine = await read(ana);
    expect(mine.status, mine.raw).toBe(200);
    expect(mine.body.cards).toEqual([{ id: 'today', kind: 'today', daily: expect.stringMatching(/^(off|open)$/), streak: 0, result: null }]);
    expect(mine.body.hidden).toBe(false);
    expect((await read(null)).status).toBe(404);
    const guest = await read(null, '?campus=rutgers');
    expect(guest.status, guest.raw).toBe(200);
    expect(guest.body.hidden).toBeNull();
    expect((await read(null, '?campus=nowhere')).status).toBe(404);
  });

  it('names a claimed drop to the whole campus an hour later, by the drop\'s name and never its place', async () => {
    await promote(cat, 'admin');
    const made = await call<{ code: string }>(world, cat, 'POST', '/api/v1/staff/drops', { name: 'The George St drop', place: 'Counter at 12 George St', itemId: ITEM, startsAt: at(-1).toISOString(), endsAt: at(48).toISOString() });
    expect(made.status, made.raw).toBe(201);
    expect((await call(world, ben, 'PATCH', '/api/v1/account', { displayName: 'Benjamin Real' })).status).toBe(200);
    expect((await call(world, ben, 'POST', `/api/v1/drops/${made.body.code}/claim`, {})).status).toBe(201);
    // Claiming twice records it once.
    expect((await call(world, ben, 'POST', `/api/v1/drops/${made.body.code}/claim`, {})).status).toBe(200);
    expect(await prisma.feedEvent.count({ where: { kind: 'drop.claimed' } })).toBe(1);

    expect(kinds(await read(ana))).toEqual(['today']);
    world.clock.now += HOUR;
    const later = await read(ana);
    const card = later.body.cards[1];
    expect(card).toMatchObject({ kind: 'drop.claimed', count: 1, closeness: 'campus', drop: { name: 'The George St drop', item: { name: 'George St pin' } } });
    expect(card?.kind === 'drop.claimed' ? card.people.map((p) => p.handle) : []).toEqual(['ben']);
    expect(later.raw).not.toContain('12 George St');
    // By handle only: a display name can be a real name, and the feed never sends one.
    expect(later.raw).not.toContain('Benjamin');
    // Catching up before the hour is over does not lose it: it counts from when it could be shown.
    const dan = await signIn(world, 'dan');
    world.clock.now -= HOUR;
    expect(kinds(await read(dan))).toEqual(['today']);
    expect((await call(world, dan, 'POST', '/api/v1/feed/seen', {})).status).toBe(204);
    world.clock.now += HOUR;
    expect(kinds(await read(dan))).toEqual(['today', 'drop.claimed']);
    // A visitor reads the same public card.
    expect(kinds(await read(null, '?campus=rutgers'))).toEqual(['today', 'drop.claimed']);
  });

  it('puts your own news first, then a friend\'s, then the campus\'s', async () => {
    const dan = await signIn(world, 'dan');
    await befriend(world, ana, ben);
    await knockout(cat, dan, 'm-campus', -1);
    await knockout(ben, dan, 'm-friend', -3);
    await knockout(cat, ana, 'm-me', -30);
    const got = await read(ana);
    expect(got.body.cards.slice(1).map((c) => ('closeness' in c ? c.closeness : ''))).toEqual(['you', 'friend', 'campus']);
    expect(got.body.cards[1]).toMatchObject({ kind: 'knockout.rps', round: 2, winner: { handle: 'cat' }, loser: { handle: 'ana' } });
  });

  it('folds everyone who finished the day into one card with the real count', async () => {
    const dan = await signIn(world, 'dan');
    const eve = await signIn(world, 'eve');
    for (const [i, p] of [ben, cat, dan, eve].entries()) await finished(p, -1 - i);
    const card = (await read(ana)).body.cards[1];
    expect(card).toMatchObject({ kind: 'daily.finished', day: '2027-01-20', count: 4 });
    expect(card?.kind === 'daily.finished' ? card.people.map((p) => p.handle) : []).toEqual(['ben', 'cat', 'dan']);
  });

  it('names nobody who is hidden, blocked either way, a load-test account or on another campus', async () => {
    const dan = await signIn(world, 'dan');
    await knockout(ben, cat, 'm1', -1);
    expect(kinds(await read(ana))).toEqual(['today', 'knockout.rps']);

    // Hide me: off every feed, including as the one knocked out.
    expect((await call(world, cat, 'PUT', '/api/v1/feed/me', { hidden: 'yes' })).status).toBe(422);
    expect((await call<feed.FeedPrefs>(world, cat, 'PUT', '/api/v1/feed/me', { hidden: true })).body).toEqual({ hidden: true, tailor: true });
    expect((await read(cat)).body.hidden).toBe(true);
    expect(kinds(await read(ana))).toEqual(['today']);
    expect(kinds(await read(null, '?campus=rutgers'))).toEqual(['today']);
    await call(world, cat, 'PUT', '/api/v1/feed/me', { hidden: false });
    expect(kinds(await read(ana))).toEqual(['today', 'knockout.rps']);

    // A block hides each from the other, and from nobody else.
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect(kinds(await read(ana))).toEqual(['today']);
    expect(kinds(await read(ben))).toEqual(['today', 'knockout.rps']);
    await finished(ana, -1);
    expect(kinds(await read(ben))).toEqual(['today', 'knockout.rps']);
    expect(kinds(await read(dan))).toEqual(['today', 'knockout.rps', 'daily.finished']);

    // A load-test account is never named.
    await prisma.user.update({ where: { id: dan.userId }, data: { isSynthetic: true } });
    await knockout(dan, cat, 'm2', -1);
    expect((await read(cat)).raw).not.toContain('"dan"');

    // Another campus's events stay there.
    const zed = await outsider('zed');
    await platformRepo.feed.add({ tenantId: 'ten_other', kind: 'daily.finished', actorUserId: zed, ref: '2027-01-20', at: at(-1) });
    expect((await read(cat)).raw).not.toContain('zed');
  });

  it('counts a player who said they are under 18 and never names them', async () => {
    await finished(ana, -3);
    await finished(ben, -2);
    await knockout(ana, cat, 'm-minor', -1);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { adult: false })).status).toBe(200);
    const seen = await read(cat);
    // Two finished: one is named, both are counted.
    const done = seen.body.cards.find((c) => c.kind === 'daily.finished');
    expect(done).toMatchObject({ count: 2, people: [{ handle: 'ben' }] });
    // A knockout names both players, so with one under 18 there is no card.
    expect(kinds(seen)).not.toContain('knockout.rps');
    expect(seen.raw).not.toContain('"ana"');
    // Alone, there is nobody to name and so no card.
    await prisma.feedEvent.deleteMany({ where: { actorUserId: ben.userId } });
    expect(kinds(await read(cat))).not.toContain('daily.finished');
  });

  it('starts the next catch-up where the reader caught up, and counts opens and catch-ups', async () => {
    await knockout(ben, cat, 'm1', -1);
    expect((await call(world, null, 'POST', '/api/v1/feed/seen', {})).status).toBe(401);
    expect(kinds(await read(ana))).toEqual(['today', 'knockout.rps']);
    expect((await call(world, ana, 'POST', '/api/v1/feed/seen', {})).status).toBe(204);
    expect(kinds(await read(ana))).toEqual(['today']);
    // Someone else has not caught up.
    expect(kinds(await read(ben))).toEqual(['today', 'knockout.rps']);
    world.clock.now += HOUR;
    await knockout(cat, ben, 'm2', 0.5);
    expect(kinds(await read(ana))).toEqual(['today', 'knockout.rps']);
    expect(await counter('caught_up')).toBe(1);

    // Catching up covers the feed that was sent, not what happened while it sat open.
    const open = await read(ben);
    world.clock.now += HOUR;
    await knockout(ana, cat, 'm3', 1.75);
    expect((await call(world, ben, 'POST', '/api/v1/feed/seen', { until: open.body.until })).status).toBe(204);
    expect(kinds(await read(ben))).toEqual(['today', 'knockout.rps']);
    expect((await call(world, ben, 'POST', '/api/v1/feed/seen', { until: 'soon' })).status).toBe(422);
    expect(await counter('opened')).toBe(6);
  });

  it('forgets a player\'s events with their account', async () => {
    await knockout(ben, cat, 'm1', -1);
    await finished(cat, -1);
    await prisma.user.delete({ where: { id: cat.userId } });
    expect(await prisma.feedEvent.count()).toBe(0);
  });
});
