// apps/api — Valentine (docs/VALENTINE.md): one dating sim, a scene a day for fourteen days, whose
// choices are the questionnaire, a short version for a player who only comes once, and one pairing of
// each campus on the morning matches come out.
//
// What the room is held to (docs/VALENTINE.md §5), all of it decided here and never on the page:
//   - 18 and over only. A player who has not said their age, or said under 18, is sent nothing but
//     the season's days and can answer, join and see nothing.
//   - Playing joins nobody. An answer is only an answer; the pool is the players who asked to be in
//     it (`join`), said who they are and who they are into, and chose the one contact a match gets.
//   - A pair is two players who each fit who the other is into, never two who blocked each other,
//     and never below the engine's floor. Whoever is left is told why (@quad/core `Unmatched`).
//   - A match is shown the other's handle, character and chosen contact only while that player is still in:
//     leaving, a block either way or a closed account turns it into `gone` on the next read.
//   - Nothing here is public. No play is recorded, no feed card is made, nothing is granted or sold,
//     and no other module reads what a player answered or who they are into.
//   - The day after the season's last day, everything players gave is deleted. The pass that does it
//     runs whether or not Valentine is still switched on.
//
// The whole game sits behind its registry entry (@quad/config GAMES, `valentineStatus`): until an
// operator enables it and a campus offers it, every player route answers 404 and nothing is paired.
import type { FastifyPluginAsync } from 'fastify';
import { valentine as rules, type domain } from '@quad/core';
import { campusOffers, listTenants } from '@quad/config';
import { valentineStatus, type ValentineStatus } from '@quad/config/games';
import type { ValentineOutcome } from '@quad/db';
import type { Platform } from './platform.js';
import { body, fail, noStore, requireAccount, requireStaff } from './http.js';
import { campusZone } from './streaks.js';

type Refusal = 'off' | 'age' | 'closed' | 'left';

/**
 * The pairing of a pool, as one stored line for each player in it. Only players who answered the
 * fourteen key moments are in the pool: the rest joined and cannot be compared, and get no line.
 */
export function outcomesOf(pool: readonly rules.Entrant[], blocked: (a: string, b: string) => boolean): ValentineOutcome[] {
  const able = pool.filter((p) => rules.ready(p.answers));
  const byId = new Map(able.map((p) => [p.id, p]));
  const { pairs, unmatched } = rules.pairUp(able, rules.CARD_SIZES, blocked);
  const out: ValentineOutcome[] = [];
  for (const pair of pairs) {
    const { alike } = rules.compare(byId.get(pair.a) as rules.Entrant, byId.get(pair.b) as rules.Entrant, rules.CARD_SIZES);
    out.push({ userId: pair.a, partnerUserId: pair.b, reason: null, shared: pair.shared, agreed: pair.agreed, alike });
    out.push({ userId: pair.b, partnerUserId: pair.a, reason: null, shared: pair.shared, agreed: pair.agreed, alike });
  }
  for (const [userId, reason] of unmatched) out.push({ userId, partnerUserId: null, reason, shared: 0, agreed: 0, alike: [] });
  return out;
}

/** The sign on the story's bus: the campus's weekday route from its own settings. Null where there is none. */
const routeOf = (tenantId: string): string | null => listTenants().find((t) => t.id === tenantId)?.transit?.weekday ?? null;

export type Valentine = ReturnType<typeof createValentine>;

