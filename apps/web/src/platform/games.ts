// apps/web — Afterclass game registry (server-only data; plain functions so it is unit-testable).
// Afterclass is the parent platform; each GAME lives on its own subdomain. Games are a separate axis
// from UNIVERSITY tenants (@quad/config TENANTS): a game is "what you play", a tenant is "whose campus
// it is". Quad stays multi-tenant underneath; this registry only drives the platform landing page.
//
// The dates themselves (Week 01, break-aware weekly slots, operator overrides) come from
// `@quad/config/games`, which the API's release alerts read too.
import { withStatus, type GameDefinition, type ScheduledGame } from '@quad/config/games';

export { dailyGameEnabled, dailyPromptSeconds, launchAt, loadGames, releaseSlots, withStatus, type GameDefinition, type GameStatus, type ScheduledGame } from '@quad/config/games';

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
