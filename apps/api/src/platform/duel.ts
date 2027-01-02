// apps/api — head-to-head games (docs/DUELS.md): who is waiting, the live matches, the computer in the
// other seat when nobody is around, and the result.
//
//   GET /api/v1/duels/:game       the player's standing in the game
//   GET /api/v1/duels/:game/ws    the live socket: queue, play, result
//
// A match is two seats and one timed command log, folded through the game's own rules (@quad/core
// `duel.Rules`). Both pages fold the same log through the same rules, so a tap shows the moment it
// lands; this file is where it is decided. A command is filed at the time its page says it happened,
// held inside `duel.MAX_LAG_MS` of the server's clock, and a result is called `duel.VERDICT_GRACE_MS`
// after it happened so a command still on its way counts.
//
// Live matches are in this process's memory: the API runs as one process, and a match is over in two
// minutes. A restart ends the matches under way without a result; nothing stored is left half-written.
// ponytail: one process. A second API process needs sticky routing by match, or the match in Redis.
//
// The computer (ADR-0047) is always sent as the computer. It starts a match at about the player's own
// level, from their record against it; nothing here changes a match between two students.
//
// The whole thing sits behind each game's registry entry (@quad/config GAMES): until an operator turns a
// game on and a campus offers it, both routes answer that it is closed.
import { randomInt, randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { duel, moments, squirrels, platform as contracts, type domain } from '@quad/core';
import { campusOffers, getTenantById } from '@quad/config';
import { duelGameEnabled } from '@quad/config/games';
import { boundedSend } from '@quad/realtime';
import { presentedSession } from '../auth/cookies.js';
import { originAllowed } from '../plugins/csrf.js';
import type { Platform } from './platform.js';
import { fail, noStore, param, requireAccount, toCard } from './http.js';
import { checkAchievements } from './achievements.js';
import { scored } from './moments.js';
import { recordPlay } from './play.js';
import { campusZone } from './streaks.js';

type Rules = duel.Rules<unknown, duel.Timed, unknown>;

/** Every head-to-head game, by its registry id. Adding one is a line here and its rules in @quad/core. */
export const DUEL_RULES: Readonly<Record<string, Rules>> = {
  // The hub never looks inside a game's state, commands or loadout, so each game's own types end here.
  squirrels: squirrels.RULES as unknown as Rules,
};

export const TICK_MS = 100;
/** How often a page's socket is looked at for having gone quiet (`duel.SILENT_MS`). */
export const QUIET_CHECK_MS = 1_000;
/** A player whose page is gone this long gives the match up. */
export const AWAY_MS = duel.AWAY_MS;
/** How long a result nobody was at the page for is kept for them, and how many: past either, the lobby's record is all they are told. */
export const MISSED_KEPT_MS = 30 * 60_000;
export const MAX_MISSED = 2_000;
/** A match shorter than this is rated but is not a play: nothing for profiles, boards or streaks. */
export const COUNTS_AFTER_MS = 20_000;
/** Finished matches are kept this long, then deleted; standings stay. */
export const KEEP_DAYS = 30;
/** Live matches this process will hold. Past it, a player is told to try again. */
export const MAX_LIVE = 400;
/** Messages one page may send in a second. A fast thumb is under ten. */
const MESSAGES_PER_SECOND = 40;
const MAX_MESSAGE_CHARS = 512;
const MAX_BUFFERED_BYTES = 262_144;

export const isDuel = (game: string): boolean => Object.hasOwn(DUEL_RULES, game);
export const duelOpen = (game: string, tenantId: string): boolean => isDuel(game) && duelGameEnabled(game) && campusOffers(tenantId, game);

/** One open page. */
export interface DuelPlayer {
  readonly userId: string;
  readonly tenantId: string;
  readonly game: string;
  /** Whether this player may start a match now. A page stays open for hours, and a sign-in, a membership or the game may end meanwhile. */
  readonly mayPlay: () => Promise<boolean>;
  readonly send: (message: duel.ServerMsg) => void;
  /** Close the page's socket. */
  readonly drop: () => void;
  /**
   * False once the page has said nothing for `duel.SILENT_MS`: a phone put away with the queue still open. Such a
   * page is given no match, and is seated when it speaks again. Left out, the page is taken to be there.
   */
  readonly there?: () => boolean;
}

interface Waiter extends duel.Waiting {
  readonly player: DuelPlayer;
  readonly loadout: unknown;
  readonly standing: duel.Standing;
  /** Plays for no rank. */
  readonly casual: boolean;
  readonly card: contracts.PlayerCard | null;
  readonly synthetic: boolean;
  /** Everyone this player has blocked or been blocked by. */
  readonly blocked: ReadonlySet<string>;
}

interface Seat {
  /** Null: the computer. */
  readonly userId: string | null;
  player: DuelPlayer | null;
  readonly card: contracts.PlayerCard | null;
  readonly standing: duel.Standing;
  readonly casual: boolean;
  /** The server time the page went away, while it is away. */
  awaySince: number | null;
}

interface Match {
  readonly id: string;
  readonly game: string;
  readonly rules: Rules;
  readonly tenantId: string;
  readonly seed: number;
  readonly loadouts: readonly [unknown, unknown];
  readonly seats: readonly [Seat, Seat];
  /** The computer's skill when it has seat 1. */
  readonly skill: number | null;
  /** When play starts, on the server's clock. */
  readonly startsAt: number;
  state: unknown;
  /** Every command accepted, in time order. */
  log: duel.Timed[];
  /** The time of each seat's last filed command: a seat's own commands never go back in time. */
  readonly last: [number, number];
  /** Match time the computer has played up to. */
  botAt: number;
  /** The seat the server gave the match up for, its page gone `AWAY_MS`. Null: nobody's time ran out. */
  timedOut: duel.Seat | null;
  over: boolean;
  /** Who is in it as they queued, to go again with; the second is null for the computer. */
  readonly who: readonly [Waiter, Waiter | null];
  /** The set as it stood before this match. */
  readonly wins: duel.SetWins;
}

/** Two who have just played and may go again. */
interface Again {
  readonly who: readonly [Waiter, Waiter | null];
  readonly wins: duel.SetWins;
  readonly until: number;
  readonly asked: Set<string>;
}

const key = (game: string, userId: string): string => `${game}:${userId}`;

function parse(raw: string): duel.ClientMsg | null {
  if (raw.length > MAX_MESSAGE_CHARS) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const m = value as Record<string, unknown>;
  if (m['t'] === 'ping' && typeof m['c'] === 'number' && Number.isFinite(m['c'])) return { t: 'ping', c: m['c'] };
  if (m['t'] === 'queue') return { t: 'queue', loadout: m['loadout'], computer: m['computer'] === true, casual: m['casual'] === true };
  if (m['t'] === 'rematch') return { t: 'rematch' };
  if (m['t'] === 'leave') return { t: 'leave' };
  if (m['t'] === 'cmd' && Number.isSafeInteger(m['n']) && typeof m['at'] === 'number' && Number.isFinite(m['at'])) return { t: 'cmd', n: m['n'] as number, at: m['at'], c: m['c'] };
  return null;
}

/** `onPlay`: a player's match began (a visit counts it as something done). */
export function createDuels(platform: Platform, onPlay?: (who: { readonly userId: string; readonly tenantId: string }, game: string) => void) {
  const { repo } = platform;
  const clock = (): number => platform.now().getTime();
  /** The page each player has open, one per game: a second one takes over from the first. */
  const pages = new Map<string, DuelPlayer>();
  const waiting = new Map<string, Waiter>();
  const playing = new Map<string, Match>();
  const matches = new Set<Match>();
  /** What became of a match that ended with no page of the player's open, until a page of theirs is told (docs/DUELS.md §5). */
  const missed = new Map<string, { readonly seat: duel.Seat; readonly away: boolean; readonly result: duel.DuelEnd; readonly at: number }>();
  /** Who can go again, under each player's own key. */
  const again = new Map<string, Again>();
  /** Today on a campus's calendar, as a date and counted in whole days. */
  const today = (tenantId: string): { readonly date: string; readonly count: number } => {
    const date = contracts.localDay(platform.now(), campusZone(tenantId));
    return { date, count: Math.floor(Date.parse(date) / 86_400_000) };
  };
  const standingNow = async (player: { readonly userId: string; readonly tenantId: string }, game: string): Promise<duel.Standing> =>
    duel.inSeason((await repo.duels.standing(player.userId, game)) ?? duel.NEW_STANDING, duel.seasonOf(today(player.tenantId).date));

  const side = (m: Match, seat: duel.Seat): duel.DuelSide => {
    const s = m.seats[seat];
    const rating = s.userId === null ? duel.ratingOf(m.skill ?? 0) : s.standing.rating;
    return { card: s.card, computer: s.userId === null, rating, tier: duel.tierOf(rating).id, casual: s.casual };
  };

  function hello(m: Match, seat: duel.Seat): void {
    m.seats[seat].player?.send({ t: 'match', id: m.id, seat, seed: m.seed, loadouts: m.loadouts, sides: [side(m, 0), side(m, 1)], wins: m.wins, startsAt: m.startsAt, now: clock(), log: m.log });
  }

  /** A player as they stand in the season it is now: one who waited, or went again, over the end of a month starts the new one. */
  const inThisSeason = (w: Waiter): Waiter => ({ ...w, standing: duel.inSeason(w.standing, duel.seasonOf(today(w.player.tenantId).date)) });
  function begin(first: Waiter, second: Waiter | null, wins: duel.SetWins = duel.NO_WINS): void {
    const [a, b] = [inThisSeason(first), second && inThisSeason(second)];
    const rules = DUEL_RULES[a.player.game] as Rules;
    const played = Math.min(a.standing.played, b?.standing.played ?? Infinity);
    const random = randomInt(0, 2 ** 31 - 16);
    const seed = rules.seed?.(random, today(a.player.tenantId).count, played) ?? random;
    const loadouts = [a.loadout, b ? b.loadout : rules.computerLoadout(seed, played)] as const;
    const seat = (w: Waiter): Seat => ({ userId: w.player.userId, player: w.player, card: w.card, standing: w.standing, casual: w.casual, awaySince: null });
    const computer: Seat = { userId: null, player: null, card: null, standing: duel.NEW_STANDING, casual: a.casual, awaySince: null };
    const m: Match = {
      id: randomUUID(), game: a.player.game, rules, tenantId: a.player.tenantId, seed, loadouts,
      seats: [seat(a), b ? seat(b) : computer],
      skill: b ? null : duel.computerSkill(a.standing),
      startsAt: clock() + duel.COUNT_IN_MS,
      state: rules.start(seed, loadouts), log: [], last: [0, 0], botAt: 0, timedOut: null, over: false, who: [a, b], wins,
    };
    matches.add(m);
    for (const w of b ? [a, b] : [a]) {
      waiting.delete(key(w.player.game, w.player.userId));
      again.delete(key(w.player.game, w.player.userId));
      playing.set(key(w.player.game, w.player.userId), m);
      onPlay?.(w.player, w.player.game);
    }
    hello(m, 0);
    hello(m, 1);
  }

  /**
   * Whether two waiting players may meet: same campus, neither blocked the other, load-test accounts only
   * with each other, and casual with ranked only once both have waited. Each keeps their own terms then:
   * the ranked one's rating moves and the casual one's does not.
   */
  const mayMeet = (a: Waiter, b: Waiter, now: number): boolean =>
    (a.casual === b.casual || now - Math.max(a.since, b.since) >= duel.MIX_AFTER_MS) && a.player.game === b.player.game && a.player.tenantId === b.player.tenantId && a.synthetic === b.synthetic && !a.blocked.has(b.player.userId) && !b.blocked.has(a.player.userId);

  /** A match is not started for a page that has gone quiet: its player would come back to one already lost. */
  const there = (w: Waiter): boolean => w.player.there?.() !== false;

  function pair(now: number): void {
    const here = [...waiting.values()].filter(there);
    for (const me of here.sort((a, b) => a.since - b.since)) {
      if (!waiting.has(me.id)) continue; // met someone earlier in this pass
      const them = duel.meet(me, here.filter((w) => waiting.has(w.id) && mayMeet(me, w, now)), now);
      if (them) begin(me, them);
      else if (now - me.since >= duel.COMPUTER_AFTER_MS) begin(me, null);
    }
  }

  /**
   * File one command. It goes into the log at its own time; when that is behind what the match has
   * already seen (the other seat's later command, or the clock), the log is folded again from the
   * start. True: accepted.
   * ponytail: a whole replay per late command, a few hundred commands at most. Keep a state from a
   * second back to replay from if matches ever show up in a profile.
   */
  function file(m: Match, cmd: duel.Timed, now: number): boolean {
    const i = duel.slot(m.log, cmd.at);
    const state = m.rules.start(m.seed, m.loadouts);
    for (const c of m.log.slice(0, i)) m.rules.apply(state, c);
    const accepted = m.rules.apply(state, cmd);
    if (!accepted) return false;
    for (const c of m.log.slice(i)) m.rules.apply(state, c);
    m.rules.advance(state, Math.max(now, cmd.at));
    m.log = [...m.log.slice(0, i), cmd, ...m.log.slice(i)];
    m.state = state;
    m.last[cmd.seat] = cmd.at;
    return true;
  }

  async function finish(m: Match, outcome: duel.Outcome): Promise<void> {
    m.over = true;
    matches.delete(m);
    const finishedAt = platform.now();
    const humans = ([0, 1] as const).filter((seat) => m.seats[seat].userId !== null);
    for (const seat of humans) playing.delete(key(m.game, m.seats[seat].userId as string));
    const standings = humans.map((seat) => {
      const s = m.seats[seat];
      const them = m.seats[duel.other(seat)];
      const theirs = them.userId === null ? duel.ratingOf(m.skill ?? 0) : them.standing.rating;
      return { seat, userId: s.userId as string, before: s.standing.rating, after: duel.standingAfter(s.standing, theirs, duel.scoreFor(outcome.winner, seat), them.userId === null, s.casual) };
    });
    let stored = true;
    try {
      await repo.duels.finish({
        tenantId: m.tenantId, game: m.game, seats: [m.seats[0].userId, m.seats[1].userId], computerSkill: m.skill, seed: m.seed, loadouts: m.loadouts, log: m.log,
        // A match given up during its count-in is over before its clock starts: it is kept as begun when it ended.
        winnerSeat: outcome.winner, reason: outcome.reason, lengthMs: outcome.at, startedAt: new Date(Math.min(m.startsAt, finishedAt.getTime())), finishedAt,
        standings: standings.map((s) => ({ userId: s.userId, ...s.after })),
      });
    } catch (err) {
      stored = false;
      platform.warn('a finished duel was not stored', err);
    }
    const wins = duel.setAfter(m.wins, outcome.winner);
    // The same two can go again while both are still here and neither has taken the set.
    const until = stored && outcome.reason !== 'forfeit' && duel.setWinner(wins) === null && humans.every((seat) => m.seats[seat].player) ? clock() + duel.REMATCH_MS : null;
    if (until !== null) {
      const fresh = (w: Waiter, seat: duel.Seat): Waiter => {
        const standing = standings.find((s) => s.seat === seat)?.after ?? w.standing;
        return { ...w, player: m.seats[seat].player ?? w.player, standing, rating: standing.rating };
      };
      const set: Again = { who: [fresh(m.who[0], 0), m.who[1] && fresh(m.who[1], 1)], wins, until, asked: new Set() };
      for (const seat of humans) again.set(key(m.game, m.seats[seat].userId as string), set);
    }
    for (const s of standings) {
      const result: duel.DuelEnd = { outcome, rating: stored ? { before: s.before, after: s.after.rating } : null };
      const there = m.seats[s.seat].player;
      if (there) {
        there.send({ t: 'over', ...result, wins, rematchUntil: until });
        continue;
      }
      // Nobody was at the page to be told. A page that opened while the result was being stored hears it now,
      // and otherwise the next one does, so a player back too late is not left to work it out from their record.
      const k = key(m.game, s.userId);
      // Their own time away is what lost it, and not a key they pressed just before the page went.
      const away = m.timedOut === s.seat && outcome.reason === 'forfeit' && outcome.winner === duel.other(s.seat);
      const late = pages.get(k);
      if (late) late.send({ t: 'missed', seat: s.seat, away, ...result });
      else {
        missed.delete(k);
        missed.set(k, { seat: s.seat, away, result, at: clock() });
        // The oldest goes first: a Map keeps the order things were put in.
        for (const old of missed.keys()) {
          if (missed.size <= MAX_MISSED) break;
          missed.delete(old);
        }
      }
    }
    if (!stored) return;
    if (outcome.at >= COUNTS_AFTER_MS) {
      for (const s of standings) await recordPlay(platform, { tenantId: m.tenantId, userId: s.userId, gameId: m.game, instanceId: m.id, key: `duel:${m.id}:${s.userId}`, score: 1, at: finishedAt });
    }
    // A lobby reached for the first time has a badge waiting (docs/ACHIEVEMENTS.md).
    for (const s of standings) if (duel.tierOf(s.after.rating).from > duel.tierOf(s.before).from) await checkAchievements(platform, m.tenantId, s.userId);
    // What a win leaves for others to beat, and this player's own tries at other wins (docs/MOMENTS.md §5.5).
    // A win the other side handed over by leaving is neither; leaving is a loss like any other.
    for (const s of standings) {
      const won = outcome.winner === s.seat;
      if (won && outcome.reason === 'forfeit') continue;
      await scored(platform, {
        tenantId: m.tenantId, userId: s.userId, game: m.game, about: m.id, score: won ? m.rules.left(m.state, s.seat) : 0, min: 1,
        play: { computer: m.skill !== null }, began: new Date(m.startsAt), expiresAt: new Date(finishedAt.getTime() + moments.DUEL_DAYS * 86_400_000), now: finishedAt,
      });
    }
  }

  /** Nobody goes again in this set: one of them (`leaver`) is off, or the time is up. Whoever is left is told. */
  function part(set: Again, leaver: string | null): void {
    for (const w of set.who) {
      if (!w || again.get(w.id) !== set) continue;
      again.delete(w.id);
      if (w.id !== leaver) w.player.send({ t: 'rematch', is: 'gone' });
    }
  }

  /** A player asks to go again. It starts once everybody in the set has asked; the computer always will. */
  async function rematch(player: DuelPlayer): Promise<void> {
    const k = key(player.game, player.userId);
    const set = again.get(k);
    if (!set || playing.has(k)) return player.send({ t: 'rematch', is: 'gone' });
    set.asked.add(k);
    const [a, b] = set.who;
    const them = a.id === k ? b : a;
    if (them && !set.asked.has(them.id)) return them.player.send({ t: 'rematch', is: 'asked' });
    // A sign-in, a ban or a block since the last match ends the set here.
    const may = await Promise.all([a, ...(b ? [b] : [])].map(async (w) => (await w.player.mayPlay()) && !(b && (await repo.social.blockedWith(w.player.userId)).has((w === a ? b : a).player.userId))));
    if (again.get(k) !== set || (them && again.get(them.id) !== set)) return;
    if (may.includes(false) || matches.size >= MAX_LIVE) return part(set, null);
    begin(a, b, set.wins);
  }

  /** One step of every live match and of the queue. The listener calls it every `TICK_MS`. */
  function tick(): void {
    const now = clock();
    pair(now);
    for (const [k, miss] of missed) {
      // Put in in order of time, so the first one still young ends the look.
      if (now - miss.at < MISSED_KEPT_MS) break;
      missed.delete(k);
    }
    for (const set of new Set(again.values())) if (now >= set.until) part(set, null);
    for (const m of [...matches]) {
      const at = now - m.startsAt;
      if (at <= 0 || m.over) continue;
      for (const seat of [0, 1] as const) {
        const s = m.seats[seat];
        if (s.userId !== null && s.awaySince !== null && now - s.awaySince >= AWAY_MS && file(m, m.rules.forfeit(seat, Math.max(at, m.last[seat])), at)) m.timedOut ??= seat;
      }
      // The computer sees the match as it stands at the start of a step, so a late tick is played in the steps it missed.
      while (m.seats[1].userId === null && m.skill !== null && m.botAt < at && !m.rules.outcome(m.state)) {
        const to = Math.min(at, m.botAt + TICK_MS);
        for (const cmd of m.rules.bot(m.state, 1, m.skill, m.botAt, to)) {
          if (file(m, cmd, to)) m.seats[0].player?.send({ t: 'cmd', c: cmd });
        }
        m.rules.advance(m.state, to);
        m.botAt = to;
      }
      m.rules.advance(m.state, at);
      const outcome = m.rules.outcome(m.state);
      if (outcome && at >= outcome.at + duel.VERDICT_GRACE_MS) void finish(m, outcome);
    }
  }

  /**
   * Put a player in the queue, or straight into a match against the computer. `wanted` turns false
   * when they cancel, or ask again, while this one is still being read.
   */
  async function queue(player: DuelPlayer, rawLoadout: unknown, computer: boolean, casual: boolean, wanted: () => boolean): Promise<void> {
    const k = key(player.game, player.userId);
    const rules = DUEL_RULES[player.game] as Rules;
    const [mayPlay, standing, cards, synthetic, blocked] = await Promise.all([
      player.mayPlay(),
      standingNow(player, player.game),
      repo.accounts.cards([player.userId]),
      repo.accounts.isSynthetic(player.userId),
      repo.social.blockedWith(player.userId),
    ]);
    // The page may have gone, been replaced, been matched or changed its mind while those were read.
    if (pages.get(k) !== player || playing.has(k) || !wanted()) return;
    if (!mayPlay) {
      player.send({ t: 'error', code: 'closed' });
      return player.drop();
    }
    if (matches.size >= MAX_LIVE) return player.send({ t: 'error', code: 'busy' });
    const row = cards.get(player.userId);
    const since = clock();
    const me: Waiter = {
      id: k, rating: standing.rating, since, player, loadout: rules.loadout(rawLoadout, standing.played) ?? rules.defaultLoadout,
      standing, casual, card: row ? toCard(row) : null, synthetic, blocked,
    };
    if (computer) return begin(me, null);
    waiting.set(k, me);
    player.send({ t: 'queued', since, computerAt: since + duel.COMPUTER_AFTER_MS });
    pair(since);
  }

  function command(player: DuelPlayer, n: number, claimed: number, raw: unknown): void {
    const m = playing.get(key(player.game, player.userId));
    const seat = m ? (m.seats[0].userId === player.userId ? 0 : 1) : null;
    const now = m ? clock() - m.startsAt : 0;
    if (!m || seat === null || m.over) return player.send({ t: 'ack', n, c: null });
    if (now <= 0) {
      // Nothing is played before the count-in ends. Giving up is not play: it ends the match at its first
      // moment, and the result is called at once, since nothing can have come before it (docs/DUELS.md §5).
      const walk = m.rules.forfeit(seat, duel.WALK_OFF_AT);
      const asked = m.rules.command(raw, seat, duel.WALK_OFF_AT);
      if (!asked || JSON.stringify(asked) !== JSON.stringify(walk) || !file(m, walk, duel.WALK_OFF_AT)) return player.send({ t: 'ack', n, c: null });
      player.send({ t: 'ack', n, c: walk });
      m.seats[duel.other(seat)].player?.send({ t: 'cmd', c: walk });
      const outcome = m.rules.outcome(m.state);
      if (outcome) void finish(m, outcome);
      return;
    }
    const cmd = m.rules.command(raw, seat, duel.fileAt(claimed, now, m.last[seat]));
    if (!cmd || !file(m, cmd, now)) return player.send({ t: 'ack', n, c: null });
    player.send({ t: 'ack', n, c: cmd });
    m.seats[duel.other(seat)].player?.send({ t: 'cmd', c: cmd });
  }

  /**
   * A page opened its socket. Returns what the route feeds it: each message, and the close. A player
   * with a match under way is put back in it.
   */
  function connect(player: DuelPlayer): { readonly message: (raw: string) => void; readonly closed: () => void; readonly quiet: (since: number) => void } {
    const k = key(player.game, player.userId);
    const old = pages.get(k);
    pages.set(k, player);
    if (old) {
      // A second page for the same game takes over; the first is told and closed.
      old.send({ t: 'error', code: 'busy' });
      old.drop();
    }
    const live = playing.get(k);
    if (live) {
      const seat: duel.Seat = live.seats[0].userId === player.userId ? 0 : 1;
      live.seats[seat].player = player;
      live.seats[seat].awaySince = null;
      hello(live, seat);
    } else {
      const w = waiting.get(k);
      if (w) waiting.delete(k);
      const miss = missed.get(k);
      missed.delete(k);
      if (miss && clock() - miss.at < MISSED_KEPT_MS) player.send({ t: 'missed', seat: miss.seat, away: miss.away, ...miss.result });
      const set = again.get(k);
      if (set) part(set, k);
      player.send({ t: 'idle' });
    }

    let windowAt = clock();
    let count = 0;
    /** The newest request for a match. Cancelling is newer than any. */
    let asked = 0;
    const message = (raw: string): void => {
      if (pages.get(k) !== player) return;
      const now = clock();
      if (now - windowAt >= 1000) {
        windowAt = now;
        count = 0;
      }
      count += 1;
      if (count > MESSAGES_PER_SECOND) {
        player.send({ t: 'error', code: 'slow' });
        return player.drop();
      }
      const msg = parse(raw);
      if (!msg) return player.send({ t: 'error', code: 'bad' });
      if (msg.t === 'ping') return player.send({ t: 'pong', c: msg.c, s: now });
      if (msg.t === 'cmd') return command(player, msg.n, msg.at, msg.c);
      const live = playing.get(k);
      if (msg.t === 'leave') {
        // Too late when the match has begun: the page has been told of it, and somebody is in the other seat.
        if (live) return;
        asked += 1;
        waiting.delete(k);
        const set = again.get(k);
        if (set) part(set, k);
        return player.send({ t: 'idle' });
      }
      if (live) return hello(live, live.seats[0].userId === player.userId ? 0 : 1);
      const failed = (err: unknown): void => platform.warn('a duel queue read failed', err);
      if (msg.t === 'rematch') return void rematch(player).catch(failed);
      if (waiting.has(k)) return;
      const set = again.get(k);
      if (set) part(set, k);
      const ask = (asked += 1);
      void queue(player, msg.loadout, msg.computer === true, msg.casual === true, () => ask === asked).catch((err: unknown) => {
        failed(err);
        if (ask === asked) player.send({ t: 'error', code: 'busy' });
      });
    };
    /** The page is gone, and its seat in a match has been empty since `since`. */
    const leave = (since: number): void => {
      pages.delete(k);
      waiting.delete(k);
      const set = again.get(k);
      if (set) part(set, k);
      const m = playing.get(k);
      if (!m) return;
      const seat = m.seats[0].userId === player.userId ? m.seats[0] : m.seats[1];
      seat.player = null;
      seat.awaySince = since;
    };
    const closed = (): void => {
      if (pages.get(k) !== player) return; // replaced by a newer page, which now owns the seat
      leave(clock());
    };
    /**
     * The page has said nothing since `since` and has not hung up: a phone put away, a signal lost. In a match
     * that is a player gone since their last word, so the ten seconds run from there, and the socket is let
     * go: a page that was only slow comes back on a new one and finds its seat. A page in the lobby may sleep.
     */
    const quiet = (since: number): void => {
      const m = playing.get(k);
      if (pages.get(k) !== player || !m) return;
      // Never from before the match was made: a page that fell silent in the queue a moment before it was
      // seated has the same ten seconds from then as one that hung up at that moment.
      leave(Math.max(Math.min(since, clock()), m.startsAt - duel.COUNT_IN_MS));
      player.drop();
    };
    return { message, closed, quiet };
  }

  /** The player's standing in a game, as the lobby shows it. */
  async function home(game: string, tenantId: string, userId: string): Promise<duel.DuelHome> {
    const s = await standingNow({ userId, tenantId }, game);
    const day = today(tenantId);
    const [year, month] = day.date.split('-').map(Number) as [number, number];
    // Midnight on the first of next month, where the campus is.
    const ends = contracts.nextMidnight(new Date(Date.UTC(year, month, 0, 11)), campusZone(tenantId));
    const next = duel.nextTier(s.rating);
    return { open: duelOpen(game, tenantId), color: getTenantById(tenantId as Parameters<typeof getTenantById>[0])?.theme.primary ?? null, rating: s.rating, tier: duel.tierOf(s.rating).id, next: next ? { tier: next.tier.id, away: next.away } : null, played: s.played, won: s.won, lost: s.lost, streak: s.streak,
      lastTier: s.lastPeak === null ? null : duel.tierOf(s.lastPeak).id, seasonEnds: ends.toISOString(), today: s.played === 0 ? null : (DUEL_RULES[game]?.today?.(day.count) ?? null),
    };
  }

  /** The timed pass: finished matches past `KEEP_DAYS` are deleted, whether or not their game is still on. */
  async function sweep(): Promise<void> {
    await repo.duels.sweep(new Date(clock() - KEEP_DAYS * 86_400_000));
  }

  return { connect, tick, home, sweep, live: () => matches.size, waiting: () => waiting.size, missed: () => missed.size };
}

export type Duels = ReturnType<typeof createDuels>;

/** `accountOf`: the account a session stands for at this moment, or null once it has ended or its player was banned. */
export function makeDuelRoutes(platform: Platform, duels: Duels, accountOf: (sessionId: string | undefined) => Promise<domain.Account | null>): FastifyPluginAsync {
  const reads = { preHandler: platform.limit('duel-read', 120, 60) };
  const sockets = { preHandler: platform.limit('duel-socket', 30, 60) };

  return async (app) => {
    // The matches tick while this process listens. Nothing runs between ticks when nobody is playing.
    const timer = setInterval(() => {
      try {
        duels.tick();
      } catch (err) {
        platform.warn('a duel tick failed', err);
      }
    }, TICK_MS);
    timer.unref();
    app.addHook('onClose', async () => {
      clearInterval(timer);
    });

    app.get('/api/v1/duels/:game', reads, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const game = param(request, 'game');
      if (!isDuel(game)) return fail(reply, request, 404, 'NOT_FOUND', 'No such game.');
      noStore(reply);
      return reply.send(await duels.home(game, account.tenantId, account.userId));
    });

    app.get('/api/v1/duels/:game/ws', { ...sockets, websocket: true }, (socket, request) => {
      const game = param(request, 'game');
      const account = request.account;
      const session = presentedSession(request)?.id;
      const fetchSite = request.headers['sec-fetch-site'];
      const raw = boundedSend(socket, MAX_BUFFERED_BYTES, () => undefined);
      const send = (message: duel.ServerMsg): void => {
        raw(JSON.stringify(message));
      };
      // A browser always names the page that opened a socket; one from another site is refused, so
      // no other site can play as a signed-in player.
      if (!account || !originAllowed(request.headers.origin, typeof fetchSite === 'string' ? fetchSite : undefined) || !duelOpen(game, account.tenantId)) {
        send({ t: 'error', code: 'closed' });
        socket.close();
        return;
      }
      // A page says it is there by asking the time (`duel.PING_MS`). One that stops without hanging up would
      // keep its seat until the match ran out, so its silence is timed here, on the wall clock: it is this
      // socket that is judged, not the match. The hub is told when, on its own clock, the page last spoke.
      let heard = { wall: Date.now(), at: platform.now().getTime() };
      const page = duels.connect({
        userId: account.userId, tenantId: account.tenantId, game, send,
        mayPlay: async () => duelOpen(game, account.tenantId) && (await accountOf(session))?.userId === account.userId,
        drop: () => {
          try {
            socket.close();
          } catch {
            /* already closing */
          }
        },
        there: () => Date.now() - heard.wall < duel.SILENT_MS,
      });
      const watch = setInterval(() => {
        if (Date.now() - heard.wall >= duel.SILENT_MS) page.quiet(heard.at);
      }, QUIET_CHECK_MS);
      watch.unref();
      const gone = (): void => {
        clearInterval(watch);
        page.closed();
      };
      socket.on('message', (data) => {
        heard = { wall: Date.now(), at: platform.now().getTime() };
        page.message(data.toString());
      });
      socket.on('close', gone);
      socket.on('error', gone);
    });
  };
}
