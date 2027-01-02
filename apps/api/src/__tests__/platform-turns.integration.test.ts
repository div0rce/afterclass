// A player's own next step in every game, over the real routes and tables (docs/FEED.md §7.15): a scored
// result becomes a card in somebody's feed for every game of runs, each game's own card says only what is
// stored, a card passed over rests and "show less" is about that one game, the feed counts games apart, a
// game that is for 18 or over is never named to anyone else, and the end of a round and the homepage card
// draw from the same list.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus, deadline, exam, ground as g, runs, type feed, type platform, type turns } from '@quad/core';
import * as sandwich from '@quad/sandwich';
import { GAMES } from '@quad/config';
import { RUN_RULES } from '../platform/runs.js';
import { takesTurns } from '../platform/turns.js';
import { TENANT_ID, call, makeWorld, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-02-02T17:00:00.000Z'; // a Tuesday noon in New Jersey
const DAY = 86_400_000;
const EVERY = GAMES.filter(takesTurns).map((x) => x.id);
const dir = mkdtempSync(join(tmpdir(), 'turns-'));
/** An operator's file with these games on. */
const on = (...ids: string[]): void => {
  const file = join(dir, `${ids.join('-') || 'none'}.json`);
  writeFileSync(file, JSON.stringify(Object.fromEntries(ids.map((id) => [id, { enabled: true }]))));
  process.env['AFTERCLASS_GAMES_FILE'] = file;
};
const APP = { 'user-agent': 'Mozilla/5.0 (iPhone) AfterclassApp/1.0' };

let world: World;
let ana: Player;
let ben: Player;

/** Everything the mix has for a player today. */
async function feedOf(p: Player, headers = {}): Promise<feed.MixCard[]> {
  const out: feed.MixCard[] = [];
  let from: number | null = 0;
  // The rounds have no end (docs/FEED.md §7.17): fifteen pages hold every card of a game's own there is.
  while (from !== null && from < 60) {
    const { body, status }: { body: feed.MixResponse; status: number } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`, undefined, headers);
    expect(status).toBe(200);
    out.push(...body.cards);
    from = body.next;
  }
  return out;
}
const own = (cards: readonly feed.MixCard[]): feed.GameMixCard[] => cards.filter((c): c is feed.GameMixCard => c.kind === 'game');
const cardOf = async (p: Player, game: string, headers = {}): Promise<feed.GameMixCard | undefined> => own(await feedOf(p, headers)).find((c) => c.game === game);
const mark = (p: Player, id: string, body: feed.MixMark) => call(world, p, 'POST', `/api/v1/feed/mix/${id}`, body);
const after = (p: Player | null, game: string, headers = {}) => call<turns.NextGameResponse>(world, p, 'GET', `/api/v1/next/game?after=${game}`, undefined, headers);
const says = (p: Player, adult: boolean) => call(world, p, 'PATCH', '/api/v1/account', { adult });
/** They finished a round of it on some day before today. */
const playedBefore = (p: Player, game: string, daysAgo = 2) => {
  const at = new Date(world.clock.now - daysAgo * DAY);
  return prisma.gameParticipation.create({ data: { userId: p.userId, tenantId: TENANT_ID, gameId: game, instanceId: `old-${game}`, firstAt: at, lastAt: at } });
};
const rich = (p: Player, game: string, earned: number) => prisma.soloProgress.create({ data: { userId: p.userId, game, earned } });

/** Play a whole run of a game, well enough to score, over its routes. */
async function play(p: Player, game: string): Promise<runs.RunDone> {
  const { body, status } = await call<runs.RunDeal>(world, p, 'POST', `/api/v1/runs/${game}`, {});
  expect(status, game).toBe(201);
  // Any computer player can have a bad night: the run is dealt from the first seed it scores on.
  const at = (seed: number): { log: runs.Log; score: number; secs: number } => {
    if (game === 'bus') { const r = bus.botRun(seed); return { log: r.log, score: r.state.banked, secs: r.state.at / runs.TPS }; }
    if (game === 'exam') { const r = exam.botRun(seed); return { log: r.log, score: exam.RULES.score(r.state), secs: exam.RULES.maxTicks / runs.TPS }; }
    if (game === 'deadline') { const r = deadline.botRun(seed); return { log: r.log, score: deadline.RULES.score(r.state), secs: r.state.at / runs.TPS }; }
    const r = sandwich.botRun(seed, body.rung ?? 0, 0, sandwich.specialOf('2027-02-02'));
    return { log: r.log, score: sandwich.count(r.state.sides[0]), secs: sandwich.RULES.maxTicks / sandwich.TPS };
  };
  let seed = 1;
  while (at(seed).score === 0) seed += 1;
  await prisma.soloRun.update({ where: { id: body.id }, data: { seed } });
  const { log, score, secs } = at(seed);
  world.clock.now += Math.ceil(secs * 1000);
  const done = await call<runs.RunDone>(world, p, 'POST', `/api/v1/runs/${game}/${body.id}`, { log });
  expect([done.status, done.body.score], game).toEqual([200, score]);
  return done.body;
}

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 86_400, rewards: { quick: { perDay: 0 } } });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterEach(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await world.app.close();
});
afterAll(() => prisma.$disconnect());

describe('a scored result', () => {
  it.each(Object.keys(RUN_RULES))('of %s is a moment in another player’s feed, and the player’s own card moves on', async (game) => {
    on(game);
    await says(ana, true);
    await says(ben, true);
    expect((await cardOf(ana, game))?.turn).toEqual({ kind: 'new' });
    await play(ana, game);
    const his = await feedOf(ben);
    expect(his.find((c) => c.kind === 'moment' && c.game === game)).toMatchObject({ owner: { handle: 'ana' } });
    // He has never played it: his own card says so, and hers no longer does.
    expect(own(his).find((c) => c.game === game)?.turn.kind).toBe('new');
    world.clock.now += DAY;
    const hers = await cardOf(ana, game);
    expect(hers, 'a card the next day').toBeDefined();
    expect(hers?.turn.kind).not.toBe('new');
    // What was shown is kept with its game.
    expect(await prisma.feedShow.count({ where: { kind: 'game', game } })).toBeGreaterThan(0);
  });

  it('puts both players on that game’s board card, by handle', async () => {
    on('exam');
    await play(ana, 'exam');
    await play(ben, 'exam');
    const board = (await feedOf(ana)).find((c) => c.kind === 'board');
    expect(board).toMatchObject({ board: { id: 'exam.best' }, other: { handle: 'ben' } });
  });
});

describe('a game’s own card', () => {
  it('is there for every open game, once each, and for none that is shut', async () => {
    on(...EVERY);
    await says(ana, true);
    const cards = own(await feedOf(ana));
    expect(cards.map((c) => c.game).sort()).toEqual([...EVERY].sort());
    for (const c of cards) {
      expect(c.words.line.length).toBeGreaterThan(0);
      expect(c.words.href.startsWith('/')).toBe(true);
    }
    world.clock.now += DAY;
    on('bus');
    expect(own(await feedOf(ana)).map((c) => c.game)).toEqual(['bus']);
    world.clock.now += DAY;
    on();
    expect(own(await feedOf(ana))).toEqual([]);
  });

  it('says an upgrade can be had only when the coins are there, and how many are missing when they are not', async () => {
    on('bus');
    await playedBefore(ana, 'bus');
    await playedBefore(ben, 'bus');
    const shop = RUN_RULES['bus']?.shop as runs.Shop;
    const least = Math.min(...shop.items.map((i) => i.costs[0] as number));
    await rich(ana, 'bus', least);
    await rich(ben, 'bus', least - 7);
    expect(await cardOf(ana, 'bus')).toMatchObject({ turn: { kind: 'buy', level: 0 }, words: { key: 'Get it', href: '/bus' } });
    // Today's run is there to play first; once it is played, what is missing is said to the coin.
    expect(await cardOf(ben, 'bus')).toMatchObject({ turn: { kind: 'today' }, words: { href: '/bus?run=today' } });
    world.clock.now += DAY;
    await play(ben, 'bus');
    expect((await cardOf(ben, 'bus'))?.turn).toMatchObject({ kind: 'save', more: 7 });
  });

  it('names the night, the cook and today’s rule as they are stored', async () => {
    on('deadline', 'sandwich', 'squirrels');
    await says(ana, true);
    for (const game of ['deadline', 'sandwich', 'squirrels']) await playedBefore(ana, game);
    const cards = own(await feedOf(ana));
    const turn = (game: string) => cards.find((c) => c.game === game)?.turn;
    expect(turn('deadline')).toMatchObject({ kind: 'night', night: runs.nightOf(deadline.RULES.nights as number, '2027-02-02'), done: 0, of: deadline.RULES.nights });
    expect(turn('sandwich')).toMatchObject({ kind: 'cook', rung: 0 });
    // Squirrels' season ends at midnight on the first, in New Jersey.
    expect(turn('squirrels')).toMatchObject({ kind: 'twist', ends: '2027-03-01T05:00:00.000Z' });
    expect(cards.find((c) => c.game === 'squirrels')?.words.sub).toBe('Ranks start over on Mar 1.');
  });

  it('tonight’s desk, once handed in, has no card left today', async () => {
    on('deadline');
    await says(ana, true);
    const night = runs.nightOf(deadline.RULES.nights as number, '2027-02-02');
    await play(ana, 'deadline');
    expect(await cardOf(ana, 'deadline')).toBeUndefined();
    world.clock.now += DAY;
    expect((await cardOf(ana, 'deadline'))?.turn).toMatchObject({ kind: 'night', done: 1, night: (night + 1) % (deadline.RULES.nights as number) });
  });
});

describe('a camp', () => {
  const send = (p: Player, act: string, input: Record<string, unknown> = {}) => call<g.View>(world, p, 'POST', `/api/v1/ground/${act}`, input);
  async function done(p: Player): Promise<void> {
    const row = await prisma.groundCamp.findFirstOrThrow({ where: { endedAt: null } });
    const seat = row.seatA === p.userId ? 0 : 1;
    const camp = row.state as unknown as g.Camp;
    // A turn that is over, as the game itself leaves one.
    const turn = { ...camp.seats[seat].turn, gatherAt: 1, haul: { food: 0, wood: 0, back: true }, answer: 'no', options: [{ do: 'chop' }, { do: 'rest' }], pick: 0, ask: camp.seats[seat].ask };
    await prisma.groundCamp.update({ where: { id: row.id }, data: { state: { ...camp, seats: camp.seats.map((s, i) => (i === seat ? { ...s, turn } : s)) } as object } });
  }

  it('tells the one who is waited for, by name of nobody, and not the one who waits', async () => {
    on('ground');
    await send(ana, 'find');
    await send(ben, 'find');
    expect(await cardOf(ana, 'ground')).toMatchObject({ turn: { kind: 'camp', day: 1, waited: false } });
    await done(ben);
    world.clock.now += 60_000;
    const r = await after(ana, 'bus');
    expect(r.body.next).toMatchObject({ game: 'ground', line: 'Your partner took their turn.' });
    expect(r.raw).not.toContain('ben');
    expect((await after(ben, 'bus')).body.next).toBeNull();
  });
});

describe('what a player does with the cards', () => {
  const seen = async (p: Player, game: string, body: feed.MixMark = { ms: 2000 }): Promise<void> => {
    const c = await cardOf(p, game);
    expect(c, game).toBeDefined();
    expect((await mark(p, c?.id ?? '', body)).status).toBe(204);
  };

  it('is counted for that game, apart from the others, once', async () => {
    on('bus', 'exam');
    await seen(ana, 'bus', { ms: 2000, done: true });
    await seen(ana, 'exam');
    await seen(ana, 'exam');
    const rows = await prisma.feedGameCount.findMany({ where: { tenantId: TENANT_ID, kind: 'game' }, orderBy: { game: 'asc' } });
    expect(rows.map((r) => [r.game, r.shown, r.done])).toEqual([['bus', 1, 1], ['exam', 1, 0]]);
  });

  it('a game passed over on three days rests, and the others stay', async () => {
    on('bus', 'exam');
    for (let day = 0; day < 3; day += 1) {
      await seen(ana, 'bus');
      await seen(ana, 'exam', { ms: 2000, done: true });
      world.clock.now += DAY;
    }
    expect(own(await feedOf(ana)).map((c) => c.game)).toEqual(['exam']);
    // A week on it is back.
    world.clock.now += 7 * DAY;
    expect(own(await feedOf(ana)).map((c) => c.game).sort()).toEqual(['bus', 'exam']);
  });

  it('"show less" takes that one game’s card away for two weeks, and "Reset my feed" brings it back', async () => {
    on('bus', 'exam');
    await seen(ana, 'bus', { less: true });
    expect((await prisma.feedMute.findMany({ where: { userId: ana.userId } })).map((m) => m.kind)).toEqual(['game:bus']);
    world.clock.now += DAY;
    expect(own(await feedOf(ana)).map((c) => c.game)).toEqual(['exam']);
    expect((await call(world, ana, 'POST', '/api/v1/feed/reset', {})).status).toBeLessThan(300);
    world.clock.now += DAY;
    expect(own(await feedOf(ana)).map((c) => c.game).sort()).toEqual(['bus', 'exam']);
  });

  it('a new game gets its first showings ahead of the ones the campus knows', async () => {
    on('bus', 'exam', 'list', 'squirrels');
    for (const game of ['bus', 'exam', 'squirrels']) await prisma.feedGameCount.create({ data: { tenantId: TENANT_ID, kind: 'game', game, shown: 500, done: 400 } });
    expect(own(await feedOf(ana))[0]?.game).toBe('list');
  });
});

describe('a game for 18 or over', () => {
  it('is in no card, no round’s end and no homepage card of anyone who is not, or in an app it is off in', async () => {
    on('deadline', 'bus');
    await says(ana, true);
    await says(ben, false);
    const cat = await signIn(world, 'cat'); // never said
    for (const p of [ben, cat]) {
      expect(own(await feedOf(p)).map((c) => c.game)).toEqual(['bus']);
      expect((await after(p, 'bus')).body.next).toBeNull();
      const home = await call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', { quad: false, games: true });
      expect(home.raw).not.toMatch(/deadline/i);
    }
    expect((await after(ana, 'bus')).body.next).toMatchObject({ game: 'deadline' });
    expect((await after(ana, 'bus', APP)).body.next).toBeNull();
  });
});

describe('after a round', () => {
  it('needs an account, never offers the same game, and is null when nothing else is open', async () => {
    expect((await after(null, 'bus')).status).toBe(401);
    on('bus');
    expect((await after(ana, 'bus')).body).toEqual({ next: null });
    on('bus', 'exam');
    expect((await after(ana, 'bus')).body.next).toEqual({ game: 'exam', name: 'Eyes Down', line: expect.any(String) as string, sub: expect.any(String) as string, key: 'Play Eyes Down', href: '/exam' });
    // Whatever is typed after the question mark, the answer is a game that is open.
    for (const odd of ['', '%00', 'constructor', 'x'.repeat(500)]) expect(['bus', 'exam']).toContain((await after(ana, odd)).body.next?.game);
    expect((await after(ana, 'bus')).raw).not.toMatch(/\$|price|plus/i);
  });
});

describe('the homepage card', () => {
  const home = (p: Player, body: object) => call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', body);
  it('is a next step in a game when nothing else was due, and only for a page that can show one', async () => {
    on('bus');
    // An app from before this card asks as it always did, and gets nothing it cannot read.
    expect((await home(ana, { quad: false })).body.card).toBeNull();
    const { body, raw } = await home(ana, { quad: false, games: true });
    expect(body.decisionId, raw).toBeDefined();
    expect(body.card).toMatchObject({ kind: 'play_game', game: 'bus', name: 'Last Bus', href: '/bus' });
    expect(await prisma.decision.findUniqueOrThrow({ where: { id: body.decisionId } })).toMatchObject({ action: 'play_game', policy: expect.stringContaining('games-1') as string });
    expect((await call(world, ana, 'POST', `/api/v1/next/${body.decisionId}/acted`, {})).status).toBeLessThan(300);
  });
});
