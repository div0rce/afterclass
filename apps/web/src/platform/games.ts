// apps/web — Afterclass game registry (server-only data; plain functions so it is unit-testable).
// Afterclass is the parent platform; each GAME lives on its own subdomain. Games are a separate axis
// from UNIVERSITY tenants (@quad/config TENANTS): a game is "what you play", a tenant is "whose campus
// it is". Quad stays multi-tenant underneath; this registry only drives the platform landing page.
//
// The dates themselves (Week 01, break-aware weekly slots, operator overrides) come from
// `@quad/config/games`, which the API's release alerts read too.
import type { GameDefinition, GameStatus } from '@quad/config/games';

export { launchAt, loadGames, releaseSlots, type GameDefinition, type GameStatus } from '@quad/config/games';

export interface ScheduledGame extends GameDefinition {
  readonly status: GameStatus;
  /** True only when visitors may follow `url`: enabled, and live, ended, or in early access. */
  readonly playable: boolean;
}

/**
 * Derive each game's live status from the clock. A disabled game is never live or playable. Before
 * launch is set (`releaseAt` null) nothing is released: every game is 'upcoming', and an enabled one
 * stays playable as early access, so the players already in are never locked out.
 */
export function withStatus(games: readonly GameDefinition[], now: number): readonly ScheduledGame[] {
  return games.map((g) => {
    let status: GameStatus;
    if (g.status === 'archived') status = 'archived';
    else if (!g.enabled || g.releaseAt === null || now < Date.parse(g.releaseAt)) status = 'upcoming';
    else if (g.endsAt === null || now < Date.parse(g.endsAt)) status = 'live';
    else status = 'ended';
    const early = g.releaseAt === null && status === 'upcoming';
    return { ...g, status, playable: g.enabled && (status === 'live' || status === 'ended' || early) };
  });
}

/** In early access: playable before launch is set, so not "out" and not "released". */
export function isEarlyAccess(g: ScheduledGame): boolean {
  return g.playable && g.releaseAt === null;
}

export interface Lineup {
  /** The live game, else the most recent playable one (early access before launch); null before Week 01. */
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
  // Before launch no game has a date, so there is no next release and no countdown.
  const upcoming = scheduled.filter((g): g is ScheduledGame & { releaseAt: string } => g.status === 'upcoming' && g.releaseAt !== null && Date.parse(g.releaseAt) > now);
  return {
    featured: live.at(-1) ?? played.at(-1) ?? null,
    next: [...upcoming].sort((a, b) => Date.parse(a.releaseAt) - Date.parse(b.releaseAt))[0] ?? null,
    games: scheduled,
  };
}