export function createValentine(platform: Platform) {
  const { repo } = platform;

  /** The season as a campus's own clock reads it now. Without a campus (a visitor on the platform host), the default clock. */
  const statusAt = (tenantId: string | null, now: Date): ValentineStatus => (tenantId ? valentineStatus(now.getTime(), process.env, campusZone(tenantId)) : valentineStatus(now.getTime()));

  /** The status when Valentine is on there and in season; otherwise null, and the routes answer 404. */
  function open(tenantId: string | null, now: Date): ValentineStatus | null {
    const status = statusAt(tenantId, now);
    return status.enabled && status.phase !== 'away' && (tenantId === null || campusOffers(tenantId, rules.VALENTINE_GAME)) ? status : null;
  }

  async function standingOf(account: domain.Account | null): Promise<rules.Standing> {
    if (!account) return 'visitor';
    const age = (await repo.accounts.get(account.userId))?.age ?? null;
    return age === 'adult' ? 'player' : age === 'minor' ? 'minor' : 'age';
  }

  /** A player's match, once their campus has been paired; undefined until then. */
  async function matchOf(tenantId: string, userId: string, season: number, answers: rules.Answers): Promise<rules.MatchView | undefined> {
    if (!(await repo.valentine.run(tenantId, season))) return undefined;
    const result = await repo.valentine.result(userId, season);
    if (!result) return { state: 'out' };
    if (!result.matched) return { state: 'none', reason: result.reason ?? 'nobody' };
    // Read now, not copied at the pairing: what a match can see follows what the other player still allows.
    const them = result.partnerUserId ? await repo.valentine.reach(userId, result.partnerUserId, season) : null;
    if (!them) return { state: 'gone' };
    return { state: 'matched', handle: them.handle, look: them.look, contact: them.contact, shared: result.shared, agreed: result.agreed, both: rules.bothLines(result.alike, answers) };
  }

  /** The room as one reader is sent it; null when Valentine is not on there. */
  async function view(tenantId: string | null, account: domain.Account | null): Promise<rules.ValentineView | null> {
    const now = platform.now();
    const status = open(tenantId, now);
    if (!status) return null;
    const { season } = status;
    const phase = status.phase as Exclude<rules.Phase, 'away'>;
    const round = rules.roundOn(season, status.today);
    const standing = await standingOf(account);
    const base = { phase, season, round, standing, ...(phase === 'soon' || phase === 'open' ? { turnsAt: status.turnsAt } : {}) };
    if (!account || standing !== 'player' || phase === 'soon') return base;
    const [answers, entry] = await Promise.all([repo.valentine.answers(account.userId, season.id), repo.valentine.entry(account.userId, season.id)]);
    const mine = {
      ...base,
      seat: rules.seatOf(account.userId, season.id),
      route: routeOf(account.tenantId),
      answers,
      entry: entry ? { gender: entry.gender, into: entry.into, goal: entry.goal, contact: entry.contact } : null,
    };
    if (phase !== 'revealed') return mine;
    const match = await matchOf(account.tenantId, account.userId, season.id, answers);
    return { ...mine, ...(match ? { match } : {}) };
  }

  /** The status a player may act under, or why not. */
  async function playing(account: domain.Account, now: Date): Promise<ValentineStatus | Refusal> {
    const status = open(account.tenantId, now);
    if (!status) return 'off';
    if ((await standingOf(account)) !== 'player') return 'age';
    return status.phase === 'open' ? status : 'closed';
  }

  /** Store one answer. The first answer to a card stands: sending another changes nothing. */
  async function answer(account: domain.Account, input: { card: unknown; option: unknown; had: unknown }): Promise<rules.AnswerResponse | Refusal | 'invalid' | 'early'> {
    const now = platform.now();
    const status = await playing(account, now);
    if (typeof status === 'string') return status;
    const { card, option } = input;
    if (typeof card !== 'string' || !rules.isOption(card, option)) return 'invalid';
    if (!rules.mayAnswer(card, rules.roundOn(status.season, status.today))) return 'early';
    const season = status.season.id;
    const counted = !(await repo.accounts.isSynthetic(account.userId));
    if ((await repo.valentine.answer({ tenantId: account.tenantId, userId: account.userId, season, cardId: card, option, counted, had: rules.readHad(input.had), now })) === 'left') return 'left';
    const [answers, counts] = await Promise.all([
      repo.valentine.answers(account.userId, season),
      repo.valentine.counts(account.tenantId, season, card, rules.CARD_SIZES.get(card) ?? 0),
    ]);
    return { answers, split: rules.splitOf(counts) };
  }

  /**
   * Who a player's story is with (docs/VALENTINE.md §3a): one of the nine in the game, kept beside
   * their answers and deleted with them. The first pick stands until they leave. Nobody else is ever
   * shown it, and the engine does not read it.
   */
  async function who(account: domain.Account, input: { who: unknown; had: unknown }): Promise<rules.WhoResponse | Refusal | 'invalid'> {
    const now = platform.now();
    const status = await playing(account, now);
    if (typeof status === 'string') return status;
    if (!rules.isWho(input.who)) return 'invalid';
    const season = status.season.id;
    const counted = !(await repo.accounts.isSynthetic(account.userId));
    if ((await repo.valentine.answer({ tenantId: account.tenantId, userId: account.userId, season, cardId: rules.WHO, option: input.who, counted, had: rules.readHad(input.had), now })) === 'left') return 'left';
    return { answers: await repo.valentine.answers(account.userId, season) };
  }

  /**
   * Store a finished scene (docs/VALENTINE.md §3), every moment of it or none. Only the first time
   * through a day counts: a later one, whatever side or ending it had, changes nothing and says so.
   */
  async function scene(account: domain.Account, input: { day: unknown; picks: unknown; had: unknown }): Promise<rules.SceneResponse | Refusal | 'invalid' | 'early'> {
    const now = platform.now();
    const status = await playing(account, now);
    if (typeof status === 'string') return status;
    const played = rules.STORY.find((s) => s.day === input.day);
    const { picks } = input;
    if (!played || !rules.isScene(played, picks)) return 'invalid';
    if (!rules.mayPlay(played.day, rules.roundOn(status.season, status.today))) return 'early';
    const season = status.season.id;
    const key = played.moments[0]!;
    const counted = !(await repo.accounts.isSynthetic(account.userId));
    const stored = await repo.valentine.scene({ tenantId: account.tenantId, userId: account.userId, season, answers: rules.sceneAnswers(played, picks), only: rules.sceneOnly(played), counted, had: rules.readHad(input.had), now });
    if (stored === 'left') return 'left';
    const [answers, counts] = await Promise.all([repo.valentine.answers(account.userId, season), repo.valentine.counts(account.tenantId, season, key.card, key.choices.length)]);
    return { answers, counted: stored === 'stored', split: rules.splitOf(counts) };
  }

  /** Join the pool, or change what was joined with, while the games are open. */
  async function join(account: domain.Account, input: Record<string, unknown>): Promise<rules.ValentineView | Refusal | { readonly invalid: string }> {
    const now = platform.now();
    const status = await playing(account, now);
    if (typeof status === 'string') return status;
    const entry = rules.readEntry(input);
    if (typeof entry === 'string') return { invalid: entry };
    // The page says the contact goes to their match and to nobody else, and sends that the player saw it.
    if (input['shown'] !== true) return { invalid: 'Joining hands your contact to your match. Confirm that you saw that.' };
    const counted = !(await repo.accounts.isSynthetic(account.userId));
    const joined = await repo.valentine.join({ tenantId: account.tenantId, userId: account.userId, season: status.season.id, entry, counted, had: rules.readHad(input['had']), now });
    if (joined === 'closed' || joined === 'left') return joined;
    return (await view(account.tenantId, account)) ?? 'off';
  }

  /**
   * Leave: the entry, every answer and any match go, in any phase and whether or not Valentine is
   * still on, from every season that still holds something of theirs. The player they were matched
   * with keeps no trace of them.
   */
  async function leave(account: domain.Account): Promise<void> {
    for (const season of await repo.valentine.seasonsOf(account.userId)) await repo.valentine.leave(account.tenantId, account.userId, season);
  }

  /** Each minute: delete what an ended season held, then pair every campus whose matches are due. */
  async function sweep(): Promise<void> {
    const now = platform.now();
    for (const held of await repo.valentine.held()) {
      const status = statusAt(held.tenantId, now);
      const ranAt = held.season === status.season.id ? null : ((await repo.valentine.run(held.tenantId, held.season))?.ranAt ?? null);
      if (!rules.expired(held.season, status.season, status.today, campusZone(held.tenantId), ranAt)) continue;
      await repo.valentine.purge(held.tenantId, held.season, now).catch((err: unknown) => platform.warn('deleting an ended Valentine season failed', err));
    }
    for (const campus of listTenants()) {
      if (campus.status !== 'active') continue;
      const status = open(campus.id, now);
      if (status?.phase !== 'revealed' || (await repo.valentine.run(campus.id, status.season.id))) continue;
      await repo.valentine
        .pair({ tenantId: campus.id, season: status.season.id, engine: rules.ENGINE_VERSION, bank: rules.BANK_VERSION, now, pair: outcomesOf })
        .catch((err: unknown) => platform.warn('pairing a Valentine season failed', err));
    }
  }

  /** The staff desk: counts, and nothing that names a player, an answer or a pair. */
  async function desk(tenantId: string): Promise<rules.ValentineDesk> {
    const status = statusAt(tenantId, platform.now());
    const season = status.season.id;
    const [tally, run] = await Promise.all([repo.valentine.tally(tenantId, season, rules.ANCHORS.map((c) => c.id)), repo.valentine.run(tenantId, season)]);
    return {
      enabled: status.enabled && campusOffers(tenantId, rules.VALENTINE_GAME),
      phase: status.phase,
      season: status.season,
      ...tally,
      run: run ? { at: run.ranAt.toISOString(), engine: run.engine, pool: run.pool, pairs: run.pairs, nobody: run.nobody, low: run.low, taken: run.taken } : null,
    };
  }

  return { view, answer, who, scene, join, leave, sweep, desk };
}

