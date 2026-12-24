// apps/api — the campus bracket (docs/BRACKET.md): a field of campus things voted down to one.
//
// Staff write the field (nothing about a campus is in code). Once it is on, one round opens each
// campus day: a player votes once on each of the day's matchups, sees how that matchup is splitting,
// and when the day ends the closing pass sends the side with more votes through (@quad/core `vote`).
// The last round stamps the winner and the totals, which the feed's result card reads
// (`repo.bracket.result`).
//
// A vote carries no value (ADR-0027): this file has no path that pays, grants or converts anything
// for one. The page counts the calls that turned out right, and that is all they are. The first
// vote of a day is a play, like one finished daily game.
//
// The whole game sits behind its registry entry (@quad/config GAMES): until the bracket is enabled
// and offered at a campus, every route here answers 404 and the closing pass does nothing.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as core, vote as rules } from '@quad/core';
import { campusOffers, getTenantById, getTenantBySlug, universityName } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { BracketTallies, CampusBracketRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, query, requireAccount, requireStaff } from './http.js';
import { recordPlay } from './play.js';
import { campusZone } from './streaks.js';

export const BRACKET_GAME = 'bracket';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The bracket is open at this campus: its registry entry is enabled and playable, and the campus offers it. */
export function bracketReleased(tenantId: string, now: Date): boolean {
  const game = withStatus(loadGames(), now.getTime()).find((g) => g.id === BRACKET_GAME);
  return Boolean(game?.playable) && campusOffers(tenantId, BRACKET_GAME);
}

function campusName(tenantId: string): string {
  const campus = getTenantById(tenantId as Parameters<typeof getTenantById>[0]);
  return campus ? universityName(campus) : '';
}

/** What a draft must be before it is stored: a title, a first day, and a full field of distinct names. */
export function readDraft(input: Record<string, unknown>): { title: string; startDay: string; entries: Array<{ name: string; color: string }> } | string {
  const title = cleanText(input['title'], rules.TITLE_MAX);
  if (!title) return `title is the bracket's name, at most ${rules.TITLE_MAX} characters.`;
  const startDay = input['startDay'];
  // A day the calendar does not have (Feb 29 in a common year) parses as the next month: it must read back as written.
  if (typeof startDay !== 'string' || !DAY_RE.test(startDay) || Number.isNaN(Date.parse(`${startDay}T00:00:00Z`)) || new Date(`${startDay}T00:00:00Z`).toISOString().slice(0, 10) !== startDay) return 'startDay is the first day, as YYYY-MM-DD.';
  const raw = input['entries'];
  if (!Array.isArray(raw) || rules.roundsOf(raw.length) === 0) return `entries is the field, in seed order: ${rules.FIELD_SIZES.join(', ')} of them.`;
  if (!rules.fitsWeek(startDay, rules.roundsOf(raw.length))) return 'A round a day has to fit Monday to Friday: start a field of 32 on a Monday.';
  const entries: Array<{ name: string; color: string }> = [];
  for (const [i, item] of raw.entries()) {
    const fields = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const name = cleanText(fields['name'], rules.NAME_MAX);
    if (!name) return `Entry ${i + 1} needs a name, at most ${rules.NAME_MAX} characters.`;
    const given = typeof fields['color'] === 'string' ? fields['color'].toLowerCase() : undefined;
    if (given !== undefined && !rules.COLOR_RE.test(given)) return `Entry ${i + 1}: color is #rrggbb.`;
    entries.push({ name, color: given ?? (rules.PALETTE[i % rules.PALETTE.length] as string) });
  }
  if (new Set(entries.map((e) => e.name.toLowerCase())).size !== entries.length) return 'Two entries have the same name.';
  return { title, startDay, entries };
}

export type CampusBracket = ReturnType<typeof createCampusBracket>;

