// Head-to-head games through the real app, database and socket (docs/DUELS.md): closed until an
// operator turns a game on, a signed-in player only, the computer when asked for, and a finished
// match stored with its log, the player's new standing and one play.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { duel, squirrels as sq, type feed, type moments } from '@quad/core';
import { AWAY_MS, COUNTS_AFTER_MS, KEEP_DAYS, QUIET_CHECK_MS, TICK_MS } from '../platform/duel.js';
import { PLATFORM_HOST, SITE_URL, TENANT_ID, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-02-01T18:00:00.000Z';
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'duels-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ squirrels: { enabled: true } }));

let world: World;
let port = 0;
let ana: Player;
const sockets: WebSocket[] = [];

type Msg = duel.ServerMsg<sq.Cmd, sq.Deck>;
interface Page {
  readonly say: (message: unknown) => void;
  /** The next message of a kind, skipping others. */
  readonly next: <T extends Msg['t']>(t: T) => Promise<Extract<Msg, { t: T }>>;
  /** The kind of every message so far, in order. */
  readonly kinds: Msg['t'][];
  readonly closed: Promise<void>;
}

function open(player: Player | null, game = 'squirrels', origin: string | null = SITE_URL): Page {
  const headers: Record<string, string> = { host: PLATFORM_HOST };
  if (origin) headers['origin'] = origin;
  if (player) headers['cookie'] = player.cookie;
  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/duels/${game}/ws`, { headers });
  sockets.push(socket);
  const got: Msg[] = [];
  const kinds: Msg['t'][] = [];
  const waiters: Array<() => void> = [];
  socket.on('message', (data) => {
    got.push(JSON.parse(data.toString()) as Msg);
    kinds.push((got.at(-1) as Msg).t);
    for (const w of waiters.splice(0)) w();
  });
  const opened = new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return {
    say: (message) => void opened.then(() => socket.send(JSON.stringify(message))),
    next: async <T extends Msg['t']>(t: T) => {
      for (;;) {
        const i = got.findIndex((m) => m.t === t);
        if (i >= 0) return got.splice(0, i + 1)[i] as Extract<Msg, { t: T }>;
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
    kinds,
    closed: new Promise((resolve) => socket.once('close', () => resolve())),
  };
}

const home = (p: Player | null, game = 'squirrels') => call<duel.DuelHome>(world, p, 'GET', `/api/v1/duels/${game}`);

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 86_400 });
  await world.app.listen({ port: 0, host: '127.0.0.1' });
  const addr = world.app.server.address();
  port = typeof addr === 'object' && addr ? addr.port : 0;
  ana = await signIn(world, 'ana');
});
afterEach(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  for (const s of sockets.splice(0)) s.terminate();
  await world.app.close();
});
afterAll(() => prisma.$disconnect());

describe('head-to-head games', () => {
  it('are closed until an operator turns one on', async () => {
    expect((await home(null)).status).toBe(401);
    expect((await home(ana, 'chess')).status).toBe(404);
    expect((await home(ana, 'constructor')).status).toBe(404);
    expect((await home(ana)).body).toEqual({ open: false, color: '#CC0033', rating: duel.START_RATING, tier: 'freshman', next: { tier: 'sophomore', away: 100 }, played: 0, won: 0, lost: 0, streak: 0, lastTier: null, seasonEnds: '2027-03-01T05:00:00.000Z', today: null });
    const page = open(ana);
    expect(await page.next('error')).toEqual({ t: 'error', code: 'closed' });
    await page.closed;
  });

  it('take a signed-in player from this site only', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    expect((await home(ana)).body.open).toBe(true);
    for (const page of [open(null), open(ana, 'squirrels', 'https://elsewhere.example'), open(ana, 'chess')]) {
      expect(await page.next('error')).toEqual({ t: 'error', code: 'closed' });
      await page.closed;
    }
    expect(await open(ana).next('idle')).toEqual({ t: 'idle' });
  });

  it('play a match against the computer and store what happened', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    const page = open(ana);
    await page.next('idle');
    page.say({ t: 'ping', c: 5 });
    expect(await page.next('pong')).toEqual({ t: 'pong', c: 5, s: world.clock.now });
    page.say({ t: 'queue', computer: true, loadout: ['digger', 'mustard', 'gang', 'chonk', 'beagle', 'bagel'] });
    const match = await page.next('match');
    expect(match).toMatchObject({ seat: 0, startsAt: world.clock.now + duel.COUNT_IN_MS, loadouts: [['digger', 'mustard', 'gang', 'chonk', 'beagle', 'bagel'], sq.computerDeck(match.seed, 0)], log: [] });
    expect(match.sides[0]).toMatchObject({ card: { handle: 'ana' }, computer: false, rating: duel.START_RATING });
    expect(match.sides[1]).toEqual({ card: null, computer: true, rating: duel.ratingOf(duel.FIRST_MATCH_SKILL), tier: 'freshman', casual: false });

    // She sends a squirrel she cannot pay for, then never touches the screen: the computer plays, and her tray empties.
    world.clock.now = match.startsAt + 2000;
    page.say({ t: 'cmd', n: 1, at: 2000, c: { t: 'play', card: 'chonk', pad: null } });
    expect(await page.next('ack')).toEqual({ t: 'ack', n: 1, c: null });
    world.clock.now = match.startsAt + sq.REGULATION_MS;
    const over = await page.next('over');
    expect(over.outcome).toMatchObject({ winner: 1, reason: 'empty' });
    expect(over.outcome.at).toBeGreaterThan(COUNTS_AFTER_MS);
    const after = duel.rated(duel.START_RATING, duel.ratingOf(duel.FIRST_MATCH_SKILL), 0, duel.K_COMPUTER);
    expect(over.rating).toEqual({ before: duel.START_RATING, after });

    const stored = await prisma.duelMatch.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ tenantId: TENANT_ID, game: 'squirrels', seatA: ana.userId, seatB: null, computerSkill: duel.FIRST_MATCH_SKILL, seed: match.seed, winnerSeat: 1, reason: 'empty', lengthMs: over.outcome.at });
    const log = stored[0]?.log as unknown as sq.Cmd[];
    expect(log.length).toBeGreaterThan(10);
    expect(log.every((c) => c.seat === 1)).toBe(true);
    expect(duel.replay(sq.RULES, match.seed, match.loadouts, log, sq.CAP_MS).outcome).toEqual(over.outcome);
    expect((await home(ana)).body).toMatchObject({ rating: after, played: 1, won: 0, lost: 1, streak: 0 });
    expect(await prisma.duelRating.findUniqueOrThrow({ where: { userId_game: { userId: ana.userId, game: 'squirrels' } } })).toMatchObject({ computerStreak: -1, tenantId: TENANT_ID });
    // One play, on the player's record like any other game's. It lands just after the result is sent.
    await expect.poll(async () => (await platformRepo.progress.gamesPlayed(ana.userId)).map((g) => g.gameId)).toEqual(['squirrels']);

    // The page is free again, and the next match is not a first one.
    page.say({ t: 'queue', computer: true });
    const second = await page.next('match');
    expect(second.sides[1].rating).toBe(duel.ratingOf(duel.computerSkill({ rating: after, played: 1, computerStreak: -1 })));
  });

  it('leave a win for the next player to beat, and their next match decides how that went', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    const [ben, cat] = [await signIn(world, 'ben'), await signIn(world, 'cat')];
    const [hers, his] = [open(ana), open(ben)];
    await Promise.all([hers.next('idle'), his.next('idle')]);
    hers.say({ t: 'queue' });
    await hers.next('queued');
    his.say({ t: 'queue' });
    const match = await hers.next('match');
    // Ana defends; Ben never touches the screen, and his tray empties.
    const mirror = sq.start(match.seed, match.loadouts);
    let n = 0;
    for (let t = 0; !mirror.outcome; t += 100) {
      for (const cmd of sq.bot(mirror, 0, 0.9, t, t + 100)) {
        if (cmd.t !== 'tap') continue;
        world.clock.now = match.startsAt + cmd.at;
        hers.say({ t: 'cmd', n: (n += 1), at: cmd.at, c: cmd });
        expect((await hers.next('ack')).c).toEqual(cmd);
        sq.apply(mirror, cmd);
      }
      sq.advance(mirror, t + 100);
    }
    world.clock.now = match.startsAt + mirror.outcome!.at + duel.VERDICT_GRACE_MS;
    expect((await hers.next('over')).outcome).toEqual({ ...mirror.outcome, winner: 0, reason: 'empty' });
    const score = mirror.sides[0].fries;
    await expect.poll(() => prisma.moment.count()).toBe(1);

    /** The Squirrels cards a player's reel would show. */
    const cards = async (p: Player): Promise<feed.MomentMixCard[]> => {
      const out: feed.MomentMixCard[] = [];
      let from: number | null = 0;
      while (from !== null && from < 200) {
        const { body }: { body: feed.MixResponse } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`);
        out.push(...body.cards.filter((c): c is feed.MomentMixCard => c.kind === 'moment' && c.game === 'squirrels'));
        from = body.next;
      }
      return out;
    };
    const [card] = await cards(cat);
    expect(card).toMatchObject({ type: 'beat', owner: { handle: 'ana' }, facts: { score }, play: { computer: false }, hook: { kind: 'plain' } });
    expect(JSON.stringify(card)).not.toContain('ben'); // who lost is nobody's business
    expect(await cards(ana)).toEqual([]);

    // Cat takes it, starts a match and gives it up.
    const attempt = await call<moments.TryResponse>(world, cat, 'POST', `/api/v1/moments/${card?.moment}/try`, {});
    expect(attempt.body).toMatchObject({ outcome: 'open' });
    const page = open(cat);
    await page.next('idle');
    page.say({ t: 'queue', computer: true });
    const second = await page.next('match');
    world.clock.now = second.startsAt + 2000;
    page.say({ t: 'cmd', n: 1, at: 2000, c: { t: 'forfeit' } });
    expect((await page.next('ack')).c).toMatchObject({ t: 'forfeit' });
    world.clock.now += duel.VERDICT_GRACE_MS;
    expect((await page.next('over')).outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    await expect.poll(async () => (await prisma.momentTry.findFirstOrThrow()).outcome).toBe('missed');
    expect(await prisma.moment.count()).toBe(1); // giving up leaves nothing to beat

    // Turned off again, nobody is sent to a game that is closed.
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect(await cards(await signIn(world, 'dan'))).toEqual([]);
  });

  it('start no match on a page that stayed open after a ban, a sign-out or the game being turned off', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    const [ben, cat] = [await signIn(world, 'ben'), await signIn(world, 'cat')];
    const pages = [open(ana), open(ben), open(cat)] as const;
    await Promise.all(pages.map((p) => p.next('idle')));
    const refused = async (page: Page): Promise<void> => {
      page.say({ t: 'queue', computer: true });
      expect(await page.next('error')).toEqual({ t: 'error', code: 'closed' });
      await page.closed;
    };
    await prisma.membership.updateMany({ where: { userId: ana.userId }, data: { status: 'banned' } });
    await refused(pages[0]);
    await world.sessions.revokeAllForUser(ben.userId);
    await refused(pages[1]);
    delete process.env['AFTERCLASS_GAMES_FILE'];
    await refused(pages[2]);
  });

  it('give a match up ten seconds after the last word of a page that went quiet without hanging up, and tell its next page', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    const ben = await signIn(world, 'ben');
    // Ben's page sits in the lobby the whole time and says nothing either.
    const lobby = open(ben);
    await lobby.next('idle');
    const page = open(ana);
    await page.next('idle');
    page.say({ t: 'queue', computer: true });
    const match = await page.next('match');
    // She is there for two seconds of play, and says so.
    world.clock.now = match.startsAt + 2000;
    page.say({ t: 'ping', c: 1 });
    expect(await page.next('pong')).toEqual({ t: 'pong', c: 1, s: match.startsAt + 2000 });
    const lastWord = world.clock.now;
    // Cara asks for a student at that moment, and her phone goes in a pocket as well.
    const cara = await signIn(world, 'cara');
    const waiting = open(cara);
    await waiting.next('idle');
    waiting.say({ t: 'queue' });
    await waiting.next('queued');
    const caraQuietAt = Date.now();
    // Then nothing: the phone is in a pocket and its socket is still open. The server times that on the wall
    // clock, so this waits for real, and the server hangs up on her a little after `SILENT_MS`.
    const since = Date.now();
    await page.closed;
    const waited = Date.now() - since;
    expect(waited).toBeGreaterThanOrEqual(duel.SILENT_MS - 200);
    expect(waited).toBeLessThan(duel.SILENT_MS + 3 * QUIET_CHECK_MS);
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, caraQuietAt + duel.SILENT_MS + 100 - Date.now())));
    // Her seat has been empty since her last word, not since that was noticed. Short of ten seconds after
    // it the match is still hers to come back to; past them it is given up.
    const ticks = (n: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, n * TICK_MS));
    world.clock.now = lastWord + AWAY_MS - 500;
    await ticks(4);
    expect(await prisma.duelMatch.count()).toBe(0);
    world.clock.now = lastWord + AWAY_MS;
    await ticks(4);
    world.clock.now += duel.VERDICT_GRACE_MS + TICK_MS;
    await expect.poll(async () => (await home(ana)).body).toMatchObject({ played: 1, won: 0, lost: 1 });
    expect(await prisma.duelMatch.findFirstOrThrow()).toMatchObject({ winnerSeat: 1, reason: 'forfeit', lengthMs: 2000 + AWAY_MS });
    // Her next page is told what became of it, before the lobby, and the one after that is told nothing.
    const back = open(ana);
    expect(await back.next('missed')).toMatchObject({ seat: 0, away: true, outcome: { winner: 1, reason: 'forfeit', at: 2000 + AWAY_MS }, rating: { before: duel.START_RATING } });
    await back.next('idle');
    expect(back.kinds).toEqual(['missed', 'idle']);
    const again = open(ana);
    await again.next('idle');
    expect(again.kinds).toEqual(['idle']);
    // A page in the lobby may sleep: nobody hung up on Ben, and he is still heard.
    lobby.say({ t: 'ping', c: 7 });
    expect(await lobby.next('pong')).toMatchObject({ c: 7 });
    // Nor on Cara in the queue. The clock has gone well past the moment the computer steps in, and she was
    // given no match to lose in her pocket; the moment she is heard again, she has one.
    expect(world.clock.now - lastWord).toBeGreaterThan(duel.COMPUTER_AFTER_MS);
    expect(waiting.kinds).toEqual(['idle', 'queued']);
    waiting.say({ t: 'ping', c: 3 });
    expect(await waiting.next('match')).toMatchObject({ seat: 0, sides: [{ computer: false }, { computer: true }] });
  });

  it('keep a season by the month, carry half the lead into the next, and give the lobby’s badge once', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    const at = new Date(world.clock.now);
    const played = { ...duel.NEW_STANDING, rating: 1248, played: 9, season: '2027-02', peak: 1248 };
    await platformRepo.duels.finish({
      tenantId: TENANT_ID, game: 'squirrels', seats: [ana.userId, null], computerSkill: 0.3, seed: 1, loadouts: [sq.DEFAULT_DECK, sq.DEFAULT_DECK], log: [], winnerSeat: 0, reason: 'empty',
      lengthMs: 60_000, startedAt: at, finishedAt: at, standings: [{ userId: ana.userId, ...played }],
    });
    expect(await platformRepo.duels.standing(ana.userId, 'squirrels')).toEqual(played);
    // One more win, over a player who gives up, takes her into the next lobby.
    const ben = await signIn(world, 'ben');
    await platformRepo.duels.finish({
      tenantId: TENANT_ID, game: 'squirrels', seats: [ben.userId, null], computerSkill: 0.3, seed: 1, loadouts: [sq.DEFAULT_DECK, sq.DEFAULT_DECK], log: [], winnerSeat: 0, reason: 'empty',
      lengthMs: 60_000, startedAt: at, finishedAt: at, standings: [{ userId: ben.userId, ...played }],
    });
    const [hers, his] = [open(ana), open(ben)];
    await Promise.all([hers.next('idle'), his.next('idle')]);
    hers.say({ t: 'queue' });
    await hers.next('queued');
    his.say({ t: 'queue' });
    const match = await his.next('match');
    expect(sq.twistOf(match.seed)).toBe((await home(ana)).body.today);
    world.clock.now = match.startsAt + 2000;
    his.say({ t: 'cmd', n: 1, at: 2000, c: { t: 'forfeit' } });
    await his.next('ack');
    world.clock.now += duel.VERDICT_GRACE_MS;
    expect((await hers.next('over')).rating).toEqual({ before: 1248, after: 1264 });
    await expect.poll(() => prisma.userAchievement.findMany({ where: { achievementId: { startsWith: 'squirrels.' } }, select: { userId: true, achievementId: true } })).toEqual([{ userId: ana.userId, achievementId: 'squirrels.junior' }]);
    world.clock.now = Date.parse('2027-03-01T05:00:00Z');
    expect((await home(ana)).body).toMatchObject({ rating: 1132, tier: 'sophomore', lastTier: 'junior', seasonEnds: '2027-04-01T04:00:00.000Z' });
  });

  it('delete a finished match after a month and keep the standing', async () => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    const at = new Date(world.clock.now);
    await platformRepo.duels.finish({
      tenantId: TENANT_ID, game: 'squirrels', seats: [ana.userId, null], computerSkill: 0.3, seed: 1, loadouts: [sq.DEFAULT_DECK, sq.DEFAULT_DECK], log: [], winnerSeat: 0, reason: 'empty',
      lengthMs: 60_000, startedAt: at, finishedAt: at, standings: [{ userId: ana.userId, ...duel.standingAfter(duel.NEW_STANDING, 960, 1, true) }],
    });
    // The game is turned off meanwhile. What the privacy page promises does not depend on that.
    delete process.env['AFTERCLASS_GAMES_FILE'];
    world.clock.now += (KEEP_DAYS - 1) * 86_400_000;
    await world.app.runDuels?.();
    expect(await prisma.duelMatch.count()).toBe(1);
    world.clock.now += 2 * 86_400_000;
    await world.app.runDuels?.();
    expect(await prisma.duelMatch.count()).toBe(0);
    expect((await home(ana)).body).toMatchObject({ played: 1, won: 1, streak: 1 });
    // A deleted account takes its standing with it.
    await prisma.user.delete({ where: { id: ana.userId } });
    expect(await prisma.duelRating.count()).toBe(0);
  });
});
