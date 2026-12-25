// apps/api — RPS (docs/RPS.md): tournaments, matches, the live stream and free predictions.
//
// A match's truth is its stored command log: every command reads the log under the tournament's lock,
// replays it through @quad/core `rps`, applies the one new command and appends what the machine says to
// keep. A finished match moves the bracket on (the shared bracket math), opens the next matches and
// settles that match's predictions, in the same transaction.
//
// Predictions carry no value (ADR-0027). This file has no path that moves, buys, grants, redeems or
// converts them: a prediction is a pick, and the profile counts the right ones. The structural test
// (rps-points.test.ts) holds that line.
//
// The whole game sits behind its registry entry (@quad/config GAMES): until RPS is enabled and offered
// at a campus, every route here answers 404 and the sweep does nothing.
import { createHash, randomUUID } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { moments, platform as core, rps } from '@quad/core';
import { campusOffers } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { RpsChanges, RpsMatchRow, RpsTournamentRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, fail, noStore, param, requireAccount, requireStaff } from './http.js';
import { drawOrder } from './bracket.js';
import { noteFeed } from './feed-events.js';
import { offerMoment } from './moments.js';
import { recordPlay } from './play.js';

export const sha256: rps.Digest = (text) => createHash('sha256').update(text).digest('hex');

/** Most entrants a tournament takes: six rounds. */
export const MAX_RPS = 64;
/** Open streams one player may hold on one tournament (tabs). */
const STREAMS_PER_PLAYER = 4;
const HEARTBEAT_MS = 25_000;
/**
 * How far behind the clock the sweep applies deadlines. A move is stamped when it arrives, then waits
 * for the tournament's lock; if the sweep took the lock first and stored a later tick, the stored clock
 * would pass the move's own time and judge it late. Sweeping this far behind gives every move that
 * arrived before its deadline this long to reach the lock first.
 * ponytail: a fixed bound; a move that waits longer than this on the lock can still be overtaken.
 */
export const SWEEP_GRACE_MS = 2_000;

export const matchConfig = (bestOf: number): rps.MatchConfig => ({ ...rps.DEFAULT_MATCH, bestOf, maxRounds: bestOf * 3 });

/** RPS is open at this campus: its registry entry is enabled and playable, and the campus offers it. */
export function rpsReleased(tenantId: string | null, now: Date): boolean {
  const game = withStatus(loadGames(), now.getTime()).find((g) => g.id === 'rps');
  return Boolean(game?.playable) && (tenantId === null || campusOffers(tenantId, 'rps'));
}

// ---- Reading a tournament --------------------------------------------------------------------------

const stateOf = (m: RpsMatchRow, now: number): rps.MatchState => rps.asOf(rps.replay(m.id, m.config, m.startedAt.getTime(), m.log, sha256), now, sha256);
const seatOf = (m: RpsMatchRow, userId: string): rps.Seat | null => (m.seatA === userId ? 0 : m.seatB === userId ? 1 : null);

function side(t: RpsTournamentRow, userId: string | null): rps.RpsSide | null {
  if (!userId) return null;
  const e = t.entries.find((x) => x.userId === userId);
  return { userId, handle: e?.handle ?? '', seed: e?.seed ?? 0 };
}

function liveOf(t: RpsTournamentRow, m: RpsMatchRow, now: number, viewer: string | null): rps.RpsLiveMatch {
  const state = stateOf(m, now);
  const seat = viewer === null ? null : seatOf(m, viewer);
  return {
    match: rps.view(state, seat),
    a: side(t, m.seatA) ?? { userId: '', handle: '', seed: 0 },
    b: side(t, m.seatB) ?? { userId: '', handle: '', seed: 0 },
    round: m.round,
    slot: m.slot,
    predictable: state.phase !== 'done' && state.rounds.length === 0,
  };
}

function bracketView(t: RpsTournamentRow, matches: readonly RpsMatchRow[]): rps.RpsBracketSlot[] {
  return t.bracket.map((b) => ({
    round: b.round,
    slot: b.slot,
    a: side(t, b.entryAId),
    b: side(t, b.entryBId),
    status: b.status,
    winner: b.winnerEntryId,
    matchId: matches.find((m) => m.round === b.round && m.slot === b.slot)?.id ?? null,
  }));
}