export function createCampusBracket(platform: Platform) {
  const { repo } = platform;
  const today = (tenantId: string, now: Date): string => core.localDay(now, campusZone(tenantId));

  /** The stored bracket as one reader sees it. `picks` is null for a visitor. */
  function view(row: CampusBracketRow | null, tallies: BracketTallies, picks: ReadonlyMap<string, string> | null, now: Date): rules.BracketView {
    if (!row || row.status === 'draft') return { state: 'none' };
    const rounds = rules.roundsOf(row.entries.length);
    const zone = campusZone(row.tenantId);
    const round = rules.roundOn(row.startDay, rounds, today(row.tenantId, now));
    const matchups = row.matches.map((m): rules.BracketMatchup => {
      const pick = picks?.get(`${m.round}:${m.slot}`);
      const decided = m.status === 'decided';
      // A closed matchup shows what closed it. An open one shows its split only to a player who has voted on it.
      const tally = tallies.get(m.round)?.get(m.slot);
      const counts = decided
        ? { votesA: m.scoreA ?? 0, votesB: m.scoreB ?? 0 }
        : pick !== undefined && m.entryAId !== null && m.entryBId !== null
          ? { votesA: tally?.get(m.entryAId) ?? 0, votesB: tally?.get(m.entryBId) ?? 0 }
          : {};
      return { round: m.round, slot: m.slot, a: m.entryAId, b: m.entryBId, winner: decided ? m.winnerEntryId : null, ...counts, ...(pick !== undefined ? { pick } : {}) };
    });
    const shared = {
      id: row.id, title: row.title, campus: campusName(row.tenantId), startDay: row.startDay, rounds, entries: row.entries, matchups,
      ...(picks ? { called: rules.called(picks, row.matches) } : {}),
    };
    if (row.status === 'done') return { ...shared, state: 'done', ...(row.winnerEntryId ? { winner: row.winnerEntryId } : {}), votes: row.votes ?? 0, voters: row.voters ?? 0 };
    if (round < 1) return { ...shared, state: 'soon', at: core.dayStarts(row.startDay, zone).toISOString() };
    // Past the last day and not yet closed: the closing pass is a moment away. The last round is shown, shut.
    const open = Math.min(round, rounds);
    return { ...shared, state: 'voting', round: open, at: core.dayStarts(rules.roundDay(row.startDay, open + 1), zone).toISOString() };
  }

  async function state(tenantId: string, userId: string | null): Promise<rules.BracketView> {
    const row = await repo.bracket.current(tenantId);
    if (!row) return { state: 'none' };
    const [tallies, picks] = await Promise.all([repo.bracket.tallies(row.id), userId ? repo.bracket.picks(row.id, userId) : null]);
    return view(row, tallies, picks, platform.now());
  }

  /** Whether a matchup takes a vote for `entryId` at `now`: it is in today's round, still open, and the entry is in it. */
  function takes(row: CampusBracketRow, round: number, slot: number, entryId: string, now: Date): boolean {
    if (row.status !== 'live') return false;
    if (rules.roundOn(row.startDay, rules.roundsOf(row.entries.length), today(row.tenantId, now)) !== round) return false;
    const m = row.matches.find((x) => x.round === round && x.slot === slot);
    return m?.status === 'ready' && (m.entryAId === entryId || m.entryBId === entryId);
  }

  async function castVote(account: { tenantId: string; userId: string }, input: { id: string; round: number; slot: number; entryId: string }): Promise<rules.BracketVoteResponse | 'not_found' | 'closed' | 'voted'> {
    const now = platform.now();
    const known = await repo.bracket.byId(input.id);
    if (!known || known.tenantId !== account.tenantId || known.status === 'draft') return 'not_found';
    const counted = !(await repo.accounts.isSynthetic(account.userId));
    const cast = await repo.bracket.vote({ bracketId: input.id, userId: account.userId, round: input.round, slot: input.slot, entryId: input.entryId, counted, now, open: (row) => takes(row, input.round, input.slot, input.entryId, now) });
    if (typeof cast === 'string') return cast;
    // One play a day: the first vote of a round is one point on the day (docs/BRACKET.md §5).
    if (cast.first) {
      await recordPlay(platform, { tenantId: account.tenantId, userId: account.userId, gameId: BRACKET_GAME, instanceId: input.id, key: `bracket:${input.id}:${input.round}:${account.userId}`, score: 1, at: now });
    }
    const [tallies, picks] = await Promise.all([repo.bracket.tallies(input.id), repo.bracket.picks(input.id, account.userId)]);
    const seen = view(cast.row, tallies, picks, now);
    const matchup = seen.matchups?.find((m) => m.round === input.round && m.slot === input.slot);
    if (!matchup) return 'not_found';
    const left = (seen.matchups ?? []).filter((m) => m.round === input.round && m.a !== null && m.b !== null && m.pick === undefined).length;
    return { matchup, left };
  }

  /** Close every round whose day has ended, at every campus that offers the bracket while it is on. */
  async function sweep(): Promise<void> {
    const now = platform.now();
    if (!withStatus(loadGames(), now.getTime()).some((g) => g.id === BRACKET_GAME && g.playable)) return;
    for (const b of await repo.bracket.live()) {
      // A campus that does not offer the bracket cannot vote, so its rounds are never decided for it.
      if (!campusOffers(b.tenantId, BRACKET_GAME)) continue;
      const rounds = rules.roundsOf(b.entries.length);
      const due = (row: CampusBracketRow): number => Math.min(rules.roundOn(row.startDay, rounds, today(row.tenantId, now)) - 1, rounds);
      if (due(b) < 1 || !b.matches.some((m) => m.round <= due(b) && m.status === 'ready')) continue;
      await repo.bracket
        .advance(b.id, now, (row, tallies) => {
          const seeds = new Map(row.entries.map((e) => [e.id, e.seed]));
          let matches = row.matches;
          for (let round = 1; round <= due(row); round++) matches = rules.closeRound(matches, round, tallies.get(round) ?? new Map(), seeds, now);
          return matches === row.matches ? null : matches;
        })
        .catch((err: unknown) => platform.warn('closing a bracket round failed', err));
    }
  }

  return { state, castVote, sweep, view };
}

