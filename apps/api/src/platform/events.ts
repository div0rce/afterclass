// apps/api — free competitive events: staff define and run them, players enter and compete.
//
// Where an event stands is never stored and never taken from a client: `eventState` works it out
// from the stored times, the stored status and the server's clock. Every change runs under the
// event's row lock in the repository (capacity, bracket, results), and every staff action leaves a
// line in `staff_actions`.
//
// Scores are real activity only. A leaderboard event counts the same per-day tally the scoreboards
// read (`game_days`), over the UTC days the event spans; a guild's score is the guild scoring rule
// (best `scoreTop` members, each capped) over those same days. A bracket's results are reported by
// staff, match by match. Prizes are tickets and catalog items, paid once through the ledger.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { art, domain, dto, platform as contracts } from '@quad/core';
import { GAMES, campusOffers, getGame, rejectName } from '@quad/config';
import type { EventAccessCodeRow, EventDefinition, EventEntryRow, EventMatchRow, EventRow, EventSession } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, isStaff, noStore, param, requireAccount, requireStaff, toCard } from './http.js';
import { checkAchievements } from './achievements.js';
import { MAX_BRACKET, bracketDone, bracketRanks, buildBracket, drawOrder, report, settle } from './bracket.js';
import { rank } from './ranking.js';
import { BOARDS } from './scores.js';
import { eventStarting } from './texts/messages.js';
import { hashAccessCode, newAccessCode, normalizeAccessCode } from '../security/access-codes.js';

/**
 * Paid entry and cash prizes are disabled pending legal review (ADR-0011 §2.7). This is a constant
 * in the code: no request, setting or environment variable can change it, and nothing reads it to
 * take or pay money, because there is no payment code path. Every event is free; a request that
 * names an entry fee or a cash prize other than 0 is refused. Cash prizes may not be turned on until
 * the legal gate clears (`CASH_PRIZES_CLEARED` in @quad/config, docs/legal/README.md): the unit
 * tests fail if this is true while the gate is shut.
 */
export const PAID_EVENTS_ENABLED = false;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A major event asks for its reminder text this long before it starts. */
const REMIND_MS = 15 * 60 * 1000;
const MAX_LENGTH_DAYS = 60;
const MAX_PRIZES = 8;
/** The most tickets one finishing place may pay one player. */
const MAX_PRIZE_TICKETS = 100_000;
// ponytail: an event's entries are read and ranked in memory on every view, like a scoreboard;
// past a few thousand entries, keep standings in a table that the play follow-up updates.
const MAX_CAPACITY = 5000;
/** Access codes one invite-only event may have, and the most uses one code may allow. */
const MAX_CODES = 200;
const MAX_CODE_USES = MAX_CAPACITY;

/** What the code a player gave says, or `redeemed` when their entry already came in with one. */
export type CodeCheck = 'none' | 'redeemed' | 'ok' | 'invalid' | 'expired' | 'used_up';

export function codeCheck(code: Pick<EventAccessCodeRow, 'uses' | 'maxUses' | 'expiresAt' | 'revokedAt'> | null, now: Date): Exclude<CodeCheck, 'none' | 'redeemed'> {
  // A revoked code reads as one that never existed.
  if (!code || code.revokedAt) return 'invalid';
  if (code.expiresAt <= now) return 'expired';
  return code.uses >= code.maxUses ? 'used_up' : 'ok';
}

const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

type Times = Pick<EventRow, 'status' | 'registrationOpensAt' | 'registrationClosesAt' | 'startsAt' | 'endsAt'>;

/** Where an event stands at `now`. The stored status decides the ends; the clock decides the middle. */
export function eventState(event: Times, now: Date): contracts.EventState {
  if (event.status !== 'published') return event.status === 'completed' ? 'completed' : event.status === 'cancelled' ? 'cancelled' : 'draft';
  if (now < event.registrationOpensAt) return 'upcoming';
  if (now < event.registrationClosesAt) return 'registration';
  if (now < event.startsAt) return 'closed';
  return now < event.endsAt ? 'live' : 'ended';
}

/**
 * Why this player cannot enter, or null when they can. One rule, used to answer the page and again
 * under the event's lock when they try. A guild is entered by its owner or an officer.
 */
export function entryRefusal(input: {
  readonly state: contracts.EventState;
  readonly entryKind: string;
  readonly capacity: number | null;
  readonly eligibility: contracts.EventEligibility;
  /** Entries that stand right now. */
  readonly registered: number;
  /** The status of the player's own entry (their guild's in a guild event), if there is one. */
  readonly mine: string | null;
  /** Their role in an active guild, or null. */
  readonly guildRole: string | null;
  readonly accountAgeDays: number;
  readonly played: boolean;
  readonly inviteOnly?: boolean;
  readonly code?: CodeCheck;
}): contracts.EventEntryRefusal | null {
  if (input.state !== 'registration') return 'not_open';
  // A withdrawn entry may come back; one staff removed may not.
  if (input.mine !== null && input.mine !== 'withdrawn') return 'entered';
  if (input.entryKind === 'guild') {
    if (input.guildRole === null) return 'no_guild';
    if (input.guildRole !== 'owner' && input.guildRole !== 'officer') return 'not_officer';
  }
  if (input.accountAgeDays < (input.eligibility.minAccountAgeDays ?? 0)) return 'too_new';
  if (input.eligibility.mustHavePlayed && !input.played) return 'not_played';
  if (input.capacity !== null && input.registered >= input.capacity) return 'full';
  // Last, so a code is only ever spent on an entry that is otherwise allowed.
  if (input.inviteOnly) {
    const code = input.code ?? 'none';
    if (code === 'none') return 'code_required';
    if (code !== 'ok' && code !== 'redeemed') return `code_${code}`;
  }
  return null;
}

const CONFLICTED = [403, 'FORBIDDEN', 'You are in this event. Another staff member has to run it.'] as const;

