// apps/api — the feed (docs/FEED.md): what happened on a campus since the reader last looked.
//
// The feed is public to a campus (ADR-0030): a signed-in player of that campus, or a visitor who
// names it, reads the same events by handle. What differs per reader is the order (their own news,
// then friends, then their guild) and who is left out (anyone they have a block with). A player who
// turned on "hide me" is named on nobody's feed. Every card is folded from stored rows.
import type { FastifyPluginAsync } from 'fastify';
import { feed as rules, platform as contracts, type art } from '@quad/core';
import { getTenantBySlug } from '@quad/config';
import type { FeedEventRow } from '@quad/db';
import type { Platform } from './platform.js';
import { fromApp } from './adults.js';
import { addedCard, fitStored, storedCards, type StoredInput } from './feed-stored.js';
import type { Moments } from './moments-feed.js';
import { dailyOpen, type DailyGame } from './daily.js';
import { sponsorDay, sponsoredFor } from './feed-sponsor.js';
import { body, fail, noStore, query, requireAccount, toCard } from './http.js';
import { campusZone } from './streaks.js';
import { asReel, reelContext } from './reel.js';
import { roundsFor } from './rounds.js';

/** The counter the hit bar reads (docs/ANALYTICS.md §13.1): feed opened and caught up, per campus day. */
export const FEED_METRIC = 'feed';
/** Events read for one catch-up. A week of a pilot campus is far below it; past it the oldest are left out. */
const READ_LIMIT = 500;

const asEvent = (row: FeedEventRow): rules.FeedEvent | null =>
  rules.isKind(row.kind) ? { id: row.id, kind: row.kind, at: row.at, actorId: row.actorUserId, subjectId: row.subjectUserId, ref: row.ref } : null;

export const asFeedEvent = asEvent;

/** Who the reader is to everyone else: their friends and the players in their guild. */
export async function readerOf(platform: Platform, userId: string | null, tenantId: string): Promise<rules.Reader> {
  if (userId === null) return rules.STRANGER;
  const [friends, crew] = await Promise.all([platform.repo.social.friendIds(tenantId, userId), platform.repo.feed.crewOf(userId)]);
  return { userId, friends: new Set(friends), crew: new Set(crew) };
}

const quickPeople = rules.foldPeople;

/** Players the rows mark as counted and never named: they said they are under 18 (docs/FEED.md §4). */
export function silentIn(rows: Iterable<FeedEventRow>): Set<string> {
  const silent = new Set<string>();
  for (const row of rows) {
    if (row.actorMinor) silent.add(row.actorUserId);
    if (row.subjectMinor && row.subjectUserId) silent.add(row.subjectUserId);
  }
  return silent;
}

/** The cards for folded news, in the folds' order. A fold whose people or drop are gone gives no card. */
export async function newsCards(platform: Platform, tenantId: string, folds: readonly rules.Fold[], byId: ReadonlyMap<string, FeedEventRow>, readerId: string | null = null): Promise<rules.NewsCard[]> {
  const { repo } = platform;
  const silent = silentIn(byId.values());
  const named = (ids: readonly string[]): string[] => ids.filter((id) => !silent.has(id)).slice(0, rules.NAMED_MAX);
  const people = new Set<string>();
  for (const f of folds) {
    if (f.kind === 'quick.won') {
      for (const id of named(quickPeople(f, readerId))) people.add(id);
      continue;
    }
    if (f.kind !== 'knockout.rps') {
      for (const id of named(f.events.map((e) => e.actorId))) people.add(id);
      continue;
    }
    const newest = f.events[0] as rules.FeedEvent;
    people.add(newest.actorId);
    if (newest.subjectId) people.add(newest.subjectId);
  }
  const cards = await repo.accounts.cards([...people]);
  // The feed names players by handle only (ADR-0030): a display name can be a real name, so it is never sent.
  const card = (id: string): contracts.PlayerCard | null => {
    const row = cards.get(id);
    return row ? toCard({ ...row, displayName: null }) : null;
  };
  const out: rules.NewsCard[] = [];
  for (const f of folds) {
    const newest = f.events[0] as rules.FeedEvent;
    const base = { id: `${f.kind}:${f.ref}:${f.closeness}:${newest.id}`, at: f.at.toISOString(), closeness: f.closeness };
    if (f.kind === 'knockout.rps') {
      const winner = card(newest.actorId);
      const loser = newest.subjectId ? card(newest.subjectId) : null;
      if (winner && loser) out.push({ ...base, kind: f.kind, winner, loser, round: byId.get(newest.id)?.round ?? 1 });
      continue;
    }
    if (f.kind === 'quick.won') {
      const everyone = quickPeople(f, readerId);
      const met = named(everyone).flatMap((id) => card(id) ?? []);
      if (met.length === 0) continue;
      const mine = f.closeness === 'you' && readerId !== null;
      const won = f.events.filter((e) => e.actorId === readerId).length;
      out.push({ ...base, kind: f.kind, day: f.ref, people: met, count: everyone.length, matches: f.events.length, you: mine ? { won, lost: f.events.length - won } : null });
      continue;
    }
    const shown = named(f.events.map((e) => e.actorId)).flatMap((id) => card(id) ?? []);
    if (shown.length === 0) continue;
    if (f.kind === 'daily.finished') {
      out.push({ ...base, kind: f.kind, day: f.ref, people: shown, count: f.events.length });
    } else {
      const drop = await repo.drops.byId(tenantId, f.ref);
      if (!drop) continue;
      const item = await repo.economy.getItem(drop.itemId);
      out.push({ ...base, kind: f.kind, drop: { name: drop.name, item: item ? { name: item.name, art: item.art as art.ItemArt } : null }, people: shown, count: f.events.length });
    }
  }
  return out;
}

