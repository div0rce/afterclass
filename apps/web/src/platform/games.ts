// apps/web — Afterclass game registry (server-only data; plain functions so it is unit-testable).
// Afterclass is the parent platform; each GAME lives on its own subdomain. Games are a separate axis
// from UNIVERSITY tenants (@quad/config TENANTS): a game is "what you play", a tenant is "whose campus
// it is". Quad stays multi-tenant underneath; this registry only drives the platform landing page.
//
// The dates themselves (Week 01, break-aware weekly slots, operator overrides) come from
// `@quad/config/games`, which the API's release alerts read too.
import type { GameDefinition, GameStatus } from '@quad/config/games';

export { DEFAULT_WEEK1_AT, loadGames, releaseSlots, type GameDefinition, type GameStatus } from '@quad/config/games';

export interface ScheduledGame extends GameDefinition {
  readonly status: GameStatus;
  /** True only when visitors may follow `url` (live or ended, and enabled). */
  readonly playable: boolean;
}

/** Derive each game's live status from the clock. A disabled game is never live or playable. */
export function withStatus(games: readonly GameDefinition[], now: number): readonly ScheduledGame[] {
  return games.map((g) => {
    let status: GameStatus;
    if (g.status === 'archived') status = 'archived';
    else if (!g.enabled || now < Date.parse(g.releaseAt)) status = 'upcoming';
    else if (now < Date.parse(g.endsAt)) status = 'live';
    else status = 'ended';
    return { ...g, status, playable: g.enabled && (status === 'live' || status === 'ended') };
  });
}

export interface Lineup {
  /** The live game, else the most recent playable one; null before Week 01. */
  readonly featured: ScheduledGame | null;
  /** The next game to release (earliest future release date), for the countdown. */
  readonly next: ScheduledGame | null;
  readonly games: readonly ScheduledGame[];
}

export function lineup(games: readonly GameDefinition[], now: number): Lineup {
  const scheduled = [...withStatus(games, now)].sort((a, b) => a.week - b.week);
  const live = scheduled.filter((g) => g.status === 'live');
  const played = scheduled.filter((g) => g.playable);
  // A disabled game whose date has passed is delayed, not "next": the countdown would sit at zero.
  const upcoming = scheduled.filter((g) => g.status === 'upcoming' && Date.parse(g.releaseAt) > now);
  return {
    featured: live.at(-1) ?? played.at(-1) ?? null,
    next: [...upcoming].sort((a, b) => Date.parse(a.releaseAt) - Date.parse(b.releaseAt))[0] ?? null,
    games: scheduled,
  };
}
