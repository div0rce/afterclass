// Drunk Deadline over the real routes and tables (docs/DEADLINE.md, ADR-0050): an account that has not
// said 18 or over never gets the page's data or a round, and is never told by any other route that the
// game exists; one that has plays like any solo game, and the feed card says when it was submitted.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deadline, runs, type feed, type platform } from '@quad/core';
import { call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, TENANT_ID, type Player, type World } from './harness.js';

const NOW = '2026-11-04T17:00:00Z';
const gamesFile = join(mkdtempSync(join(tmpdir(), 'deadline-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ deadline: { enabled: true } }));
/** Switched on for the iPhone app as well (ADR-0062). */
const appFile = join(mkdtempSync(join(tmpdir(), 'deadline-app-')), 'games.json');
writeFileSync(appFile, JSON.stringify({ deadline: { enabled: true, app: true } }));
const APP = { 'user-agent': 'Mozilla/5.0 (iPhone) AfterclassApp/1.0' };
const SHUT = { open: false, best: null, today: null, color: null, words: null, top: [] };

let world: World;
let ana: Player; // 18 or over
let mia: Player; // under 18
let ben: Player; // never said
type Refused = { error: { details: unknown } };
const home = (p: Player | null, headers = {}) => call<runs.RunHome>(world, p, 'GET', '/api/v1/runs/deadline', undefined, headers);
const deal = (p: Player | null, headers = {}) => call<runs.RunDeal>(world, p, 'POST', '/api/v1/runs/deadline', {}, headers);
const send = (p: Player | null, id: string, log: unknown) => call<runs.RunDone>(world, p, 'POST', `/api/v1/runs/deadline/${id}`, { log });
const shelf = async (p: Player | null, headers = {}) => (await call<platform.ArcadeAdultsResponse>(world, p, 'GET', '/api/v1/arcade/adults', undefined, headers)).body.shelf.map((c) => c.key);
const says = (p: Player, adult: boolean) => call(world, p, 'PATCH', '/api/v1/account', { adult });
async function play(p: Player, every = 6): Promise<{ id: string; log: runs.Log; state: deadline.State; done: runs.RunDone }> {
  const { body } = await deal(p);
  const { log, state } = deadline.botRun(body.seed, every);
  world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
  const out = await send(p, body.id, log);
  expect(out.status).toBe(200);
  return { id: body.id, log, state, done: out.body };
}
async function cards(p: Player, headers = {}): Promise<feed.MomentMixCard[]> {
  const out: feed.MomentMixCard[] = [];
  let from: number | null = 0;
  while (from !== null && from < 200) {
    const { body }: { body: feed.MixResponse } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`, undefined, headers);
    out.push(...body.cards.filter((c): c is feed.MomentMixCard => c.kind === 'moment' && c.game === 'deadline'));
    from = body.next;
  }
  return out;
}

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 86_400 });
  [ana, mia, ben] = [await signIn(world, 'ana'), await signIn(world, 'mia'), await signIn(world, 'ben')];
  await says(ana, true);
  await says(mia, false);
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
});
afterEach(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await world.app.close();
});
afterAll(() => prisma.$disconnect());

describe('an account that does not count as 18 or over', () => {
  it('never gets the page or a round', async () => {
    expect((await home(ben)).body).toEqual({ ...SHUT, standing: 'age' });
    expect((await home(mia)).body).toEqual({ ...SHUT, standing: 'minor' });
    expect((await home(null)).status).toBe(401);
    expect((await deal(null)).status).toBe(401);
    for (const [p, reason] of [[ben, 'age'], [mia, 'minor']] as const) {
      const out = await deal(p) as unknown as { status: number; body: Refused };
      expect([out.status, out.body.error.details]).toEqual([403, { reason }]);
    }
    expect(await prisma.soloRun.count()).toBe(0);
  });

  it('is not even told whether the game is on while it is off', async () => {
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect((await home(ben)).body).toEqual(SHUT);
    expect((await home(mia)).body).toEqual(SHUT);
    expect((await home(ana)).body).toMatchObject({ open: false });
    expect((await deal(ana)).status).toBe(404);
    expect(await shelf(ana)).toEqual([]);
  });

  it('cannot finish a round that was dealt before the answer changed', async () => {
    const { body } = await deal(ana);
    const { log, state } = deadline.botRun(body.seed);
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    await prisma.user.update({ where: { id: ana.userId }, data: { adultAttestedAt: null } });
    expect((await send(ana, body.id, log)).status).toBe(403);
    expect(await prisma.soloRun.count({ where: { score: { not: null } } })).toBe(0);
  });

  it('is not told about it by the arcade, the boards, the feed, a profile or a friend', async () => {
    await play(ana);
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const where = async (p: Player | null): Promise<string[]> => {
      const out: string[] = [];
      const paths = ['/api/v1/arcade', '/api/v1/arcade/adults', '/api/v1/scores/boards', '/api/v1/scores?board=deadline.best&period=week', '/api/v1/players/ana', '/api/v1/friends', '/api/v1/live'];
      for (const path of paths) {
        const res = await call(world, p, 'GET', path);
        if (/deadline/i.test(JSON.stringify(res.body))) out.push(path);
      }
      if (p && (await cards(p)).length > 0) out.push('feed');
      return out;
    };
    expect(await where(mia)).toEqual([]);
    expect(await where(ben)).toEqual([]);
    expect(await where(null)).toEqual([]);
    // The same routes do say it to a player who may know, or the lines above would prove nothing.
    expect(await where(eve)).toEqual(expect.arrayContaining(['/api/v1/arcade/adults', '/api/v1/scores/boards', '/api/v1/scores?board=deadline.best&period=week', '/api/v1/players/ana', 'feed']));
  });
});

describe('the five nights (ADR-0062)', () => {
  const DAY = 86_400_000;
  const N = deadline.TROUBLES.length;

  it('deals everybody on campus the same trouble, and the next one the next day', async () => {
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const seen: number[] = [];
    for (let day = 0; day < N + 1; day += 1) {
      const nights = [(await home(ana)).body.nights, (await home(eve)).body.nights].map((n) => n?.tonight);
      const dealt = [await deal(ana), await deal(eve), await deal(ana)].map((r) => r.body.seed % N);
      expect(new Set([...nights, ...dealt]).size, `day ${day}`).toBe(1);
      seen.push(dealt[0] as number);
      world.clock.now += DAY;
    }
    expect(new Set(seen.slice(0, N)).size).toBe(N);
    expect(seen[N]).toBe(seen[0]);
  });

  it('remembers a night that was handed in until the month is over, and only for the one who did', async () => {
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const tonight = (await home(ana)).body.nights?.tonight as number;
    expect((await home(ana)).body.nights?.beaten).toEqual([]);
    const { state } = await play(ana);
    expect(state.left).not.toBeNull();
    expect((await home(ana)).body.nights?.beaten).toEqual([tonight]);
    expect((await home(eve)).body.nights?.beaten).toEqual([]);
    // A round that was never handed in beats nothing.
    await play(eve, 1e9);
    expect((await home(eve)).body.nights?.beaten).toEqual([]);
    world.clock.now = Date.parse('2026-12-01T17:00:00Z');
    expect((await home(ana)).body.nights?.beaten).toEqual([]);
  });

  it('shows who is next ahead today, by the score they really have', async () => {
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const [a, b] = [await play(ana, 6), await play(eve, 14)];
    const { top } = (await home(eve)).body;
    expect(top.map((r) => [r.player.handle, r.score, r.you])).toEqual([['ana', a.done.score, false], ['eve', b.done.score, true]].sort((x, y) => Number(y[1]) - Number(x[1])));
  });

  it('says nothing of a night to somebody who may not play', async () => {
    expect((await home(mia)).body).not.toHaveProperty('nights');
  });
});

describe('the iPhone app', () => {
  it('has no such game for anybody until an operator switches it on there too', async () => {
    await play(ana);
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    expect(await shelf(eve)).toEqual(['deadline']);
    expect(await shelf(eve, APP)).toEqual([]);
    expect((await home(eve, APP)).body.open).toBe(false);
    expect((await deal(eve, APP)).status).toBe(404);
    expect(await cards(eve)).toHaveLength(1);
    expect(await cards(eve, APP)).toEqual([]);
  });

  it('is not told how a try ended either, and nor is a player who no longer says 18 or over', async () => {
    await play(ana);
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const [card] = await cards(eve);
    expect((await call(world, eve, 'POST', `/api/v1/moments/${card?.moment}/try`, {})).status).toBe(200);
    await play(eve);
    const told = async (p: Player, headers = {}): Promise<string[]> =>
      (await call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed', undefined, headers)).body.cards.filter((c) => 'game' in c && c.game === 'deadline').map((c) => c.kind);
    expect([await told(ana), await told(eve)]).toEqual([['held'], ['tried']]);
    expect([await told(ana, APP), await told(eve, APP)]).toEqual([[], []]);
    await prisma.user.updateMany({ where: { id: { in: [ana.userId, eve.userId] } }, data: { adultAttestedAt: null } });
    expect([await told(ana), await told(eve)]).toEqual([[], []]);
  });
});

describe('the iPhone app, once the game is switched on there', () => {
  beforeEach(() => {
    process.env['AFTERCLASS_GAMES_FILE'] = appFile;
  });

  it('deals it and scores it like the site, under the name the app has for it', async () => {
    expect((await home(ana)).body).toMatchObject({ open: true, name: 'Drunk Deadline' });
    expect((await home(ana, APP)).body).toMatchObject({ open: true, name: 'Deadline' });
    const { body, status } = await deal(ana, APP);
    expect(status).toBe(201);
    const { log, state } = deadline.botRun(body.seed);
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    expect((await send(ana, body.id, log)).body.score).toBe(deadline.score(state));
  });

  it('is never told the site\'s name for it, by any route', async () => {
    await play(ana);
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const paths = ['/api/v1/arcade', '/api/v1/arcade/adults', '/api/v1/scores/boards', '/api/v1/scores?board=deadline.best&period=week', '/api/v1/players/ana', '/api/v1/friends', '/api/v1/live', '/api/v1/feed', '/api/v1/feed/mix', '/api/v1/runs/deadline'];
    const named = async (headers = {}): Promise<[string[], string[]]> => {
      const told = await Promise.all(paths.map(async (path) => [path, JSON.stringify((await call(world, eve, 'GET', path, undefined, headers)).body)] as const));
      return [told.filter(([, body]) => /deadline/i.test(body)).map(([path]) => path), told.filter(([, body]) => /drunk/i.test(body)).map(([path]) => path)];
    };
    const [app, site] = [await named(APP), await named()];
    expect(app[1]).toEqual([]);
    // It is told of the game wherever the site is, or the line above would prove nothing.
    expect(app[0]).toEqual(site[0]);
    expect(site[1]).toEqual(expect.arrayContaining(['/api/v1/arcade/adults', '/api/v1/scores/boards', '/api/v1/players/ana', '/api/v1/runs/deadline']));
  });

  it('still has nothing of it for an account that is under 18 or never said', async () => {
    for (const p of [mia, ben]) {
      expect(await shelf(p, APP)).toEqual([]);
      expect((await home(p, APP)).body).toMatchObject({ open: false });
      expect((await home(p, APP)).body).not.toHaveProperty('name');
      expect((await deal(p, APP)).status).toBe(403);
    }
  });
});

describe('a player who counts as 18 or over', () => {
  it('plays, is scored by the server, and is counted once', async () => {
    expect((await home(ana)).body).toMatchObject({ open: true, best: null, top: [] });
    const { id, log, state, done } = await play(ana);
    const score = deadline.score(state);
    expect(score).toBeGreaterThan(deadline.PTS.submit);
    expect(done).toEqual({ score, before: null, place: 1, of: 1 });
    expect(await prisma.soloRun.findUniqueOrThrow({ where: { id } })).toMatchObject({ tenantId: TENANT_ID, game: 'deadline', version: deadline.RULES.version, score });
    expect((await send(ana, id, log)).status).toBe(409);
    expect((await home(ana)).body).toMatchObject({ best: score, today: score, top: [{ place: 1, score, you: true }] });
  });

  it('cannot fake a score, send it sooner than it takes, or send somebody else’s', async () => {
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const { body } = await deal(ana);
    const { log, state } = deadline.botRun(body.seed);
    const early = await send(ana, body.id, log) as unknown as { status: number; body: Refused };
    expect([early.status, early.body.error.details]).toEqual([422, { reason: 'early' }]);
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    expect((await send(eve, body.id, log)).status).toBe(404);
    for (const bad of [{ score: 9999 }, [[0, 2, 1]], [[5, 0, 0, 900, 1]], 'sent']) expect((await send(ana, body.id, bad)).status, JSON.stringify(bad)).toBe(422);
    expect(await prisma.soloRun.count({ where: { score: { not: null } } })).toBe(0);
  });

  it('leaves the time it went in on the feed card, and nothing for a miss', async () => {
    const eve = await signIn(world, 'eve');
    await says(eve, true);
    const missed = await play(ana, 1e9);
    expect(missed.done.score).toBe(0);
    expect(await prisma.moment.count()).toBe(0);
    const { state } = await play(ana);
    const [card] = await cards(eve);
    expect(card).toMatchObject({ type: 'beat', owner: { handle: 'ana' }, facts: { score: deadline.score(state) } });
    expect(JSON.stringify(card)).toContain(deadline.clockText(state));
    expect((await platformRepo.progress.gamesPlayed(ana.userId)).map((g) => g.gameId)).toEqual(['deadline']);
  });
});
