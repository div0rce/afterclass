// @quad/core — pairing (docs/PAIRING.md): guild recruiting suggestions and the duo queue. Pure.
//
// The only signals are how people play: which days they played lately and which games, read from
// the platform's per-day score rollup (game_days). Nothing about who a person is goes in. Same
// university is not a score: it is a filter applied before anything is ranked.
//
// `pairUp` is a greedy, deterministic pairing in the shape of the owner's one-knight-stand matcher,
// written fresh here from the idea (that repository carries no license): settle the hardest-to-place
// person first, give them their best available partner, and break every tie the same way each time.

import type { GuildSummary, PlayerCard } from './index.js';

/** Where someone played in the look-back window: UTC days (`YYYY-MM-DD`) and game ids. */
export interface PlaySignals {
  readonly days: readonly string[];
  readonly games: readonly string[];
}

/** How well two schedules line up. `sharedDays` and `sharedGames` are counts a page may show. */
export interface Affinity {
  /** 0..1: three parts shared days, one part shared games, each as overlap over the union. */
  readonly score: number;
  readonly sharedDays: number;
  readonly sharedGames: number;
}

/** Days played that count, back from today. */
export const PAIRING_LOOKBACK_DAYS = 28;

function overlap(a: readonly string[], b: readonly string[]): { shared: number; union: number } {
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const x of left) if (right.has(x)) shared++;
  return { shared, union: left.size + right.size - shared };
}

export function affinity(a: PlaySignals, b: PlaySignals): Affinity {
  const days = overlap(a.days, b.days);
  const games = overlap(a.games, b.games);
  const part = (o: { shared: number; union: number }): number => (o.union === 0 ? 0 : o.shared / o.union);
  return { score: 0.75 * part(days) + 0.25 * part(games), sharedDays: days.shared, sharedGames: games.shared };
}

/** Everyone's days and games together: a guild's schedule is the union of its members'. */
export function mergeSignals(all: readonly PlaySignals[]): PlaySignals {
  return { days: [...new Set(all.flatMap((s) => s.days))].sort(), games: [...new Set(all.flatMap((s) => s.games))].sort() };
}

/** Best first: score, then more shared days, then `key` so the order never depends on the input order. */
export function rankByAffinity<T>(items: readonly T[], of: (item: T) => Affinity, key: (item: T) => string): T[] {
  return [...items].sort((x, y) => {
    const a = of(x);
    const b = of(y);
    return b.score - a.score || b.sharedDays - a.sharedDays || (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0);
  });
}

/**
 * Pair people two by two. `canPair` says who may meet at all (blocks, a recent pairing); `score`
 * says how good a pair is. Each person is in at most one pair. Same input, same pairs.
 */
export function pairUp(ids: readonly string[], canPair: (a: string, b: string) => boolean, score: (a: string, b: string) => number): Array<[string, string]> {
  const people = [...new Set(ids)].sort();
  const options = new Map(people.map((id) => [id, people.filter((other) => other !== id && canPair(id, other) && canPair(other, id))]));
  const count = (id: string): number => options.get(id)?.length ?? 0;
  // Fewest options first: someone who can meet only one person gets them before a flexible person takes them.
  const order = [...people].sort((a, b) => count(a) - count(b) || (a < b ? -1 : 1));
  const free = new Set(people);
  const pairs: Array<[string, string]> = [];
  for (const id of order) {
    if (!free.has(id)) continue;
    const best = (options.get(id) ?? [])
      .filter((other) => free.has(other))
      .sort((a, b) => score(id, b) - score(id, a) || count(a) - count(b) || (a < b ? -1 : 1))[0];
    if (best === undefined) continue;
    free.delete(id);
    free.delete(best);
    pairs.push(id < best ? [id, best] : [best, id]);
  }
  return pairs;
}

/** GET /api/v1/pairing/guild */
export interface GuildSeekingResponse {
  readonly on: boolean;
  /** Present only when `on`: guilds with an open seat at your university, best schedule match first. */
  readonly guilds?: ReadonlyArray<{ readonly guild: GuildSummary; readonly sharedDays: number; readonly sharedGames: number }>;
  readonly lookbackDays: number;
}

/** GET /api/v1/guilds/:slug/recruits (members who may invite, while the guild has an open seat). */
export interface GuildRecruitsResponse {
  readonly recruits: ReadonlyArray<{ readonly card: PlayerCard; readonly sharedDays: number; readonly sharedGames: number }>;
  readonly lookbackDays: number;
}

/** GET/POST /api/v1/pairing/duo */
export type DuoStatus =
  | { readonly state: 'off' }
  | { readonly state: 'idle'; readonly timedOut?: boolean }
  | { readonly state: 'waiting'; readonly mode: string; readonly since: string; readonly expiresAt: string }
  | { readonly state: 'paired'; readonly mode: string; readonly at: string; readonly partner: PlayerCard };