export function standingOf(t: RpsTournamentRow, matches: readonly RpsMatchRow[], userId: string): rps.RpsStanding {
  const entered = t.entries.some((e) => e.userId === userId);
  if (!entered) return 'spectating';
  if (t.status === 'open') return 'entered';
  if (rps.champion(t.bracket) === userId) return 'champion';
  if (rps.eliminated(t.bracket, t.out).has(userId)) return 'spectating';
  return matches.some((m) => m.finishedAt === null && seatOf(m, userId) !== null) ? 'playing' : 'waiting';
}

const liveMatches = (t: RpsTournamentRow, matches: readonly RpsMatchRow[], now: number): rps.RpsLiveMatch[] =>
  matches.filter((m) => m.finishedAt === null).map((m) => liveOf(t, m, now, null));

const summary = (t: Pick<RpsTournamentRow, 'id' | 'status' | 'bestOf' | 'createdAt' | 'startedAt' | 'finishedAt'>, entrants: number, joined: boolean): rps.RpsTournamentSummary => ({
  id: t.id,
  status: t.status,
  bestOf: t.bestOf,
  entrants,
  createdAt: t.createdAt.toISOString(),
  startedAt: t.startedAt?.toISOString() ?? null,
  finishedAt: t.finishedAt?.toISOString() ?? null,
  joined,
});

export function tournamentView(t: RpsTournamentRow, matches: readonly RpsMatchRow[], userId: string, picks: Readonly<Record<string, rps.Seat>>, now: number): rps.RpsTournamentView {
  const mine = matches.find((m) => m.finishedAt === null && seatOf(m, userId) !== null);
  return {
    ...summary(t, t.entries.length, t.entries.some((e) => e.userId === userId)),
    rounds: core.roundsFor(t.entries.length),
    bracket: bracketView(t, matches),
    standing: standingOf(t, matches, userId),
    mine: mine ? { seat: seatOf(mine, userId) as rps.Seat, live: liveOf(t, mine, now, userId) } : null,
    live: liveMatches(t, matches, now),
    predictions: picks,
  };
}

// ---- Moving a tournament on ------------------------------------------------------------------------

/** What a step changed, for the stream: matches that moved, players knocked out, whether the bracket did. */
interface Moved {
  readonly matches: string[];
  readonly eliminated: string[];
  readonly bracket: boolean;
  readonly finished: RpsMatchRow[];
}

/**
 * New states for some matches of one tournament (already applied), turned into what to store: the
 * logs, and for every match that just ended, its result, the bracket moved on, the next matches opened,
 * its predictions settled, and the tournament closed when the final is done.
 */
function conclude(t: RpsTournamentRow, matches: readonly RpsMatchRow[], updates: ReadonlyArray<{ m: RpsMatchRow; state: rps.MatchState; log: rps.MatchCmd[] }>, now: Date): { changes: RpsChanges; moved: Moved } {
  let bracket = t.bracket;
  let out = t.out;
  const before = rps.eliminated(bracket, out);
  const rows: NonNullable<RpsChanges['matches']>[number][] = [];
  const settle: Array<{ matchId: string; winnerSeat: number | null }> = [];
  const finished: RpsMatchRow[] = [];
  for (const { m, state, log } of [...updates].sort((x, y) => x.m.round - y.m.round || x.m.slot - y.m.slot)) {
    if (state.phase !== 'done' || m.finishedAt !== null) {
      rows.push({ id: m.id, log });
      continue;
    }
    const endedAt = new Date(state.endedAt ?? now.getTime());
    rows.push({ id: m.id, log, winnerSeat: state.winner, reason: state.reason, finishedAt: endedAt });
    settle.push({ matchId: m.id, winnerSeat: state.winner });
    finished.push({ ...m, log, winnerSeat: state.winner, reason: state.reason, finishedAt: endedAt });
    ({ bracket, out } = rps.advance(bracket, out, { round: m.round, slot: m.slot, winner: state.winner === null ? null : state.winner === 0 ? m.seatA : m.seatB, at: endedAt }));
  }
  const opened = bracket
    .filter((b) => b.status === 'ready' && b.entryAId && b.entryBId && !matches.some((m) => m.round === b.round && m.slot === b.slot))
    .map((b) => ({ id: randomUUID(), round: b.round, slot: b.slot, seatA: b.entryAId as string, seatB: b.entryBId as string, config: matchConfig(t.bestOf), startedAt: now }));
  const done = finished.length > 0 && core.bracketDone(bracket);
  const after = rps.eliminated(bracket, out);
  return {
    changes: {
      matches: rows,
      ...(finished.length ? { tournament: { bracket, out, ...(done ? { status: 'done' as const, finishedAt: now } : {}) }, settle } : {}),
      ...(opened.length ? { newMatches: opened } : {}),
    },
    moved: { matches: [...rows.map((r) => r.id), ...opened.map((o) => o.id)], eliminated: [...after].filter((u) => !before.has(u)), bracket: finished.length > 0, finished },
  };
}

