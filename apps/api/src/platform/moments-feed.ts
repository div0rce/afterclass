// apps/api — playable moments as the feed serves them (docs/MOMENTS.md §3, §4, docs/FEED.md §7.14).
//
//   POST /api/v1/moments/:id/try    a try at a moment. The body is the game's own (three throws, a
//                                   list of throws, or nothing). A player tries a moment once.
//
// The mix asks `momentSources` for the moments a reader may be shown, in the order they would meet
// them; the catch-up asks `heldCard` and `triedCard` for what happened to moments since. Who may be
// shown what is decided in one read (`repo.moments.open`): hide-me, blocks, under 18, load-test and
// inactive accounts are applied there for every game.
import type { FastifyPluginAsync } from 'fastify';
import { feed as feedRules, moments as rules, platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { body, fail, noStore, param, requireAccount, toCard } from './http.js';
import { factsOf, playOf, relationRead, typeOf, type MomentCtx, type MomentGame, type OpenMomentRow } from './moments.js';
import { fromApp, unknownTo } from './adults.js';
import { asReel } from './reel.js';
import { campusZone } from './streaks.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Moments of each game read for one reader, before the game says which of them they can play. */
const POOL = 30;
/** Tries one timed pass looks at, for each game that decides its own. */
const DUE = 200;
/** The counter the Feb 15 read uses (docs/ANALYTICS.md §13.1): tries and tries that beat, per campus day. */
export const MOMENT_METRIC = 'moments';
/** A mix item for a moment shown as "someone you passed" carries this after its id, so the one card a day is kept on a reload. */
export const PASSED_MARK = '~p';
export const itemOf = (momentId: string, relation: rules.Relation): string => (relation === 'passed' ? `${momentId}${PASSED_MARK}` : momentId);
export const momentOfItem = (item: string): string => (item.endsWith(PASSED_MARK) ? item.slice(0, -PASSED_MARK.length) : item);

export interface MomentSource {
  readonly item: string;
  readonly known: boolean;
  readonly card: Omit<feedRules.MomentMixCard, 'id' | 'slot'>;
}

export interface Moments {
  readonly sources: (input: { tenantId: string; reader: feedRules.Reader; now: Date; minor: boolean; inApp?: boolean; passedItems: ReadonlySet<string> }) => Promise<MomentSource[]>;
  readonly held: (input: { tenantId: string; userId: string | null; since: Date; inApp: boolean }) => Promise<rules.HeldCard | null>;
  readonly tried: (input: { tenantId: string; userId: string | null; since: Date; inApp: boolean }) => Promise<rules.TriedCard | null>;
  readonly sweep: () => Promise<void>;
  readonly routes: FastifyPluginAsync;
}

export function createMoments(platform: Platform, games: readonly MomentGame[]): Moments {
  const { repo } = platform;
  const gameOf = (row: { game: string; type: string }): MomentGame | null => games.find((g) => g.game === row.game && g.type === row.type) ?? null;

  /** A stored moment as a card, for one reader. Null when its game is not one this server plays or its row does not read. */
  async function cardsOf(rows: readonly OpenMomentRow[], reader: feedRules.Reader, passed: ReadonlySet<string>): Promise<Array<{ row: OpenMomentRow; relation: rules.Relation; card: rules.MomentCard }>> {
    const friends = [...reader.friends];
    const [owners, missed] = await Promise.all([repo.accounts.cards(rows.map((r) => r.ownerUserId)), repo.moments.missedAmong(rows.map((r) => r.id), friends)]);
    return rows.flatMap((row) => {
      const type = typeOf(row);
      const owner = owners.get(row.ownerUserId);
      if (!type || !owner || rules.wordsOf(row.game, type) === null) return [];
      const relation: rules.Relation = passed.has(row.id) ? 'passed' : reader.friends.has(row.ownerUserId) ? 'friend' : reader.crew.has(row.ownerUserId) ? 'crew' : null;
      const facts = factsOf(row);
      const tally = { tried: row.tried, beat: row.beat };
      const hook = rules.hookFor(facts, { ...tally, friendsMissed: missed.get(row.id) ?? 0 }, relation);
      // By handle only, as every feed card is (ADR-0030): a display name can be a real name.
      return [{ row, relation, card: { moment: row.id, game: row.game, type, owner: toCard({ ...owner, displayName: null }), facts, tally, relation, hook, play: playOf(row) } }];
    });
  }

  /**
   * The moments a reader may be shown, in the order they would meet them. `passedItems` are the
   * moments already sent today as "someone you passed": they stay that, and while there is one no
   * other moment is told that way, so the card cannot be used to list who a player passed
   * (docs/PASSING.md). A reader who said they are under 18 is never told about a pass.
   */
  async function sources(input: { tenantId: string; reader: feedRules.Reader; now: Date; minor: boolean; inApp?: boolean; passedItems: ReadonlySet<string> }): Promise<MomentSource[]> {
    const { tenantId, reader, now } = input;
    const userId = reader.userId;
    if (userId === null) return [];
    const ctx: MomentCtx = { platform, tenantId, userId, now, inApp: input.inApp === true };
    // What a game makes lazily, and the reader's own tries that can be decided now. Never fails the feed.
    await Promise.all(games.map((g) => g.refresh?.(ctx).catch((err: unknown) => platform.warn(`a ${g.game} moment refresh failed`, err))));
    const rows = await repo.moments.open({ tenantId, readerId: userId, now, limit: POOL });
    const playable = (await Promise.all(rows.map(async (row) => {
      const game = gameOf(row);
      return game && (!game.open || (await game.open(ctx, row).catch(() => false))) ? [row] : [];
    }))).flat();
    const passedBefore = new Set([...input.passedItems].map(momentOfItem));
    let passed: ReadonlySet<string> = new Set();
    const read = relationRead('passed');
    if (read && !input.minor && playable.length > 0) {
      const owners = await read({ tenantId, readerId: userId, ownerIds: [...new Set(playable.map((r) => r.ownerUserId))] }).catch(() => new Set<string>());
      const known = playable.filter((r) => owners.has(r.ownerUserId));
      // One card a day: the one already told today while it still holds, or else the newest moment of somebody the reader passed.
      passed = new Set((passedBefore.size > 0 ? known.filter((r) => passedBefore.has(r.id)) : known.slice(0, 1)).map((r) => r.id));
    }
    const cards = await cardsOf(playable, reader, passed);
    return rules.order(cards.map((c) => ({ ...c, id: c.row.id, game: c.row.game, hook: c.card.hook, at: c.row.createdAt })))
      .map((c) => ({ item: itemOf(c.row.id, c.relation), known: c.relation !== null, card: { kind: 'moment', ...c.card } }));
  }

  /** The owner's side: tries on the reader's newest moment that anyone tried, decided since they last caught up. */
  async function held({ tenantId, userId, since, inApp }: { tenantId: string; userId: string | null; since: Date; inApp: boolean }): Promise<rules.HeldCard | null> {
    if (userId === null) return null;
    const all = await repo.moments.heldSince({ tenantId, ownerUserId: userId, since });
    // Their own round too: an answer that changed, or the iPhone app, is not told of a game for adults (ADR-0050).
    const secret = await unknownTo(platform, all.map((h) => h.moment.game), { userId, inApp });
    const first = all.find((h) => !secret.has(h.moment.game));
    const type = first ? typeOf(first.moment) : null;
    if (!first || !type) return null;
    // Counted whoever they are; named only when the feed may name them to this reader (docs/FEED.md §4).
    const [hidden, gone, blocked, cards] = await Promise.all([
      repo.feed.hiddenAmong(first.beaters), repo.feed.goneAmong(tenantId, first.beaters), repo.social.blockedWith(userId), repo.accounts.cards(first.beaters),
    ]);
    const people = first.beaters.flatMap((id) => {
      const row = cards.get(id);
      return row && !hidden.has(id) && !gone.has(id) && !blocked.has(id) ? [toCard({ ...row, displayName: null })] : [];
    }).slice(0, feedRules.NAMED_MAX);
    return { id: `held:${first.moment.id}:${first.tried}`, kind: 'held', game: first.moment.game, type, facts: factsOf(first.moment), play: playOf(first.moment), tried: first.tried, beat: first.beat, people };
  }

  /** The challenger's side: the reader's newest try that was open and has been decided since they last caught up. */
  async function tried({ tenantId, userId, since, inApp }: { tenantId: string; userId: string | null; since: Date; inApp: boolean }): Promise<rules.TriedCard | null> {
    if (userId === null) return null;
    const all = await repo.moments.decidedSince({ tenantId, userId, since });
    const secret = await unknownTo(platform, all.map((t) => t.moment.game), { userId, inApp });
    for (const t of all.filter((a) => !secret.has(a.moment.game))) {
      const type = typeOf(t.moment);
      const owner = t.moment.ownerUserId;
      if (!type || !rules.isOutcome(t.outcome) || t.outcome === 'open') continue;
      const [hidden, gone, blocked, cards] = await Promise.all([repo.feed.hiddenAmong([owner]), repo.feed.goneAmong(tenantId, [owner]), repo.social.blockedWith(userId), repo.accounts.cards([owner])]);
      const row = cards.get(owner);
      // A card that could only name a player the feed keeps unnamed is not made.
      if (!row || hidden.has(owner) || gone.has(owner) || blocked.has(owner)) continue;
      return { id: `tried:${t.moment.id}`, kind: 'tried', game: t.moment.game, type, owner: toCard({ ...row, displayName: null }), facts: factsOf(t.moment), play: playOf(t.moment), outcome: t.outcome };
    }
    return null;
  }

  /**
   * The timed pass: tries whose own time is up are decided by their game, open tries on other moments
   * that are over are closed, and moments long over are deleted.
   */
  async function sweep(): Promise<void> {
    const now = platform.now();
    const own = games.flatMap((g) => (g.own ? [{ game: g.game, type: g.type, ...g.own }] : []));
    for (const { game, type, hours, decide } of own) {
      for (const t of await repo.moments.openTriesFrom({ game, type, takenBy: new Date(now.getTime() - hours * HOUR_MS), limit: DUE })) {
        try {
          const outcome = await decide(platform, t, now);
          if (outcome) await repo.moments.settle({ momentId: t.moment.id, userId: t.userId, outcome, now });
        } catch (err) {
          platform.warn(`a ${game} try was not decided`, err);
        }
      }
    }
    await repo.moments.lapse(now, own.map((g) => `${g.game}/${g.type}`));
    await repo.moments.sweep(new Date(now.getTime() - rules.KEEP_DAYS * DAY_MS));
  }

  const routes: FastifyPluginAsync = async (app) => {
    const write = { preHandler: platform.limit('moment-try', 30, 60) };
    app.post('/api/v1/moments/:id/try', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { tenantId, userId } = account;
      const now = platform.now();
      const ctx: MomentCtx = { platform, tenantId, userId, now, inApp: fromApp(request) };
      // The same read the feed uses: a moment this player may not be shown cannot be tried by its id either.
      const row = (await repo.moments.open({ tenantId, readerId: userId, now, limit: 1, id: param(request, 'id') }))[0];
      const game = row ? gameOf(row) : null;
      if (!row || !game) return fail(reply, request, 404, 'NOT_FOUND', 'That one is gone, or you have had your try.');
      const attempt = game.parse(body(request), row);
      if (attempt === null) return fail(reply, request, 422, 'VALIDATION_ERROR', "That isn't a try at this one.");
      if (game.open && !(await game.open(ctx, row))) return fail(reply, request, 409, 'CONFLICT', "This one can't be played right now.");
      // The try is taken before it is judged, so two requests at once are one try.
      if (!(await repo.moments.tryOnce({ momentId: row.id, userId, outcome: 'open', now }))) return fail(reply, request, 409, 'CONFLICT', 'You have had your try at this one.');
      let verdict;
      try {
        verdict = await game.judge(ctx, row, attempt);
      } catch (err) {
        await repo.moments.untry({ momentId: row.id, userId });
        throw err;
      }
      if ('gone' in verdict) {
        // Nothing was played, so the try is given back.
        await repo.moments.untry({ momentId: row.id, userId });
        return fail(reply, request, 409, 'CONFLICT', verdict.gone);
      }
      if (verdict.outcome !== 'open') await repo.moments.settle({ momentId: row.id, userId, outcome: verdict.outcome, now });
      if (!(await repo.accounts.isSynthetic(userId))) {
        const day = contracts.localDay(now, campusZone(tenantId));
        const count = (key: string): Promise<unknown> => repo.growth.count(day, tenantId, MOMENT_METRIC, key).catch((err: unknown) => platform.warn('a moment counter failed', err));
        await count(`${row.game}.tried`);
        if (verdict.outcome === 'beat') await count(`${row.game}.beat`);
      }
      noStore(reply);
      const tally = await repo.moments.tally(row.id);
      // The app is sent the words of it too (docs/FEED.md §12).
      const type = typeOf(row);
      const owner = asReel(request) && verdict.outcome !== 'open' && type ? (await repo.accounts.cards([row.ownerUserId])).get(row.ownerUserId) : undefined;
      const told = owner && type && verdict.outcome !== 'open' ? feedRules.momentTold({ game: row.game, type, owner: toCard({ ...owner, displayName: null }) }, verdict.outcome, tally) : null;
      return reply.send({ outcome: verdict.outcome, tally, ...(verdict.reveal ? { reveal: verdict.reveal } : {}), ...(told ? { told } : {}) } satisfies rules.TryResponse & { told?: feedRules.Told });
    });
  };

  return { sources, held, tried, sweep, routes };
}
