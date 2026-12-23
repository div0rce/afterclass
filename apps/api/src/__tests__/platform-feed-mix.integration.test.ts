// The feed's endless mix through the real app and database (docs/FEED.md §7): a slot is filled once
// and comes back the same, a card seen is not shown again, what a player does is counted once for
// their campus, and a card is only ever something that exists.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { TENANT_ID, befriend, call, give, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-20T18:00:00.000Z';
const HOUR = 3600_000;
const at = (hours: number): Date => new Date(Date.parse(NOW) + hours * HOUR);

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

const mix = (p: Player | null, qs = '') => call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix${qs}`);
const mark = (p: Player, id: string, body: feed.MixMark) => call(world, p, 'POST', `/api/v1/feed/mix/${id}`, body);
const kinds = (r: { body: feed.MixResponse }): string[] => r.body.cards.map((c) => c.kind);
const played = (who: Player, score: number) => prisma.campusDay.create({ data: { userId: who.userId, gameId: 'quad', day: new Date('2027-01-20T00:00:00Z'), tenantId: TENANT_ID, score } });
const knockout = (winner: Player, loser: Player, ref: string, hours: number) =>
  platformRepo.feed.add({ tenantId: TENANT_ID, kind: 'knockout.rps', actorUserId: winner.userId, subjectUserId: loser.userId, ref, round: 1, at: at(hours) });
const count = async (kind: string): Promise<{ shown: number; done: number }> => {
  const rows = await prisma.feedCount.findMany({ where: { tenantId: TENANT_ID, kind } });
  return { shown: rows.reduce((n, r) => n + r.shown, 0), done: rows.reduce((n, r) => n + r.done, 0) };
};

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  // The quick match is off here, so these tests are about every other kind; it has its own file.
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600, rewards: { quick: { perDay: 0 } } });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the feed mix', () => {
  it('needs an account, and says so plainly when there is nothing to show', async () => {
    expect((await mix(null)).status).toBe(401);
    await played(ana, 0);
    const empty = await mix(ana);
    expect(empty.status, empty.raw).toBe(200);
    // Quad may be open in this world; every other kind has nothing.
    expect(kinds(empty).filter((k) => k !== 'pixel')).toEqual([]);
    expect(empty.body.next).toBeNull();
    expect(Date.parse(empty.body.opensAt ?? '')).toBeGreaterThan(Date.parse(NOW));
  });

  it('offers a pixel only while there is a canvas that takes one', async () => {
    const open = kinds(await mix(ana));
    await prisma.canvas.updateMany({ data: { status: 'frozen' } });
    world.clock.now += 24 * 3600_000;
    // Whether Quad is on in this world or not, a frozen canvas never gives a pixel card.
    expect(kinds(await mix(ana))).not.toContain('pixel');
    expect(open.filter((k) => k !== 'pixel')).toEqual([]);
  });

  it('shows where the reader stands on the real board, next to a player who may be named', async () => {
    await played(ana, 12);
    await played(ben, 15);
    await played(cat, 40);
    expect((await call(world, ben, 'PATCH', '/api/v1/account', { displayName: 'Benjamin Real' })).status).toBe(200);
    const res = await mix(ana);
    // By handle only: a display name is never sent.
    expect(res.raw).not.toContain('Benjamin');
    const card = res.body.cards.find((c) => c.kind === 'board');
    expect(card).toMatchObject({ kind: 'board', rank: 3, score: 12, gap: 3, ahead: false, other: { handle: 'ben' } });
    // The leader sees the lead over the next one down.
    const lead = (await mix(cat)).body.cards.find((c) => c.kind === 'board');
    expect(lead).toMatchObject({ rank: 1, gap: 25, ahead: true, other: { handle: 'ben' } });
    // A hidden player is skipped: the next one up takes their place.
    expect((await call(world, ben, 'PUT', '/api/v1/feed/me', { hidden: true })).status).toBe(200);
    world.clock.now += 24 * HOUR;
    await prisma.campusDay.updateMany({ data: { day: new Date('2027-01-21T00:00:00Z') } });
    const again = (await mix(ana)).body.cards.find((c) => c.kind === 'board');
    expect(again).toMatchObject({ gap: 28, other: { handle: 'cat' } });
  });

  it('fills a slot once: the same cards come back until they are seen, and a seen card is not shown again', async () => {
    await call(world, ana, 'POST', '/api/v1/feed/seen', {});
    await knockout(ben, cat, 'm1', -30);
    world.clock.now += HOUR;
    const first = await mix(ana);
    const card = first.body.cards.find((c) => c.kind === 'earlier');
    expect(card?.kind === 'earlier' ? card.news : null).toMatchObject({ kind: 'knockout.rps', winner: { handle: 'ben' }, loser: { handle: 'cat' } });
    expect((await mix(ana)).body.cards).toEqual(first.body.cards);
    expect(await prisma.feedShow.count({ where: { userId: ana.userId } })).toBe(first.body.cards.length);

    // Under a second on screen is not a showing.
    expect((await mark(ana, card?.id ?? '', { ms: 400 })).status).toBe(204);
    expect(await count('earlier')).toEqual({ shown: 0, done: 0 });
    expect((await mark(ana, card?.id ?? '', { ms: 1500 })).status).toBe(204);
    expect((await mark(ana, card?.id ?? '', { ms: 900, done: true })).status).toBe(204);
    expect((await mark(ana, card?.id ?? '', { ms: 5000, done: true })).status).toBe(204);
    expect(await count('earlier')).toEqual({ shown: 1, done: 1 });
    expect((await prisma.feedShow.findUniqueOrThrow({ where: { id: card?.id ?? '' } })).ms).toBe(5000);

    expect(kinds(await mix(ana))).not.toContain('earlier');
    // The next day it is still not news to this reader.
    world.clock.now += 24 * HOUR;
    expect(kinds(await mix(ana))).not.toContain('earlier');
    // Another reader has not seen it.
    await call(world, ben, 'POST', '/api/v1/feed/seen', {});
    world.clock.now += HOUR;
    expect(kinds(await mix(ben))).toContain('earlier');
  });

  it('never lets a player report on a card that is not theirs', async () => {
    await call(world, ana, 'POST', '/api/v1/feed/seen', {});
    await knockout(ben, cat, 'm1', -30);
    const card = (await mix(ana)).body.cards.find((c) => c.kind === 'earlier');
    expect((await mark(ben, card?.id ?? '', { done: true })).status).toBe(404);
    expect((await mark(ana, 'nope', { done: true })).status).toBe(404);
    expect((await mark(ana, card?.id ?? '', { ms: -1 })).status).toBe(422);
    expect(await count('earlier')).toEqual({ shown: 0, done: 0 });
  });

  it('offers a guild with an open seat to a player who is in none', async () => {
    await give(ben, 100);
    expect((await call(world, ben, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    const res = await mix(ana);
    const card = res.body.cards.find((c) => c.kind === 'crew');
    expect(card).toMatchObject({ kind: 'crew', guild: { name: 'Night Owls', members: 1 } });
    // Its owner is in a guild already.
    expect(kinds(await mix(ben))).not.toContain('crew');
  });

  it('"show less" is kept for 14 days and "Reset my feed" lifts it', async () => {
    await give(ben, 100);
    expect((await call(world, ben, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    const card = (await mix(ana)).body.cards.find((c) => c.kind === 'crew');
    expect((await mark(ana, card?.id ?? '', { less: true })).status).toBe(204);
    const mute = await prisma.feedMute.findUniqueOrThrow({ where: { userId_kind: { userId: ana.userId, kind: 'crew' } } });
    expect(mute.until.getTime() - world.clock.now).toBe(14 * 24 * HOUR);
    // Turning a card down is a showing with nothing done.
    expect(await count('crew')).toEqual({ shown: 1, done: 0 });
    expect((await call(world, ana, 'POST', '/api/v1/feed/reset', {})).status).toBe(204);
    expect(await prisma.feedMute.count({ where: { userId: ana.userId } })).toBe(0);
  });

  it('"Don\'t tailor my feed" is the player\'s own switch', async () => {
    expect((await call<feed.FeedResponse>(world, ana, 'GET', '/api/v1/feed')).body.tailor).toBe(true);
    const off = await call<feed.FeedPrefs>(world, ana, 'PUT', '/api/v1/feed/me', { tailor: false });
    expect(off.body).toEqual({ hidden: false, tailor: false });
    // Settings reads the switches without reading a feed.
    expect((await call<feed.FeedPrefs>(world, ana, 'GET', '/api/v1/feed/me')).body).toEqual({ hidden: false, tailor: false });
    expect((await call(world, null, 'GET', '/api/v1/feed/me')).status).toBe(401);
    expect((await call(world, ana, 'PUT', '/api/v1/feed/me', {})).status).toBe(422);
    expect((await call(world, ana, 'PUT', '/api/v1/feed/me', { tailor: 'no' })).status).toBe(422);
    expect((await call<feed.FeedResponse>(world, ben, 'GET', '/api/v1/feed')).body.tailor).toBe(true);
  });

  it('keeps a card about a friend marked as someone the reader knows', async () => {
    await befriend(world, ana, ben);
    await played(ana, 12);
    await played(ben, 15);
    await mix(ana);
    expect(await prisma.feedShow.findFirst({ where: { userId: ana.userId, kind: 'board' }, select: { known: true, arm: true, situation: true } }))
      .toEqual({ known: true, arm: 'start', situation: expect.stringMatching(/^day-(new|old)$/) });
  });

  it('deletes what players were shown after 90 days', async () => {
    await call(world, ana, 'POST', '/api/v1/feed/seen', {});
    await knockout(ben, cat, 'm1', -30);
    await mix(ana);
    expect(await prisma.feedShow.count()).toBeGreaterThan(0);
    await platformRepo.feed.sweep(at(-1), at(89 * 24));
    expect(await prisma.feedShow.count()).toBeGreaterThan(0);
    await platformRepo.feed.sweep(at(1), at(91 * 24));
    expect(await prisma.feedShow.count()).toBe(0);
  });
});
