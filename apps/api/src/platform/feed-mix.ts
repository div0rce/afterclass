// apps/api — the feed's endless mix (docs/FEED.md §7): the cards below "You're caught up".
//
//   GET  /api/v1/feed/mix            the next cards for the signed-in player's campus day. `?from=<slot>`
//                                    carries on from a slot; without it the mix starts at the first card
//                                    of today the player has not seen.
//   POST /api/v1/feed/mix/:id        what the player did with one card: time on screen, done, "show less".
//   POST /api/v1/feed/reset          "Reset my feed": every "show less" is lifted.
//
// A slot of a player's campus day is filled once and stored, so a page that loads again gets the same
// cards and nothing is reshuffled. Which kind fills a slot is `pickSlot` in @quad/core; this file reads
// the facts it decides from and builds the card. Every card is something that exists now: a board the
// player is on, a guild with a seat, news that happened. When nothing is left the mix says so.
import type { FastifyPluginAsync } from 'fastify';
import { cooldown, feed as rules, moments as momentRules, platform as contracts, quick, turns as turnRules } from '@quad/core';
import { campusOffers, currentGame } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { FeedEventRow, FeedShowRow } from '@quad/db';
import type { Platform } from './platform.js';
import { asFeedEvent, newsCards, readerOf, saidWith, silentIn } from './feed.js';
import { storedCards } from './feed-stored.js';
import { PASSED_MARK, type Moments } from './moments-feed.js';
import { dailyOpen } from './daily.js';
import { sponsorDay, sponsoredFor } from './feed-sponsor.js';
import { body, fail, intParam, noStore, param, query, requireAccount, toCard, weekStart } from './http.js';
import { guildSummaries } from './guilds.js';
import { feedArm } from './judge.js';
import { quickPerDay } from './quick.js';
import { rank } from './ranking.js';
import { describe, weekBoards, type Board } from './scores.js';
import { fromApp, unknownTo } from './adults.js';
import { asReel, reelContext } from './reel.js';
import { roundsFor } from './rounds.js';
import { campusZone } from './streaks.js';
import { turnsFor, worthACard } from './turns.js';

const DAY_MS = 86_400_000;
/** The counter the Feb 15 read uses (docs/ANALYTICS.md §13.1): mix cards seen and done, per campus day. */
export const MIX_METRIC = 'feed_mix';
/** How "show less" of one game is stored, beside the kinds. */
const LESS_GAME = 'game:';
/** Guilds considered for one crew card. */
const CREW_POOL = 20;
/** A settled split can be voted on from the mix for this many days. */
const SAID_DAYS = 14;
/** Of those, the newest days not voted on that one page reads. */
const SAID_LOOK = 4;
/** News read for "Earlier this week". */
const EARLIER_LIMIT = 300;

const hourIn = (at: Date, timeZone: string): number =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: 'numeric' }).format(at));

const learnFromDay = (n: number): string | null => {
  const s = String(Math.trunc(n));
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
};

/** The timed pass: what players were shown more than SHOWN_KEEP_DAYS ago is deleted. */
export async function sweepFeed(platform: Platform): Promise<void> {
  const now = platform.now();
  await platform.repo.feed.sweep(new Date(now.getTime() - rules.SHOWN_KEEP_DAYS * DAY_MS), now);
}

/** One thing a slot could show, with what is needed to build its card. `game`: the one it is about, when it is about one. */
type Source = { readonly game?: string } & (
  | { kind: 'pixel'; item: string; known: false }
  | { kind: 'board'; item: string; known: boolean; card: Omit<rules.BoardMixCard, 'id' | 'slot'> }
  | { kind: 'earlier'; item: string; known: boolean; card: Omit<rules.EarlierMixCard, 'id' | 'slot'> }
  // One kind in the mix, two cards: a guild with a seat, or an event coming up.
  | { kind: 'crew'; item: string; known: false; card: Omit<rules.CrewMixCard, 'id' | 'slot'> | Omit<rules.EventMixCard, 'id' | 'slot'> }
  | { kind: 'said'; item: string; known: false; card: Omit<rules.SaidMixCard, 'id' | 'slot'> }
  | { kind: 'call'; item: string; known: false; card: Omit<rules.CallMixCard, 'id' | 'slot'> }
  | { kind: 'hint'; item: string; known: false; card: Omit<rules.HintMixCard, 'id' | 'slot'> }
  | { kind: 'room'; item: string; known: true; card: Omit<rules.RoomMixCard, 'id' | 'slot'> }
  | { kind: 'moment'; item: string; known: boolean; card: Omit<rules.MomentMixCard, 'id' | 'slot'> }
  | { kind: 'game'; item: string; known: false; card: Omit<rules.GameMixCard, 'id' | 'slot'> });

