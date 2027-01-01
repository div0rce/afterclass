// Playable moments through the real app and database (docs/MOMENTS.md): a finished game leaves
// something for the next player with nobody publishing it, who may be shown it is decided once for
// every game, a try is had once and judged on the server, a card never carries what the reader has to
// find out, and both sides hear how it went.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rps, type daily, type feed, type moments } from '@quad/core';
import { resetTurf } from '../platform/moments-games.js';
import { registerMomentRelation } from '../platform/moments.js';
import { TENANT_ID, befriend, call, makeWorld, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'moments-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ daily: { enabled: true }, rps: { enabled: true } }));

const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;
/** 10:00 on Tuesday Jan 19, 2027 in New York. */
const MORNING = '2027-01-19T15:00:00.000Z';
const ROCKS = ['rock', 'rock', 'rock'];
const PAPERS = ['paper', 'paper', 'paper'];
const BLADES = ['scissors', 'scissors', 'scissors'];

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

async function start(at: string | null = MORNING): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  resetTurf();
  registerMomentRelation('passed', async () => new Set());
  world = await makeWorld({ ...(at ? { at } : {}), sessionTtlSeconds: 60 * 24 * 3600 });
  [ana, ben, cat] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat')];
}
beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  await start();
});
afterEach(() => { vi.restoreAllMocks(); delete process.env['AFTERCLASS_GAMES_FILE']; });
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

/** Every moment card a player's mix would send, read as the page reads it. */
/** All a card says, without its random ids: one of those can spell a name or a throw by chance. */
const saidBy = (card: feed.MomentMixCard | undefined): string => {
  if (!card) throw new Error('no card');
  return JSON.stringify({ ...card, id: '', moment: '' });
};