export function makeValentineRoutes(platform: Platform, game: Valentine): FastifyPluginAsync {
  const read = { preHandler: platform.limit('valentine', 240, 60) };
  const play = { preHandler: platform.limit('valentine-answer', 120, 60) };
  const act = { preHandler: platform.limit('valentine-join', 20, 60) };
  const staff = { preHandler: platform.limit('staff-desk', 120, 60) };

  const REFUSED: Readonly<Record<Refusal, readonly [number, 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT', string]>> = {
    off: [404, 'NOT_FOUND', "Valentine isn't open."],
    age: [403, 'FORBIDDEN', 'Valentine is for players 18 and over.'],
    closed: [409, 'CONFLICT', 'The games are over for this year.'],
    left: [409, 'CONFLICT', 'You left Valentine after this page loaded, so that was not saved.'],
  };

  return async (app) => {
    app.get('/api/v1/valentine', read, async (request, reply) => {
      const seen = await game.view(request.account?.tenantId ?? request.tenant?.id ?? null, request.account ?? null);
      if (!seen) return fail(reply, request, 404, 'NOT_FOUND', REFUSED.off[2]);
      noStore(reply);
      return reply.send(seen);
    });

    app.post('/api/v1/valentine/answer', play, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const stored = await game.answer(account, { card: input['card'], option: input['option'], had: input['had'] });
      if (stored === 'invalid') return fail(reply, request, 422, 'VALIDATION_ERROR', 'An answer names a card and one of its options.');
      if (stored === 'early') return fail(reply, request, 409, 'CONFLICT', "That game isn't open yet.", { reason: 'early' });
      if (typeof stored === 'string') return fail(reply, request, REFUSED[stored][0], REFUSED[stored][1], REFUSED[stored][2], { reason: stored });
      noStore(reply);
      return reply.send(stored);
    });

    app.post('/api/v1/valentine/who', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const stored = await game.who(account, { who: input['who'], had: input['had'] });
      if (stored === 'invalid') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick one of the people in the story.');
      if (typeof stored === 'string') return fail(reply, request, REFUSED[stored][0], REFUSED[stored][1], REFUSED[stored][2], { reason: stored });
      noStore(reply);
      return reply.send(stored);
    });

    app.post('/api/v1/valentine/scene', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const stored = await game.scene(account, { day: input['day'], picks: input['picks'], had: input['had'] });
      if (stored === 'invalid') return fail(reply, request, 422, 'VALIDATION_ERROR', 'A scene is a day of the story and one choice for each of its moments.');
      if (stored === 'early') return fail(reply, request, 409, 'CONFLICT', "That day isn't open yet.", { reason: 'early' });
      if (typeof stored === 'string') return fail(reply, request, REFUSED[stored][0], REFUSED[stored][1], REFUSED[stored][2], { reason: stored });
      noStore(reply);
      return reply.send(stored);
    });

    app.post('/api/v1/valentine/join', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const joined = await game.join(account, body(request));
      if (typeof joined === 'string') return fail(reply, request, REFUSED[joined][0], REFUSED[joined][1], REFUSED[joined][2], { reason: joined });
      if ('invalid' in joined) return fail(reply, request, 422, 'VALIDATION_ERROR', joined.invalid);
      noStore(reply);
      return reply.send(joined);
    });

    // Leaving is never refused: not out of season, not after matches are out, not when Valentine is off.
    app.post('/api/v1/valentine/leave', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await game.leave(account);
      return reply.status(204).send();
    });

    app.get('/api/v1/staff/valentine', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send(await game.desk(account.tenantId));
    });
  };
}
