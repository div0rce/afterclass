// apps/api — a player's own next step in every game (docs/FEED.md §7.15, docs/RUNS.md §11).
//
//   GET /api/v1/next/game?after=<id>   what to play after a round of something else: one game, its line and its key
//
// This is the one list the feed's game cards, the homepage card and the end of a round choose from. It is
// built from the registry: a game with a page of its own that is open is on it the day it is switched on,
// with no code here. What the game keeps about the player makes its turn say more than its tagline: a game
// of runs is read from its own rules (a run of the day, a shop, a ladder, nights), and the others have a
// reader in READS. Words are @quad/core's (`turns.wordsOf`). Nothing here writes, and nothing is for sale.
import type { FastifyPluginAsync } from 'fastify';
import { ground, platform as contracts, runs as rules, squirrels, turns } from '@quad/core';
import * as sandwich from '@quad/sandwich';
import { GAMES, campusOffers, titleOf, type GameSeed } from '@quad/config';
import { arcadeGameEnabled, duelGameEnabled, openGameEnabled, pairGameEnabled } from '@quad/config/games';
import { fromApp, unknownTo } from './adults.js';
import { noStore, query, requireAccount } from './http.js';
import type { Platform } from './platform.js';
import { RUN_RULES } from './runs.js';
import { campusZone } from './streaks.js';

export interface TurnCtx {
  readonly platform: Platform;
  readonly tenantId: string;
  readonly userId: string;
  readonly now: Date;
  /** The campus's own day. */
  readonly day: string;
  /** They have finished a round of it before, on any day. */
  readonly played: boolean;
}

/** Each way a game on the platform is open at any hour, by its cadence. A game of another cadence has a card of its own (`ELSEWHERE`). */
const SWITCH: Readonly<Partial<Record<NonNullable<GameSeed['cadence']>, (id: string) => boolean>>> = {
  arcade: (id) => arcadeGameEnabled(id), duel: (id) => duelGameEnabled(id), pair: (id) => pairGameEnabled(id), open: (id) => openGameEnabled(id),
};

/** Whether the registry puts a game on this list: it has a page, and it is open whenever it is on. */
export const takesTurns = (g: GameSeed): boolean => g.path !== undefined && g.cadence !== undefined && SWITCH[g.cadence] !== undefined;

/** The three ways a player is offered a game. */
export type Way = 'mix' | 'moment' | 'next';
/**
 * Every game in the registry is offered all three ways. One that is not says why here, or the check in
 * `turns.test.ts` fails: a game cannot be forgotten.
 */
export const ELSEWHERE: Readonly<Record<string, Readonly<Partial<Record<Way, string>>>>> = {
  quad: { mix: 'the pixel card', next: 'the territory and play_quad cards' },
  daily: { mix: 'the Today card that opens the feed, and the said and call cards', next: 'the daily band above the card' },
  rps: { mix: 'the week card while its week is on, and the quick match', next: 'the game on top of the arcade while its week is on' },
  bracket: { mix: 'the week card while its week is on', next: 'the game on top of the arcade while its week is on', moment: 'a vote is the campus’s: there is no score of one player’s to beat' },
  hunt: { mix: 'the hint card', next: 'the game on top of the arcade while its week is on', moment: 'a find is a place, and a card never says where' },
  valentine: { mix: 'its own page asks who wants to play', next: 'its own page asks who wants to play', moment: 'answers in it are private' },
  party: { moment: 'what a room played stays in the room' },
};
/** What a room plays has no page: a room is the only way in, and the room is what is offered. */
export const roomOnly = (g: GameSeed): boolean => g.cadence === 'open' && g.path === undefined;

/** A game of runs, read from its own rules. Null when today has nothing left for them to do in it. */
async function runTurn({ platform: { repo }, userId, day, played: before }: TurnCtx, game: string): Promise<turns.Turn | null> {
  if (!before) return { kind: 'new' };
  const played = RUN_RULES[game];
  if (!played) return { kind: 'plain' };
  const { version, shop, rungs, nights, daily } = played;
  const month = `${day.slice(0, 7)}-01`;
  if (nights) {
    const night = rules.nightOf(nights, day);
    const beaten = await repo.runs.nightsBeaten(userId, game, version, nights, month);
    return beaten.includes(night) ? null : { kind: 'night', night, done: beaten.length, of: nights };
  }
  if (rungs) {
    const top = await repo.runs.climbed(userId, game, month);
    const special = daily && game === 'sandwich' ? sandwich.specialOf(day) : null;
    return { kind: 'cook', rung: Math.min(rungs - 1, top === null ? 0 : top + 1), special: special ? sandwich.SPECIALS[special].name : null };
  }
  if (shop) {
    const [{ earned, kit: raw }, { today }] = await Promise.all([repo.runs.gear(userId, game), repo.runs.best(userId, game, version, day)]);
    const kit = rules.readKit(shop, raw);
    const coins = Math.max(0, earned - rules.kitCost(shop, kit));
    // The nearest upgrade there are words for.
    const next = shop.items.flatMap(({ id }) => {
      const cost = rules.nextCost(shop, kit, id);
      const level = kit[id] ?? 0;
      return cost === null || turns.gearWords(game, id, level) === null ? [] : [{ item: id, level, more: cost - coins }];
    }).sort((a, b) => a.more - b.more)[0];
    if (next && next.more <= 0) return { kind: 'buy', item: next.item, level: next.level };
    if (today === null) return { kind: 'today' };
    return next ? { kind: 'save', ...next } : { kind: 'plain' };
  }
  return { kind: 'plain' };
}