async function cards(p: Player): Promise<feed.MomentMixCard[]> {
  const out = new Map<string, feed.MomentMixCard>();
  let from: number | null = 0;
  for (let page = 0; from !== null && page < 8; page++) {
    const res: { body: feed.MixResponse; status: number; raw: string } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`);
    expect(res.status, res.raw).toBe(200);
    for (const c of res.body.cards) if (c.kind === 'moment') out.set(c.moment, c);
    from = res.body.next;
  }
  return [...out.values()];
}
const attempt = (p: Player | null, id: string, body: unknown = {}) => call<moments.TryResponse>(world, p, 'POST', `/api/v1/moments/${id}/try`, body);
const quick = (p: Player, moves: unknown) => call(world, p, 'POST', '/api/v1/quick', { moves });
const caughtUp = async (p: Player): Promise<void> => {
  expect((await call(world, p, 'POST', '/api/v1/feed/seen', {})).status).toBe(204);
  world.clock.now += 60_000;
};
const story = async (p: Player, kind: string): Promise<feed.FeedCard | undefined> => (await call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed')).body.cards.find((c) => c.kind === kind);
const stored = () => prisma.moment.findMany({ orderBy: { createdAt: 'asc' } });
/** A moment that needs no game to be played: for the rules every game shares. */
const offer = (owner: Player, about: string, facts: object = { streak: 3 }): Promise<string> =>
  platformRepo.moments.offer({ tenantId: TENANT_ID, game: 'quick', type: 'ghost', ownerUserId: owner.userId, about, facts, play: {}, expiresAt: new Date(world.clock.now + DAY_MS) });

/** Ana wins three quick matches in a row: a streak, and a hand of three rocks others meet. */
async function streak(): Promise<string> {
  for (const n of ['one', 'two', 'three']) {
    const p = await signIn(world, `loser${n}`);
    await prisma.quickPlay.create({ data: { tenantId: TENANT_ID, userId: p.userId, day: '2027-01-19', moves: 'sss', at: new Date(world.clock.now) } });
    world.clock.now += 1000;
    expect((await quick(ana, ROCKS)).body).toMatchObject({ state: 'played', score: { outcome: 'won' } });
    world.clock.now += 1000;
  }
  const row = (await stored()).find((m) => m.endedAt === null);
  expect(row).toMatchObject({ game: 'quick', type: 'ghost', ownerUserId: ana.userId, facts: { streak: 3 } });
  return row?.id ?? '';
}

describe('a deleted account', () => {
  it('takes its moments, every try at them and its own tries with it', async () => {
    const [hers, his] = [await offer(ana, 'one'), await offer(ben, 'two')];
    for (const [momentId, p] of [[hers, cat], [his, ana], [his, cat]] as const) await platformRepo.moments.tryOnce({ momentId, userId: p.userId, outcome: 'missed', now: new Date(world.clock.now) });
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    expect((await stored()).map((m) => m.id)).toEqual([his]);
    expect(await prisma.momentTry.findMany({ select: { momentId: true, userId: true } })).toEqual([{ momentId: his, userId: cat.userId }]);
  });
});

describe('a run of quick matches', () => {
  it('becomes a hand to meet, without the hand on the card, and one try decides it', async () => {
    const id = await streak();
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { displayName: 'Ana Real' })).status).toBe(200);
    const card = (await cards(ben)).find((c) => c.moment === id);
    expect(card).toMatchObject({ game: 'quick', type: 'ghost', owner: { handle: 'ana' }, facts: { streak: 3 }, hook: { kind: 'streak', n: 3 }, play: {} });
    expect(saidBy(card)).not.toMatch(/rock|rrr|Ana Real/);

    const res = await attempt(ben, id, { moves: PAPERS });
    expect(res.status, res.raw).toBe(200);
    expect(res.body).toEqual({ outcome: 'beat', tally: { tried: 1, beat: 1 }, reveal: { theirs: ROCKS, mine: 3, their: 0, left: 19 } });
    // It was a quick match like any other: a hand used, a match stored, and news.
    expect(await prisma.quickMatch.count({ where: { challengerUserId: ben.userId } })).toBe(1);
    expect(await prisma.feedEvent.count({ where: { kind: 'quick.won', actorUserId: ben.userId } })).toBe(1);
    // The run is over, so nobody is told it still stands.
    expect((await stored()).find((m) => m.id === id)?.endedAt).not.toBeNull();
    expect((await cards(cat)).map((c) => c.moment)).not.toContain(id);
    expect((await attempt(ben, id, { moves: PAPERS })).status).toBe(404);
  });

  it('that broke while its last win was still being followed up does not come back', async () => {
    const id = await streak();
    // The next win's follow-up reads the run as it stood; the loss lands before it writes.
    const reads = platformRepo.moments.quickOutcomes;
    let first = true;
    vi.spyOn(platformRepo.moments, 'quickOutcomes').mockImplementation(async (userId, limit) => {
      const before = await reads(userId, limit);
      if (first && userId === ana.userId) {
        first = false;
        const hand = await platformRepo.moments.newestHand(ana.userId);
        await prisma.quickMatch.create({ data: { tenantId: TENANT_ID, challengerUserId: ben.userId, defenderUserId: ana.userId, challengerMoves: 'ppp', defenderMoves: 'rrr', outcome: 'won', at: new Date(world.clock.now + 1), day: '2027-01-19', challengerPlayId: 'bens-hand', defenderPlayId: hand ?? '' } });
        await platformRepo.moments.end({ tenantId: TENANT_ID, game: 'quick', type: 'ghost', ownerUserId: ana.userId, now: new Date(world.clock.now) });
      }
      return before;
    });
    await prisma.quickPlay.create({ data: { tenantId: TENANT_ID, userId: cat.userId, day: '2027-01-19', moves: 'sss', at: new Date(world.clock.now) } });
    world.clock.now += 1000;
    expect((await quick(ana, ROCKS)).body).toMatchObject({ score: { outcome: 'won' } });
    expect(first).toBe(false);
    expect((await stored()).filter((m) => m.endedAt === null)).toEqual([]);
    expect((await cards(ben)).map((c) => c.moment)).not.toContain(id);
  });

  it('that a player ends is theirs, though the timed pass runs before the try is stored as beaten', async () => {
    const id = await streak();
    const settle = platformRepo.moments.settle;
    vi.spyOn(platformRepo.moments, 'settle').mockImplementation(async (input) => {
      await world.app.runEvents?.();
      return settle(input);
    });
    expect((await attempt(ben, id, { moves: PAPERS })).body).toMatchObject({ outcome: 'beat', tally: { tried: 1, beat: 1 } });
    expect(await prisma.momentTry.findFirst({ where: { userId: ben.userId } })).toMatchObject({ outcome: 'beat' });
  });

  it('gives the try back when nothing was played', async () => {
    const id = await streak();
    for (const bad of [undefined, 'rock', ['rock'], ['rock', 'rock', 'lizard']]) expect((await attempt(ben, id, { moves: bad })).status).toBe(422);
    // The hand is gone from under the card.
    await prisma.moment.update({ where: { id }, data: { about: 'no-such-hand' } });
    expect((await attempt(ben, id, { moves: PAPERS })).status).toBe(409);
    expect(await prisma.momentTry.count()).toBe(0);
    expect(await prisma.quickPlay.count({ where: { userId: ben.userId } })).toBe(0);
  });

  it('two tries at once are one try', async () => {
    const id = await streak();
    const both = await Promise.all([attempt(ben, id, { moves: BLADES }), attempt(ben, id, { moves: BLADES })]);
    expect(both.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    expect(await prisma.momentTry.count({ where: { userId: ben.userId } })).toBe(1);
    expect(await prisma.quickPlay.count({ where: { userId: ben.userId } })).toBe(1);
  });
});

describe('who is shown a moment', () => {
  it('needs an account, and is never the one who made it', async () => {
    const id = await offer(ana, 'h1');
    expect((await attempt(null, id)).status).toBe(401);
    expect(await cards(ana)).toEqual([]);
    expect((await attempt(ana, id, { moves: ROCKS })).status).toBe(404);
    expect((await cards(ben)).map((c) => c.moment)).toEqual([id]);
  });

  it('leaves out a hidden player, one under 18, one with a block either way, a load-test and a banned account, in the feed and by id', async () => {
    const id = await offer(ana, 'h1');
    const shown = async (): Promise<boolean> => {
      world.clock.now += 1000;
      const [listed, tried] = [(await platformRepo.moments.open({ tenantId: TENANT_ID, readerId: ben.userId, now: new Date(world.clock.now), limit: 10 })).some((m) => m.id === id), (await attempt(ben, id, {})).status];
      // A body that is no try is refused after the moment is found: 422 is "there", 404 is "not for you".
      expect(tried).toBe(listed ? 422 : 404);
      return listed;
    };
    expect(await shown()).toBe(true);
    expect((await call(world, ana, 'PUT', '/api/v1/feed/me', { hidden: true })).status).toBe(200);
    expect(await shown()).toBe(false);
    await call(world, ana, 'PUT', '/api/v1/feed/me', { hidden: false });
    expect(await shown()).toBe(true);
    for (const [off, on] of [
      [{ minorSaidAt: new Date() }, { minorSaidAt: null }], [{ isSynthetic: true }, { isSynthetic: false }], [{ status: 'suspended' }, { status: 'active' }],
    ] as const) {
      await prisma.user.update({ where: { id: ana.userId }, data: off });
      expect(await shown(), JSON.stringify(off)).toBe(false);
      await prisma.user.update({ where: { id: ana.userId }, data: on });
      expect(await shown()).toBe(true);
    }
    for (const [from, to] of [[ana, ben], [ben, ana]] as const) {
      await prisma.block.create({ data: { blockerUserId: from.userId, blockedUserId: to.userId } });
      expect(await shown()).toBe(false);
      await prisma.block.deleteMany();
    }
    expect(await shown()).toBe(true);
  });

  it('never shows one after its time, and a load-test account makes none', async () => {
    await offer(ana, 'h1');
    world.clock.now += DAY_MS + 1000;
    expect(await cards(ben)).toEqual([]);
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    await prisma.moment.deleteMany();
    await prisma.quickPlay.deleteMany();
    await streakless();
    expect(await prisma.moment.count({ where: { ownerUserId: ana.userId } })).toBe(0);
  });

  /** The same three wins, by whoever ana is now. */
  async function streakless(): Promise<void> {
    for (const n of ['four', 'five', 'six']) {
      const p = await signIn(world, `loser${n}`);
      await prisma.quickPlay.create({ data: { tenantId: TENANT_ID, userId: p.userId, day: '2027-01-20', moves: 'sss', at: new Date(world.clock.now) } });
      world.clock.now += 1000;
      expect((await quick(ana, ROCKS)).body).toMatchObject({ score: { outcome: 'won' } });
    }
  }

  it("shows a game few players finish however many moments a busy one has made", async () => {
    // Seventy scores for a day this reader has finished with, all newer than the one hand.
    const hand = await offer(cat, 'h1');
    world.clock.now += 60_000;
    for (let i = 0; i < 70; i++) await prisma.moment.create({ data: { tenantId: TENANT_ID, game: 'daily', type: 'beat', ownerUserId: ana.userId, about: `past-${i}`, facts: { score: 10 }, expiresAt: new Date(world.clock.now + DAY_MS), createdAt: new Date(Date.now() + 60_000 + i) } });
    expect((await cards(ben)).map((c) => c.moment)).toEqual([hand]);
  });

  it("says friends missed it only when none of the reader's friends beat it", async () => {
    const id = await offer(ana, 'h1');
    const [dee, eli, fay] = [await signIn(world, 'dee'), await signIn(world, 'eli'), await signIn(world, 'fay')];
    for (const p of [dee, eli, fay]) await befriend(world, ben, p);
    const now = new Date(world.clock.now);
    for (const p of [dee, eli]) await platformRepo.moments.tryOnce({ momentId: id, userId: p.userId, outcome: 'missed', now });
    expect((await cards(ben))[0]).toMatchObject({ hook: { kind: 'friends', n: 2 }, tally: { tried: 2, beat: 0 } });
    await platformRepo.moments.tryOnce({ momentId: id, userId: fay.userId, outcome: 'beat', now });
    expect((await cards(ben))[0]).toMatchObject({ hook: { kind: 'streak', n: 3 }, tally: { tried: 3, beat: 1 } });
  });

  it('tells one pass a day, keeps it on a reload, and never tells a reader under 18', async () => {
    const [first, second] = [await offer(ana, 'h1'), await offer(cat, 'h2')];
    registerMomentRelation('passed', async ({ ownerIds }) => new Set(ownerIds));
    const passed = async (): Promise<string[]> => (await cards(ben)).filter((c) => c.relation === 'passed').map((c) => c.moment);
    const told = await passed();
    expect(told).toHaveLength(1);
    expect([first, second]).toContain(told[0]);
    expect(await passed()).toEqual(told);
    const card = (await cards(ben)).find((c) => c.relation === 'passed');
    expect(card?.hook).toEqual({ kind: 'passed' });
    // Nothing about where or when: the card carries no time at all.
    expect(saidBy(card)).not.toMatch(/\d{4}-\d{2}-\d{2}|"at"|place|day/);

    const kid = await signIn(world, 'kid');
    await prisma.user.update({ where: { id: kid.userId }, data: { minorSaidAt: new Date() } });
    expect((await cards(kid)).map((c) => c.relation)).toEqual(expect.not.arrayContaining(['passed']));
    expect(await cards(kid)).not.toHaveLength(0);
  });
});

describe('the daily five', () => {
  /** Five prompts, each listing "alpha" and "bravo". */
  async function bank(): Promise<void> {
    const staff = await signIn(world, 'staffer');
    await promote(staff, 'admin');
    const drafts: daily.DailyPromptDraft[] = Array.from({ length: 5 }, (_, i) => ({ kind: i === 4 ? 'opinion' : 'fact', text: `Prompt ${i}: name one`, answers: ['alpha', 'bravo', 'charlie'].map((n) => ({ label: `${n} station`, aliases: [n] })) }));
    for (const [i, id] of (await platformRepo.daily.createPrompts(TENANT_ID, drafts, staff.userId)).entries()) await platformRepo.daily.setStatus(TENANT_ID, id, 'approved', staff.userId, new Date(Date.parse(MORNING) - 100_000 + i));
  }
  async function five(p: Player, right: number): Promise<number> {
    expect((await call(world, p, 'POST', '/api/v1/daily/start', {})).status).toBe(200);
    for (let i = 1; i <= 5; i++) expect((await call(world, p, 'POST', '/api/v1/daily/answer', { position: i, text: i <= right ? 'alpha' : 'zzz' })).status).toBe(200);
    return (await prisma.dailyRun.findFirstOrThrow({ where: { userId: p.userId } })).provisional ?? -1;
  }

  it('leaves a score to beat today, decided when the challenger finishes, and tells both sides', async () => {
    await bank();
    const score = await five(ana, 3);
    expect(score).toBeGreaterThan(0);
    const [card] = await cards(ben);
    expect(card).toMatchObject({ game: 'daily', type: 'beat', owner: { handle: 'ana' }, facts: { score }, hook: { kind: 'plain' } });
    // The score is all it says: not one answer.
    expect(saidBy(card)).not.toMatch(/alpha|station/);
    await caughtUp(ana);
    await caughtUp(ben);
    const id = card?.moment ?? '';
    expect((await attempt(ben, id)).body).toEqual({ outcome: 'open', tally: { tried: 0, beat: 0 } });
    expect(await story(ana, 'held')).toBeUndefined();
    world.clock.now += 60_000;

    const mine = await five(ben, 0);
    expect(mine).toBe(0);
    expect(await prisma.momentTry.findFirst({ where: { userId: ben.userId } })).toMatchObject({ outcome: 'missed' });
    expect(await story(ben, 'tried')).toMatchObject({ outcome: 'missed', owner: { handle: 'ana' }, game: 'daily' });
    expect(await story(ana, 'held')).toMatchObject({ tried: 1, beat: 0, people: [], game: 'daily' });
    // Nothing is a score to beat, and a player who is done has nothing left to beat today.
    expect(await prisma.moment.count({ where: { ownerUserId: ben.userId } })).toBe(0);
    expect((await cards(ben)).filter((c) => c.game === 'daily')).toEqual([]);
  });

  it('leaves the score of a game played signed out, once an account claims it', async () => {
    await bank();
    const begun = await call<{ guestToken: string }>(world, null, 'POST', '/api/v1/daily/start', { campus: 'rutgers' });
    const who = { campus: 'rutgers', guest: begun.body.guestToken };
    for (let i = 1; i <= 5; i++) expect((await call(world, null, 'POST', '/api/v1/daily/answer', { ...who, position: i, text: 'alpha' })).status).toBe(200);
    expect(await prisma.moment.count()).toBe(0);
    expect((await call(world, ana, 'POST', '/api/v1/daily/claim', { guest: begun.body.guestToken })).status).toBe(200);
    const run = await prisma.dailyRun.findFirstOrThrow({ where: { userId: ana.userId } });
    expect((await cards(ben)).filter((c) => c.game === 'daily')).toMatchObject([{ type: 'beat', owner: { handle: 'ana' }, facts: { score: run.provisional } }]);
  });

  it('decides a try that lands as the challenger finishes in another tab', async () => {
    await bank();
    const score = await five(ana, 1);
    const [card] = await cards(ben);
    expect(await five(ben, 5)).toBeGreaterThan(score);
    // The run as it was read before the last answer: not finished yet.
    const real = platformRepo.daily.run;
    vi.spyOn(platformRepo.daily, 'run').mockImplementationOnce(async (...args) => {
      const run = await real(...args);
      return run && { ...run, finishedAt: null };
    });
    expect((await attempt(ben, card?.moment ?? '')).body).toMatchObject({ outcome: 'beat', tally: { tried: 1, beat: 1 } });
    expect(await prisma.momentTry.findFirst({ where: { userId: ben.userId } })).toMatchObject({ outcome: 'beat' });
  });

  it('is over with the day: an open try is closed and nothing old is offered', async () => {
    await bank();
    await five(ana, 5);
    const [card] = await cards(ben);
    await attempt(ben, card?.moment ?? '');
    world.clock.now = Date.parse('2027-01-20T06:00:00.000Z');
    expect((await cards(cat)).filter((c) => c.game === 'daily')).toEqual([]);
    await world.app.runEvents?.();
    expect(await prisma.momentTry.findFirst({ where: { userId: ben.userId } })).toMatchObject({ outcome: 'missed' });
    // Kept 90 days, then gone with its tries.
    world.clock.now += 91 * DAY_MS;
    await world.app.runEvents?.();
    expect([await prisma.moment.count(), await prisma.momentTry.count()]).toEqual([0, 0]);
  });

  it('names who beat it to the owner only when they may be named', async () => {
    await bank();
    await five(ana, 1);
    await caughtUp(ana);
    const [card] = await cards(ben);
    await attempt(ben, card?.moment ?? '');
    expect(await five(ben, 5)).toBeGreaterThan(0);
    expect(await story(ana, 'held')).toMatchObject({ tried: 1, beat: 1, people: [{ handle: 'ben' }] });
    await call(world, ben, 'PUT', '/api/v1/feed/me', { hidden: true });
    expect(await story(ana, 'held')).toMatchObject({ tried: 1, beat: 1, people: [] });
  });
});

describe('a bracket match that turned', () => {
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
  async function match(winner: Player, loser: Player, throws: ReadonlyArray<readonly [rps.Move, rps.Move]>): Promise<string> {
    const staff = await signIn(world, 'staffer');
    await promote(staff, 'moderator');
    const { id } = (await call<{ id: string }>(world, staff, 'POST', '/api/v1/staff/rps/tournaments', { bestOf: 3 })).body;
    for (const p of [winner, loser]) expect((await call(world, p, 'POST', `/api/v1/rps/tournaments/${id}/join`)).status).toBe(200);
    expect((await call(world, staff, 'POST', `/api/v1/staff/rps/tournaments/${id}/start`)).status).toBe(200);
    let matchId = '';
    for (const [w, l] of throws) {
      const sent = [];
      for (const [p, move] of [[winner, w], [loser, l]] as const) {
        const mine = (await call<rps.RpsTournamentView>(world, p, 'GET', `/api/v1/rps/tournaments/${id}`)).body.mine;
        if (!mine) throw new Error('no match');
        const [salt, round] = [randomBytes(16).toString('hex'), mine.live.match.round];
        matchId = mine.live.match.id;
        expect((await call(world, p, 'POST', `/api/v1/rps/matches/${matchId}/commit`, { round, commit: sha(rps.commitText(matchId, round, mine.seat, move, salt)) })).status).toBe(200);
        sent.push({ p, body: { round, move, salt } });
      }
      for (const s of sent) expect((await call(world, s.p, 'POST', `/api/v1/rps/matches/${matchId}/reveal`, s.body)).status).toBe(200);
    }
    return matchId;
  }

  it('can be picked up from the score it turned at, against the throws really made', async () => {
    const matchId = await match(ana, ben, [['rock', 'paper'], ['rock', 'scissors'], ['paper', 'rock']]);
    const [card] = await cards(cat);
    expect(card).toMatchObject({ game: 'rps', type: 'replay', owner: { handle: 'ana' }, facts: { behind: 1 }, hook: { kind: 'comeback', behind: 1 }, play: { mine: 0, theirs: 1, need: 2, throws: 2 } });
    // The other seat's throws are the thing to find out: not on the card, and neither is the player.
    expect(saidBy(card)).not.toMatch(/rock|paper|scissors|ben/);
    expect((await stored())[0]).toMatchObject({ about: matchId });
    const id = card?.moment ?? '';
    expect((await attempt(cat, id, { moves: ['rock'] })).status).toBe(422);
    expect((await attempt(cat, id, { moves: ['rock', 'paper'] })).body).toEqual({ outcome: 'beat', tally: { tried: 1, beat: 1 }, reveal: { met: ['scissors', 'rock'], mine: 2, their: 1 } });
  });

  it('is not offered when the other player asked not to be shown, and not when it never turned', async () => {
    await call(world, ben, 'PUT', '/api/v1/feed/me', { hidden: true });
    await match(ana, ben, [['rock', 'paper'], ['rock', 'scissors'], ['paper', 'rock']]);
    expect(await prisma.moment.count()).toBe(0);
    await call(world, ben, 'PUT', '/api/v1/feed/me', { hidden: false });
    await start();
    await match(ana, ben, [['rock', 'scissors'], ['paper', 'rock']]);
    expect(await prisma.moment.count()).toBe(0);
  });

  it('is not played once the other player asks not to be shown', async () => {
    await match(ana, ben, [['rock', 'paper'], ['rock', 'scissors'], ['paper', 'rock']]);
    const [card] = await cards(cat);
    await call(world, ben, 'PUT', '/api/v1/feed/me', { hidden: true });
    expect((await attempt(cat, card?.moment ?? '', { moves: ['rock', 'paper'] })).status).toBe(409);
    expect(await prisma.momentTry.count()).toBe(0);
  });
});

describe('ground on the Quad canvas', () => {
  // The canvas keeps the database's own time, so these run on the real clock.
  const tick = async (): Promise<void> => { await new Promise((done) => setTimeout(done, 25)); world.clock.now = Date.now(); };
  const corner = (n: number): Array<[number, number]> => Array.from({ length: n }, (_, i) => [i % 3, Math.floor(i / 3)]);

  it('is something to take from the player who holds it, and painting over them there takes it', async () => {
    await start(null);
    for (const [x, y] of corner(6)) expect(await place(world, ana, x, y)).toBe(201);
    await tick();
    const card = (await cards(ben)).find((c) => c.game === 'quad');
    expect(card).toMatchObject({ type: 'turf', owner: { handle: 'ana' }, facts: { held: 6 }, play: { part: 'top-left' } });
    expect((await attempt(ben, card?.moment ?? '')).body.outcome).toBe('open');
    await tick();
    const outcome = async (): Promise<string | undefined> => {
      await cards(ben);
      return (await prisma.momentTry.findFirst({ where: { userId: ben.userId } }))?.outcome;
    };
    // Empty ground is nobody's to lose.
    expect(await place(world, ben, 5, 5, 5)).toBe(201);
    await tick();
    expect(await outcome()).toBe('open');
    expect(await place(world, ben, 0, 0, 5)).toBe(201);
    await tick();
    expect(await outcome()).toBe('beat');
  });

  it("is a new player's first moment, ahead of a stronger one from Rock Paper Scissors; an old player keeps the usual order", async () => {
    await start(null);
    await offer(cat, 'run');
    for (const [x, y] of corner(6)) expect(await place(world, ana, x, y)).toBe(201);
    await tick();
    const kinds = (await call<feed.MixResponse>(world, ben, 'GET', '/api/v1/feed/mix')).body.cards.map((c) => c.kind);
    expect(kinds.indexOf('pixel'), kinds.join(' ')).toBe(0);
    expect(kinds.indexOf('match'), kinds.join(' ')).toBeGreaterThan(kinds.indexOf('moment'));
    expect((await cards(ben)).map((c) => c.game)[0]).toBe('quad');
    const old = await signIn(world, 'old');
    await prisma.user.update({ where: { id: old.userId }, data: { createdAt: new Date(Date.now() - 100 * DAY_MS) } });
    expect((await cards(old)).map((c) => c.game)[0]).toBe('quick');
  });

  it('is missed when a day goes by', async () => {
    await start(null);
    for (const [x, y] of corner(6)) await place(world, ana, x, y);
    await tick();
    const card = (await cards(ben)).find((c) => c.game === 'quad');
    await attempt(ben, card?.moment ?? '');
    world.clock.now += 25 * HOUR;
    await cards(ben);
    expect((await prisma.momentTry.findFirst({ where: { userId: ben.userId } }))?.outcome).toBe('missed');
  });

  /** Ben goes for ana's corner; the try is then set back so that its 24 hours are `left` milliseconds from over. */
  async function goFor(left: number): Promise<string> {
    await start(null);
    for (const [x, y] of corner(6)) await place(world, ana, x, y);
    await tick();
    const id = (await cards(ben)).find((c) => c.game === 'quad')?.moment ?? '';
    expect((await attempt(ben, id)).body.outcome).toBe('open');
    await prisma.momentTry.updateMany({ data: { at: new Date(Date.now() - DAY_MS + left) } });
    return id;
  }
  const outcomeOf = async (): Promise<string | undefined> => (await prisma.momentTry.findFirst({ where: { userId: ben.userId } }))?.outcome;

  it('counts nothing painted after the 24 hours, though others kept the moment going', async () => {
    await goFor(-1000);
    expect(await place(world, ben, 0, 0, 5)).toBe(201);
    await tick();
    await cards(ben);
    expect(await outcomeOf()).toBe('missed');
  });

  it('is won by a player who painted in time and never came back, even after the moment ended', async () => {
    const id = await goFor(5 * 60_000);
    expect(await place(world, ben, 0, 0, 5)).toBe(201);
    await tick();
    await prisma.moment.update({ where: { id }, data: { endedAt: new Date() } });
    // Not decided by the moment ending: the try still has its own time to run.
    await world.app.runEvents?.();
    expect(await outcomeOf()).toBe('open');
    world.clock.now += HOUR;
    await world.app.runEvents?.();
    expect(await outcomeOf()).toBe('beat');
  });

  it('is closed as missed by the timed pass when nothing was painted', async () => {
    await goFor(5 * 60_000);
    world.clock.now += HOUR;
    await world.app.runEvents?.();
    expect(await outcomeOf()).toBe('missed');
  });

  it('is nobody’s under six cells, and moves with the holder', async () => {
    await start(null);
    for (const [x, y] of corner(5)) await place(world, ana, x, y);
    await tick();
    expect((await cards(ben)).filter((c) => c.game === 'quad')).toEqual([]);
    await place(world, ana, 5, 5);
    resetTurf();
    await tick();
    expect((await cards(cat)).find((c) => c.game === 'quad')?.owner.handle).toBe('ana');
    for (const [x, y] of corner(6)) await place(world, ben, x, y, 5);
    resetTurf();
    await tick();
    await cards(cat);
    expect((await stored()).filter((m) => m.game === 'quad' && m.endedAt === null).map((m) => m.ownerUserId)).toEqual([ben.userId]);
  });
});