const REFUSALS: Readonly<Record<contracts.EventEntryRefusal, readonly [number, dto.ErrorCode, string]>> = {
  not_open: [409, 'CONFLICT', 'Registration is not open.'],
  entered: [409, 'CONFLICT', 'You are already in this event.'],
  no_guild: [409, 'CONFLICT', 'This is a guild event. Join or found a guild first.'],
  not_officer: [403, 'FORBIDDEN', 'Only a guild owner or officer can enter or withdraw the guild.'],
  too_new: [403, 'FORBIDDEN', 'Your account is too new for this event.'],
  not_played: [403, 'FORBIDDEN', 'Play the game once before you enter.'],
  full: [409, 'CONFLICT', 'This event is full.'],
  code_required: [403, 'FORBIDDEN', 'This event is invite-only. Enter the access code you were given.'],
  code_invalid: [403, 'FORBIDDEN', 'That access code does not open this event.'],
  code_expired: [403, 'FORBIDDEN', 'That access code has expired.'],
  code_used_up: [409, 'CONFLICT', 'That access code has been used as many times as it allows.'],
};

interface StoredPrize {
  readonly rank: number;
  readonly tickets: number;
  readonly itemId?: string;
}

function eligibilityOf(raw: unknown): contracts.EventEligibility {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const days = e['minAccountAgeDays'];
  return {
    ...(typeof days === 'number' && days > 0 ? { minAccountAgeDays: days } : {}),
    ...(e['mustHavePlayed'] === true ? { mustHavePlayed: true as const } : {}),
  };
}

/** The prize table as stored. It was validated on the way in; this only narrows the type. */
function prizesOf(raw: unknown): StoredPrize[] {
  return Array.isArray(raw) ? (raw as StoredPrize[]).filter((p) => Number.isInteger(p.rank) && Number.isInteger(p.tickets)) : [];
}

/** The board a game's plays are counted on: its unit, and the removals that also apply to its events. */
function gameBoards(gameId: string | null): { readonly unit?: string; readonly boards: readonly string[] } {
  const boards = BOARDS.filter((b) => gameId !== null && b.kind === 'players' && b.gameId?.() === gameId);
  const plays = boards.find((b) => b.periods.includes('week'));
  return { ...(plays ? { unit: plays.unit } : {}), boards: boards.map((b) => b.id) };
}

/** The UTC days a leaderboard event counts: the day it starts through the day it ends. */
function windowOf(event: Pick<EventRow, 'startsAt' | 'endsAt'>): { readonly since: Date; readonly until: Date } {
  // ponytail: plays are tallied per UTC day, so an event that starts or ends mid-day counts that
  // whole day. Staff are told to use midnight UTC; an hourly tally would lift the limit.
  return { since: event.startsAt, until: new Date(event.endsAt.getTime() - 1) };
}

const slugOf = (title: string): string =>
  title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');

const standing = (e: EventEntryRow): boolean => e.status === 'registered';
/** Players never see a draft, nor a draft that was cancelled before it was ever published. */
const hidden = (e: Pick<EventRow, 'status' | 'publishedAt'>): boolean => e.status === 'draft' || (e.status === 'cancelled' && e.publishedAt === null);
/** A bracket can only decide places 1, 2, 3, 5, 9, ...: everyone out in the same round shares one. */
const bracketPlace = (place: number): boolean => ((place - 1) & (place - 2)) === 0;
const outOf = (entries: readonly EventEntryRow[]): Set<string> => new Set(entries.filter((e) => e.status === 'forfeit' || e.status === 'disqualified').map((e) => e.id));

// ---- Timed steps: each happens once, whichever server notices first -----------------------------

/**
 * Once registration has closed, in one transaction: store every guild entry's roster, and draw a
 * bracket (seeds on the entries, the matches, the mark that it is done).
 */
async function close(platform: Platform, event: EventRow, now: Date): Promise<void> {
  await platform.repo.events.locked(event.tenantId, event.slug, async (s) => {
    if (s.event.status !== 'published') return;
    await s.storeRosters(now);
    if (s.event.format !== 'bracket' || s.event.seededAt) return;
    const order = drawOrder(s.event.id, (await s.entries()).filter(standing).map((e) => e.id));
    for (const [index, id] of order.entries()) await s.setEntry(id, { seed: index + 1 });
    await s.saveMatches(buildBracket(order));
    await s.set({ seededAt: now });
  });
}

/**
 * Take every timed step that is due: draw brackets, ask for a major event's reminder text, tell
 * entrants an event has started. Called before events are read and from the server's timer.
 */
export async function runEvents(platform: Platform, tenantId?: string): Promise<void> {
  const { repo } = platform;
  const now = platform.now();
  for (const event of await repo.events.due(now, new Date(now.getTime() + REMIND_MS), tenantId)) {
    try {
      if (event.registrationClosesAt <= now && (!event.rosteredAt || (event.format === 'bracket' && !event.seededAt))) await close(platform, event, now);
      // Each step is marked taken only in the transaction that wrote what it sends, so a pass that
      // fails halfway leaves it for the next one, which sends nothing twice.
      // Only a major event may text, and only people who are in it. The texts service still applies
      // every rule of its own (the player's consent for "event" texts, quiet hours, the budget), and
      // keeps one text per player per key, so a request made again is a no-op.
      // Only inside the window: a bracket is also due when its registration closes, long before it starts.
      const soon = event.startsAt > now && event.startsAt.getTime() - now.getTime() <= REMIND_MS;
      if (event.major && !event.remindedAt && soon) {
        await repo.events.once(event.id, 'remindedAt', now, async (players) => {
          const minutes = Math.max(1, Math.round((event.startsAt.getTime() - now.getTime()) / 60_000));
          const draft = eventStarting(event.title, (event.gameId ? getGame(event.gameId)?.name : undefined) ?? '', minutes, 'You are in.');
          for (const userId of players) {
            const asked = await platform.texts.request({ userId, ...draft, path: `/events/${event.slug}`, dedupeKey: `event:${event.id}:start`, expiresAt: event.startsAt });
            if (asked.reason === 'error') throw new Error('a reminder text could not be recorded');
          }
        });
      }
      if (!event.startedAt && event.startsAt <= now) {
        await repo.events.once(event.id, 'startedAt', now, (players, notify) => notify(players, 'event.started', { title: event.title, slug: event.slug }));
      }
    } catch (err) {
      platform.warn('a timed event step failed', err);
    }
  }
}