/**
 * How a settled campus day split on its opinion prompt, with the upvotes each answer has had since and
 * the reader's own. Null when the day is not settled, had no opinion prompt or nobody gave a listed answer.
 */
export async function saidOf(platform: Platform, tenantId: string, day: string, today: string, userId: string | null): Promise<rules.SaidCard | null> {
  return (await saidWith(platform, tenantId, day, today, userId))?.card ?? null;
}

/** The split card with how evenly the campus answered, measured over every answer and not only the ones the card shows. */
export async function saidWith(platform: Platform, tenantId: string, day: string, today: string, userId: string | null, mine?: ReadonlyMap<string, string>): Promise<{ card: rules.SaidCard; even: number } | null> {
  const { repo } = platform;
  const dayRow = await repo.daily.openDay(tenantId, day, false);
  const opinion = dayRow?.settledAt ? dayRow.prompts.find((p) => p.kind === 'opinion') : undefined;
  if (!opinion) return null;
  const [counts, votes, own] = await Promise.all([repo.daily.counts(tenantId, day), repo.daily.votes(tenantId, day), mine ?? (userId ? repo.daily.myVotes(tenantId, userId, [day]) : null)]);
  const field = counts.get(opinion.id);
  if (!field || field.players === 0) return null;
  const split = opinion.answers
    .flatMap((a) => ((field.answers.get(a.id) ?? 0) > 0 ? [{ id: a.id, answer: a.label, count: field.answers.get(a.id) as number, votes: votes.get(a.id) ?? 0 }] : []))
    .sort((a, b) => b.count - a.count || a.answer.localeCompare(b.answer));
  if (split.length === 0) return null;
  const yesterday = day === new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const card: rules.SaidCard = { id: `said:${day}`, kind: 'said', day, yesterday, prompt: opinion.text, players: field.players, split: split.slice(0, rules.SAID_MAX), more: Math.max(0, split.length - rules.SAID_MAX), mine: own?.get(day) ?? null };
  return { card, even: rules.evenness(split.map((r) => r.count)) };
}