const toStaff = (row: CampusBracketRow): rules.StaffBracket => ({
  id: row.id, title: row.title, status: row.status, startDay: row.startDay, entries: row.entries,
  winner: row.entries.find((e) => e.id === row.winnerEntryId)?.name ?? null, votes: row.votes, voters: row.voters,
});

export function makeCampusBracketRoutes(platform: Platform, game: CampusBracket): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('bracket', 240, 60) };
  const cast = { preHandler: platform.limit('bracket-vote', 60, 60) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  /** The campus a request reads: the player's own, or the one a visitor's host or link names. A 404 is already sent when the bracket is not on there. */
  function campusOf(request: FastifyRequest, reply: FastifyReply, input: Record<string, unknown>): string | null {
    const named = typeof input['campus'] === 'string' ? getTenantBySlug(input['campus']) : undefined;
    const tenantId = request.account?.tenantId ?? request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
    if (tenantId && bracketReleased(tenantId, platform.now())) return tenantId;
    void fail(reply, request, 404, 'NOT_FOUND', "The bracket isn't open there yet.");
    return null;
  }

  return async (app) => {
    app.get('/api/v1/bracket', read, async (request, reply) => {
      const tenantId = campusOf(request, reply, query(request));
      if (!tenantId) return reply;
      noStore(reply);
      return reply.send(await game.state(tenantId, request.account?.userId ?? null));
    });

    app.post('/api/v1/bracket/vote', cast, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!bracketReleased(account.tenantId, platform.now())) return fail(reply, request, 404, 'NOT_FOUND', "The bracket isn't open on your campus yet.");
      const input = body(request);
      const { id, round, slot, entry } = input;
      const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= rules.MAX_FIELD;
      if (typeof id !== 'string' || typeof entry !== 'string' || !whole(round) || round < 1 || !whole(slot)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A vote names the bracket (id), the matchup (round, slot) and the entry.');
      const voted = await game.castVote(account, { id, round, slot, entryId: entry });
      if (voted === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such bracket.');
      if (voted === 'closed') return fail(reply, request, 409, 'CONFLICT', 'That matchup is not open.', { reason: 'closed' });
      if (voted === 'voted') return fail(reply, request, 409, 'CONFLICT', 'You already voted on that one.', { reason: 'voted' });
      noStore(reply);
      return reply.send(voted);
    });

    // ---- Staff: the field (docs/BRACKET.md §6). Writing and starting a bracket is an admin's call. ----

    app.get('/api/v1/staff/bracket', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send({ brackets: (await repo.bracket.list(account.tenantId, 20)).map(toStaff), released: bracketReleased(account.tenantId, platform.now()) });
    });

    app.post('/api/v1/staff/bracket', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const draft = readDraft(body(request));
      if (typeof draft === 'string') return fail(reply, request, 422, 'VALIDATION_ERROR', draft);
      const made = await repo.bracket.create({ ...draft, tenantId: account.tenantId, by: account.userId, now: platform.now() });
      return reply.status(201).send(toStaff(made));
    });

    app.post('/api/v1/staff/bracket/:id/publish', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const now = platform.now();
      const draft = await repo.bracket.byId(param(request, 'id'));
      if (!draft || draft.tenantId !== account.tenantId) return fail(reply, request, 404, 'NOT_FOUND', 'No such bracket.');
      // A bracket put on after its first day would close rounds nobody could vote in.
      if (draft.startDay < core.localDay(now, campusZone(account.tenantId))) return fail(reply, request, 409, 'CONFLICT', 'Its first day has passed. Write it again with a new first day.', { reason: 'late' });
      const live = await repo.bracket.publish(draft.id, account.tenantId, (seeded) => core.buildBracket(seeded));
      if (live === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such bracket.');
      if (live === 'not_draft') return fail(reply, request, 409, 'CONFLICT', 'That bracket is already on.', { reason: 'not_draft' });
      if (live === 'busy') return fail(reply, request, 409, 'CONFLICT', 'Another bracket is on. One runs at a time.', { reason: 'busy' });
      return reply.send(toStaff(live));
    });

    // A draft can always go. One that is on can be taken down until its first day starts; after that votes are in.
    app.delete('/api/v1/staff/bracket/:id', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const day = core.localDay(platform.now(), campusZone(account.tenantId));
      const gone = await repo.bracket.remove(param(request, 'id'), account.tenantId, (row) => row.status === 'draft' || (row.status === 'live' && day < row.startDay));
      if (gone === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such bracket.');
      if (gone === 'started') return fail(reply, request, 409, 'CONFLICT', 'It has started. A bracket with votes stays.', { reason: 'started' });
      return reply.status(204).send();
    });
  };
}