export function makeEventRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const read = { preHandler: platform.limit('events', 240, 60) };
  const write = { preHandler: platform.limit('event-enter', 30, 60) };
  const staff = { preHandler: platform.limit('staff-events', 120, 60) };

  /** Score and rank of every standing entry of a leaderboard event, from the day tally. */
  async function standings(event: EventRow, entries: readonly EventEntryRow[], conn?: EventSession['conn']): Promise<Map<string, { score: number; rank: number }>> {
    if (event.format !== 'leaderboard' || !event.gameId) return new Map();
    const window = windowOf(event);
    const { boards } = gameBoards(event.gameId);
    const live = entries.filter(standing);
    let scored: Array<{ id: string; key: string; score: number }>;
    if (event.entryKind === 'guild') {
      const [scores, guilds] = await Promise.all([
        repo.guilds.scores(event.tenantId, event.gameId, window.since, rewards.guild.scoreTop, rewards.guild.scoreMemberCap, {
          until: window.until, eventId: event.id, boards,
        }, conn),
        repo.guilds.byIds(live.flatMap((e) => (e.guildId ? [e.guildId] : [])), conn),
      ]);
      const active = new Map(guilds.filter((g) => g.status === 'active').map((g) => [g.id, g.slug]));
      scored = live.flatMap((e) => {
        const key = e.guildId ? active.get(e.guildId) : undefined;
        return e.guildId && key ? [{ id: e.id, key, score: scores.get(e.guildId)?.score ?? 0 }] : [];
      });
    } else {
      const ids = live.flatMap((e) => (e.userId ? [e.userId] : []));
      const [scores, keys] = await Promise.all([repo.scores.game(event.tenantId, event.gameId, window, conn), repo.scores.eligible(event.tenantId, boards, ids, conn)]);
      const byUser = new Map(scores.map((s) => [s.id, s.score]));
      scored = live.flatMap((e) => {
        const key = e.userId ? keys.get(e.userId) : undefined;
        return e.userId && key ? [{ id: e.id, key, score: byUser.get(e.userId) ?? 0 }] : [];
      });
    }
    return new Map(rank(scored).map((r) => [r.id, { score: r.score, rank: r.rank }]));
  }

  /** Prize items by id, for the ones that exist and have not been removed from the catalog. */
  async function prizeItems(events: readonly EventRow[]): Promise<Map<string, NonNullable<contracts.EventPrize['item']>>> {
    const ids = [...new Set(events.flatMap((e) => prizesOf(e.prizes).flatMap((p) => (p.itemId ? [p.itemId] : []))))];
    const items = await Promise.all(ids.map((id) => repo.economy.getItem(id)));
    return new Map(items.flatMap((i) => (i && i.status !== 'removed' ? [[i.id, { id: i.id, name: i.name, kind: i.kind as art.ItemKind, art: i.art as art.ItemArt }] as const] : [])));
  }

  function toSummary(event: EventRow, entries: number, entered: boolean, items: ReadonlyMap<string, NonNullable<contracts.EventPrize['item']>>, now: Date): contracts.EventSummary {
    const game = event.gameId ? getGame(event.gameId) : undefined;
    return {
      slug: event.slug,
      title: event.title,
      description: event.description,
      format: event.format as contracts.EventFormat,
      entryKind: event.entryKind as contracts.EventEntryKind,
      state: eventState(event, now),
      major: event.major,
      inviteOnly: event.inviteOnly,
      ...(game ? { game: { id: game.id, name: game.name } } : {}),
      registrationOpensAt: event.registrationOpensAt.toISOString(),
      registrationClosesAt: event.registrationClosesAt.toISOString(),
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
      ...(event.capacity !== null ? { capacity: event.capacity } : {}),
      entries,
      prizes: prizesOf(event.prizes)
        .map((p) => ({ rank: p.rank, tickets: p.tickets, ...(p.itemId && items.has(p.itemId) ? { item: items.get(p.itemId) as NonNullable<contracts.EventPrize['item']> } : {}) }))
        .sort((x, y) => x.rank - y.rank),
      entered,
    };
  }

  async function summaries(account: domain.Account, drafts: boolean): Promise<contracts.EventSummary[]> {
    const rows = await repo.events.list(account.tenantId, drafts);
    const [entered, items] = await Promise.all([repo.events.enteredBy(account.tenantId, account.userId, rows.map((r) => r.id)), prizeItems(rows)]);
    const now = platform.now();
    return rows.map((row) => toSummary(row, row.entries, entered.has(row.id), items, now));
  }

  /** What entering needs to know about the player that the event's lock does not cover. */
  async function playerFacts(account: domain.Account, event: EventRow, now: Date): Promise<{ accountAgeDays: number; played: boolean }> {
    const [row, games] = await Promise.all([repo.accounts.get(account.userId), repo.progress.gamesPlayed(account.userId)]);
    return {
      accountAgeDays: row ? Math.max(0, Math.floor((now.getTime() - row.joinedAt.getTime()) / DAY_MS)) : 0,
      played: event.gameId !== null && games.some((g) => g.gameId === event.gameId),
    };
  }

  // ---- Reading and checking what staff typed ---------------------------------------------------

  async function definition(input: Record<string, unknown>, tenantId: string): Promise<{ def: EventDefinition } | { error: string; reason?: string }> {
    const money = (key: string): boolean => input[key] !== undefined && input[key] !== 0;
    if (money('entryFeeCents') || money('cashPrizeCents')) {
      return { error: 'Paid entry and cash prizes are disabled. Events are free: prizes are tickets and catalog items.', reason: 'paid_events_disabled' };
    }
    const title = cleanText(input['title'], 60)?.replace(/\s+/g, ' ') ?? '';
    const description = cleanText(input['description'], 600) ?? '';
    if (title.length < 3 || slugOf(title).length < 3) return { error: 'An event needs a title of 3 to 60 characters.' };
    if (!description) return { error: 'Say what the event is: { description }.' };
    if (/[<>]/.test(title + description) || rejectName(title) === 'blocked' || rejectName(description) === 'blocked') return { error: 'That title or description is not allowed.' };
    const format = input['format'];
    const entryKind = input['entryKind'];
    if (format !== 'leaderboard' && format !== 'bracket') return { error: 'format is "leaderboard" or "bracket".' };
    if (entryKind !== 'solo' && entryKind !== 'guild') return { error: 'entryKind is "solo" or "guild".' };
    const gameId = typeof input['gameId'] === 'string' && input['gameId'] ? input['gameId'] : null;
    if (gameId !== null && !getGame(gameId)) return { error: 'Unknown game.' };
    if (gameId !== null && !campusOffers(tenantId, gameId)) return { error: 'This campus does not offer that game.' };
    if (format === 'leaderboard' && !gameBoards(gameId).unit) return { error: 'A leaderboard event needs a game whose plays are counted.' };

    const at = (key: string): Date | null => {
      const value = typeof input[key] === 'string' ? new Date(input[key]) : null;
      return value && !Number.isNaN(value.getTime()) ? value : null;
    };
    const [opens, closes, starts, ends] = [at('registrationOpensAt'), at('registrationClosesAt'), at('startsAt'), at('endsAt')];
    if (!opens || !closes || !starts || !ends) return { error: 'An event needs four times: registrationOpensAt, registrationClosesAt, startsAt, endsAt.' };
    if (!(opens < closes && closes <= starts && starts < ends)) return { error: 'Registration opens, then closes, then the event starts, then it ends.' };
    if (ends.getTime() - starts.getTime() > MAX_LENGTH_DAYS * DAY_MS) return { error: `An event runs at most ${MAX_LENGTH_DAYS} days.` };

    const most = format === 'bracket' ? MAX_BRACKET : MAX_CAPACITY;
    const rawCapacity = input['capacity'] ?? null;
    if (rawCapacity !== null && !(typeof rawCapacity === 'number' && Number.isInteger(rawCapacity) && rawCapacity >= 2 && rawCapacity <= most)) {
      return { error: `capacity is a whole number from 2 to ${most}, or empty.` };
    }
    // Every event has a ceiling: a bracket's whole draw, and a leaderboard's standings, are held in memory.
    const capacity = rawCapacity ?? most;

    const rawEligibility = (input['eligibility'] && typeof input['eligibility'] === 'object' ? input['eligibility'] : {}) as Record<string, unknown>;
    const days = rawEligibility['minAccountAgeDays'] ?? 0;
    if (!(typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= 3650)) return { error: 'minAccountAgeDays is a whole number of days.' };
    const mustHavePlayed = rawEligibility['mustHavePlayed'] === true;
    if (mustHavePlayed && gameId === null) return { error: '"Must have played" needs a game.' };

    const rawPrizes = input['prizes'] ?? [];
    if (!Array.isArray(rawPrizes) || rawPrizes.length > MAX_PRIZES) return { error: `prizes is a list of at most ${MAX_PRIZES} places.` };
    const prizes: StoredPrize[] = [];
    for (const raw of rawPrizes as unknown[]) {
      const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const place = p['rank'];
      const tickets = p['tickets'] ?? 0;
      const itemId = typeof p['itemId'] === 'string' && p['itemId'] ? p['itemId'] : undefined;
      if (!(typeof place === 'number' && Number.isInteger(place) && place >= 1 && place <= 64) || prizes.some((x) => x.rank === place)) return { error: 'Each prize names one finishing place, once.' };
      if (format === 'bracket' && !bracketPlace(place)) return { error: 'A bracket decides places 1, 2, 3, 5, 9, 17 and 33 only: everyone out in the same round shares a place.' };
      if (!(typeof tickets === 'number' && Number.isInteger(tickets) && tickets >= 0 && tickets <= MAX_PRIZE_TICKETS)) return { error: `A prize is at most ${MAX_PRIZE_TICKETS} tickets.` };
      if (tickets === 0 && !itemId) return { error: 'A prize is tickets, an item, or both.' };
      if (itemId) {
        const item = await repo.economy.getItem(itemId);
        const ours = item && (item.tenantId === null || item.tenantId === tenantId) && (item.status === 'active' || item.status === 'retired');
        if (!ours) return { error: `No catalog item "${itemId.slice(0, 40)}" to give as a prize.` };
      }
      prizes.push({ rank: place, tickets, ...(itemId ? { itemId } : {}) });
    }

    return {
      def: {
        title, description, format, entryKind, gameId,
        registrationOpensAt: opens, registrationClosesAt: closes, startsAt: starts, endsAt: ends, capacity,
        eligibility: { ...(days > 0 ? { minAccountAgeDays: days } : {}), ...(mustHavePlayed ? { mustHavePlayed: true } : {}) },
        // Where the score comes from: the day tally a game reports, or matches staff report.
        scoring: { source: format === 'leaderboard' ? 'game_days' : 'staff_reported' },
        prizes: prizes.map((p) => ({ ...p })),
        major: input['major'] === true,
        inviteOnly: input['inviteOnly'] === true,
      },
    };
  }

  // ---- Shared by the routes ----------------------------------------------------------------------

  function refuse(reply: FastifyReply, request: FastifyRequest, refusal: contracts.EventEntryRefusal): FastifyReply {
    const [status, code, message] = REFUSALS[refusal];
    return fail(reply, request, status, code, message, { reason: refusal });
  }

  /** The event at this address as this account may see it: a draft exists for staff only. */
  async function visible(request: FastifyRequest, account: domain.Account): Promise<EventRow | null> {
    const event = await repo.events.bySlug(account.tenantId, param(request, 'slug'));
    return event && (!hidden(event) || isStaff(account)) ? event : null;
  }

  /** A staff change to one event, under its lock, answered the same way everywhere. */
  async function staffChange(
    request: FastifyRequest,
    reply: FastifyReply,
    min: 'moderator' | 'admin',
    work: (s: EventSession, account: domain.Account, now: Date) => Promise<readonly [number, dto.ErrorCode, string] | Record<string, unknown>>,
  ): Promise<FastifyReply> {
    const account = requireStaff(request, reply, min);
    if (!account) return reply;
    const now = platform.now();
    const result = await repo.events.locked(account.tenantId, param(request, 'slug'), (s) => work(s, account, now));
    if (result === null) return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
    if (Array.isArray(result)) return fail(reply, request, result[0] as number, result[1] as dto.ErrorCode, result[2] as string);
    return reply.send(result);
  }

  return async (app) => {
    // ---- Players ----

    app.get('/api/v1/events', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await runEvents(platform, account.tenantId);
      const all = await summaries(account, false);
      const of = (...states: contracts.EventState[]): contracts.EventSummary[] => all.filter((e) => states.includes(e.state));
      noStore(reply);
      return reply.send({
        // Soonest first for what is coming and what is on; newest first for what is over.
        upcoming: of('upcoming', 'registration', 'closed').reverse(),
        live: of('live', 'ended').reverse(),
        past: of('completed', 'cancelled'),
      } satisfies contracts.EventsResponse);
    });

    app.get('/api/v1/events/:slug', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await runEvents(platform, account.tenantId);
      const event = await visible(request, account);
      if (!event) return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      const now = platform.now();
      const state = eventState(event, now);
      const [entries, matches, items, membership, facts] = await Promise.all([
        repo.events.entries(event.id),
        event.seededAt ? repo.events.matches(event.id) : Promise.resolve([] as EventMatchRow[]),
        prizeItems([event]),
        repo.guilds.membership(account.tenantId, account.userId),
        playerFacts(account, event, now),
      ]);
      // Live while it runs; what was frozen once results are final.
      const live = state === 'live' || state === 'ended' ? await standings(event, entries) : null;
      const [cards, guilds] = await Promise.all([
        repo.accounts.cards(entries.flatMap((e) => (e.userId ? [e.userId] : []))),
        repo.guilds.byIds([...new Set([...entries.flatMap((e) => (e.guildId ? [e.guildId] : [])), ...(membership ? [membership.guildId] : [])])]),
      ]);
      const guildOf = new Map(guilds.map((g) => [g.id, g]));
      const myGuild = membership ? guildOf.get(membership.guildId) : undefined;
      const mine = entries.find((e) => (event.entryKind === 'guild' ? membership !== null && e.guildId === membership.guildId : e.userId === account.userId));
      const staffView = isStaff(account);

      const entrants: contracts.EventEntrant[] = entries.flatMap((e) => {
        if (e.status === 'withdrawn') return [];
        const card = e.userId ? cards.get(e.userId) : undefined;
        const guild = e.guildId ? guildOf.get(e.guildId) : undefined;
        if (!card && !guild) return [];
        const result = live ? live.get(e.id) : state === 'completed' && e.rank !== null ? { rank: e.rank, score: e.score } : undefined;
        return [{
          id: e.id,
          ...(card ? { card: toCard(card) } : {}),
          ...(guild ? { guild: { slug: guild.slug, name: guild.name, ...(guild.tag ? { tag: guild.tag } : {}) } } : {}),
          status: e.status as contracts.EventEntryStatus,
          ...(e.seed !== null ? { seed: e.seed } : {}),
          ...(result && typeof result.score === 'number' ? { score: result.score } : {}),
          ...(result ? { rank: result.rank } : {}),
          ...(e.note && (staffView || e.id === mine?.id) ? { note: e.note } : {}),
        }];
      });
      const name = (e: contracts.EventEntrant): string => (e.card?.handle ?? e.guild?.name ?? '').toLowerCase();
      entrants.sort((x, y) => (x.rank ?? Infinity) - (y.rank ?? Infinity) || (x.seed ?? Infinity) - (y.seed ?? Infinity) || (name(x) < name(y) ? -1 : 1));

      const registered = entries.filter(standing).length;
      const role = myGuild?.status === 'active' ? (membership?.role ?? null) : null;
      const refusal = entryRefusal({
        state, entryKind: event.entryKind, capacity: event.capacity, eligibility: eligibilityOf(event.eligibility), registered,
        mine: mine?.status ?? null, guildRole: role, ...facts,
        inviteOnly: event.inviteOnly, code: mine?.accessCodeId ? 'redeemed' : 'none',
      });
      const officer = event.entryKind === 'solo' || role === 'owner' || role === 'officer';
      const window = event.format === 'leaderboard' ? windowOf(event) : null;
      const { unit } = gameBoards(event.gameId);
      const response: contracts.EventDetail = {
        ...toSummary(event, registered, mine?.status === 'registered', items, now),
        now: now.toISOString(),
        eligibility: eligibilityOf(event.eligibility),
        ...(window ? { window: { from: utcDay(window.since), to: utcDay(window.until) } } : {}),
        ...(window && event.entryKind === 'guild' ? { guildScoring: { top: rewards.guild.scoreTop, memberCap: rewards.guild.scoreMemberCap } } : {}),
        ...(window && unit ? { unit } : {}),
        entrants,
        ...(event.seededAt
          ? {
              bracket: {
                rounds: Math.max(0, ...matches.map((m) => m.round)),
                matches: matches.map((m) => ({
                  round: m.round, slot: m.slot, status: m.status as contracts.EventMatch['status'],
                  ...(m.entryAId ? { a: m.entryAId } : {}), ...(m.entryBId ? { b: m.entryBId } : {}), ...(m.winnerEntryId ? { winner: m.winnerEntryId } : {}),
                  ...(m.scoreA !== null ? { scoreA: m.scoreA } : {}), ...(m.scoreB !== null ? { scoreB: m.scoreB } : {}),
                })),
              },
            }
          : {}),
        ...(event.finalizedAt ? { finalizedAt: event.finalizedAt.toISOString() } : {}),
        viewer: {
          ...(mine ? { entryId: mine.id, status: mine.status as contracts.EventEntryStatus } : {}),
          canEnter: refusal === null,
          ...(refusal ? { refusal } : {}),
          canWithdraw: state === 'registration' && mine?.status === 'registered' && officer,
          ...(event.entryKind === 'guild' && myGuild && role ? { guild: { slug: myGuild.slug, name: myGuild.name, role: role as contracts.GuildRole } } : {}),
        },
      };
      noStore(reply);
      return reply.send(response);
    });

    // Guessing codes is held to a few tries per account, on top of the entry budget.
    const codeTries = platform.limit('event-code', 10, 600, (request) => (typeof body(request)['code'] === 'string' ? (request.account?.userId ?? request.ip) : null));
    app.post('/api/v1/events/:slug/enter', { preHandler: [write.preHandler, codeTries] }, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const typed = body(request)['code'];
      if (typed !== undefined && typeof typed !== 'string') return fail(reply, request, 422, 'VALIDATION_ERROR', 'code is a string.');
      const codeHash = typed ? (() => {
        const normalized = normalizeAccessCode(typed.slice(0, 40));
        return normalized ? hashAccessCode(normalized) : '';
      })() : null;
      const event = await visible(request, account);
      if (!event || hidden(event)) return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      const now = platform.now();
      const facts = await playerFacts(account, event, now);
      // Everything that can change between two requests is read again here, under the event's lock.
      const refusal = await repo.events.locked(account.tenantId, event.slug, async (s) => {
        // A stored roster or a drawn bracket takes nobody new, whatever this or another server's clock
        // said a moment ago: an entry after the rosters are stored would have nobody in it.
        if (s.event.seededAt || s.event.rosteredAt) return 'not_open' as const;
        const [entries, guild] = await Promise.all([s.entries(), s.event.entryKind === 'guild' ? s.guildOf(account.userId) : Promise.resolve(null)]);
        const mine = entries.find((e) => (guild ? e.guildId === guild.guildId : e.userId === account.userId));
        // An entry that came in with a code once comes back without one; otherwise the code given decides.
        const code = s.event.inviteOnly && !mine?.accessCodeId && codeHash !== null ? (codeHash ? await s.codeByHash(codeHash) : null) : undefined;
        const no = entryRefusal({
          state: eventState(s.event, now), entryKind: s.event.entryKind, capacity: s.event.capacity, eligibility: eligibilityOf(s.event.eligibility),
          registered: entries.filter(standing).length, mine: mine?.status ?? null, guildRole: guild?.active ? guild.role : null, ...facts,
          inviteOnly: s.event.inviteOnly, code: mine?.accessCodeId ? 'redeemed' : code === undefined ? 'none' : codeCheck(code, now),
        });
        if (no) return no;
        // Checked a moment ago under this same lock, so this cannot fail; if it ever did, nothing is written.
        if (code && !(await s.useCode(code.id, now))) return 'code_used_up' as const;
        const entryId = await s.putEntry(guild ? { guildId: guild.guildId } : { userId: account.userId }, account.userId, code?.id);
        // A guild's entry puts its whole roster in the event, so each member's entry counts.
        return guild ? await s.members(entryId) : [account.userId];
      });
      if (refusal === null) return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      if (!Array.isArray(refusal)) return refuse(reply, request, refusal);
      for (const userId of refusal) await checkAchievements(platform, account.tenantId, userId);
      return reply.status(201).send({ entered: true });
    });

    // Until registration closes. After that an entry leaves only by a staff forfeit, on the record.
    app.delete('/api/v1/events/:slug/enter', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const result = await repo.events.locked(account.tenantId, param(request, 'slug'), async (s) => {
        if (hidden(s.event)) return 'not_found' as const;
        const guild = s.event.entryKind === 'guild' ? await s.guildOf(account.userId) : null;
        const mine = (await s.entries()).find((e) => standing(e) && (s.event.entryKind === 'guild' ? guild !== null && e.guildId === guild.guildId : e.userId === account.userId));
        if (!mine) return 'not_entered' as const;
        if (eventState(s.event, now) !== 'registration' || s.event.seededAt) return 'not_open' as const;
        if (guild && guild.role !== 'owner' && guild.role !== 'officer') return 'not_officer' as const;
        await s.setEntry(mine.id, { status: 'withdrawn' });
        return 'ok' as const;
      });
      if (result === null || result === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      if (result === 'not_entered') return fail(reply, request, 404, 'NOT_FOUND', 'You are not in this event.');
      if (result === 'not_open') return fail(reply, request, 409, 'CONFLICT', 'Registration has closed. Ask staff to forfeit the entry.');
      if (result === 'not_officer') return refuse(reply, request, 'not_officer');
      return reply.send({ entered: false });
    });

    // ---- Staff: admins define an event and its prizes; moderators run it. ----

    app.get('/api/v1/staff/events', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      await runEvents(platform, account.tenantId);
      noStore(reply);
      return reply.send({
        paidEventsEnabled: PAID_EVENTS_ENABLED,
        events: await summaries(account, true),
        games: GAMES.filter((g) => campusOffers(account.tenantId, g.id)).map((g) => ({ id: g.id, name: g.name })),
      } satisfies contracts.StaffEventsResponse);
    });

    app.post('/api/v1/staff/events', staff, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const checked = await definition(body(request), account.tenantId);
      if ('error' in checked) return fail(reply, request, 422, 'VALIDATION_ERROR', checked.error, checked.reason ? { reason: checked.reason } : undefined);
      const base = slugOf(checked.def.title);
      // A title used before gets the next free address: "finals", "finals-2", ...
      for (let n = 1; n <= 20; n++) {
        const created = await repo.events.create(account.tenantId, n === 1 ? base : `${base}-${n}`, account.userId, checked.def, checked.def.title);
        if (created) return reply.status(201).send({ slug: created.slug });
      }
      return fail(reply, request, 409, 'CONFLICT', 'Too many events share that title. Pick another.');
    });

    app.patch('/api/v1/staff/events/:slug', staff, async (request, reply) => {
      const admin = requireStaff(request, reply, 'admin');
      if (!admin) return reply;
      const checked = await definition(body(request), admin.tenantId);
      if ('error' in checked) return fail(reply, request, 422, 'VALIDATION_ERROR', checked.error, checked.reason ? { reason: checked.reason } : undefined);
      return staffChange(request, reply, 'admin', async (s, account) => {
        if (s.event.status !== 'draft') return [409, 'CONFLICT', 'Only a draft can be edited.'] as const;
        await s.set(checked.def);
        await s.audit({ actorId: account.userId, action: 'event.update', targetType: 'event', targetId: s.event.id, details: { label: checked.def.title } });
        return { slug: s.event.slug };
      });
    });

    app.post('/api/v1/staff/events/:slug/publish', staff, (request, reply) =>
      staffChange(request, reply, 'admin', async (s, account, now) => {
        if (s.event.status !== 'draft') return [409, 'CONFLICT', 'Only a draft can be published.'] as const;
        if (s.event.registrationClosesAt <= now) return [409, 'CONFLICT', 'Registration would already be over. Move the times first.'] as const;
        await s.set({ status: 'published', publishedAt: now });
        await s.audit({ actorId: account.userId, action: 'event.publish', targetType: 'event', targetId: s.event.id, details: { label: s.event.title } });
        return { status: 'published' };
      }));

    app.post('/api/v1/staff/events/:slug/cancel', staff, async (request, reply) => {
      if (!requireStaff(request, reply, 'admin')) return reply;
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      return staffChange(request, reply, 'admin', async (s, account, now) => {
        if (s.event.status === 'cancelled') return { status: 'cancelled' };
        if (s.event.status === 'completed') return [409, 'CONFLICT', 'Results are final. A finished event cannot be cancelled.'] as const;
        // The roster it was cancelled with is the one its entries keep counting for.
        if (s.event.status === 'published') await s.storeRosters(now);
        const told = s.event.status === 'published' ? await playersIn(s) : [];
        await s.set({ status: 'cancelled' });
        for (const userId of told) await s.notify(userId, 'event.cancelled', { title: s.event.title, slug: s.event.slug });
        await s.audit({ actorId: account.userId, action: 'event.cancel', targetType: 'event', targetId: s.event.id, details: { label: s.event.title, reason } });
        return { status: 'cancelled' };
      });
    });

    // Forfeit and disqualify take an entry out for good; "registered" puts it back while that is still simple.
    app.post('/api/v1/staff/events/:slug/entries/:entryId', staff, async (request, reply) => {
      if (!requireStaff(request, reply)) return reply;
      const status = body(request)['status'];
      const note = cleanText(body(request)['note'], 300);
      if (status !== 'disqualified' && status !== 'forfeit' && status !== 'registered') {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'status is "disqualified", "forfeit" or "registered".');
      }
      if (!note) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { note }.');
      return staffChange(request, reply, 'moderator', async (s, account) => {
        if (await inEvent(s, account.userId)) return CONFLICTED;
        if (s.event.status !== 'published') return [409, 'CONFLICT', 'Entries change only while an event is published and not final.'] as const;
        const entries = await s.entries();
        const entry = entries.find((e) => e.id === param(request, 'entryId'));
        if (!entry || entry.status === 'withdrawn') return [404, 'NOT_FOUND', 'No such entry.'] as const;
        if (entry.status === status) return { status };
        if (status === 'registered' && s.event.seededAt) return [409, 'CONFLICT', 'The bracket is drawn. An entry cannot come back into it.'] as const;
        if (status === 'registered' && s.event.capacity !== null && entries.filter(standing).length >= s.event.capacity) return REFUSALS.full;
        await s.setEntry(entry.id, { status, note: status === 'registered' ? null : note });
        if (s.event.seededAt) {
          const out = outOf(entries);
          out.add(entry.id);
          await s.saveMatches(settle(await s.matches(), out));
        }
        const action = status === 'registered' ? 'event.reinstate' : status === 'forfeit' ? 'event.forfeit' : 'event.disqualify';
        await s.audit({ actorId: account.userId, action, targetType: 'event', targetId: s.event.id, details: { label: s.event.title, entry: entry.id, reason: note } });
        return { status };
      });
    });

    app.post('/api/v1/staff/events/:slug/matches/:round/:slot', staff, async (request, reply) => {
      if (!requireStaff(request, reply)) return reply;
      const input = body(request);
      const winner = input['winner'];
      const score = (key: string): number | undefined | null => {
        const value = input[key];
        return value === undefined ? undefined : typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : null;
      };
      const [scoreA, scoreB] = [score('scoreA'), score('scoreB')];
      const [round, slot] = [Number(param(request, 'round')), Number(param(request, 'slot'))];
      if (typeof winner !== 'string' || !winner || scoreA === null || scoreB === null || !Number.isInteger(round) || !Number.isInteger(slot)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'A result needs { winner } (an entry id) and, if kept, whole-number scores.');
      }
      return staffChange(request, reply, 'moderator', async (s, account, now) => {
        if (await inEvent(s, account.userId)) return CONFLICTED;
        if (s.event.status !== 'published' || !s.event.seededAt) return [409, 'CONFLICT', 'This bracket is not being played.'] as const;
        const next = report(await s.matches(), outOf(await s.entries()), {
          round, slot, winner, by: account.userId, at: now, ...(scoreA !== undefined ? { scoreA } : {}), ...(scoreB !== undefined ? { scoreB } : {}),
        });
        if (next === 'not_found') return [404, 'NOT_FOUND', 'No such match.'] as const;
        if (next === 'not_ready') return [409, 'CONFLICT', 'That match is not ready to be reported.'] as const;
        if (next === 'not_in_match') return [422, 'VALIDATION_ERROR', 'The winner must be one of the two entries still in that match.'] as const;
        if (next === 'too_late') return [409, 'CONFLICT', 'The next match has been reported. This result can no longer change.'] as const;
        await s.saveMatches(next);
        await s.audit({ actorId: account.userId, action: 'event.report', targetType: 'event', targetId: s.event.id, details: { label: s.event.title, round, slot, winner } });
        return { reported: true, done: bracketDone(next) };
      });
    });

    // ---- Staff: access codes of an invite-only event ----

    const toCode = (c: EventAccessCodeRow): contracts.StaffEventCode => ({
      id: c.id, maxUses: c.maxUses, uses: c.uses, expiresAt: c.expiresAt.toISOString(), createdAt: c.createdAt.toISOString(),
      ...(c.revokedAt ? { revokedAt: c.revokedAt.toISOString() } : {}),
    });

    app.get('/api/v1/staff/events/:slug/codes', staff, (request, reply) => {
      noStore(reply);
      return staffChange(request, reply, 'moderator', async (s) => ({ codes: (await s.codes()).map(toCode) }) satisfies contracts.StaffEventCodesResponse);
    });

    app.post('/api/v1/staff/events/:slug/codes', staff, async (request, reply) => {
      if (!requireStaff(request, reply)) return reply;
      const input = body(request);
      const maxUses = input['maxUses'];
      const expiresAt = typeof input['expiresAt'] === 'string' ? new Date(input['expiresAt']) : null;
      if (!(typeof maxUses === 'number' && Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= MAX_CODE_USES)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `maxUses is a whole number from 1 to ${MAX_CODE_USES}.`);
      }
      if (!expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= platform.now()) return fail(reply, request, 422, 'VALIDATION_ERROR', 'expiresAt is a time in the future.');
      noStore(reply);
      return staffChange(request, reply, 'moderator', async (s, account) => {
        if (!s.event.inviteOnly) return [409, 'CONFLICT', 'This event is open to everyone. Codes are for invite-only events.'] as const;
        if (s.event.status === 'completed' || s.event.status === 'cancelled') return [409, 'CONFLICT', 'This event is over.'] as const;
        if ((await s.codes()).length >= MAX_CODES) return [409, 'CONFLICT', `An event has at most ${MAX_CODES} codes. Give one code more uses instead.`] as const;
        const code = newAccessCode();
        const row = await s.addCode({ codeHash: hashAccessCode(normalizeAccessCode(code) as string), maxUses, expiresAt, createdByUserId: account.userId });
        // The record names the code by id: the code itself is never written down.
        await s.audit({ actorId: account.userId, action: 'event.code.create', targetType: 'event', targetId: s.event.id, details: { label: s.event.title, code: row.id, maxUses } });
        reply.status(201);
        return { ...toCode(row), code } satisfies contracts.StaffEventCodeCreated;
      });
    });

    app.post('/api/v1/staff/events/:slug/codes/:id/revoke', staff, (request, reply) =>
      staffChange(request, reply, 'moderator', async (s, account, now) => {
        const id = param(request, 'id');
        if (!(await s.codes()).some((c) => c.id === id)) return [404, 'NOT_FOUND', 'No such code.'] as const;
        // Players already in stay in: revoking stops new entries only.
        if (await s.revokeCode(id, now)) await s.audit({ actorId: account.userId, action: 'event.code.revoke', targetType: 'event', targetId: s.event.id, details: { label: s.event.title, code: id } });
        return { revoked: true };
      }));

    // Freezes ranks and pays prizes. Safe to send twice: the second finds the event completed.
    app.post('/api/v1/staff/events/:slug/finalize', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const result = await repo.events.locked(account.tenantId, param(request, 'slug'), async (s) => {
        if (s.event.status === 'completed') return { already: true, winners: [] as string[] };
        if (await inEvent(s, account.userId)) return CONFLICTED;
        if (s.event.status !== 'published') return [409, 'CONFLICT', 'Only a published event can be made final.'] as const;
        // Normally stored by the timed pass when registration closed; here in case no pass has run since.
        await s.storeRosters(now);
        const entries = await s.entries();
        const live = entries.filter(standing);
        let results: Map<string, { score: number | null; rank: number }>;
        if (s.event.format === 'bracket') {
          if (now < s.event.startsAt) return [409, 'CONFLICT', 'The event has not started yet.'] as const;
          const matches = await s.matches();
          if (!s.event.seededAt || !bracketDone(matches)) return [409, 'CONFLICT', 'The bracket is not finished: report every match first.'] as const;
          results = new Map([...bracketRanks(matches, live.map((e) => e.id))].map(([id, place]) => [id, { score: null, rank: place }]));
        } else {
          if (now < s.event.endsAt) return [409, 'CONFLICT', 'The event is not over yet.'] as const;
          // Read in this transaction, so the ranks paid are the ranks of the entries locked here.
          results = await standings(s.event, entries, s.conn);
        }
        await s.setResults(entries.map((e) => ({ id: e.id, score: results.get(e.id)?.score ?? null, rank: results.get(e.id)?.rank ?? null })));
        await s.set({ status: 'completed', finalizedAt: now });

        const prizes = new Map(prizesOf(s.event.prizes).map((p) => [p.rank, p]));
        const { boards } = gameBoards(s.event.gameId);
        // Everyone whose achievements this result can move: the winning roster and every prize-item holder.
        const winners = new Set<string>();
        let paid = 0;
        // A guild's result belongs to the members it had when registration closed.
        const rosters = new Map<string, string[]>();
        for (const entry of live) rosters.set(entry.id, entry.userId ? [entry.userId] : entry.guildId ? await s.members(entry.id) : []);
        // Every prize item, then every wallet a prize goes to, locked up front in id order, so a payout
        // cannot deadlock with another payout, a purchase or a take-down's refunds.
        const won = live.map((e) => prizes.get(results.get(e.id)?.rank ?? 0));
        await s.lockPrizes(
          won.flatMap((p) => (p?.itemId ? [p.itemId] : [])),
          live.flatMap((e, i) => ((won[i]?.tickets ?? 0) > 0 ? (rosters.get(e.id) ?? []) : [])),
        );
        for (const entry of live) {
          const place = results.get(entry.id)?.rank;
          const players = rosters.get(entry.id) ?? [];
          const prize = place !== undefined ? prizes.get(place) : undefined;
          // A member removed from the game's boards or the guilds board did not count toward the guild's score, and takes no share of its prize.
          const allowed = prize && entry.guildId && s.event.format === 'leaderboard' ? await repo.scores.eligible(s.event.tenantId, [...boards, 'guilds'], players, s.conn) : null;
          for (const userId of players) {
            if (place === 1) winners.add(userId);
            await s.notify(userId, 'event.results', { title: s.event.title, slug: s.event.slug, ...(place !== undefined ? { rank: place } : {}) });
            if (!prize || place === undefined || (allowed && !allowed.has(userId))) continue;
            if (prize.tickets > 0) {
              const entryPaid = await s.pay({
                userId, delta: prize.tickets, kind: 'event.prize', idempotencyKey: `event:${s.event.id}:${entry.id}`,
                refType: 'event', refId: s.event.id, memo: `${s.event.title}: place ${place}`,
              }, now);
              if (entryPaid.kind === 'applied') paid += entryPaid.delta;
            }
            // A prize item removed from the catalog since is not handed out; the tickets still are.
            const granted = prize.itemId ? await s.grant(userId, prize.itemId, s.event.id) : false;
            if (granted) winners.add(userId);
            if (prize.tickets > 0 || granted) await s.notify(userId, 'event.prize', { title: s.event.title, slug: s.event.slug, rank: place, tickets: prize.tickets });
          }
        }
        await s.audit({ actorId: account.userId, action: 'event.finalize', targetType: 'event', targetId: s.event.id, details: { label: s.event.title, entries: live.length, ticketsPaid: paid } });
        return { already: false, winners: [...winners] };
      });
      if (result === null) return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      if (Array.isArray(result)) return fail(reply, request, result[0] as number, result[1] as dto.ErrorCode, result[2] as string);
      const done = result as { already: boolean; winners: string[] };
      for (const userId of done.winners) await checkAchievements(platform, account.tenantId, userId);
      return reply.send({ status: 'completed', already: done.already });
    });
  };

  /** Whether this staff member is in the event, themselves or through their guild: they may not run it. */
  async function inEvent(s: EventSession, userId: string): Promise<boolean> {
    const entries = (await s.entries()).filter((e) => e.status !== 'withdrawn');
    if (entries.some((e) => e.userId === userId)) return true;
    if (s.event.entryKind !== 'guild') return false;
    // In an entered guild now, or on a roster its entry keeps (prizes follow the roster, so does this).
    const guild = await s.guildOf(userId);
    for (const e of entries) if (e.guildId && (e.guildId === guild?.guildId || (await s.members(e.id)).includes(userId))) return true;
    return false;
  }

  /** Everyone in a published event, read under its lock: each entrant, and each entered guild's members. */
  async function playersIn(s: EventSession): Promise<string[]> {
    const ids = new Set<string>();
    for (const entry of (await s.entries()).filter(standing)) {
      for (const userId of entry.userId ? [entry.userId] : entry.guildId ? await s.members(entry.id) : []) ids.add(userId);
    }
    return [...ids];
  }
}