export function makeFeedRoutes(platform: Platform, game: DailyGame, moments?: Pick<Moments, 'held' | 'tried'>): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('feed', 120, 60) };
  const write = { preHandler: platform.limit('feed-write', 60, 60) };

  async function today(tenantId: string, userId: string | null, now: Date): Promise<rules.TodayCard> {
    const day = contracts.localDay(now, campusZone(tenantId));
    // A day the prompt bank could not fill has no game: the card never says five are up when they are not.
    const open = await game.isUp(tenantId, day);
    if (userId === null) return { id: 'today', kind: 'today', daily: open ? 'open' : 'off', streak: 0, result: null };
    const [mine, streak] = await Promise.all([open ? game.resultOn(tenantId, userId, day) : null, repo.streaks.get(userId)]);
    return {
      id: 'today', kind: 'today', daily: !open ? 'off' : mine ? 'done' : 'open', streak: contracts.viewStreak(streak, day, platform.rewards.retention).current,
      result: mine ? { score: mine.score, points: mine.answers.map((a) => a.points) } : null,
    };
  }

  const stored = storedCards(platform);

  /**
   * The latest settled day: the reader's own game on the full count, an answer of theirs that was
   * added late, who said the same as them, and how the campus split on that day's opinion prompt.
   * Each is left out when there is nothing stored to draw it from.
   */
  async function settled(input: StoredInput): Promise<{ yours: rules.YoursCard[]; said: rules.SaidCard | null }> {
    const { tenantId, userId, now } = input;
    const none = { yours: [], said: null };
    if (!dailyOpen(tenantId)) return none;
    const today = contracts.localDay(now, campusZone(tenantId));
    const day = await repo.daily.lastSettled(tenantId, today);
    // Older than the catch-up's window: it is not news any more.
    if (!day || Date.parse(`${day}T00:00:00Z`) < now.getTime() - (rules.WINDOW_DAYS + 1) * 86_400_000) return none;
    const yesterday = day === new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const [mine, said] = await Promise.all([userId ? game.resultOn(tenantId, userId, day) : null, saidOf(platform, tenantId, day, today, userId)]);
    const yours: rules.YoursCard[] = [];
    if (mine?.settled) {
      // Friends who played that day, the load-test and blocked left out as on every board.
      const [pool, friendIds, blocked] = userId ? await Promise.all([repo.daily.scores(tenantId, day), repo.social.friendIds(tenantId, userId), repo.social.blockedWith(userId)]) : [[], [], new Set<string>()];
      const friends = new Set(friendIds);
      const others = pool.filter((r) => friends.has(r.id) && !blocked.has(r.id)).map((r) => r.score);
      yours.push({ id: `settled:${day}`, kind: 'settled', day, yesterday, score: mine.score, points: mine.answers.map((a) => a.points), players: mine.players, rank: mine.rank ?? null, topPercent: mine.topPercent ?? null, rare: rules.rarestAnswer(mine.answers), friends: rules.friendsBeaten(mine.score, others) });
      const added = addedCard(day, yesterday, mine.answers);
      if (added) yours.push(added);
      // Its own catch: a failed read of who agreed must not take the reader's result with it.
      const same = await stored.shared(input, day, yesterday).catch(() => null);
      if (same) yours.push(same);
    }
    return { yours, said };
  }

  /** Every stored card for this reader, yours first, cut to what the cap leaves beside the news. */
  async function storedFor(input: StoredInput): Promise<rules.StoredCard[]> {
    // One reader's cards are read side by side; a card whose read fails is left out, never the feed.
    const safe = <T>(what: string, p: Promise<T>, empty: T): Promise<T> => p.catch((err: unknown) => {
      platform.warn(`a feed card was left out: ${what}`, err);
      return empty;
    });
    const [day, mine, went, land, wall, crew, term, week, hunted, night, voted, showpiece, next, notes, theirs] = await Promise.all([
      settled(input),
      safe('held', moments?.held(input) ?? Promise.resolve(null), null),
      safe('tried', moments?.tried(input) ?? Promise.resolve(null), null),
      safe('territory', stored.territory(input), null),
      safe('stamped', stored.stamped(input), null),
      safe('standing', stored.standing(input), null),
      safe('wrapped', stored.wrapped(input), null),
      safe('result', stored.result(input), null),
      safe('hunt', stored.hunt(input), null),
      safe('blackout', stored.dark(input), null),
      safe('bracket', stored.bracket(input), null),
      safe('roomweek', stored.roomWeek(input), null),
      safe('event', stored.event(input), null),
      safe('notes', stored.notes(input), []),
      safe('club', stored.club(input), []),
    ]);
    const [own, ...rest] = day.yours;
    const yours: rules.YoursCard[] = [...(own ? [own] : []), ...(mine ? [mine] : []), ...(went ? [went] : []), ...(land ? [land] : []), ...(wall ? [wall] : []), ...rest, ...(crew ? [crew] : []), ...(term ? [term] : [])];
    const campus: rules.CampusCard[] = [...theirs, ...(night ? [night] : []), ...(day.said ? [day.said] : []), ...(week ? [week] : []), ...(hunted ? [hunted] : []), ...(voted ? [voted] : []), ...(showpiece ? [showpiece] : []), ...(next ? [next] : []), ...notes];
    return fitStored(yours, campus);
  }

  return async (app) => {
    app.get('/api/v1/feed', read, async (request, reply) => {
      const account = request.account ?? null;
      const named = typeof query(request)['campus'] === 'string' ? getTenantBySlug(query(request)['campus'] as string) : undefined;
      // There is no default campus: a visitor's feed is the campus of the site they are on or the one they name.
      const tenantId = account?.tenantId ?? request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
      if (!tenantId) return fail(reply, request, 404, 'NOT_FOUND', 'Name a campus to read its feed.');
      const now = platform.now();
      const userId = account?.userId ?? null;
      const prefs = userId ? await repo.feed.prefs(userId) : null;
      const from = rules.since(prefs?.seenAt ?? null, now);
      const reader = await readerOf(platform, userId, tenantId);
      const [rows, first, daily] = await Promise.all([
        repo.feed.recent({ tenantId, since: from, until: now, readerId: userId, limit: READ_LIMIT, dropDelayMs: rules.DROP_DELAY_MS }),
        today(tenantId, userId, now),
        storedFor({ tenantId, userId, reader, since: from, now, inApp: fromApp(request) }),
      ]);
      const byId = new Map(rows.map((r) => [r.id, r]));
      // The cap counts every card: today, the stored cards, then the news.
      const folds = rules.catchUp(rows.flatMap((r) => asEvent(r) ?? []), reader, now, rules.CATCH_UP_MAX - 1 - daily.length, silentIn(rows));

      const out: rules.FeedCard[] = [first, ...daily, ...(await newsCards(platform, tenantId, folds, byId, userId))];
      if (userId === null || !(await repo.accounts.isSynthetic(userId))) {
        await repo.growth.count(contracts.localDay(now, campusZone(tenantId)), tenantId, FEED_METRIC, 'opened').catch((err: unknown) => platform.warn('a feed counter failed', err));
      }
      // The catch-up's sponsor slot (§11): outside the cards and their cap, only for a signed-in reader, and
      // only when the catch-up is long enough to have a fourth slot.
      const sponsored = account && rules.catchUpPlace(out.length) !== null ? await sponsoredFor(platform, account, rules.CATCH_UP_SPOT, await sponsorDay(platform, account, now), now) : null;
      noStore(reply);
      const rounds = await roundsFor(platform, { tenantId, userId, inApp: fromApp(request), fresh: prefs?.seenAt == null }, contracts.localDay(now, campusZone(tenantId)));
      const feed = {
        cards: out, rounds, since: from.toISOString(), until: now.toISOString(), hidden: prefs ? prefs.hidden : null, tailor: prefs ? prefs.tailor : null,
        ...(sponsored ? { sponsored } : {}),
      } satisfies rules.FeedResponse;
      if (!asReel(request)) return reply.send(feed);
      const { ctx, week } = reelContext(request, tenantId, now);
      return reply.send(rules.reelOf(feed, week, ctx));
    });

    // The reader reached "You're caught up": the next catch-up starts here.
    app.post('/api/v1/feed/seen', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      // The reader caught up with the feed they were sent, not with whatever happened since it loaded.
      const raw = body(request)['until'];
      const sent = typeof raw === 'string' ? Date.parse(raw) : NaN;
      if (raw !== undefined && Number.isNaN(sent)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'until is the time the feed gave.');
      await repo.feed.seen(account.userId, new Date(Math.min(now.getTime(), Number.isNaN(sent) ? now.getTime() : sent)), now);
      if (!(await repo.accounts.isSynthetic(account.userId))) await repo.growth.count(contracts.localDay(now, campusZone(account.tenantId)), account.tenantId, FEED_METRIC, 'caught_up');
      return reply.status(204).send();
    });

    // An upvote on a settled split: one answer for each day, and the first one stands.
    app.post('/api/v1/feed/said', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { day, answer } = body(request);
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`)) || typeof answer !== 'string' || answer.length === 0 || answer.length > 64) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'day is a campus day and answer is one of its answers.');
      }
      const { tenantId, userId } = account;
      const today = contracts.localDay(platform.now(), campusZone(tenantId));
      const card = dailyOpen(tenantId) ? await saidOf(platform, tenantId, day, today, userId) : null;
      // Only an answer the card shows can be upvoted: the server decides what is on the card.
      if (!card?.split.some((row) => row.id === answer)) return fail(reply, request, 404, 'NOT_FOUND', 'No such answer on a settled day.');
      const mine = card.mine ?? (await repo.daily.vote(tenantId, day, userId, answer));
      const votes = await repo.daily.votes(tenantId, day);
      const split = card.split.map((row) => ({ ...row, votes: votes.get(row.id) ?? 0 }));
      const backed = asReel(request) ? rules.backedLine(split, mine) : null;
      return reply.send({ day, mine, split, ...(backed ? { told: { line: card.prompt, sub: backed } } : {}) } satisfies rules.SaidVote & { told?: rules.Told });
    });

    // "Hide me from the feed": on, no card on anyone's feed names this player. They are still counted and ranked.
    // "Don't tailor my feed": off, the mix below the line reads the campus's counts and not this player's.
    app.get('/api/v1/feed/me', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = await repo.feed.prefs(account.userId);
      noStore(reply);
      return reply.send({ hidden: now.hidden, tailor: now.tailor } satisfies rules.FeedPrefs);
    });

    app.put('/api/v1/feed/me', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { hidden, tailor } = body(request);
      const bad = (v: unknown): boolean => v !== undefined && typeof v !== 'boolean';
      if (bad(hidden) || bad(tailor) || (hidden === undefined && tailor === undefined)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'hidden and tailor are each true or false.');
      }
      if (typeof hidden === 'boolean') await repo.feed.setHidden(account.userId, hidden);
      if (typeof tailor === 'boolean') await repo.feed.setTailor(account.userId, tailor);
      const now = await repo.feed.prefs(account.userId);
      return reply.send({ hidden: now.hidden, tailor: now.tailor } satisfies rules.FeedPrefs);
    });
  };
}
