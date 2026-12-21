// RPS through the real app and database (docs/RPS.md): the release flag, a tournament from entry to
// champion, commit-reveal over HTTP, a knocked-out player's spectator stream (measured: elimination to
// first spectator frame), free predictions and their settlement, synthetic players kept out of the
// counts, and one campus never seeing another's tournaments.
import { createHash, randomBytes } from 'node:crypto';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rps } from '@quad/core';
import { BOT_KINDS, choose, learn, makeBot, type Bot } from '../platform/rps-bots.js';
import { SWEEP_GRACE_MS } from '../platform/rps.js';
import { PLATFORM_HOST, TENANT_ID, call, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'rps-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ rps: { enabled: true } }));
const release = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

let world: World;
let staff: Player;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  release(true);
  world = await makeWorld();
  staff = await signIn(world, 'staffer');
  await promote(staff, 'moderator');
});
afterEach(() => release(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

async function tournament(players: readonly Player[], bestOf = 1): Promise<string> {
  const made = await call<{ id: string }>(world, staff, 'POST', '/api/v1/staff/rps/tournaments', { bestOf });
  expect(made.status, made.raw).toBe(201);
  for (const p of players) expect((await call(world, p, 'POST', `/api/v1/rps/tournaments/${made.body.id}/join`)).status).toBe(200);
  const started = await call(world, staff, 'POST', `/api/v1/staff/rps/tournaments/${made.body.id}/start`);
  expect(started.status, started.raw).toBe(200);
  return made.body.id;
}

const view = async (p: Player, id: string): Promise<rps.RpsTournamentView> => (await call<rps.RpsTournamentView>(world, p, 'GET', `/api/v1/rps/tournaments/${id}`)).body;

/** One round of one player's match: commit, and keep the secret to reveal. */
async function commit(p: Player, id: string, move: rps.Move): Promise<{ matchId: string; round: number; salt: string; move: rps.Move }> {
  const v = await view(p, id);
  if (!v.mine) throw new Error(`${p.handle} is in no match`);
  const salt = randomBytes(16).toString('hex');
  const round = v.mine.live.match.round;
  const res = await call(world, p, 'POST', `/api/v1/rps/matches/${v.mine.live.match.id}/commit`, { round, commit: sha(rps.commitText(v.mine.live.match.id, round, v.mine.seat, move, salt)) });
  expect(res.status, res.raw).toBe(200);
  return { matchId: v.mine.live.match.id, round, salt, move };
}

const reveal = (p: Player, c: { matchId: string; round: number; salt: string; move: rps.Move }) =>
  call<{ match: rps.MatchView }>(world, p, 'POST', `/api/v1/rps/matches/${c.matchId}/reveal`, { round: c.round, move: c.move, salt: c.salt });

/** Play one best-of-1 match out: `winner` throws paper, `loser` rock. */
async function play(id: string, winner: Player, loser: Player): Promise<void> {
  const w = await commit(winner, id, 'paper');
  const l = await commit(loser, id, 'rock');
  expect((await reveal(winner, w)).status).toBe(200);
  expect((await reveal(loser, l)).status).toBe(200);
}

/** The live stream over a real socket: frames as they arrive, each with the time it came in. */
function stream(port: number, p: Player, id: string): Promise<{ frames: Array<{ frame: rps.RpsFrame; at: number }>; close: () => void; next: (type: string, after?: number) => Promise<{ frame: rps.RpsFrame; at: number }> }> {
  return new Promise((resolve, reject) => {
    const frames: Array<{ frame: rps.RpsFrame; at: number }> = [];
    const waiters: Array<() => void> = [];
    const req = httpRequest({ host: '127.0.0.1', port, timeout: 10_000, path: `/api/v1/rps/tournaments/${id}/stream`, headers: { host: PLATFORM_HOST, cookie: p.cookie } }, (res: IncomingMessage) => {
      if (res.statusCode !== 200) return reject(new Error(`stream answered ${res.statusCode}`));
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        let cut;
        while ((cut = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          if (block.startsWith('data: ')) frames.push({ frame: JSON.parse(block.slice(6)) as rps.RpsFrame, at: performance.now() });
          waiters.splice(0).forEach((w) => w());
        }
      });
      const next = (type: string, after = 0): Promise<{ frame: rps.RpsFrame; at: number }> =>
        new Promise((done, fail) => {
          const timer = setTimeout(() => fail(new Error(`no ${type} frame`)), 5_000);
          const look = (): void => {
            const hit = frames.find((f) => f.frame.type === type && f.at >= after);
            if (hit) {
              clearTimeout(timer);
              done(hit);
            } else waiters.push(look);
          };
          look();
        });
      resolve({ frames, close: () => req.destroy(), next });
    });
    req.on('error', reject);
    req.end();
  });
}

describe('the release flag', () => {
  it('keeps RPS shut while its registry entry is off', async () => {
    release(false);
    const ana = await signIn(world, 'ana');
    expect((await call<rps.RpsHome>(world, ana, 'GET', '/api/v1/rps')).body).toMatchObject({ open: false, tournaments: [] });
    const made = await call(world, staff, 'POST', '/api/v1/staff/rps/tournaments', { bestOf: 3 });
    expect(made.status).toBe(404);
    expect(made.body).toMatchObject({ error: { details: { reason: 'not_released' } } });
    const record = await call(world, ana, 'GET', '/api/v1/rps/predictions');
    expect(record.status).toBe(404);
    expect(record.body).toMatchObject({ error: { details: { reason: 'not_released' } } });
    expect(await prisma.rpsTournament.count()).toBe(0);
  });
});

describe('a tournament', () => {
  it('runs from entry to champion through commit-reveal, and replays to what was played', async () => {
    const [ana, ben, cal, dee] = await Promise.all(['ana', 'ben', 'cal', 'dee'].map((n) => signIn(world, n))) as [Player, Player, Player, Player];
    const id = await tournament([ana, ben, cal, dee], 1);
    const first = await view(ana, id);
    expect(first.status).toBe('live');
    expect(first.rounds).toBe(2);
    expect(first.live).toHaveLength(2);
    // Play each first-round match: the player in seat 0 wins.
    for (const m of first.live) {
      const [a, b] = [ana, ben, cal, dee].filter((p) => p.userId === m.a.userId || p.userId === m.b.userId).sort((x) => (x.userId === m.a.userId ? -1 : 1)) as [Player, Player];
      await play(id, a, b);
    }
    const mid = await view(ana, id);
    const finalists = mid.bracket.filter((s) => s.round === 2).flatMap((s) => [s.a?.userId, s.b?.userId]);
    expect(mid.live).toHaveLength(1);
    const [x, y] = [ana, ben, cal, dee].filter((p) => finalists.includes(p.userId)) as [Player, Player];
    await play(id, x, y);
    const last = await view(x, id);
    expect(last.status).toBe('done');
    expect(last.standing).toBe('champion');
    expect((await view(y, id)).standing).toBe('spectating');
    // Every stored match replays to its stored result.
    for (const m of await prisma.rpsMatch.findMany({ where: { tournamentId: id } })) {
      const s = rps.replay(m.id, m.config as unknown as rps.MatchConfig, m.startedAt.getTime(), m.log as unknown as rps.MatchCmd[], sha);
      expect({ winner: s.winner, reason: s.reason }).toEqual({ winner: m.winnerSeat, reason: m.reason });
    }
    // Each played match counts as a play of RPS for both players.
    expect((await platformRepo.progress.gamesPlayed(x.userId)).find((g) => g.gameId === 'rps')).toBeDefined();
    // Each knockout is recorded for the feed once: the winner, the player knocked out, and the round (docs/FEED.md §2).
    const knockouts = await prisma.feedEvent.findMany({ where: { kind: 'knockout.rps' }, orderBy: { round: 'asc' }, select: { round: true, actorUserId: true, subjectUserId: true } });
    expect(knockouts.map((k) => k.round)).toEqual([1, 1, 2]);
    expect(knockouts[2]).toEqual({ round: 2, actorUserId: x.userId, subjectUserId: y.userId });
  });

  it('never stores a move before both players commit, and refuses a reveal that does not match', async () => {
    const [ana, ben] = await Promise.all([signIn(world, 'ana'), signIn(world, 'ben')]);
    const id = await tournament([ana, ben], 3);
    const a = await commit(ana, id, 'scissors');
    const stored = await prisma.rpsMatch.findUniqueOrThrow({ where: { id: a.matchId } });
    expect(JSON.stringify(stored)).not.toMatch(/scissors/);
    expect(JSON.stringify((await view(ben, id)).mine)).not.toMatch(/scissors/);
    const b = await commit(ben, id, 'rock');
    const forged = await reveal(ana, { ...a, move: 'rock' });
    expect(forged.status).toBe(409);
    expect(forged.body).toMatchObject({ error: { details: { reason: 'bad_reveal' } } });
    expect((await reveal(ana, a)).status).toBe(200);
    // Ana revealed; Ben still sees nothing of her move until he reveals too.
    expect(JSON.stringify((await view(ben, id)).mine)).not.toMatch(/scissors/);
    // Rock beats scissors: Ben takes the round from whichever seat he is in.
    const benSeat = (await view(ben, id)).mine?.seat as rps.Seat;
    const moves = benSeat === 1 ? ['scissors', 'rock'] : ['rock', 'scissors'];
    expect((await reveal(ben, b)).body.match.rounds).toEqual([expect.objectContaining({ moves, winner: benSeat, by: 'play' })]);
  });

  it('decides a missed deadline by the clock, through the sweep', async () => {
    const [ana, ben] = await Promise.all([signIn(world, 'ana'), signIn(world, 'ben')]);
    const id = await tournament([ana, ben], 1);
    const seat = (await view(ana, id)).mine?.seat;
    await commit(ana, id, 'rock');
    world.clock.now += rps.DEFAULT_MATCH.commitMs + SWEEP_GRACE_MS;
    await world.app.runRps?.();
    const v = await view(ana, id);
    expect(v.status).toBe('done');
    expect(v.standing).toBe('champion');
    expect(await prisma.rpsMatch.findFirstOrThrow({ where: { tournamentId: id } })).toMatchObject({ winnerSeat: seat, reason: 'won' });
  });

  it('judges a move by when it arrived, even when the sweep or a late move reached the lock first', async () => {
    const [ana, ben] = await Promise.all([signIn(world, 'ana'), signIn(world, 'ben')]);
    const id = await tournament([ana, ben], 1);
    const benSeat = (await view(ben, id)).mine?.seat;
    const a = await commit(ana, id, 'paper');
    const b = await commit(ben, id, 'rock');
    const deadline = Date.parse((await view(ana, id)).mine?.live.match.deadline ?? '');
    // The sweep runs just after the reveal deadline...
    world.clock.now = deadline + 50;
    await world.app.runRps?.();
    // ...and Ana's reveal, sent after it, is late and refused...
    world.clock.now = deadline + 60;
    expect((await reveal(ana, a)).body).toMatchObject({ error: { details: { reason: 'stale' } } });
    // ...while Ben's, stamped before the deadline, was still waiting for the lock. It still counts.
    world.clock.now = deadline - 100;
    expect((await reveal(ben, b)).status).toBe(200);
    // Once the grace is past, the sweep closes the round: Ana missed it, so Ben takes it.
    world.clock.now = deadline + SWEEP_GRACE_MS + 1;
    await world.app.runRps?.();
    expect(await prisma.rpsMatch.findFirstOrThrow({ where: { tournamentId: id } })).toMatchObject({ winnerSeat: benSeat, reason: 'won' });
    expect((await view(ben, id)).standing).toBe('champion');
  });
});

describe('spectating', () => {
  it('sends a knocked-out player the live matches within one second', async () => {
    const players = await Promise.all(['ana', 'ben', 'cal', 'dee'].map((n) => signIn(world, n)));
    const id = await tournament(players, 1);
    const first = await view(players[0] as Player, id);
    const m = first.live[0] as rps.RpsLiveMatch;
    const winner = players.find((p) => p.userId === m.a.userId) as Player;
    const loser = players.find((p) => p.userId === m.b.userId) as Player;
    await world.app.listen({ port: 0, host: '127.0.0.1' });
    const port = (world.app.server.address() as { port: number }).port;
    const live = await stream(port, loser, id);
    expect((await live.next('hello')).frame).toEqual({ type: 'hello', standing: 'playing' });
    const w = await commit(winner, id, 'paper');
    const l = await commit(loser, id, 'rock');
    expect((await reveal(winner, w)).status).toBe(200);
    const sent = performance.now();
    expect((await reveal(loser, l)).status).toBe(200);
    const spectate = await live.next('spectate', sent);
    const latency = spectate.at - sent;
    live.close();
    console.log(`rps: elimination to first spectator frame ${latency.toFixed(1)} ms`);
    expect(latency).toBeLessThan(1_000);
    // The frame holds the match still being played, with no move in it.
    const frame = spectate.frame as Extract<rps.RpsFrame, { type: 'spectate' }>;
    expect(frame.live.map((x) => x.slot)).toEqual([1]);
    expect((await view(loser, id)).standing).toBe('spectating');
  });
});

describe('predictions', () => {
  it('are free picks, settled when the match ends, and counted only as right or wrong on your own profile', async () => {
    const players = await Promise.all(['ana', 'ben', 'cal', 'dee'].map((n) => signIn(world, n)));
    const fan = await signIn(world, 'fan');
    const id = await tournament(players, 1);
    const [m0, m1] = (await view(fan, id)).live as [rps.RpsLiveMatch, rps.RpsLiveMatch];
    const seat0 = players.find((p) => p.userId === m0.a.userId) as Player;
    const seat1 = players.find((p) => p.userId === m0.b.userId) as Player;
    expect((await call(world, fan, 'POST', `/api/v1/rps/matches/${m0.match.id}/predict`, { pick: 0 })).status).toBe(200);
    expect((await call(world, fan, 'POST', `/api/v1/rps/matches/${m1.match.id}/predict`, { pick: 1 })).status).toBe(200);
    expect((await call(world, fan, 'POST', `/api/v1/rps/matches/${m0.match.id}/predict`, { pick: 1 })).body).toMatchObject({ error: { details: { reason: 'already' } } });
    expect((await call(world, seat0, 'POST', `/api/v1/rps/matches/${m0.match.id}/predict`, { pick: 0 })).body).toMatchObject({ error: { details: { reason: 'own_match' } } });
    expect((await call(world, fan, 'POST', `/api/v1/rps/matches/${m0.match.id}/predict`, { pick: 2 })).status).toBe(422);
    await play(id, seat0, seat1);
    // Closed once the match has a closed round.
    const late = await signIn(world, 'late');
    expect((await call(world, late, 'POST', `/api/v1/rps/matches/${m0.match.id}/predict`, { pick: 0 })).body).toMatchObject({ error: { details: { reason: 'closed' } } });
    const record = (await call<rps.PredictionRecord>(world, fan, 'GET', '/api/v1/rps/predictions')).body;
    expect(record).toMatchObject({ points: 1, correct: 1, settled: 1, history: [{ tournamentId: id, correct: 1, settled: 1 }] });
    // On the owner's profile, and nobody else's view of it.
    expect((await call(world, fan, 'GET', '/api/v1/players/fan')).body).toMatchObject({ predictions: { points: 1 } });
    expect((await call(world, seat0, 'GET', '/api/v1/players/fan')).body).not.toHaveProperty('predictions');
    // A prediction is a pick and a result: no balance or ledger entry came of it.
    expect(await prisma.ledgerEntry.count({ where: { userId: fan.userId } })).toBe(0);
  });
});

describe('synthetic players', () => {
  it('play matches that count nowhere', async () => {
    const [ana, bot] = await Promise.all([signIn(world, 'ana'), signIn(world, 'bot')]);
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    const id = await tournament([ana, bot], 1);
    const m = (await view(ana, id)).live[0] as rps.RpsLiveMatch;
    const [a, b] = m.a.userId === ana.userId ? [ana, bot] : [bot, ana];
    await play(id, a, b);
    expect((await platformRepo.progress.gamesPlayed(bot.userId)).some((g) => g.gameId === 'rps')).toBe(false);
    expect((await platformRepo.progress.gamesPlayed(ana.userId)).some((g) => g.gameId === 'rps')).toBe(true);
  });
});

describe('a 64-bot load run', () => {
  it('plays a full bracket of synthetic players through the API, and none of it is counted', async () => {
    const started = performance.now();
    const players = await Promise.all(Array.from({ length: 64 }, (_, i) => signIn(world, `bot${i}`)));
    await prisma.user.updateMany({ where: { id: { in: players.map((p) => p.userId) } }, data: { isSynthetic: true } });
    const bots = new Map<string, Bot>(players.map((p, i) => [p.userId, makeBot(BOT_KINDS[i % 4] as (typeof BOT_KINDS)[number])]));
    const byId = new Map(players.map((p) => [p.userId, p]));
    const id = await tournament(players, 3);
    const moves = { rock: 0, paper: 0, scissors: 0 };
    let requests = 0;
    for (let pass = 0; pass < 400; pass += 1) {
      const v = await view(staff, id);
      if (v.status === 'done') break;
      // Every live match plays one round: both seats commit, then both reveal.
      await Promise.all(
        v.live.map(async (m) => {
          const seats = [m.a.userId, m.b.userId] as const;
          const picks = seats.map((u, seat) => {
            const move = choose(bots.get(u) as Bot, pass * 97 + m.slot * 13 + seat);
            return { u, seat: seat as rps.Seat, move, salt: randomBytes(16).toString('hex') };
          });
          for (const k of picks) {
            requests += 1;
            await call(world, byId.get(k.u) as Player, 'POST', `/api/v1/rps/matches/${m.match.id}/commit`, { round: m.match.round, commit: sha(rps.commitText(m.match.id, m.match.round, k.seat, k.move, k.salt)) });
          }
          for (const k of picks) {
            requests += 1;
            expect((await call(world, byId.get(k.u) as Player, 'POST', `/api/v1/rps/matches/${m.match.id}/reveal`, { round: m.match.round, move: k.move, salt: k.salt })).status).toBe(200);
            moves[k.move] += 1;
          }
          learn(bots.get(seats[0]) as Bot, picks[0]!.move, picks[1]!.move);
          learn(bots.get(seats[1]) as Bot, picks[1]!.move, picks[0]!.move);
        }),
      );
    }
    const matches = await prisma.rpsMatch.findMany({ where: { tournamentId: id } });
    expect((await view(staff, id)).status).toBe('done');
    expect(matches).toHaveLength(63);
    const rounds = matches.map((m) => (m.log as unknown as rps.MatchCmd[]).filter((c) => c.t === 'reveal').length / 2);
    const total = moves.rock + moves.paper + moves.scissors;
    console.log(
      `rps load: 64 synthetic players, 63 matches, ${requests} move requests in ${((performance.now() - started) / 1000).toFixed(1)} s; ` +
        `moves rock ${moves.rock}, paper ${moves.paper}, scissors ${moves.scissors} (of ${total}); ` +
        `rounds per match mean ${(rounds.reduce((a, b) => a + b, 0) / rounds.length).toFixed(2)}, longest ${Math.max(...rounds)}`,
    );
    // Synthetic accounts are kept out of every count: no plays, no days, no boards.
    expect(await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM game_days WHERE user_id = ANY(${players.map((p) => p.userId)})`).toEqual([{ n: 0n }]);
  }, 120_000);
});

describe('campus isolation', () => {
  it('never shows, opens or takes predictions on another campus tournament', async () => {
    const ana = await signIn(world, 'ana');
    const zed = await outsider('zed');
    const theirs = await prisma.rpsTournament.create({ data: { tenantId: 'ten_other', bestOf: 1, status: 'live' } });
    const match = await prisma.rpsMatch.create({ data: { tournamentId: theirs.id, round: 1, slot: 0, seatA: zed, seatB: zed, config: rps.DEFAULT_MATCH as object, startedAt: new Date(world.clock.now) } });
    expect((await call<rps.RpsHome>(world, ana, 'GET', '/api/v1/rps')).body.tournaments).toEqual([]);
    for (const [method, url, payload] of [
      ['GET', `/api/v1/rps/tournaments/${theirs.id}`],
      ['POST', `/api/v1/rps/tournaments/${theirs.id}/join`],
      ['POST', `/api/v1/rps/matches/${match.id}/predict`, { pick: 0 }],
      ['POST', `/api/v1/rps/matches/${match.id}/forfeit`],
    ] as const) {
      expect((await call(world, ana, method, url, payload)).status, url).toBe(404);
    }
    expect(await prisma.rpsPrediction.count()).toBe(0);
    expect(await prisma.rpsEntry.count()).toBe(0);
    expect(TENANT_ID).not.toBe('ten_other');
  });
});