/** What each other game keeps about a player. A game with no reader here is offered by its tagline. */
const READS: Readonly<Record<string, (ctx: TurnCtx) => Promise<turns.Turn | null>>> = {
  squirrels: async ({ tenantId, day, played }) => {
    if (!played) return { kind: 'new' };
    const [year, month] = day.split('-').map(Number) as [number, number];
    // Midnight on the first of next month, where the campus is: the same moment the lobby counts down to.
    const ends = contracts.nextMidnight(new Date(Date.UTC(year, month, 0, 11)), campusZone(tenantId));
    return { kind: 'twist', twist: squirrels.twistOn(Math.floor(Date.parse(day) / 86_400_000)), ends: ends.toISOString() };
  },
  ground: async ({ platform: { repo }, userId, played }) => {
    // A camp is read before the first night is counted as a play: a player can be waited for on day 1.
    const life = await repo.ground.life(userId);
    if (life?.status === 'waiting') return null;
    if (life?.status === 'camp' && life.campId) {
      const camp = await repo.ground.camp(life.campId);
      const seat = camp ? camp.seats.indexOf(userId) : -1;
      if (!camp || seat < 0) return { kind: 'plain' };
      const mine = seat as ground.SeatNo;
      // Their turn is done and the night waits on the other one: there is nothing to do.
      if (ground.stepOf(camp.state.seats[mine].turn) === 'done') return null;
      const them = ground.other(mine);
      return { kind: 'camp', day: camp.state.seats[mine].day, waited: camp.seats[them] !== null && ground.stepOf(camp.state.seats[them].turn) === 'done' };
    }
    const days = life?.pack ? ground.lasted(life.pack) : 0;
    return days > 0 ? { kind: 'rest', days } : { kind: played ? 'plain' : 'new' };
  },
  // Who was in a room is not kept as a play of theirs, so nothing is said about whether they have been in one.
  party: async () => ({ kind: 'plain' }),
};

export interface PlayerTurn extends turns.GameTurn {
  /** They have played it on this campus day. */
  readonly today: boolean;
}

/**
 * Every open game this player may be told about, with their next step in it, in the order they are met
 * today. A game with nothing left for them today is not on it.
 */
export async function turnsFor(platform: Platform, who: { readonly tenantId: string; readonly userId: string; readonly now: Date; readonly inApp: boolean }): Promise<PlayerTurn[]> {
  const { tenantId, userId, now, inApp } = who;
  const day = contracts.localDay(now, campusZone(tenantId));
  const open = GAMES.filter((g) => takesTurns(g) && campusOffers(tenantId, g.id) && SWITCH[g.cadence as NonNullable<GameSeed['cadence']>]?.(g.id) === true);
  if (open.length === 0) return [];
  const [secret, played] = await Promise.all([unknownTo(platform, open.map((g) => g.id), { userId, inApp }), platform.repo.progress.gamesPlayed(userId)]);
  const last = new Map(played.map((p) => [p.gameId, p.lastAt]));
  const all = await Promise.all(open.filter((g) => !secret.has(g.id)).map(async (g): Promise<PlayerTurn[]> => {
    const at = last.get(g.id);
    const ctx: TurnCtx = { platform, tenantId, userId, now, day, played: at !== undefined };
    // One game that cannot be read costs the player its better line, not the list.
    const turn = await (READS[g.id]?.(ctx) ?? runTurn(ctx, g.id)).catch((err: unknown): turns.Turn => {
      platform.warn(`a next step in ${g.id} was not read`, err);
      return { kind: 'plain' };
    });
    return turn ? [{ game: g.id, name: titleOf(g.id, inApp), tagline: g.tagline, path: g.path as string, turn, today: at !== undefined && contracts.localDay(at, campusZone(tenantId)) === day }] : [];
  }));
  return turns.order(all.flat(), userId, day);
}

/** What is worth a card of its own: a real next step, or a game they have not played today. */
export const worthACard = (t: PlayerTurn): boolean => t.turn.kind !== 'plain' || !t.today;

/**
 * What to play after a round of `after`: the first next step in another game, those not played today
 * before the rest. Somebody waiting in a camp comes before both.
 */
export function afterRound(all: readonly PlayerTurn[], after: string | null): PlayerTurn | null {
  const others = all.filter((t) => t.game !== after);
  return others.find((t) => t.turn.kind === 'camp') ?? others.find((t) => !t.today) ?? others[0] ?? null;
}

export function makeTurnRoutes(platform: Platform): FastifyPluginAsync {
  const read = { preHandler: platform.limit('next-game', 120, 60) };
  return async (app) => {
    app.get('/api/v1/next/game', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { tenantId, userId } = account;
      const next = afterRound(await turnsFor(platform, { tenantId, userId, now: platform.now(), inApp: fromApp(request) }), query(request)['after'] ?? null);
      noStore(reply);
      return reply.send({ next: next ? { game: next.game, name: next.name, ...turns.wordsOf(next, campusZone(tenantId)) } : null } satisfies turns.NextGameResponse);
    });
  };
}