export function makeFeedMixRoutes(platform: Platform, moments?: Pick<Moments, 'sources'>): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('feed-mix', 120, 60) };
  const write = { preHandler: platform.limit('feed-mix-write', 240, 60) };

  /** "Your pixel is ready": Quad is open at the campus and the longest cooldown has passed since the last pixel. */
  async function pixelReady(tenantId: string, userId: string, now: Date): Promise<boolean> {
    const quad = withStatus(loadGames(), now.getTime()).find((g) => g.id === 'quad');
    if (!(quad?.playable ?? false) || !campusOffers(tenantId, 'quad')) return false;
    // An ended game stays open to look at. A pixel is only ready when there is a canvas that takes one.
    if (!(await platform.quad.findCurrentCanvas(tenantId))) return false;
    const { lastPlacedAt } = await repo.decisions.observeHome({ tenantId, userId });
    return lastPlacedAt === null || now.getTime() - lastPlacedAt.getTime() >= cooldown.COOLDOWN_MAX_MINUTES * 60_000;
  }

  /**
   * The reader's place on each game's board of the week (docs/FEED.md §7.16), the closest race first: the
   * gap against the score it is a gap in, since a point of one game is not a point of another.
   */
  async function boardMoments(tenantId: string, reader: rules.Reader, now: Date, inApp: boolean): Promise<Source[]> {
    if (reader.userId === null) return [];
    const boards = weekBoards().filter((b) => campusOffers(tenantId, b.gameId?.() ?? ''));
    const secret = await unknownTo(platform, boards.map((b) => b.gameId?.() ?? ''), { userId: reader.userId, inApp });
    const found = await Promise.all(boards.filter((b) => !secret.has(b.gameId?.() ?? '')).map((b) => boardMoment(tenantId, reader, now, b, inApp)));
    const near = (s: Extract<Source, { kind: 'board' }>): number => s.card.gap / Math.max(1, s.card.score);
    return found.flatMap((s) => (s ? [s] : [])).sort((a, b) => near(a) - near(b) || (a.item < b.item ? -1 : 1));
  }

  /** The reader's place on one board of the week and the player next to them, when both may be named. */
  async function boardMoment(tenantId: string, reader: rules.Reader, now: Date, board: Board, inApp: boolean): Promise<Extract<Source, { kind: 'board' }> | null> {
    const userId = reader.userId as string;
    const all = await board.scores(platform, tenantId, 'week');
    // Nobody reads who may be on a board they are not on themselves.
    if (!all.some((r) => r.id === userId)) return null;
    const keys = await repo.scores.eligible(tenantId, board.id, all.map((r) => r.id));
    const ranked = rank(all.flatMap((r) => {
      const key = keys.get(r.id);
      return key ? [{ ...r, key }] : [];
    }));
    const at = ranked.findIndex((r) => r.id === userId);
    const own = ranked[at];
    if (!own) return null;
    // The next one up; for the leader, the next one down. Nobody the reader has a block with, nobody hidden.
    const others = at > 0 ? ranked.slice(0, at).reverse() : ranked.slice(1);
    const [blocked, hidden] = await Promise.all([repo.social.blockedWith(userId), repo.feed.hiddenAmong(others.slice(0, 20).map((r) => r.id))]);
    const other = others.slice(0, 20).find((r) => !blocked.has(r.id) && !hidden.has(r.id));
    if (!other) return null;
    const row = (await repo.accounts.cards([other.id])).get(other.id);
    if (!row) return null;
    // By handle only, as every feed card is (ADR-0030): a display name can be a real name.
    return {
      kind: 'board', game: board.gameId?.() as string, item: `${board.id}:${weekStart(now, campusZone(tenantId)).toISOString().slice(0, 10)}`, known: reader.friends.has(other.id) || reader.crew.has(other.id),
      card: { kind: 'board', board: { id: board.id, name: describe(board, inApp).name, unit: board.unit }, rank: own.rank, score: own.score, gap: Math.abs(other.score - own.score), ahead: at === 0, other: toCard({ ...row, displayName: null }) },
    };
  }

  /**
   * The reader's own next step in each open game (docs/FEED.md §7.15), one card a game a day. A game whose
   * card they passed over on several days lately rests, and so does one they asked to see less of; a player
   * who is waited for in a camp is told all the same.
   */
  async function steps(tenantId: string, userId: string, day: string, now: Date, inApp: boolean, history: readonly FeedShowRow[], less: ReadonlySet<string>): Promise<Source[]> {
    const own = history.filter((h) => h.kind === 'game' && h.game !== null);
    return (await turnsFor(platform, { tenantId, userId, now, inApp }))
      .filter((t) => worthACard(t) && (t.turn.kind === 'camp' || (!less.has(t.game)
        && !turnRules.resting(own.filter((h) => h.game === t.game).map((h) => ({ day: h.day, shown: h.shownAt !== null, done: h.doneAt !== null })), day))))
      .map(({ game, name, tagline, path, turn }): Source => {
        const step = { game, name, tagline, path, turn };
        return { kind: 'game', game, item: `${game}:${day}`, known: false, card: { kind: 'game', ...step, words: turnRules.wordsOf(step, campusZone(tenantId)) } };
      });
  }

  /** News from before the catch-up's window, newest and nearest first, as cards. */
  async function earlier(tenantId: string, reader: rules.Reader, seenAt: Date | null, now: Date): Promise<Source[]> {
    const until = rules.since(seenAt, now);
    const since = new Date(now.getTime() - rules.WINDOW_DAYS * 2 * DAY_MS);
    if (until.getTime() <= since.getTime()) return [];
    const rows = await repo.feed.recent({ tenantId, since, until, readerId: reader.userId, limit: EARLIER_LIMIT });
    const byId = new Map<string, FeedEventRow>(rows.map((r) => [r.id, r]));
    const folds = rules.catchUp(rows.flatMap((r) => asFeedEvent(r) ?? []), reader, now, CREW_POOL, silentIn(rows));
    const cards = await newsCards(platform, tenantId, folds, byId, reader.userId);
    return cards.map((news) => ({ kind: 'earlier', item: news.id, known: news.closeness === 'friend' || news.closeness === 'crew', card: { kind: 'earlier', news } }));
  }

  /** Guilds with an open seat, for a reader who is in none. */
  async function crews(tenantId: string, userId: string, now: Date): Promise<Source[]> {
    if (await repo.guilds.membership(tenantId, userId)) return [];
    const { maxMembers, scoreTop, scoreMemberCap } = platform.rewards.guild;
    const open = (await repo.pairing.openGuilds(tenantId, userId, maxMembers, CREW_POOL)).slice(0, CREW_POOL);
    if (open.length === 0) return [];
    const [rows, scores] = await Promise.all([
      repo.guilds.byIds(open.map((g) => g.id)),
      repo.guilds.scores(tenantId, currentGame().id, weekStart(now, campusZone(tenantId)), scoreTop, scoreMemberCap, { campus: true }),
    ]);
    const summaries = await guildSummaries(platform, rows, scores);
    // Busiest this week first, so the card is a guild that is playing.
    return open
      .flatMap((g) => {
        const guild = summaries.get(g.id);
        return guild ? [{ id: g.id, guild }] : [];
      })
      .sort((a, b) => b.guild.weekScore - a.guild.weekScore || (a.guild.slug < b.guild.slug ? -1 : 1))
      .map(({ id, guild }): Source => ({ kind: 'crew', item: id, known: false, card: { kind: 'crew', guild } }));
  }

  /** Events coming up inside a week, the soonest first. They take the crew card's place in the mix: "crew or event". */
  async function upcoming(tenantId: string, now: Date): Promise<Source[]> {
    return (await storedCards(platform).events({ tenantId, now })).map((event): Source => ({ kind: 'crew', item: event.id, known: false, card: { kind: 'event', event } }));
  }

  /**
   * Settled splits of the last SAID_DAYS the reader has not upvoted on, the most evenly split first:
   * a campus that could not agree is the better vote. A split with one answer is nothing to vote on.
   */
  async function saids(tenantId: string, userId: string, today: string, now: Date): Promise<Source[]> {
    if (!dailyOpen(tenantId)) return [];
    const since = new Date(now.getTime() - SAID_DAYS * DAY_MS).toISOString().slice(0, 10);
    const days = await repo.daily.settledDays(tenantId, since, today);
    const voted = await repo.daily.myVotes(tenantId, userId, days);
    // Only the newest few days not voted on are read: a page needs one split, and each day costs several reads.
    const open = days.filter((d) => !voted.has(d)).sort().reverse().slice(0, SAID_LOOK);
    const cards = await Promise.all(open.map((d) => saidWith(platform, tenantId, d, today, userId, voted)));
    return cards
      .flatMap((said) => (said && said.card.split.length + said.card.more > 1 ? [said] : []))
      .sort((a, b) => b.even - a.even || (a.card.day < b.card.day ? 1 : -1))
      .map(({ card }) => card)
      .map((said): Source => ({ kind: 'said', item: said.day, known: false, card: { kind: 'said', said } }));
  }

  /**
   * Calls (docs/FEED.md §7.12): pairs of answers from the newest settled days, in this reader's own
   * order. Every count is the settled day's stored count of counted players. A day costs two reads,
   * so one request reads CALL_LOOK days; a reader who has used those up is carried to older ones by
   * `used`, which the caller passes so that days with nothing left are not read.
   */
  async function calls(tenantId: string, userId: string, today: string, now: Date, used: ReadonlySet<string>): Promise<Source[]> {
    if (!dailyOpen(tenantId)) return [];
    const since = new Date(now.getTime() - rules.CALL_DAYS * DAY_MS).toISOString().slice(0, 10);
    const days = (await repo.daily.settledDays(tenantId, since, today)).sort().reverse();
    const out: Source[] = [];
    let read = 0;
    for (const day of days) {
      if (read >= rules.CALL_LOOK) break;
      const [row, counts] = await Promise.all([repo.daily.openDay(tenantId, day, false), repo.daily.counts(tenantId, day)]);
      if (!row?.settledAt) continue;
      const fresh: Source[] = [];
      let open = 0;
      for (const prompt of row.prompts) {
        const field = counts.get(prompt.id);
        if (!field || field.players === 0) continue;
        const answers = prompt.answers.map((a) => ({ id: a.id, answer: a.label, count: field.answers.get(a.id) ?? 0 }));
        for (const pair of rules.callPairs(day, prompt.id, answers)) {
          if (!used.has(`call:${pair.item}`)) open += 1;
          fresh.push({ kind: 'call', item: pair.item, known: false, card: { kind: 'call', day, prompt: prompt.text, players: field.players, sides: pair.sides } });
        }
      }
      // A day the reader has met every pair of is not one of the days this request may read. Its
      // pairs are still sent on: a slot filled with one earlier today is rebuilt from them.
      if (open > 0) read += 1;
      out.push(...fresh);
    }
    return rules.callOrder(out, userId);
  }

  /**
   * Friends' rooms the reader may walk into (`repo.rooms.doors`, ROOM.md §2a): those who played
   * today first. Every such friend is sent on, also one past the last floor of the reader's
   * building, and none is cut off the end of the list: a card served earlier today is rebuilt
   * from this list, so it has to hold its friend still when two dozen others have played since.
   * A player has at most `FRIEND_LIMIT` friends, so the three reads below stay one query each.
   * A friend the feed never names (§4) is not put on a card. By handle only.
   */
  async function doors(tenantId: string, userId: string, day: string): Promise<Source[]> {
    // Whoever played today first, whenever they became friends.
    const near = (await repo.rooms.doors({ tenantId, userId, day })).sort((a, b) => Number(b.lit) - Number(a.lit) || (a.userId < b.userId ? -1 : 1));
    if (near.length === 0) return [];
    const ids = near.map((n) => n.userId);
    const [hidden, gone, rows] = await Promise.all([repo.feed.hiddenAmong(ids), repo.feed.goneAmong(tenantId, ids), repo.accounts.cards(ids)]);
    return near.flatMap((n): Source[] => {
      const row = rows.get(n.userId);
      if (!row || hidden.has(n.userId) || gone.has(n.userId)) return [];
      return [{ kind: 'room', item: n.userId, known: true, card: { kind: 'room', owner: toCard({ ...row, displayName: null }), lit: n.lit } }];
    });
  }

  /** Drops out now that carry a hint and that the reader has not claimed, the newest first. */
  async function hints(tenantId: string, userId: string, now: Date): Promise<Source[]> {
    const live = await repo.drops.liveHints(tenantId, now, userId);
    return live.map((d) => ({ kind: 'hint', item: d.dropId, known: false, card: { kind: 'hint', drop: { name: d.name, hint: d.hint } } }));
  }

  return async (app) => {
    app.get('/api/v1/feed/mix', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { tenantId, userId } = account;
      const now = platform.now();
      const zone = campusZone(tenantId);
      const day = contracts.localDay(now, zone);

      const [profile, prefs, history, muted, reader] = await Promise.all([
        repo.accounts.get(userId),
        repo.feed.prefs(userId),
        repo.feed.shows(userId, new Date(now.getTime() - rules.SHOWN_KEEP_DAYS * DAY_MS)),
        repo.feed.mutes(userId, now),
        readerOf(platform, userId, tenantId),
      ]);
      const joined = profile?.joinedAt ?? now;
      const situation = rules.situationOf(hourIn(now, zone), (now.getTime() - joined.getTime()) / DAY_MS);
      const arm = await feedArm(platform, userId, day, learnFromDay(platform.rewards.feed.learnFrom));

      const today = new Map<number, FeedShowRow>(history.filter((h) => h.day === day).map((h) => [h.slot, h]));
      const slots = [...today.keys()];
      const firstUnseen = [...today.values()].filter((h) => h.shownAt === null).map((h) => h.slot).sort((a, b) => a - b)[0];
      const from = query(request)['from'] !== undefined
        ? intParam(query(request)['from'], 0, 0, 100_000)
        : firstUnseen ?? (slots.length > 0 ? Math.max(...slots) + 1 : 0);

      // Seen is seen: an item is not shown again inside its kind's time, and never twice in one day.
      const used = new Set<string>();
      for (const h of history) {
        if (!rules.isMixKind(h.kind)) continue;
        const fresh = now.getTime() - h.servedAt.getTime() < rules.MIX[h.kind].againDays * DAY_MS;
        if (h.day === day || (fresh && h.shownAt !== null)) used.add(`${h.kind}:${h.item}`);
      }

      // What could be shown, read once. A kind's list is in the order its items would be shown.
      // Moments sent today as "someone you passed" stay that on a reload, and there is one such card a day.
      const passedItems = new Set(history.filter((h) => h.day === day && h.kind === 'moment' && h.item.endsWith(PASSED_MARK)).map((h) => h.item));
      const less = new Set(muted.filter(rules.isMixKind));
      const lessGames = new Set(muted.filter((m) => m.startsWith(LESS_GAME)).map((m) => m.slice(LESS_GAME.length)));
      const inApp = fromApp(request);
      const [left, pixel, hands, boards, old, seats, soon, splits, pairs, clues, rooms, campus, mine, gamesHere, gamesMine, mySteps, rounds] = await Promise.all([
        // What other players' finished games left to be played (docs/MOMENTS.md). A failed read costs the reader these cards, not the feed.
        (moments?.sources({ tenantId, reader, now, minor: profile?.age === 'minor', inApp, passedItems }) ?? Promise.resolve([])).catch((err: unknown) => {
          platform.warn('the feed was sent without moments', err);
          return [];
        }),
        pixelReady(tenantId, userId, now),
        // Hands the player may still lock today in a quick match. Zero when it is off.
        quickPerDay(platform) > 0 ? repo.quick.playedOn(userId, day).then((played) => quick.handsLeft(quickPerDay(platform), played)) : 0,
        boardMoments(tenantId, reader, now, inApp),
        earlier(tenantId, reader, prefs.seenAt, now),
        crews(tenantId, userId, now),
        upcoming(tenantId, now),
        saids(tenantId, userId, day, now),
        calls(tenantId, userId, day, now, used),
        hints(tenantId, userId, now),
        doors(tenantId, userId, day),
        repo.feed.campusCounts(tenantId, situation),
        repo.feed.myCounts(userId, situation, rules.LESS_SHOWINGS),
        repo.feed.campusGames(tenantId),
        repo.feed.myGames(userId, rules.LESS_SHOWINGS),
        steps(tenantId, userId, day, now, inApp, history, lessGames).catch((err: unknown) => {
          platform.warn('the feed was sent without the games’ own cards', err);
          return [];
        }),
        roundsFor(platform, { tenantId, userId, inApp, fresh: history.every((h) => h.day === day) }, day),
      ]);
      // A crew with a seat and an event coming up take turns in the one kind they share.
      const open: Source[] = [];
      for (let i = 0; i < Math.max(seats.length, soon.length); i++) open.push(...(seats[i] ? [seats[i] as Source] : []), ...(soon[i] ? [soon[i] as Source] : []));
      // The starter run: a player who has never been sent a mix before today gets one of each kind first.
      // Shown cards are kept 90 days, so an empty history alone could be an old player back; the account's age settles it.
      const starter = !history.some((h) => h.day !== day) && now.getTime() - joined.getTime() < rules.SHOWN_KEEP_DAYS * DAY_MS;
      // Quad is what a new player is shown first, so the run's one moment is Quad's when the campus has one.
      const dealt = starter ? momentRules.leadWith(left, (m) => m.card.game, 'quad') : left;
      const sources: Source[] = [...splits, ...pairs, ...dealt.map((m): Source => ({ kind: 'moment', game: m.card.game, ...m })), ...mySteps, ...boards, ...old, ...open, ...clues, ...rooms];
      const byKey = new Map(sources.map((s) => [`${s.kind}:${s.item}`, s]));

      const counts = (m: ReadonlyMap<string, rules.Counts>): rules.KindCounts => Object.fromEntries([...m].filter(([k]) => rules.isMixKind(k)));
      const byGame = (rows: ReadonlyArray<{ kind: string; game: string; shown: number; done: number }>): rules.GameCounts => Object.fromEntries(rows.map(({ kind, game, shown, done }) => [rules.gameKey(kind, game), { shown, done }]));
      const games = { campus: byGame(gamesHere), mine: byGame(gamesMine) };

      const build = (row: FeedShowRow): rules.MixCard | null => {
        const base = { id: row.id, slot: row.slot };
        if (row.kind === 'pixel') return pixel ? { ...base, kind: 'pixel' } : null;
        if (row.kind === 'match') return hands > 0 ? { ...base, kind: 'match', left: hands } : null;
        if (row.kind === 'round') {
          const offer = rounds.find((r) => r.game === row.game);
          return offer ? { ...base, kind: 'round', ...offer } : null;
        }
        const source = byKey.get(`${row.kind}:${row.item}`);
        return source && source.kind !== 'pixel' ? { ...base, ...source.card } : null;
      };

      const cards: rules.MixCard[] = [];
      const ads = await sponsorDay(platform, account, now);
      let next: number | null = from + rules.MIX_PAGE;
      for (let slot = from; slot < from + rules.MIX_PAGE; slot++) {
        let row = today.get(slot);
        if (!row) {
          const candidates: rules.Candidate[] = [];
          if (pixel) candidates.push({ kind: 'pixel', item: `${day}:${slot}`, game: 'quad' });
          // One quick match card for each hand left, the cards already waiting unseen counted in.
          const waiting = [...today.values()].filter((h) => h.kind === 'match' && h.shownAt === null).length;
          if (hands - waiting > 0) candidates.push({ kind: 'match', item: `${day}:${slot}`, game: 'quick' });
          // Every open round, however many were played today: there is always another.
          for (const { game } of rounds) candidates.push({ kind: 'round', item: `${game}:${day}:${slot}`, game });
          // The first of each kind, and of a kind about games the first of each game.
          const met = new Set<string>();
          for (const s of sources) {
            const one = `${s.kind}:${s.game ?? ''}`;
            if (met.has(one) || used.has(`${s.kind}:${s.item}`)) continue;
            met.add(one);
            candidates.push({ kind: s.kind, item: s.item, known: s.known, ...(s.game === undefined ? {} : { game: s.game }) });
          }
          const placed = [...today.values()].filter((h) => h.slot < slot && rules.isMixKind(h.kind)).sort((a, b) => a.slot - b.slot);
          const missedToday: Partial<Record<rules.MixKind, number>> = {};
          // A card seen and not done counts against its kind for the day, and so does one flicked past before it counted as seen.
          for (const h of placed) if (h.doneAt === null && (h.shownAt !== null || h.ms >= rules.FLICK_MS)) missedToday[h.kind as rules.MixKind] = (missedToday[h.kind as rules.MixKind] ?? 0) + 1;
          const pick = rules.pickSlot({
            slot, seed: rules.slotSeed(userId, day, slot), candidates,
            before: placed.map((h) => ({ kind: h.kind as rules.MixKind, known: h.known, game: h.game })),
            campus: counts(campus), mine: counts(mine), missedToday, less, games, lessGames, arm, tailor: prefs.tailor, starter,
          });
          if (!pick) {
            next = null;
            break;
          }
          row = await repo.feed.serve({
            tenantId, userId, day, slot, kind: pick.candidate.kind, item: pick.candidate.item, game: pick.candidate.game ?? null, known: pick.candidate.known ?? false,
            random: pick.random, arm, situation, now,
          });
          today.set(slot, row);
        }
        used.add(`${row.kind}:${row.item}`);
        // A card the player already saw is not sent again when the mix carries on from an unseen one before it.
        if (row.shownAt !== null && query(request)['from'] === undefined) continue;
        const card = build(row);
        // A stored card whose subject is gone (the guild filled, the cooldown started) is skipped; its slot stays taken.
        if (card) cards.push(card);
        // A sponsor slot follows every seventh card of the mix (§11). It takes no part in the pick above.
        const spot = rules.spotAfter(slot);
        const ad = spot === null || !card ? null : await sponsoredFor(platform, account, spot, ads, now);
        if (ad) cards.push({ ...ad, slot });
      }
      noStore(reply);
      const mix = {
        cards, next, opensAt: next === null ? contracts.nextMidnight(now, zone).toISOString() : null,
      } satisfies rules.MixResponse;
      return reply.send(asReel(request) ? rules.reelMixOf(mix, reelContext(request, tenantId, now).ctx) : mix);
    });

    app.post('/api/v1/feed/mix/:id', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { ms, done, less } = body(request);
      const bad = (v: unknown): boolean => v !== undefined && typeof v !== 'boolean';
      if ((ms !== undefined && (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0)) || bad(done) || bad(less)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'ms is a number of milliseconds; done and less are true or false.');
      }
      const now = platform.now();
      const onScreen = Math.min(rules.DWELL_MAX_MS, Math.round(typeof ms === 'number' ? ms : 0));
      const counted = !(await repo.accounts.isSynthetic(account.userId));
      const result = await repo.feed.mark({
        id: param(request, 'id'), userId: account.userId, now, ms: onScreen,
        seen: onScreen >= rules.SHOWN_MS, done: done === true, less: less === true, counted,
      });
      if (!result) return fail(reply, request, 404, 'NOT_FOUND', 'No such card.');
      // "Show less" on a game's own card or its round is about that game; on any other card it is about the kind.
      const turned = (result.kind === 'game' || result.kind === 'round') && result.game !== null ? `${LESS_GAME}${result.game}` : rules.isMixKind(result.kind) ? result.kind : null;
      if (result.less && turned !== null) await repo.feed.mute(account.userId, turned, new Date(now.getTime() + rules.LESS_DAYS * DAY_MS));
      if (counted) {
        const day = contracts.localDay(now, campusZone(account.tenantId));
        const count = (key: string): Promise<unknown> => repo.growth.count(day, account.tenantId, MIX_METRIC, key).catch((err: unknown) => platform.warn('a feed counter failed', err));
        if (result.seen) await count('shown');
        if (result.done) await count('done');
      }
      return reply.status(204).send();
    });

    app.post('/api/v1/feed/reset', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await repo.feed.unmute(account.userId);
      return reply.status(204).send();
    });
  };
}