const NOTHING: Moved = { matches: [], eliminated: [], bracket: false, finished: [] };

// ---- The live stream -------------------------------------------------------------------------------

interface Sub {
  readonly userId: string;
  readonly send: (frame: rps.RpsFrame) => void;
}

/**
 * Who is watching which tournament, in this process.
 * ponytail: in-process only, as the API runs as one process (docs/DEPLOYMENT.md); the page also
 * re-reads the tournament every few seconds, so a second process would cost freshness, not results.
 * Fan out through the Redis bus if the API is ever run as several.
 */
export class RpsHub {
  readonly #subs = new Map<string, Set<Sub>>();

  add(tournamentId: string, sub: Sub): () => void {
    let set = this.#subs.get(tournamentId);
    if (!set) this.#subs.set(tournamentId, (set = new Set()));
    set.add(sub);
    return () => {
      set.delete(sub);
      if (set.size === 0) this.#subs.delete(tournamentId);
    };
  }

  count(tournamentId: string, userId: string): number {
    return [...(this.#subs.get(tournamentId) ?? [])].filter((s) => s.userId === userId).length;
  }

  subs(tournamentId: string): readonly Sub[] {
    return [...(this.#subs.get(tournamentId) ?? [])];
  }
}

export interface Rps {
  readonly hub: RpsHub;
  /** Apply every deadline that is due in every live tournament. The listener calls it each second. */
  readonly sweep: () => Promise<void>;
}

/** A match that turned is a moment for this long (docs/MOMENTS.md §5.3). */
const REPLAY_DAYS = 7;

/** The rounds of a match as a replay reads them: who took each and what each seat threw. */
export const replayRounds = (m: RpsMatchRow): moments.ReplayRound[] =>
  rps.replay(m.id, m.config, m.startedAt.getTime(), m.log, sha256).rounds.map((r) => ({ winner: r.winner, moves: r.moves }));

/** Where a finished match turned, from the winner's seat. Null when it never did, or was not won by play. */
export function turningPointOf(m: RpsMatchRow): moments.ReplayPoint | null {
  if (m.reason !== 'won' || (m.winnerSeat !== 0 && m.winnerSeat !== 1)) return null;
  return moments.turningPoint(replayRounds(m), m.winnerSeat, rps.needed(m.config));
}

/**
 * What a finished match leaves for the next player (docs/MOMENTS.md §5.3): when the winner was one
 * round from out and still won, anyone can take that seat at that score against the throws the
 * other player really made. Those throws are the loser's, so a loser the feed never names (hidden,
 * under 18, a load-test account) makes no moment.
 */
async function replayMoment(platform: Platform, tenantId: string, m: RpsMatchRow, winner: string, loser: string): Promise<void> {
  try {
    const point = turningPointOf(m);
    if (!point) return;
    const [hidden, gone] = await Promise.all([platform.repo.feed.hiddenAmong([loser]), platform.repo.feed.goneAmong(tenantId, [loser])]);
    if (hidden.has(loser) || gone.has(loser)) return;
    const now = m.finishedAt ?? platform.now();
    await offerMoment(platform, {
      tenantId, game: 'rps', type: 'replay', ownerId: winner, about: m.id, facts: { behind: point.theirs - point.mine },
      play: { mine: point.mine, theirs: point.theirs, need: point.need, throws: point.throws.length }, expiresAt: new Date(now.getTime() + REPLAY_DAYS * 86_400_000),
    }, platform.now());
  } catch (err) {
    platform.warn('rps: a moment was not made', err);
  }
}

/** After a step commits: frames to the watchers, plays to the platform. Never fails the step. */
export async function afterStep(platform: Platform, hub: RpsHub, tournamentId: string, moved: Moved): Promise<void> {
  const { repo } = platform;
  if (!moved.matches.length && !moved.bracket) return;
  try {
    const fresh = await repo.rps.get(tournamentId);
    if (!fresh) return;
    const { tournament: t, matches } = fresh;
    const now = platform.now().getTime();
    const subs = hub.subs(tournamentId);
    for (const id of moved.matches) {
      const m = matches.find((x) => x.id === id);
      if (!m) continue;
      for (const s of subs) s.send({ type: 'match', live: liveOf(t, m, now, s.userId) });
    }
    if (moved.bracket) for (const s of subs) s.send({ type: 'bracket', bracket: bracketView(t, matches), status: t.status });
    // Knocked out just now: the matches still being played, straight away.
    if (moved.eliminated.length) {
      const live = liveMatches(t, matches, now);
      for (const s of subs) if (moved.eliminated.includes(s.userId)) s.send({ type: 'spectate', live });
    }
    for (const m of moved.finished) {
      for (const userId of [m.seatA, m.seatB]) {
        if (userId) await recordPlay(platform, { tenantId: t.tenantId, userId, gameId: 'rps', instanceId: t.id, key: `rps:${m.id}:${userId}`, score: 1, at: m.finishedAt ?? platform.now() });
      }
      // A match with a winner and a loser is a knockout the campus reads about.
      const [winner, loser] = m.winnerSeat === 0 ? [m.seatA, m.seatB] : m.winnerSeat === 1 ? [m.seatB, m.seatA] : [null, null];
      if (winner && loser) await noteFeed(platform, { tenantId: t.tenantId, kind: 'knockout.rps', actorUserId: winner, subjectUserId: loser, ref: m.id, round: m.round, at: m.finishedAt ?? platform.now() });
      if (winner && loser) await replayMoment(platform, t.tenantId, m, winner, loser);
    }
  } catch (err) {
    platform.warn('rps: a follow-up to a step failed', err);
  }
}


export function createRps(platform: Platform): Rps {
  const { repo } = platform;
  const hub = new RpsHub();

  async function sweep(): Promise<void> {
    const now = platform.now();
    if (!rpsReleased(null, now)) return;
    const at = now.getTime() - SWEEP_GRACE_MS;
    for (const id of await repo.rps.live()) {
      const done = await repo.rps.mutate(id, (t, matches) => {
        const updates = matches
          .filter((m) => m.finishedAt === null)
          .map((m) => {
            const r = rps.apply(rps.replay(m.id, m.config, m.startedAt.getTime(), m.log, sha256), { t: 'tick', at }, sha256);
            return r.log ? { m, state: r.state, log: [...m.log, r.log] } : null;
          })
          .filter((u): u is NonNullable<typeof u> => u !== null);
        if (!updates.length) return { result: NOTHING };
        const { changes, moved } = conclude(t, matches, updates, now);
        return { changes, result: moved };
      });
      if (done) await afterStep(platform, hub, id, done.result);
    }
  }

  return { hub, sweep };
}

// ---- Routes ----------------------------------------------------------------------------------------

const NOT_OUT = 'RPS is not out yet.';

export function makeRpsRoutes(platform: Platform, game: Rps): FastifyPluginAsync {
  const { repo } = platform;
  const moves = { preHandler: platform.limit('rps-move', 240, 60) };
  const reads = { preHandler: platform.limit('rps-read', 240, 60) };
  const streams = { preHandler: platform.limit('rps-stream', 30, 60) };
  const writes = { preHandler: platform.limit('rps-write', 60, 60) };
  const after = (tournamentId: string, moved: Moved): Promise<void> => afterStep(platform, game.hub, tournamentId, moved);

  /** The tournament, at the caller's campus, with RPS open there; or a 404 already sent. */
  async function load(request: FastifyRequest, reply: FastifyReply, id: string, tenantId: string): Promise<{ tournament: RpsTournamentRow; matches: RpsMatchRow[] } | null> {
    if (!rpsReleased(tenantId, platform.now())) {
      void fail(reply, request, 404, 'NOT_FOUND', NOT_OUT, { reason: 'not_released' });
      return null;
    }
    const found = await repo.rps.get(id);
    // Another campus's tournament does not exist for this player.
    if (!found || found.tournament.tenantId !== tenantId) {
      void fail(reply, request, 404, 'NOT_FOUND', 'No such tournament.');
      return null;
    }
    return found;
  }

  /** Run one match command for the caller's seat. */
  async function command(request: FastifyRequest, reply: FastifyReply, make: (seat: rps.Seat, at: number) => rps.MatchCmd | string): Promise<FastifyReply> {
    const account = requireAccount(request, reply);
    if (!account) return reply;
    const matchId = param(request, 'id');
    const tournamentId = await repo.rps.tournamentOf(matchId);
    if (!tournamentId || !(await load(request, reply, tournamentId, account.tenantId))) return reply.sent ? reply : fail(reply, request, 404, 'NOT_FOUND', 'No such match.');
    const now = platform.now();
    const done = await repo.rps.mutate<{ refusal: string | null; moved: Moved; view: rps.MatchView | null }>(tournamentId, (t, matches) => {
      const m = matches.find((x) => x.id === matchId);
      const seat = m ? seatOf(m, account.userId) : null;
      if (!m || seat === null) return { result: { refusal: 'not_yours', moved: NOTHING, view: null } };
      const cmd = make(seat, now.getTime());
      if (typeof cmd === 'string') return { result: { refusal: cmd, moved: NOTHING, view: null } };
      const state = rps.replay(m.id, m.config, m.startedAt.getTime(), m.log, sha256);
      const applied = rps.apply(state, cmd, sha256);
      const refusal = applied.verdict === 'ok' ? null : applied.verdict;
      // A refused command stores nothing, not even the deadlines its time passed: those are the
      // sweep's to store (graced, above), so a late command cannot overtake an on-time one either.
      if (refusal || !applied.log) return { result: { refusal, moved: NOTHING, view: rps.view(applied.state, seat) } };
      const { changes, moved } = conclude(t, matches, [{ m, state: applied.state, log: [...m.log, applied.log] }], now);
      return { changes, result: { refusal, moved, view: rps.view(applied.state, seat) } };
    });
    if (!done) return fail(reply, request, 404, 'NOT_FOUND', 'No such match.');
    await after(tournamentId, done.result.moved);
    noStore(reply);
    const { refusal, view } = done.result;
    if (refusal === 'not_yours') return fail(reply, request, 403, 'FORBIDDEN', 'You are not playing in that match.');
    if (refusal) return fail(reply, request, 409, 'CONFLICT', REFUSALS[refusal] ?? 'That move was refused.', { reason: refusal, ...(view ? { match: view } : {}) });
    return reply.send({ match: view });
  }


  return async (app) => {
    app.get('/api/v1/rps', reads, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      const open = rpsReleased(account.tenantId, platform.now());
      const [rows, predictions] = open ? await Promise.all([repo.rps.list(account.tenantId, account.userId, 20), repo.rps.record(account.userId)]) : [[], { points: 0, correct: 0, settled: 0, history: [] }];
      return reply.send({ open, tournaments: rows.map((r) => summary(r, r.entrants, r.joined)), predictions } satisfies rps.RpsHome);
    });

    app.get('/api/v1/rps/predictions', reads, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!rpsReleased(account.tenantId, platform.now())) return fail(reply, request, 404, 'NOT_FOUND', NOT_OUT, { reason: 'not_released' });
      noStore(reply);
      return reply.send(await repo.rps.record(account.userId));
    });

    app.get('/api/v1/rps/tournaments/:id', reads, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const found = await load(request, reply, param(request, 'id'), account.tenantId);
      if (!found) return reply;
      noStore(reply);
      const picks = await repo.rps.picks(found.tournament.id, account.userId);
      return reply.send(tournamentView(found.tournament, found.matches, account.userId, picks, platform.now().getTime()));
    });

    for (const [path, join] of [['join', true], ['leave', false]] as const) {
      app.post(`/api/v1/rps/tournaments/:id/${path}`, writes, async (request, reply) => {
        const account = requireAccount(request, reply);
        if (!account) return reply;
        const found = await load(request, reply, param(request, 'id'), account.tenantId);
        if (!found) return reply;
        const done = await repo.rps.mutate(found.tournament.id, (t) => {
          if (t.status !== 'open') return { result: 'not_open' as const };
          if (join && t.entries.length >= MAX_RPS && !t.entries.some((e) => e.userId === account.userId)) return { result: 'full' as const };
          return { changes: { entry: { userId: account.userId, join } }, result: 'ok' as const };
        });
        if (done?.result === 'not_open') return fail(reply, request, 409, 'CONFLICT', 'This tournament is no longer taking entries.', { reason: 'not_open' });
        if (done?.result === 'full') return fail(reply, request, 409, 'CONFLICT', 'This tournament is full.', { reason: 'full' });
        noStore(reply);
        return reply.send({ joined: join });
      });
    }

    app.post('/api/v1/rps/matches/:id/commit', moves, (request, reply) =>
      command(request, reply, (seat, at) => {
        const b = body(request);
        if (!Number.isInteger(b['round']) || !rps.isCommit(b['commit'])) return 'bad_commit';
        return { t: 'commit', seat, round: b['round'] as number, commit: b['commit'] as string, at };
      }),
    );
    app.post('/api/v1/rps/matches/:id/reveal', moves, (request, reply) =>
      command(request, reply, (seat, at) => {
        const b = body(request);
        if (!Number.isInteger(b['round']) || !rps.isMove(b['move']) || !rps.isSalt(b['salt'])) return 'bad_reveal';
        return { t: 'reveal', seat, round: b['round'] as number, move: b['move'] as rps.Move, salt: b['salt'] as string, at };
      }),
    );
    app.post('/api/v1/rps/matches/:id/forfeit', moves, (request, reply) => command(request, reply, (seat, at) => ({ t: 'forfeit', seat, at })));

    // A free prediction: who wins this match. No stake, no payout, nothing to spend (ADR-0027).
    app.post('/api/v1/rps/matches/:id/predict', writes, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const pick = body(request)['pick'];
      if (pick !== 0 && pick !== 1) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick seat 0 or 1.');
      const matchId = param(request, 'id');
      const tournamentId = await repo.rps.tournamentOf(matchId);
      if (!tournamentId) return fail(reply, request, 404, 'NOT_FOUND', 'No such match.');
      const found = await load(request, reply, tournamentId, account.tenantId);
      if (!found) return reply;
      const now = platform.now().getTime();
      const done = await repo.rps.mutate(tournamentId, (t, matches) => {
        const m = matches.find((x) => x.id === matchId);
        if (!m) return { result: 'gone' as const };
        if (seatOf(m, account.userId) !== null) return { result: 'own_match' as const };
        if (!liveOf(t, m, now, null).predictable) return { result: 'closed' as const };
        return { changes: { prediction: { matchId, userId: account.userId, tenantId: account.tenantId, pick } }, result: 'ok' as const };
      });
      if (!done || done.result === 'gone') return fail(reply, request, 404, 'NOT_FOUND', 'No such match.');
      if (done.result === 'own_match') return fail(reply, request, 409, 'CONFLICT', "You can't predict your own match.", { reason: 'own_match' });
      if (done.result === 'closed') return fail(reply, request, 409, 'CONFLICT', 'Predictions for this match are closed.', { reason: 'closed' });
      if (!done.inserted) return fail(reply, request, 409, 'CONFLICT', 'You already predicted this match.', { reason: 'already' });
      noStore(reply);
      return reply.send({ matchId, pick });
    });

