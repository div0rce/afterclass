// The daily game through the real app and database (docs/DAILY.md): the release flag, a day played over
// HTTP on the server's clock, one go per account, the settle at the campus's midnight checked against
// an independent scorer, what a game pays and that it pays once, guests (never counted, deleted at the
// settle unless claimed), load-test accounts kept out of the counts, a late-added answer, the boards,
// the place held before the settle, games counted by the link they came from, the entropy check and the
// proven bank, and one campus never seeing another's game.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { daily, type feed } from '@quad/core';
import { ANSWER_LIMIT_MS, PROMPT_SECONDS } from '../platform/daily.js';
import { TENANT_ID, befriend, call, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'daily-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ daily: { enabled: true } }));
const release = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

// 10:00 on Tuesday Jan 19, 2027 in New York (the campus clock), and 01:00 the next morning.
const MORNING = '2027-01-19T15:00:00.000Z';
const DAY = '2027-01-19';
const NEXT_NIGHT = Date.parse('2027-01-20T06:00:00.000Z');

let world: World;
let staff: Player;

/** `days` days of approved prompts: four facts and an opinion each, every one listing answers "<n> alpha" to "<n> mike". */
const NAMES = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima', 'mike'];
async function bank(days = 1, tenantId = TENANT_ID): Promise<void> {
  const drafts: daily.DailyPromptDraft[] = [];
  for (let d = 0; d < days; d++) {
    for (let i = 0; i < 5; i++) drafts.push({ kind: i === 4 ? 'opinion' : 'fact', text: `Day ${d} prompt ${i}: name one`, answers: NAMES.map((n) => ({ label: `${n} station`, aliases: [n] })) });
  }
  const ids = await platformRepo.daily.createPrompts(tenantId, drafts, staff.userId);
  // Approval times a millisecond apart, so the bank is asked in the order it was written.
  for (const [i, id] of ids.entries()) await platformRepo.daily.setStatus(tenantId, id, 'approved', staff.userId, new Date(Date.parse(MORNING) - 100_000 + i));
}

type State = daily.DailyState & { guestToken?: string };
const get = async (p: Player | null, q = ''): Promise<State> => (await call<State>(world, p, 'GET', `/api/v1/daily${q}`)).body;
const start = (p: Player | null, payload: Record<string, unknown> = {}) => call<State>(world, p, 'POST', '/api/v1/daily/start', payload);
const answer = (p: Player | null, position: number, text: string, extra: Record<string, unknown> = {}) =>
  call<daily.DailyAnswerResponse>(world, p, 'POST', '/api/v1/daily/answer', { position, text, ...extra });

/** Play the whole day as `p`, giving `answers[i]` to prompt i+1 ('' is no answer). Returns the finished state. */
async function playDay(p: Player | null, answers: readonly string[], extra: Record<string, unknown> = {}): Promise<State> {
  const begun = await start(p, extra);
  expect(begun.status, begun.raw).toBe(200);
  const who = begun.body.guestToken ? { ...extra, guest: begun.body.guestToken } : extra;
  let state: State = begun.body;
  for (const [i, text] of answers.entries()) {
    expect(state.prompt?.position).toBe(i + 1);
    const res = await answer(p, i + 1, text, who);
    expect(res.status, res.raw).toBe(200);
    state = res.body.state;
  }
  return { ...state, ...(begun.body.guestToken ? { guestToken: begun.body.guestToken } : {}) };
}

const settle = async (): Promise<void> => {
  world.clock.now = NEXT_NIGHT;
  await world.app.runDaily?.();
};
const balance = async (p: Player): Promise<number> => (await platformRepo.economy.wallet(p.userId)).balance;
const ledger = (p: Player, kind: string) => prisma.ledgerEntry.findMany({ where: { userId: p.userId, kind } });

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  release(true);
  // A session that outlasts the night, so a player can read yesterday's result after the settle.
  world = await makeWorld({ at: MORNING, sessionTtlSeconds: 7 * 24 * 60 * 60 });
  staff = await signIn(world, 'staffer');
  await promote(staff, 'admin');
});
afterEach(() => release(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe("the feed's Today card and the game behind it", () => {
  const today = async (p: Player | null, qs = '') => (await call<{ cards: Array<{ daily?: string; result?: { score: number; points: number[] } | null }> }>(world, p, 'GET', `/api/v1/feed${qs}`)).body.cards[0];

  it('never says the five are up on a day with no game', async () => {
    const ana = await signIn(world, 'ana');
    expect((await get(ana)).status).toBe('closed');
    expect((await today(ana))?.daily).toBe('off');
    expect((await today(null, '?campus=rutgers'))?.daily).toBe('off');
  });

  it('says they are up when the game can be played, and done with its points after', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    // The feed is read before anyone has asked for the game: the day is picked for it, and is the same day.
    expect((await today(ana))?.daily).toBe('open');
    expect((await today(null, '?campus=rutgers'))?.daily).toBe('open');
    expect((await get(ana)).status).toBe('ready');
    const state = await playDay(ana, ['alpha', 'bravo', 'charlie', 'delta', 'echo']);
    expect(await today(ana)).toMatchObject({ daily: 'done', result: { score: state.result?.score, points: state.result?.answers.map((a) => a.points) } });
  });
});

describe('the release flag', () => {
  it('answers 404 on every route and settles nothing while the game is off', async () => {
    await bank();
    release(false);
    const ana = await signIn(world, 'ana');
    for (const [method, url] of [['GET', '/api/v1/daily'], ['POST', '/api/v1/daily/start'], ['POST', '/api/v1/daily/answer'], ['POST', '/api/v1/daily/claim'], ['POST', '/api/v1/daily/shared'], ['GET', `/api/v1/daily/results/${DAY}`], ['GET', '/api/v1/daily/days/latest'], ['GET', '/api/v1/daily/board']] as const) {
      expect((await call(world, ana, method, url, method === 'POST' ? { position: 1, text: 'x', guest: 'a'.repeat(32) } : undefined)).status, url).toBe(404);
    }
    expect((await call(world, null, 'GET', '/api/v1/daily?campus=rutgers')).status).toBe(404);
    await settle();
    expect(await prisma.dailyDay.count()).toBe(0);
  });

  it('is closed, with nothing made up, when the bank cannot fill a day', async () => {
    const ana = await signIn(world, 'ana');
    expect((await get(ana)).status).toBe('closed');
    expect((await start(ana)).body.status).toBe('closed');
    expect(await prisma.dailyDay.count()).toBe(0);
  });
});

describe('the day on the feed', () => {
  const read = async (p: Player | null, q = ''): Promise<feed.FeedCard[]> => (await call<feed.FeedResponse>(world, p, 'GET', `/api/v1/feed${q}`)).body.cards;

  it('never says the five are up on a day the bank cannot fill, and picks no prompts by asking', async () => {
    const ana = await signIn(world, 'ana');
    expect((await read(ana))[0]).toMatchObject({ kind: 'today', daily: 'off', result: null });
    expect((await read(null, '?campus=rutgers'))[0]).toMatchObject({ kind: 'today', daily: 'off' });
    await bank();
    expect((await read(ana))[0]).toMatchObject({ kind: 'today', daily: 'open' });
    expect(await prisma.dailyDay.count()).toBe(0);
    // The day has the last prompts in the bank: it still has its game once they are picked.
    expect((await get(ana)).status).toBe('ready');
    expect(await prisma.dailyDay.count()).toBe(1);
    expect((await read(ana))[0]).toMatchObject({ kind: 'today', daily: 'open' });
  });

  it('shows your five on the Today card, then the settled day and how the campus split', async () => {
    await bank(2);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cat = await signIn(world, 'cat');
    expect((await read(ana))[0]).toMatchObject({ kind: 'today', daily: 'open', result: null });
    await playDay(ana, ['alpha', 'bravo', 'charlie', 'delta', 'echo']);
    await playDay(ben, ['alpha', 'alpha', 'alpha', 'alpha', 'echo']);
    const today = (await read(ana))[0];
    expect(today).toMatchObject({ kind: 'today', daily: 'done' });
    expect(today?.kind === 'today' ? today.result?.points.length : 0).toBe(5);
    // Nothing is settled yet, so there is nothing to say about a finished day.
    expect((await read(ana)).map((c) => c.kind)).not.toContain('settled');

    await settle();
    const cards = await read(ana);
    expect(cards[0]).toMatchObject({ kind: 'today', daily: 'open', result: null });
    const own = cards.find((c) => c.kind === 'settled');
    const mine = (await call<daily.DailyResult>(world, ana, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect(own).toEqual({ id: `settled:${DAY}`, kind: 'settled', day: DAY, yesterday: true, score: mine.score, points: mine.answers.map((a) => a.points), players: 2, rank: mine.rank ?? null, topPercent: mine.topPercent ?? null, rare: { answer: 'bravo station', count: 1 }, friends: null });
    // Friends who played are counted on it, by the two stored scores.
    await befriend(world, ana, ben);
    const bens = (await call<daily.DailyResult>(world, ben, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect((await read(ana)).find((c) => c.kind === 'settled')).toMatchObject({ friends: { beat: mine.score > bens.score ? 1 : 0, of: 1 } });
    expect((await read(ben)).find((c) => c.kind === 'settled')).toMatchObject({ friends: { beat: bens.score > mine.score ? 1 : 0, of: 1 }, rare: { answer: 'alpha station', count: 1 } });
    // The opinion prompt, by real counts: both said "echo".
    expect(cards.find((c) => c.kind === 'said')).toEqual({ id: `said:${DAY}`, kind: 'said', day: DAY, yesterday: true, prompt: 'Day 0 prompt 4: name one', players: 2, split: [{ id: expect.any(String) as string, answer: 'echo station', count: 2, votes: 0 }], more: 0, mine: null });
    // Someone who did not play, and a visitor, get the campus card and no score of their own.
    expect((await read(cat)).map((c) => c.kind)).toEqual(['today', 'said', 'daily.finished']);
    expect((await read(null, '?campus=rutgers')).map((c) => c.kind)).toEqual(['today', 'said', 'daily.finished']);

    // Two days on with no game between, the same cards say so and name no "yesterday".
    world.clock.now += 2 * 24 * 3600_000;
    expect((await read(cat)).find((c) => c.kind === 'said')).toMatchObject({ day: DAY, yesterday: false });

    // Once the game is off the feed says nothing about it.
    release(false);
    expect((await read(ana)).map((c) => c.kind)).not.toContain('said');
  });
});

describe('what a settled day tells the reader in the feed', () => {
  // Today and the stored cards; the news about who finished follows them.
  const read = async (p: Player | null): Promise<feed.FeedCard[]> => (await call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed')).body.cards.filter((c) => c.kind !== 'daily.finished');

  it('says "you were right" for an answer added late, and who said the same on the opinion prompt', async () => {
    await bank();
    const [ana, ben, cat, dan] = await Promise.all(['ana', 'ben', 'cat', 'dan'].map((n) => signIn(world, n))) as [Player, Player, Player, Player];
    await playDay(ana, ['the annex', 'alpha', 'alpha', 'alpha', 'echo']);
    await playDay(ben, ['annex', 'alpha', 'alpha', 'alpha', 'echo']);
    await playDay(cat, ['alpha', 'alpha', 'alpha', 'alpha', 'golf']);
    await playDay(dan, ['alpha', 'alpha', 'alpha', 'alpha', 'echo']);
    const queue = await call<{ reviews: daily.DailyReviewRow[] }>(world, staff, 'GET', '/api/v1/staff/daily/reviews');
    expect((await call(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId: queue.body.reviews[0]?.promptId, typed: 'annex', label: 'Annex' })).status).toBe(200);
    await befriend(world, ana, dan);
    expect((await call(world, ben, 'PATCH', '/api/v1/account', { displayName: 'Benjamin Real' })).status).toBe(200);
    await settle();

    const cards = await read(ana);
    expect(cards.map((c) => c.kind)).toEqual(['today', 'settled', 'added', 'shared', 'said']);
    const mine = (await call<daily.DailyResult>(world, ana, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect(cards[2]).toEqual({ id: `added:${DAY}`, kind: 'added', day: DAY, yesterday: true, prompt: 'Day 0 prompt 0: name one', answer: 'Annex', points: mine.answers[0]?.points });
    const same = cards[3] as feed.SharedCard;
    // A friend first, then whoever answered first; by handle only.
    expect(same).toMatchObject({ id: `shared:${DAY}`, kind: 'shared', answer: 'echo station', count: 2 });
    expect(same.people.map((p) => p.handle)).toEqual(['dan', 'ben']);
    expect(JSON.stringify(cards)).not.toContain('Benjamin');
    // Nobody said what cat said, and cat typed nothing that was added.
    expect((await read(cat)).map((c) => c.kind)).toEqual(['today', 'settled', 'said']);

    // Hidden or blocked players are counted and never named; with nobody left to name there is no card.
    expect((await call(world, dan, 'PUT', '/api/v1/feed/me', { hidden: true })).status).toBeLessThan(300);
    const after = (await read(ana)).find((c): c is feed.SharedCard => c.kind === 'shared');
    expect(after?.people.map((p) => p.handle)).toEqual(['ben']);
    expect(after?.count).toBe(2);
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect((await read(ana)).map((c) => c.kind)).toEqual(['today', 'settled', 'added', 'said']);
  });
});

describe('upvoting what the campus said', () => {
  const read = async (p: Player | null, q = ''): Promise<feed.FeedCard[]> => (await call<feed.FeedResponse>(world, p, 'GET', `/api/v1/feed${q}`)).body.cards;
  const saidOf = async (p: Player | null, q = ''): Promise<feed.SaidCard> => (await read(p, q)).find((c): c is feed.SaidCard => c.kind === 'said') as feed.SaidCard;
  const vote = (p: Player | null, payload: Record<string, unknown>) => call<feed.SaidVote>(world, p, 'POST', '/api/v1/feed/said', payload);
  const mix = async (p: Player): Promise<feed.MixCard[]> => (await call<feed.MixResponse>(world, p, 'GET', '/api/v1/feed/mix')).body.cards;

  it('takes one upvote for each player and day, on an answer the card shows, and counts it', async () => {
    await bank(2);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cat = await signIn(world, 'cat');
    await playDay(ana, ['alpha', 'bravo', 'charlie', 'delta', 'echo']);
    await playDay(ben, ['alpha', 'alpha', 'alpha', 'alpha', 'golf']);
    // Nothing is settled: there is no split to vote on.
    expect((await vote(ana, { day: DAY, answer: 'x' })).status).toBe(404);
    await settle();

    const card = await saidOf(cat);
    expect(card.split.map((r) => [r.answer, r.count, r.votes])).toEqual([['echo station', 1, 0], ['golf station', 1, 0]]);
    const [echo, golf] = card.split as [feed.SaidRow, feed.SaidRow];

    expect((await vote(null, { day: DAY, answer: echo.id })).status).toBe(401);
    expect((await vote(cat, { day: 'yesterday', answer: echo.id })).status).toBe(422);
    expect((await vote(cat, { day: DAY })).status).toBe(422);
    // An answer nobody gave is not on the card, so it cannot be upvoted.
    const unsaid = await prisma.dailyAnswer.findFirstOrThrow({ where: { label: 'kilo station', prompt: { text: 'Day 0 prompt 4: name one' } } });
    expect((await vote(cat, { day: DAY, answer: unsaid.id })).status).toBe(404);

    const first = await vote(cat, { day: DAY, answer: golf.id });
    expect(first.status, first.raw).toBe(200);
    expect(first.body).toMatchObject({ day: DAY, mine: golf.id });
    expect(first.body.split.find((r) => r.id === golf.id)?.votes).toBe(1);
    // A second upvote changes nothing: the first one stands.
    const again = await vote(cat, { day: DAY, answer: echo.id });
    expect(again.body.mine).toBe(golf.id);
    expect(again.body.split.map((r) => r.votes).reduce((a, b) => a + b, 0)).toBe(1);
    expect(await prisma.dailyVote.count()).toBe(1);

    // Everyone reads the same counts; only the reader's own pick differs. A visitor has none.
    expect((await saidOf(cat)).mine).toBe(golf.id);
    expect(await saidOf(ana)).toMatchObject({ mine: null, split: [{ votes: 0 }, { votes: 1 }] });
    expect((await saidOf(null, '?campus=rutgers')).mine).toBeNull();

    // A load-test account's upvote is stored for it and counted for nobody.
    await prisma.user.update({ where: { id: ben.userId }, data: { isSynthetic: true } });
    expect((await vote(ben, { day: DAY, answer: echo.id })).body.split.find((r) => r.id === echo.id)?.votes).toBe(0);

    // An upvote belongs to its campus, and goes with the account, the campus or the answer.
    expect(await platformRepo.daily.votes('ten_other', DAY)).toEqual(new Map());
    const rules = await prisma.$queryRaw<{ rule: string }[]>`SELECT c.confdeltype::text AS rule FROM pg_constraint c WHERE c.contype = 'f' AND c.conrelid::regclass::text = 'daily_votes'`;
    expect(rules.map((r) => r.rule)).toEqual(['c', 'c', 'c']);
  });

  it('offers a settled split in the mix until the reader has upvoted on it, early for a new player', async () => {
    await bank(2);
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cat = await signIn(world, 'cat');
    await playDay(ana, ['alpha', 'bravo', 'charlie', 'delta', 'echo']);
    await playDay(ben, ['alpha', 'alpha', 'alpha', 'alpha', 'golf']);
    await settle();

    // The starter run: a player who has never been sent a mix gets a Quad pixel, what there is to play, then the vote.
    const cards = await mix(cat);
    expect(cards.slice(0, 3).map((c) => c.kind)).toEqual(['pixel', 'match', 'said']);
    const card = cards[2];
    if (card?.kind !== 'said') return;
    expect(card.said).toMatchObject({ day: DAY, prompt: 'Day 0 prompt 4: name one', mine: null });
    expect(card.said.split.length).toBe(2);

    await vote(cat, { day: DAY, answer: card.said.split[0]?.id });
    await call(world, cat, 'POST', `/api/v1/feed/mix/${card.id}`, { done: true, ms: 1500 });
    world.clock.now += 24 * 3600_000;
    expect((await mix(cat)).map((c) => c.kind)).not.toContain('said');

    // A split everyone agreed on is nothing to vote on.
    await prisma.dailyVote.deleteMany();
    await prisma.dailyPlay.updateMany({ where: { answer: { label: 'golf station' } }, data: { answerId: (await prisma.dailyAnswer.findFirstOrThrow({ where: { label: 'echo station', prompt: { text: 'Day 0 prompt 4: name one' } } })).id } });
    const dan = await signIn(world, 'dan');
    expect((await mix(dan)).map((c) => c.kind)).not.toContain('said');
  });

  it('cuts "Call it" cards from a settled day: two real answers with the stored counts, each pair once, never a level pair', async () => {
    await bank(2);
    const [ana, ben, cat, dan] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat'), await signIn(world, 'dan')];
    const eve = await signIn(world, 'eve');
    await playDay(ana, ['alpha', 'alpha', 'alpha', 'alpha', 'echo']);
    await playDay(ben, ['alpha', 'bravo', 'alpha', 'alpha', 'echo']);
    await playDay(cat, ['alpha', 'charlie', 'bravo', 'alpha', 'golf']);
    // Nothing is called on before the day settles.
    expect((await mix(eve)).map((c) => c.kind)).not.toContain('call');
    await playDay(dan, ['bravo', 'charlie', 'charlie', 'alpha', 'golf']);
    await settle();

    const page = (from: number) => call<feed.MixResponse>(world, eve, 'GET', `/api/v1/feed/mix?from=${from}`);
    const calls: feed.CallMixCard[] = [];
    let first: feed.MixCard | undefined;
    for (let from: number | null = 0, pages = 0; from !== null && pages < 10; pages++) {
      const res: { body: feed.MixResponse } = await page(from);
      first ??= res.body.cards[0];
      for (const c of res.body.cards) if (c.kind === 'call') calls.push(c);
      from = res.body.next;
    }
    // A new player's first card below the line is a call.
    expect(first?.kind).toBe('call');

    // What the database holds, counted here and not by the code under test.
    const plays = await prisma.dailyPlay.findMany({ where: { answerId: { not: null } }, select: { answer: { select: { label: true } }, prompt: { select: { text: true } } } });
    const stored = (prompt: string, label: string): number => plays.filter((p) => p.prompt.text === prompt && p.answer?.label === label).length;
    const key = (c: feed.CallMixCard): string => `${c.prompt}|${c.sides.map((s) => s.answer).sort().join('~')}`;
    for (const c of calls) {
      expect(c.day).toBe(DAY);
      expect(c.players).toBe(4);
      for (const side of c.sides) expect(side.count, key(c)).toBe(stored(c.prompt, side.answer));
      expect(c.sides[0].count).not.toBe(c.sides[1].count);
    }
    // Prompt 0: alpha 3, bravo 1. Prompt 1: charlie 2 over alpha 1 and bravo 1, which are level with each other.
    // Prompt 2: alpha 2 over bravo 1 and charlie 1, level again. Prompt 3 has one answer; prompt 4 is two against two.
    expect(calls.map(key).sort()).toEqual([
      'Day 0 prompt 0: name one|alpha station~bravo station',
      'Day 0 prompt 1: name one|alpha station~charlie station',
      'Day 0 prompt 1: name one|bravo station~charlie station',
      'Day 0 prompt 2: name one|alpha station~bravo station',
      'Day 0 prompt 2: name one|alpha station~charlie station',
    ]);

    // A page that loads again before any card was seen gets the same calls back, not an empty reel.
    const again = await call<feed.MixResponse>(world, eve, 'GET', '/api/v1/feed/mix');
    expect(again.body.cards.map((c) => c.id)).toEqual((await page(0)).body.cards.map((c) => c.id));
    expect(again.body.cards[0]?.kind).toBe('call');

    // A call made is not asked again, that day or the next.
    const made = calls[0];
    expect((await call(world, eve, 'POST', `/api/v1/feed/mix/${made?.id}`, { done: true, ms: 1500 })).status).toBe(204);
    world.clock.now += 24 * 3600_000;
    const later = (await mix(eve)).filter((c): c is feed.CallMixCard => c.kind === 'call');
    expect(later.length).toBeGreaterThan(0);
    expect(later.map(key)).not.toContain(made ? key(made) : '');
  });
});

describe('playing a day', () => {
  it('sends one prompt at a time on the server clock, reads each answer, and finishes with a provisional score', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    const ready = await get(ana);
    expect(ready).toMatchObject({ status: 'ready', day: DAY, prompts: 5, seconds: PROMPT_SECONDS, guest: false, campus: 'Rutgers', pays: { play: 30, scoreMax: 20 } });
    expect(ready.prompt).toBeUndefined();
    expect(ready.closesAt).toBe('2027-01-20T05:00:00.000Z');

    const first = (await start(ana)).body;
    expect(first.prompt).toMatchObject({ position: 1, of: 5, kind: 'fact', text: 'Day 0 prompt 0: name one', seconds: PROMPT_SECONDS });
    expect(first.prompt?.deadline).toBe(new Date(Date.parse(MORNING) + PROMPT_SECONDS * 1000).toISOString());
    // Asking again never restarts the clock or sends a later prompt.
    world.clock.now += 5_000;
    expect((await start(ana)).body.prompt).toEqual(first.prompt);
    expect((await get(ana)).prompt).toEqual(first.prompt);
    // A later prompt cannot be answered before it is sent.
    expect((await answer(ana, 2, 'alpha')).status).toBe(409);

    const one = await answer(ana, 1, '  The ALPHA station! ');
    expect(one.body).toMatchObject({ matched: 'alpha station', late: false });
    expect(one.body.state.prompt).toMatchObject({ position: 2, text: 'Day 0 prompt 1: name one' });
    // The same prompt cannot be answered twice.
    expect((await answer(ana, 1, 'bravo')).status).toBe(409);

    expect((await answer(ana, 2, 'bravo sttion')).body.matched).toBe('bravo station'); // a typo
    expect((await answer(ana, 3, 'the moon')).body.matched).toBeNull(); // unlisted
    expect((await answer(ana, 4, '')).body.matched).toBeNull(); // gave up
    const last = await answer(ana, 5, 'mike');
    expect(last.body.state.status).toBe('done');
    const result = last.body.state.result as daily.DailyResult;
    expect(result.settled).toBe(false);
    expect(result.answers.map((a) => [a.position, a.kind, a.answer, a.typed, a.unlisted])).toEqual([
      [1, 'fact', 'alpha station', 'alpha station', false],
      [2, 'fact', 'bravo station', 'bravo sttion', false],
      [3, 'fact', null, 'moon', true],
      [4, 'fact', null, null, false],
      [5, 'opinion', 'mike station', 'mike', false],
    ]);
    // Provisional: alone on a list of 13, smoothed as if 20 more had played. Never the settled 100.
    const alone = daily.provisionalPoints(1, 1, daily.expectedShare(13));
    expect(result.answers.map((a) => a.points)).toEqual([alone, alone, 0, 0, alone]);
    expect(result.score).toBe(3 * alone);
    expect(alone).toBeLessThan(100);
    expect(result.tickets).toEqual({ play: 30, score: null });
    expect(result.share).toBe(`Afterclass Daily · Jan 19\n${daily.square(alone).repeat(2)}⬛⬛${daily.square(alone)} ${3 * alone}`);
    expect(result.rank).toBeUndefined();

    // One go a day: starting again changes nothing.
    expect((await start(ana)).body.result).toEqual(result);
    expect(await prisma.dailyRun.count()).toBe(1);
  });

  it('counts an answer that arrives after the deadline as no answer, and moves on', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    await start(ana);
    world.clock.now += ANSWER_LIMIT_MS; // the last moment still in time
    expect((await answer(ana, 1, 'alpha')).body).toMatchObject({ matched: 'alpha station', late: false });
    world.clock.now += ANSWER_LIMIT_MS + 1;
    const late = await answer(ana, 2, 'alpha');
    expect(late.body).toMatchObject({ matched: null, late: true });
    expect(late.body.state.prompt?.position).toBe(3);
    const plays = await prisma.dailyPlay.findMany({ orderBy: { position: 'asc' } });
    expect(plays.map((p) => [p.position, p.typed, p.answerId === null])).toEqual([[1, 'alpha', false], [2, null, true], [3, null, true]]);
  });

  it('holds the next prompt until the player asks for it when one timed out with no answer', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    await start(ana);
    world.clock.now += 60_000; // walked away
    const away = await get(ana);
    expect(away.status).toBe('playing');
    expect(away.prompt).toBeUndefined(); // reading the page starts no clock
    expect(await prisma.dailyPlay.count()).toBe(1);
    const back = (await start(ana)).body;
    expect(back.prompt).toMatchObject({ position: 2 });
    expect(back.prompt?.deadline).toBe(new Date(world.clock.now + PROMPT_SECONDS * 1000).toISOString());
    // Walking away on the last prompt finishes the game when the page is next read.
    for (const position of [2, 3, 4]) await answer(ana, position, 'alpha');
    world.clock.now += 60_000;
    const done = await get(ana);
    expect(done.status).toBe('done');
    expect(done.result?.answers.map((a) => a.answer)).toEqual([null, 'alpha station', 'alpha station', 'alpha station', null]);
  });

  it('pays 30 tickets for playing once, counts one play toward the streak, and counts the steps', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    const before = await balance(ana);
    await playDay(ana, ['alpha', 'bravo', 'charlie', 'delta', 'echo']);
    await start(ana);
    await get(ana);
    expect((await ledger(ana, 'daily.play')).map((e) => e.delta)).toEqual([30]);
    expect(await balance(ana)).toBeGreaterThanOrEqual(before + 30);
    const streak = await call<{ current: number; todayScore: number }>(world, ana, 'GET', '/api/v1/streak');
    expect(streak.body).toMatchObject({ current: 1, todayScore: 1 });
    expect(await prisma.gameDay.findMany({ where: { userId: ana.userId, gameId: 'daily' }, select: { score: true } })).toEqual([{ score: 1 }]);
    // The campus reads that she finished, once (docs/FEED.md §2).
    expect(await prisma.feedEvent.findMany({ where: { kind: 'daily.finished' }, select: { actorUserId: true } })).toEqual([{ actorUserId: ana.userId }]);
    expect((await call(world, ana, 'POST', '/api/v1/daily/shared')).status).toBe(204);
    const counters = await prisma.dailyCounter.findMany({ where: { metric: 'daily' }, orderBy: { key: 'asc' } });
    expect(counters.map((c) => [c.key, c.n])).toEqual([['finished', 1], ['shared', 1], ['started', 1]]);
  });
});

describe('settling at the campus midnight', () => {
  it('scores every play as the independent scorer does, ranks the day, pays the score once and measures the prompts', async () => {
    await bank();
    const names = ['ana', 'ben', 'cyd', 'dee', 'eli', 'fay'];
    const players: Player[] = [];
    for (const n of names) players.push(await signIn(world, n));
    // What each types for the five prompts. Fay walks away after two.
    const typed: string[][] = [
      ['alpha', 'alpha', 'alpha', 'alpha', 'alpha'],
      ['alpha', 'bravo', 'alpha', 'bravo', 'alpha'],
      ['alpha', 'charlie', 'zzz', 'alpha', 'bravo'],
      ['bravo', 'delta', '', 'alpha', 'alpha'],
      ['alpha', 'echo', 'alpha', 'alpha', 'charlie'],
      ['mike', 'mike'],
    ];
    for (const [i, p] of players.entries()) await playDay(p, typed[i] as string[]);
    expect((await get(players[5] as Player)).status).toBe('playing');

    // Before midnight nothing settles.
    await world.app.runDaily?.();
    expect((await prisma.dailyDay.findFirstOrThrow()).settledAt).toBeNull();

    await settle();
    const day = await prisma.dailyDay.findFirstOrThrow();
    expect(day.settledAt).not.toBeNull();
    expect(day.players).toBe(6);

    // The oracle, from the answers typed: per prompt, the players sent it and how many gave each answer.
    // Answering a prompt sends the next, so Fay was sent the third and is one of its players.
    const want = players.map((_, i) =>
      [0, 1, 2, 3, 4].map((q) => {
        const mine = typed[i]?.[q];
        if (mine === undefined || mine === '' || mine === 'zzz') return 0;
        const sent = typed.filter((t) => t.length >= q).length;
        const same = typed.filter((t) => t[q] === mine).length;
        return sent === 1 ? 100 : Math.round(10 + (90 * (Math.log2(sent) - Math.log2(same))) / Math.log2(sent));
      }),
    );
    for (const [i, p] of players.entries()) {
      const res = await call<daily.DailyResult>(world, p, 'GET', `/api/v1/daily/results/${DAY}`);
      expect(res.status, res.raw).toBe(200);
      const sentTo = Math.min(5, (typed[i] as string[]).length + 1);
      expect(res.body.settled).toBe(true);
      expect(res.body.answers.map((a) => a.points), names[i]).toEqual((want[i] as number[]).slice(0, sentTo));
      const score = (want[i] as number[]).reduce((a, b) => a + b, 0);
      expect(res.body.score).toBe(score);
      expect(res.body.players).toBe(6);
      expect(res.body.rank).toBe(1 + want.filter((w) => w.reduce((a, b) => a + b, 0) > score).length);
      // The share of the field is said in the better half only: last of six is a place, not "Top 100%".
      const top = (res.body.rank as number) <= 3 ? daily.topPercent(res.body.rank as number, 6) : undefined;
      expect(res.body.topPercent).toBe(top);
      expect(res.body.share.split('\n')[2]).toBe(top === undefined ? undefined : `Top ${top}% at Rutgers`);
      // Tickets for the score: in proportion to 500, paid once, and the result says what it paid.
      const tickets = Math.floor((20 * score) / 500);
      expect(res.body.tickets.score).toBe(tickets);
      expect((await ledger(p, 'daily.score')).map((e) => e.delta)).toEqual(tickets > 0 ? [tickets] : []);
    }
    // Ana's first answer: 4 of the 6 sent prompt 1 said alpha.
    const ana = (await call<daily.DailyResult>(world, players[0] as Player, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect(ana.answers[0]).toMatchObject({ answer: 'alpha station', count: 4, players: 6 });
    // Fay never finished: no play and no tickets for playing, but her two answers are scored.
    expect(await ledger(players[5] as Player, 'daily.play')).toEqual([]);
    expect(await prisma.gameDay.count({ where: { userId: (players[5] as Player).userId } })).toBe(0);

    // Settling again changes and pays nothing.
    const paidBefore = await prisma.ledgerEntry.count({ where: { kind: 'daily.score' } });
    await world.app.runDaily?.();
    expect(await prisma.ledgerEntry.count({ where: { kind: 'daily.score' } })).toBe(paidBefore);

    // Each prompt's measured spread is stored for the keep-or-retire rule.
    const first = await prisma.dailyPrompt.findFirstOrThrow({ where: { text: 'Day 0 prompt 0: name one' } });
    expect(first.players).toBe(6);
    expect(first.topShare).toBeCloseTo(4 / 6, 10);
    expect(first.entropyBits).toBeCloseTo(daily.entropyBits([4, 1, 1]), 10);

    // What the campus said: counts by answer, no names.
    const said = await call<daily.DailyDayView>(world, players[1] as Player, 'GET', '/api/v1/daily/days/latest');
    expect(said.body.day).toBe(DAY);
    expect(said.body.players).toBe(6);
    expect(said.body.prompts[0]).toEqual({ position: 1, kind: 'fact', text: 'Day 0 prompt 0: name one', players: 6, split: [{ answer: 'alpha station', count: 4 }, { answer: 'bravo station', count: 1 }, { answer: 'mike station', count: 1 }] });
    expect(JSON.stringify(said.body)).not.toMatch(/ana|ben|fay/);

    // The boards: the campus, friends and crew, by score then username.
    const campus = await call<daily.DailyBoard>(world, players[0] as Player, 'GET', '/api/v1/daily/board');
    const totals = names.map((n, i) => ({ n, score: (want[i] as number[]).reduce((a, b) => a + b, 0) })).sort((a, b) => b.score - a.score || a.n.localeCompare(b.n));
    expect(campus.body.rows.map((r) => [r.handle, r.score])).toEqual(totals.map((t) => [t.n, t.score]));
    expect(campus.body.you).toMatchObject({ handle: 'ana', you: true });
    await befriend(world, players[0] as Player, players[1] as Player);
    const friends = await call<daily.DailyBoard>(world, players[0] as Player, 'GET', '/api/v1/daily/board?scope=friends');
    expect(friends.body.rows.map((r) => r.handle).sort()).toEqual(['ana', 'ben']);
    expect((await call<daily.DailyBoard>(world, players[0] as Player, 'GET', '/api/v1/daily/board?scope=crew')).body.rows).toEqual([]);
    expect((await call(world, players[0] as Player, 'GET', '/api/v1/daily/board?scope=world')).status).toBe(422);
  });

  it('asks five new prompts the next day and never repeats one', async () => {
    await bank(2);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ['alpha', 'alpha', 'alpha', 'alpha', 'alpha']);
    await settle();
    const tomorrow = await start(ana);
    expect(tomorrow.body.day).toBe('2027-01-20');
    expect(tomorrow.body.prompt?.text).toBe('Day 1 prompt 0: name one');
    const days = await prisma.dailyDay.findMany({ orderBy: { day: 'asc' } });
    expect(new Set(days.flatMap((d) => d.promptIds)).size).toBe(10);
    // A streak of two needs today's game finished too.
    for (const position of [1, 2, 3, 4, 5]) await answer(ana, position, 'bravo');
    expect((await call<{ current: number }>(world, ana, 'GET', '/api/v1/streak')).body.current).toBe(2);
    expect((await ledger(ana, 'daily.play')).length).toBe(2);
  });

  it('scores an answer added to the list before the day settles, and says so', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    await playDay(ana, ['the annex', 'alpha', 'alpha', 'alpha', 'alpha']);
    await playDay(ben, ['annex', 'alpha', 'alpha', 'alpha', 'nonsense']);
    const queue = await call<{ reviews: daily.DailyReviewRow[] }>(world, staff, 'GET', '/api/v1/staff/daily/reviews');
    expect(queue.body.reviews.map((r) => [r.typed, r.players, r.prompt])).toEqual([['annex', 2, 'Day 0 prompt 0: name one'], ['nonsense', 1, 'Day 0 prompt 4: name one']]);
    // Each row carries its prompt's listed answers, to add the typed one to as another spelling.
    expect(queue.body.reviews[0]?.answers.map((a) => a.label)).toEqual(NAMES.map((n) => `${n} station`));
    const promptId = queue.body.reviews[0]?.promptId as string;
    // A player cannot decide a review.
    expect((await call(world, ana, 'POST', '/api/v1/staff/daily/reviews', { promptId, typed: 'annex', label: 'Annex' })).status).toBe(403);
    const added = await call<{ accepted: boolean; rescored: number }>(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId, typed: 'annex', label: 'Annex' });
    expect(added.body).toEqual({ accepted: true, rescored: 2 });
    const dismissed = await call<{ accepted: boolean }>(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId: queue.body.reviews[1]?.promptId, typed: 'nonsense' });
    expect(dismissed.body.accepted).toBe(false);
    expect((await call<{ reviews: unknown[] }>(world, staff, 'GET', '/api/v1/staff/daily/reviews')).body.reviews).toEqual([]);
    // An answer holds as many spellings as a draft may, so the bank can always be saved and brought back in.
    const annex = await prisma.dailyAnswer.findFirstOrThrow({ where: { promptId, label: 'Annex' } });
    await prisma.dailyAnswer.update({ where: { id: annex.id }, data: { aliases: Array.from({ length: daily.MAX_ALIASES - 1 }, (_, i) => `annex ${i}`) } });
    expect((await call(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId, typed: 'anx', answerId: annex.id })).status).toBe(200);
    const full = await call<{ error: { details: { reason: string } } }>(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId, typed: 'annx', answerId: annex.id });
    expect([full.status, full.body.error.details.reason]).toEqual([409, 'full']);
    expect((await prisma.dailyAnswer.findUniqueOrThrow({ where: { id: annex.id } })).aliases).toHaveLength(daily.MAX_ALIASES);
    await prisma.dailyAnswer.update({ where: { id: annex.id }, data: { aliases: ['annex'] } });
    // The same for a prompt's list of answers: at the most a draft may list, a new answer is refused.
    const listed = await prisma.dailyAnswer.count({ where: { promptId } });
    await prisma.dailyAnswer.createMany({ data: Array.from({ length: daily.MAX_ANSWERS - listed }, (_, i) => ({ promptId, label: `Filler hall ${i}` })) });
    const over = await call<{ error: { details: { reason: string } } }>(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId, typed: 'somewhere new', label: 'Somewhere new' });
    expect([over.status, over.body.error.details.reason]).toEqual([409, 'full']);
    await prisma.dailyAnswer.deleteMany({ where: { promptId, label: { startsWith: 'Filler hall' } } });
    await settle();
    const res = (await call<daily.DailyResult>(world, ana, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect(res.answers[0]).toMatchObject({ answer: 'Annex', addedLate: true, unlisted: false, points: 10, count: 2, players: 2 });
    const bens = (await call<daily.DailyResult>(world, ben, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect(bens.answers[4]).toMatchObject({ answer: null, unlisted: true, points: 0 });
  });
});

describe('guests and load-test accounts', () => {
  it('lets a guest play, counts them nowhere, and deletes the run at the settle', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    await playDay(ana, ['alpha', 'alpha', 'alpha', 'alpha', 'alpha']);
    // No campus named: there is no default campus.
    expect((await call(world, null, 'GET', '/api/v1/daily')).status).toBe(404);
    expect((await get(null, '?campus=rutgers')).status).toBe('ready');
    const guest = await playDay(null, ['alpha', 'bravo', 'alpha', 'alpha', 'alpha'], { campus: 'rutgers' });
    expect(guest.guestToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(guest).toMatchObject({ status: 'done', guest: true });
    expect(guest.result?.tickets).toEqual({ play: 0, score: null });
    // The token is kept only as a hash.
    const stored = await prisma.dailyRun.findFirstOrThrow({ where: { userId: null } });
    expect(stored.guestKey).not.toContain(guest.guestToken as string);
    // The guest is in no count: Ana is still the only player.
    expect((await get(ana)).result?.players).toBe(1);
    expect((await get(null, `?campus=rutgers&guest=${guest.guestToken}`)).result?.score).toBe(guest.result?.score);
    await settle();
    expect(await prisma.dailyRun.count({ where: { userId: null } })).toBe(0);
    expect((await prisma.dailyDay.findFirstOrThrow()).players).toBe(1);
    expect((await call<daily.DailyResult>(world, ana, 'GET', `/api/v1/daily/results/${DAY}`)).body.answers.map((a) => a.points)).toEqual([100, 100, 100, 100, 100]);
    const counters = await prisma.dailyCounter.findMany({ where: { metric: 'daily', key: { startsWith: 'guest' } }, orderBy: { key: 'asc' } });
    expect(counters.map((c) => [c.key, c.n])).toEqual([['guest_finished', 1], ['guest_started', 1]]);
  });

  it('gives a guest game to the campus account that claims it, once, and then counts and pays it', async () => {
    await bank();
    const guest = await playDay(null, ['alpha', 'bravo', 'charlie', 'delta', 'echo'], { campus: 'rutgers' });
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    expect((await call(world, ana, 'POST', '/api/v1/daily/claim', { guest: 'b'.repeat(32) })).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/daily/claim', { guest: 'short' })).status).toBe(422);
    const claimed = await call<State>(world, ana, 'POST', '/api/v1/daily/claim', { guest: guest.guestToken });
    expect(claimed.status, claimed.raw).toBe(200);
    expect(claimed.body).toMatchObject({ status: 'done', guest: false });
    expect(claimed.body.result?.players).toBe(1);
    expect((await ledger(ana, 'daily.play')).map((e) => e.delta)).toEqual([30]);
    // The token is spent, and an account that has played cannot take a second game.
    expect((await call(world, ben, 'POST', '/api/v1/daily/claim', { guest: guest.guestToken })).status).toBe(404);
    const second = await playDay(null, ['alpha', 'alpha', 'alpha', 'alpha', 'alpha'], { campus: 'rutgers' });
    expect((await call(world, ana, 'POST', '/api/v1/daily/claim', { guest: second.guestToken })).status).toBe(409);
    await settle();
    expect((await prisma.dailyDay.findFirstOrThrow()).players).toBe(1);
    expect((await call<daily.DailyResult>(world, ana, 'GET', `/api/v1/daily/results/${DAY}`)).body.score).toBe(500);
  });

  it('scores a load-test account against the real players, and counts and pays it nothing', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    const bot = await signIn(world, 'bot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await playDay(bot, ['alpha', 'alpha', 'alpha', 'alpha', 'alpha']);
    await playDay(ana, ['alpha', 'bravo', 'bravo', 'bravo', 'bravo']);
    expect((await get(ana)).result?.players).toBe(1);
    await settle();
    expect((await prisma.dailyDay.findFirstOrThrow()).players).toBe(1);
    expect((await call<daily.DailyResult>(world, ana, 'GET', `/api/v1/daily/results/${DAY}`)).body.score).toBe(500);
    expect(await ledger(bot, 'daily.play')).toEqual([]);
    expect(await ledger(bot, 'daily.score')).toEqual([]);
    expect((await call<daily.DailyBoard>(world, ana, 'GET', '/api/v1/daily/board')).body.rows.map((r) => r.handle)).toEqual(['ana']);
    expect(await prisma.dailyCounter.findMany({ where: { metric: 'daily', key: 'finished' }, select: { n: true } })).toEqual([{ n: 1 }]);
  });
});

describe('the prompt bank', () => {
  const draft = (text: string, answers = NAMES): daily.DailyPromptDraft => ({ kind: 'fact', text, answers: answers.map((n) => ({ label: n })) });

  it('takes drafts from an admin, approves only a prompt with enough answers, and says how many days are left', async () => {
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'POST', '/api/v1/staff/daily/prompts', { prompts: [draft('Name a bus route here')] })).status).toBe(403);
    expect((await call(world, staff, 'POST', '/api/v1/staff/daily/prompts', { prompts: [draft('Hi')] })).status).toBe(422);
    const made = await call<{ ids: string[] }>(world, staff, 'POST', '/api/v1/staff/daily/prompts', { prompts: [draft('Name a bus route here'), draft('Name a dining hall here', NAMES.slice(0, 5))] });
    expect(made.status, made.raw).toBe(201);
    const [full, thin] = made.body.ids as [string, string];
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${full}/status`, { status: 'approved' })).status).toBe(200);
    const refused = await call<{ error: { details: { reason: string } } }>(world, staff, 'POST', `/api/v1/staff/daily/prompts/${thin}/status`, { status: 'approved' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('too_few_answers');
    const list = await call<{ prompts: daily.DailyPromptRow[]; bank: { fact: number; opinion: number; draft: number; days: number } }>(world, staff, 'GET', '/api/v1/staff/daily/prompts');
    expect(list.body.prompts.map((p) => [p.text, p.status, p.check])).toEqual([['Name a bus route here', 'approved', null], ['Name a dining hall here', 'draft', null]]);
    expect(list.body.bank).toEqual({ fact: 1, opinion: 0, draft: 1, days: 0 });
    // A draft is never asked.
    expect((await get(ana)).status).toBe('closed');
  });
});

describe('the place a result is shared with', () => {
  it('gives no place until five have finished, then the place so far, and the final one once settled', async () => {
    await bank();
    const names = ['ana', 'ben', 'cyd', 'dee', 'eli'];
    const players: Player[] = [];
    for (const n of names) players.push(await signIn(world, n));
    const typed = [
      ['alpha', 'alpha', 'alpha', 'alpha', 'alpha'],
      ['bravo', 'bravo', 'alpha', 'alpha', 'alpha'],
      ['charlie', 'charlie', 'charlie', 'alpha', 'alpha'],
      ['delta', 'delta', 'delta', 'delta', 'alpha'],
    ];
    for (const [i, row] of typed.entries()) await playDay(players[i] as Player, row);
    // Four have finished: "top N%" would say nothing yet, so it is not sent and not in the share.
    const early = (await get(players[3] as Player)).result as daily.DailyResult;
    expect(early.settled).toBe(false);
    expect(early.rank).toBeUndefined();
    expect(early.topPercent).toBeUndefined();
    expect(early.share).not.toContain('Top');

    // A fifth finishes, with an answer nobody else gave to every prompt.
    const last = (await playDay(players[4] as Player, ['echo', 'echo', 'echo', 'echo', 'echo'])).result as daily.DailyResult;
    const standing = await platformRepo.daily.standing(TENANT_ID, DAY);
    expect(standing).toHaveLength(5);
    expect(last.rank).toBe(1);
    expect(last.topPercent).toBe(20);
    expect(last.share.split('\n')[2]).toBe('Top 20% at Rutgers so far');
    // Everyone's place is now the one the stored provisional scores give, the player's own included.
    for (const p of players) {
      const mine = (await get(p)).result as daily.DailyResult;
      const own = standing.find((r) => r.id === p.userId)?.score;
      expect(mine.score).toBe(own);
      expect(mine.rank).toBe(1 + standing.filter((r) => r.score > (own as number)).length);
      const top = (mine.rank as number) <= 2 ? 20 * (mine.rank as number) : undefined;
      expect(mine.topPercent).toBe(top);
      expect(mine.share.split('\n')[2]).toBe(top === undefined ? undefined : `Top ${top}% at Rutgers so far`);
    }
    // A guest and a load-test account are in nobody's field and get no place.
    const guest = (await playDay(null, ['alpha', 'alpha', 'alpha', 'alpha', 'alpha'], { campus: 'rutgers' })).result as daily.DailyResult;
    expect(guest.rank).toBeUndefined();
    expect(await platformRepo.daily.standing(TENANT_ID, DAY)).toHaveLength(5);

    await settle();
    const final = (await call<daily.DailyResult>(world, players[4] as Player, 'GET', `/api/v1/daily/results/${DAY}`)).body;
    expect(final).toMatchObject({ settled: true, rank: 1, topPercent: 20, players: 5 });
    expect(final.share.split('\n')[2]).toBe('Top 20% at Rutgers');
    // Sharing yesterday's settled result counts as a share on the day it happened; a day never played counts nothing.
    expect((await call(world, players[4] as Player, 'POST', '/api/v1/daily/shared', { day: DAY })).status).toBe(204);
    expect((await call(world, players[4] as Player, 'POST', '/api/v1/daily/shared', { day: '2027-01-18' })).status).toBe(204);
    expect((await call(world, players[4] as Player, 'POST', '/api/v1/daily/shared', { day: '2027-02-18' })).status).toBe(204);
    expect((await prisma.dailyCounter.findMany({ where: { metric: 'daily', key: 'shared' } })).map((c) => [c.day.toISOString().slice(0, 10), c.n])).toEqual([['2027-01-20', 1]]);
  });
});

describe('games begun from a tagged link', () => {
  it('counts a new game by the link it came from, once, and only for tags on the list', async () => {
    await bank();
    const [ana, ben, cyd] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cyd')];
    await start(ana, { source: 'daily', medium: 'share' });
    // Asking again, or carrying on after a timeout, is not another game.
    await start(ana, { source: 'daily', medium: 'share' });
    await start(ben, { source: 'someone@example.edu', medium: 'share' });
    await start(cyd, { source: 'made-up', medium: 'share' });
    await start(null, { campus: 'rutgers', source: 'DAILY', medium: 'Share' });
    await start(null, { campus: 'rutgers', source: 'qr', medium: 'sticker', campaign: 'c0ffee' });
    await start(null, { campus: 'rutgers' });
    const bySource = async (): Promise<Array<[string, number]>> => (await prisma.dailyCounter.findMany({ where: { metric: 'daily_source' }, orderBy: { key: 'asc' } })).map((c) => [c.key, c.n]);
    expect(await bySource()).toEqual([['daily/share', 2], ['qr/sticker', 1]]);
    // Two starts of one game at the same moment are one game from one link.
    const dee = await signIn(world, 'dee');
    await Promise.all([start(dee, { source: 'chalk', medium: 'quad' }), start(dee, { source: 'chalk', medium: 'quad' })]);
    expect(await bySource()).toEqual([['chalk/quad', 1], ['daily/share', 2], ['qr/sticker', 1]]);
    await prisma.dailyCounter.deleteMany({ where: { metric: 'daily_source', key: 'chalk/quad' } });
    // A load-test account's game says nothing about where it came from.
    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await start(bot, { source: 'daily', medium: 'share' });
    expect(await bySource()).toEqual([['daily/share', 2], ['qr/sticker', 1]]);

    // Staff read the day in counts; a player cannot.
    expect((await call(world, ana, 'GET', '/api/v1/staff/daily/days')).status).toBe(403);
    const days = await call<{ days: daily.DailyDayCounts[] }>(world, staff, 'GET', '/api/v1/staff/daily/days');
    expect(days.status, days.raw).toBe(200);
    expect(days.body.days).toEqual([{ day: DAY, steps: { guest_started: 3, started: 4, synthetic: 1 }, sources: { 'daily/share': 2, 'qr/sticker': 1 } }]);
  });
});

describe('the entropy check and the proven bank', () => {
  it('proves a prompt whose answers spread, retires one that one answer took, and leaves a quiet one alone', async () => {
    await bank();
    // 32 players. Prompt 1: spread over 13 answers. Prompt 2: everyone says alpha. Prompt 3: 12 answer, 20 let
    // the clock run out by saying nothing. Prompts 4 and 5: spread.
    for (let i = 0; i < 32; i++) {
      const p = await signIn(world, `p${String(i).padStart(2, '0')}`);
      const spread = NAMES[i % NAMES.length] as string;
      await playDay(p, [spread, 'alpha', i < 12 ? spread : '', spread, spread]);
    }
    await settle();
    const rows = await prisma.dailyPrompt.findMany({ orderBy: { text: 'asc' }, select: { id: true, text: true, status: true, entropyBits: true, topShare: true } });
    expect(rows.map((r) => r.status)).toEqual(['proven', 'retired', 'approved', 'proven', 'proven']);
    expect(rows[0]?.entropyBits).toBeGreaterThanOrEqual(daily.KEEP_ENTROPY_BITS);
    expect(rows[1]).toMatchObject({ entropyBits: 0, topShare: 1 });

    const list = await call<{ prompts: daily.DailyPromptRow[]; counts: Record<string, number> }>(world, staff, 'GET', '/api/v1/staff/daily/prompts');
    expect(list.body.prompts.map((p) => p.check)).toEqual(['proven', 'retired', 'thin', 'proven', 'proven']);
    // The counts are of the whole bank, whatever one list shows: a one-row list still says three are proven.
    expect(list.body.counts).toEqual({ draft: 0, approved: 1, proven: 3, retired: 1 });
    expect((await call<{ prompts: unknown[]; counts: Record<string, number> }>(world, staff, 'GET', '/api/v1/staff/daily/prompts?limit=1')).body).toMatchObject({ prompts: { length: 1 }, counts: { proven: 3 } });
    const onlyProven = await call<{ prompts: daily.DailyPromptRow[] }>(world, staff, 'GET', '/api/v1/staff/daily/prompts?status=proven');
    expect(onlyProven.body.prompts.map((p) => p.text)).toEqual(['Day 0 prompt 0: name one', 'Day 0 prompt 3: name one', 'Day 0 prompt 4: name one']);

    const [proven, retired, thin] = rows as [typeof rows[number], typeof rows[number], typeof rows[number]];
    const reason = async (res: Promise<{ status: number; body: unknown }>): Promise<[number, string | undefined]> => {
      const r = await res;
      return [r.status, (r.body as { error?: { details?: { reason?: string } } }).error?.details?.reason];
    };
    // A prompt that has run is never asked again: it cannot go back to a draft or be approved, by hand
    // or by naming the status the check gives.
    expect(await reason(call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${proven.id}/status`, { status: 'approved' }))).toEqual([409, 'ran']);
    expect(await reason(call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${retired.id}/status`, { status: 'draft' }))).toEqual([409, 'ran']);
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${thin.id}/status`, { status: 'proven' })).status).toBe(422);

    // Using a proven prompt again makes a new draft with the same answers and spellings. Admins only.
    const mod = await signIn(world, 'moddy');
    await promote(mod, 'moderator');
    expect((await call(world, mod, 'POST', `/api/v1/staff/daily/prompts/${proven.id}/reuse`)).status).toBe(403);
    expect((await call(world, mod, 'GET', '/api/v1/staff/daily/proven')).status).toBe(403);
    expect(await reason(call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${retired.id}/reuse`))).toEqual([409, 'not_proven']);
    expect(await reason(call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${thin.id}/reuse`))).toEqual([409, 'not_proven']);
    const again = await call<{ id: string }>(world, staff, 'POST', `/api/v1/staff/daily/prompts/${proven.id}/reuse`);
    expect(again.status, again.raw).toBe(201);
    const copy = await platformRepo.daily.prompt(TENANT_ID, again.body.id);
    expect(copy).toMatchObject({ status: 'draft', text: proven.text, lastDay: null, entropyBits: null });
    expect(copy?.answers.map((a) => [a.label, a.aliases])).toEqual(NAMES.map((n) => [`${n} station`, [n]]));
    // One copy waits at a time, and the prompt that ran keeps its record.
    expect(await reason(call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${proven.id}/reuse`))).toEqual([409, 'waiting']);
    // Asked for twice at the same moment, another proven prompt is still copied once.
    const other = rows[3] as (typeof rows)[number];
    const both = await Promise.all([0, 1].map(() => platformRepo.daily.reuse(TENANT_ID, other.id, staff.userId)));
    expect(both.filter((r) => r === 'waiting')).toHaveLength(1);
    expect(await prisma.dailyPrompt.count({ where: { text: other.text, lastDay: null } })).toBe(1);
    expect((await platformRepo.daily.prompt(TENANT_ID, proven.id))?.status).toBe('proven');

    // The bank as a file: the proven prompts as drafts, which another campus's admin can send in as they are.
    const file = await call<{ prompts: daily.DailyPromptDraft[] }>(world, staff, 'GET', '/api/v1/staff/daily/proven');
    expect(file.body.prompts.map((d) => d.text)).toEqual(onlyProven.body.prompts.map((p) => p.text));
    expect(file.body.prompts.every((d) => daily.draftProblem(d) === null)).toBe(true);
    expect(JSON.stringify(file.body)).not.toMatch(/"id"|entropy|players/);
    // A request of drafts has room for a long list: this one is past the API's 16 KiB default.
    const long: daily.DailyPromptDraft = { kind: 'fact', text: 'Name a room number in the long hall', answers: Array.from({ length: 400 }, (_, i) => ({ label: `Room number ${1000 + i} in the long hall`, aliases: [`hall room ${1000 + i}`] })) };
    expect(JSON.stringify({ prompts: [long] }).length).toBeGreaterThan(16 * 1024);
    expect(daily.draftProblem(long)).toBeNull();
    expect((await call(world, staff, 'POST', '/api/v1/staff/daily/prompts', { prompts: [long] })).status).toBe(201);

    // Staff may still retire a proven prompt; it then leaves the bank.
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${proven.id}/status`, { status: 'retired' })).status).toBe(200);
    expect((await call<{ prompts: unknown[] }>(world, staff, 'GET', '/api/v1/staff/daily/proven')).body.prompts).toHaveLength(2);
    // Retiring by hand changes the status only: what the check made of each day stays as measured.
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${thin.id}/status`, { status: 'retired' })).status).toBe(200);
    const after = await call<{ prompts: daily.DailyPromptRow[] }>(world, staff, 'GET', '/api/v1/staff/daily/prompts?status=retired');
    expect(after.body.prompts.map((p) => [p.text.slice(0, 14), p.check])).toEqual([['Day 0 prompt 0', 'proven'], ['Day 0 prompt 1', 'retired'], ['Day 0 prompt 2', 'thin']]);
  }, 120_000);

  it('never proves a prompt that staff retired while its day was still open', async () => {
    await bank();
    for (let i = 0; i < 32; i++) await playDay(await signIn(world, `p${String(i).padStart(2, '0')}`), Array(5).fill(NAMES[i % NAMES.length]) as string[]);
    const first = await prisma.dailyPrompt.findFirstOrThrow({ where: { text: 'Day 0 prompt 0: name one' } });
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${first.id}/status`, { status: 'retired' })).status).toBe(200);
    await settle();
    expect((await prisma.dailyPrompt.findMany({ orderBy: { text: 'asc' }, select: { status: true } })).map((r) => r.status)).toEqual(['retired', 'proven', 'proven', 'proven', 'proven']);
  }, 120_000);
});

