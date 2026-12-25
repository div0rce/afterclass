// The quick match through the real app and database (docs/FEED.md §7.6): a locked hand meets another
// real player's stored hand or waits for one, a stored hand is met once by each player, the daily
// number of hands holds, and the result is news by handle only.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { feed, quick } from '@quad/core';
import { TENANT_ID, call, makeWorld, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-20T18:00:00.000Z';
const DAY = 86_400_000;

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

const lock = (p: Player | null, moves: unknown, w: World = world) => call<quick.QuickResponse>(w, p, 'POST', '/api/v1/quick', { moves });
const feedOf = (p: Player) => call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed');
const mix = (p: Player, w: World = world) => call<feed.MixResponse>(w, p, 'GET', '/api/v1/feed/mix');
const quickNews = (r: { body: feed.FeedResponse }): feed.QuickCard | undefined => r.body.cards.find((c): c is feed.QuickCard => c.kind === 'quick.won');
const ROCKS = ['rock', 'rock', 'rock'];
const PAPERS = ['paper', 'paper', 'paper'];
const BLADES = ['scissors', 'scissors', 'scissors'];

async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600, rewards });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the quick match', () => {
  it('needs an account and a hand of three throws', async () => {
    expect((await lock(null, ROCKS)).status).toBe(401);
    for (const bad of [undefined, 'rock', ['rock', 'rock'], ['rock', 'rock', 'rock', 'rock'], ['rock', 'paper', 'lizard']]) {
      expect((await lock(ana, bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect(await prisma.quickPlay.count()).toBe(0);
  });

  it('is off when no hands a day are allowed', async () => {
    await start({ quick: { perDay: 0 } });
    expect((await lock(ana, ROCKS)).status).toBe(404);
    expect((await mix(ana)).body.cards.map((c) => c.kind)).not.toContain('match');
  });

  it('tells the RPS room whether it is on and how many hands are left today', async () => {
    const left = (p: Player | null) => call<quick.QuickHome>(world, p, 'GET', '/api/v1/quick');
    expect((await left(null)).status).toBe(401);
    expect((await left(ana)).body).toEqual({ open: true, left: 20 });
    await lock(ana, ROCKS);
    expect((await left(ana)).body).toEqual({ open: true, left: 19 });
    expect((await left(ben)).body).toEqual({ open: true, left: 20 });
    await start({ quick: { perDay: 0 } });
    expect((await left(ana)).body).toEqual({ open: false, left: 0 });
  });

  it('a hand with nobody to meet waits, and the next player meets it', async () => {
    const first = await lock(ana, ROCKS);
    expect(first.status, first.raw).toBe(200);
    expect(first.body).toEqual({ state: 'waiting', mine: ROCKS, left: 19 });

    expect((await call(world, ana, 'PATCH', '/api/v1/account', { displayName: 'Ana Real' })).status).toBe(200);
    const second = await lock(ben, ['paper', 'rock', 'scissors']);
    expect(second.body).toMatchObject({ state: 'played', mine: ['paper', 'rock', 'scissors'], theirs: ROCKS, opponent: { handle: 'ana' }, score: { mine: 1, theirs: 1, outcome: 'drew' }, left: 19 });
    // By handle only: a display name is never sent.
    expect(second.raw).not.toContain('Ana Real');
    // A draw is nobody's news.
    expect(await prisma.feedEvent.count({ where: { kind: 'quick.won' } })).toBe(0);

    const third = await lock(cat, PAPERS);
    // Ben's hand has been met by nobody, so it goes before Ana's.
    expect(third.body).toMatchObject({ state: 'played', opponent: { handle: 'ben' }, theirs: ['paper', 'rock', 'scissors'], score: { mine: 1, theirs: 1, outcome: 'drew' } });
  });

  it('tells both players who won, as one card for the day', async () => {
    await lock(ana, ROCKS);
    const won = await lock(ben, PAPERS);
    expect(won.body).toMatchObject({ state: 'played', score: { mine: 3, theirs: 0, outcome: 'won' } });
    await lock(ana, BLADES); // meets Ben's papers: Ana wins this one
    const events = await prisma.feedEvent.findMany({ where: { kind: 'quick.won' }, orderBy: { at: 'asc' } });
    expect(events.map((e) => [e.actorUserId, e.subjectUserId])).toEqual(expect.arrayContaining([[ben.userId, ana.userId], [ana.userId, ben.userId]]));
    expect(events.every((e) => e.ref.startsWith('2027-01-20:'))).toBe(true);

    // Ana, who was waiting, reads how her hands went, and who she met.
    const mine = quickNews(await feedOf(ana));
    expect(mine).toMatchObject({ closeness: 'you', day: '2027-01-20', matches: 2, count: 1, you: { won: 1, lost: 1 } });
    expect(mine?.people.map((p) => p.handle)).toEqual(['ben']);
    // Cat reads the same day as one card that names the winners.
    const campus = quickNews(await feedOf(cat));
    expect(campus).toMatchObject({ closeness: 'campus', matches: 2, count: 2, you: null });
    expect(campus?.people.map((p) => p.handle).sort()).toEqual(['ana', 'ben']);
  });

  it('never meets the same stored hand twice', async () => {
    await lock(ana, ROCKS);
    expect((await lock(ben, PAPERS)).body.state).toBe('played');
    // Ana has not locked a new hand, and Ben has seen the one she has.
    expect((await lock(ben, PAPERS)).body.state).toBe('waiting');
    // A new hand from Ana is a new one to meet.
    expect((await lock(ana, BLADES)).body).toMatchObject({ state: 'played', opponent: { handle: 'ben' } });
    expect((await lock(ben, ROCKS)).body).toMatchObject({ state: 'played', theirs: BLADES });
    expect(await prisma.quickMatch.count()).toBe(3);
  });

  it('meets nobody who is hidden or blocked either way', async () => {
    await lock(ana, ROCKS);
    await lock(cat, ROCKS);
    expect((await call(world, ana, 'PUT', '/api/v1/feed/me', { hidden: true })).status).toBe(200);
    expect((await call(world, cat, 'PUT', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect((await lock(ben, PAPERS)).body.state).toBe('waiting');
    // And the block holds the other way: Cat does not meet Ben's hand.
    expect((await lock(cat, BLADES)).body.state).toBe('waiting');
  });

  it('holds the number of hands a day, and starts again on the next campus day', async () => {
    await start({ quick: { perDay: 2 } });
    expect((await lock(ana, ROCKS)).body.left).toBe(1);
    expect((await lock(ana, ROCKS)).body.left).toBe(0);
    const over = await lock(ana, ROCKS);
    expect(over.status).toBe(409);
    expect(await prisma.quickPlay.count({ where: { userId: ana.userId } })).toBe(2);
    world.clock.now += DAY;
    expect((await lock(ana, ROCKS)).body.left).toBe(1);
  });

  it('keeps the scroll going with one card for each hand left, and no more', async () => {
    await start({ quick: { perDay: 3 } });
    await prisma.canvas.updateMany({ data: { status: 'frozen' } });
    const res = await mix(ana);
    expect(res.status, res.raw).toBe(200);
    expect(res.body.cards.map((c) => c.kind)).toEqual(['match', 'match', 'match']);
    expect(res.body.cards[0]).toMatchObject({ kind: 'match', left: 3 });
    expect(res.body.next).toBeNull();
    // The same cards come back; a locked hand is one fewer left on them.
    await lock(ana, ROCKS);
    const again = await mix(ana);
    expect(again.body.cards.map((c) => c.id)).toEqual(res.body.cards.map((c) => c.id));
    expect(again.body.cards[0]).toMatchObject({ left: 2 });
  });

  it('deletes hands and matches after 90 days', async () => {
    await lock(ana, ROCKS);
    await lock(ben, PAPERS);
    world.clock.now += 89 * DAY;
    await world.app.runEvents();
    expect([await prisma.quickPlay.count(), await prisma.quickMatch.count()]).toEqual([2, 1]);
    world.clock.now += 2 * DAY;
    await world.app.runEvents();
    expect([await prisma.quickPlay.count(), await prisma.quickMatch.count()]).toEqual([0, 0]);
    expect(await prisma.tenant.count({ where: { id: TENANT_ID } })).toBe(1);
  });
});