    // The live stream (Server-Sent Events): your match, the bracket, and, once you are out, every match.
    app.get('/api/v1/rps/tournaments/:id/stream', streams, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const found = await load(request, reply, param(request, 'id'), account.tenantId);
      if (!found) return reply;
      const { tournament: t, matches } = found;
      if (game.hub.count(t.id, account.userId) >= STREAMS_PER_PLAYER) return fail(reply, request, 429, 'RATE_LIMITED', 'Too many open streams.');
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      const send = (frame: rps.RpsFrame): void => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(frame)}\n\n`);
      };
      const standing = standingOf(t, matches, account.userId);
      send({ type: 'hello', standing });
      if (standing === 'spectating') send({ type: 'spectate', live: liveMatches(t, matches, platform.now().getTime()) });
      const drop = game.hub.add(t.id, { userId: account.userId, send });
      const beat = setInterval(() => {
        if (!res.writableEnded) res.write(': ping\n\n');
      }, HEARTBEAT_MS);
      const close = (): void => {
        clearInterval(beat);
        drop();
      };
      request.raw.on('close', close);
      res.on('close', close);
    });

    // ---- Staff: make a tournament and start it. ----
    app.post('/api/v1/staff/rps/tournaments', writes, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      if (!rpsReleased(account.tenantId, platform.now())) return fail(reply, request, 404, 'NOT_FOUND', NOT_OUT, { reason: 'not_released' });
      const bestOf = body(request)['bestOf'] ?? 3;
      if (typeof bestOf !== 'number' || !rps.validConfig(matchConfig(bestOf))) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Best of 1, 3, 5, 7 or 9.');
      const id = await repo.rps.create({ tenantId: account.tenantId, bestOf, createdBy: account.userId, now: platform.now() });
      return reply.status(201).send({ id });
    });

    app.post('/api/v1/staff/rps/tournaments/:id/start', writes, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const found = await load(request, reply, param(request, 'id'), account.tenantId);
      if (!found) return reply;
      const now = platform.now();
      const done = await repo.rps.mutate<{ outcome: 'ok' | 'not_open' | 'too_few'; moved: Moved }>(found.tournament.id, (t) => {
        if (t.status !== 'open') return { result: { outcome: 'not_open', moved: NOTHING } };
        if (t.entries.length < 2) return { result: { outcome: 'too_few', moved: NOTHING } };
        const seeded = drawOrder(t.id, t.entries.map((e) => e.userId));
        const bracket = core.buildBracket(seeded);
        const opened = bracket
          .filter((b) => b.status === 'ready')
          .map((b) => ({ id: randomUUID(), round: b.round, slot: b.slot, seatA: b.entryAId as string, seatB: b.entryBId as string, config: matchConfig(t.bestOf), startedAt: now }));
        return {
          changes: { tournament: { status: 'live' as const, bracket, startedAt: now }, seeds: seeded.map((userId, i) => ({ userId, seed: i + 1 })), newMatches: opened },
          result: { outcome: 'ok', moved: { matches: opened.map((o) => o.id), eliminated: [], bracket: true, finished: [] } },
        };
      });
      if (done?.result.outcome === 'not_open') return fail(reply, request, 409, 'CONFLICT', 'This tournament has already started.', { reason: 'not_open' });
      if (done?.result.outcome === 'too_few') return fail(reply, request, 409, 'CONFLICT', 'A tournament needs at least two players.', { reason: 'too_few' });
      if (done) await after(found.tournament.id, done.result.moved);
      return reply.send({ started: true });
    });
  };
}

const REFUSALS: Readonly<Record<string, string>> = {
  done: 'That match is over.',
  phase: 'Not yet: wait for the other player.',
  stale: 'That round is over. Pick again.',
  already: 'You already sent that this round.',
  bad_commit: 'That pick could not be read. Try again.',
  bad_reveal: 'That reveal does not match your pick.',
};