describe('campus isolation', () => {
  it("keeps one campus's prompts, counts and boards from another's", async () => {
    await bank();
    await outsider('otto');
    const otherStaff = await prisma.user.findFirstOrThrow({ where: { publicHandle: 'otto' } });
    await platformRepo.daily.createPrompts('ten_other', [{ kind: 'fact', text: 'Other campus prompt', answers: NAMES.map((n) => ({ label: n })) }], otherStaff.id);
    const ana = await signIn(world, 'ana');
    await playDay(ana, ['alpha', 'alpha', 'alpha', 'alpha', 'alpha']);
    const list = await call<{ prompts: daily.DailyPromptRow[] }>(world, staff, 'GET', '/api/v1/staff/daily/prompts');
    expect(list.body.prompts.map((p) => p.text)).not.toContain('Other campus prompt');
    const theirs = await prisma.dailyPrompt.findFirstOrThrow({ where: { tenantId: 'ten_other' } });
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${theirs.id}/status`, { status: 'approved' })).status).toBe(404);
    expect((await call(world, staff, 'POST', '/api/v1/staff/daily/reviews', { promptId: theirs.id, typed: 'x', label: 'X' })).status).toBe(404);
    expect((await call(world, staff, 'POST', `/api/v1/staff/daily/prompts/${theirs.id}/reuse`)).status).toBe(404);
    await settle();
    expect(await platformRepo.daily.scores('ten_other', DAY)).toEqual([]);
  });

  it('deletes a player\'s games and answers with their account', async () => {
    await bank();
    const ana = await signIn(world, 'ana');
    await playDay(ana, ['alpha', 'the moon', 'alpha', 'alpha', 'alpha']);
    // The ticket history is kept for good (docs/PRIVACY.md), so the account row is deleted the way an
    // erasure does it: inside one transaction, with the kept tables' checks put off.
    const rules = await prisma.$queryRaw<{ table: string; rule: string }[]>`
      SELECT c.conrelid::regclass::text AS "table", c.confdeltype::text AS rule FROM pg_constraint c
      WHERE c.contype = 'f' AND c.conrelid::regclass::text IN ('daily_runs', 'daily_plays') AND c.confrelid::regclass::text IN ('"User"', 'daily_runs')
      ORDER BY 1`;
    expect(rules).toEqual([{ table: 'daily_plays', rule: 'c' }, { table: 'daily_runs', rule: 'c' }]);
    await prisma.dailyRun.deleteMany({ where: { userId: ana.userId } });
    expect(await prisma.dailyPlay.count()).toBe(0);
  });
});
