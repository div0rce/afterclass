// apps/web — Afterclass game registry (server-only data; plain functions so it is unit-testable).
// Afterclass is the parent platform; each GAME lives on its own subdomain. Games are a separate axis
// from UNIVERSITY tenants (@quad/config TENANTS): a game is "what you play", a tenant is "whose campus
// it is". Quad stays multi-tenant underneath; this registry only drives the platform landing page.
//
// The schedule is read at request time from the server environment, so launching a week is a config
// change (AFTERCLASS_WEEK1_AT / AFTERCLASS_GAMES_FILE) and a web restart, never a rebuild.
import { readFileSync } from 'node:fs';
import { GAMES, listTenants } from '@quad/config';

export type GameStatus = 'upcoming' | 'live' | 'ended' | 'archived';

/** A configured game. `status` here is only an operator override; see `withStatus` for the live one. */
export interface GameDefinition {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly week: number;
  readonly releaseAt: string;
  readonly endsAt: string;
  /** Operator override. Only 'archived' is honored; every other state is derived from the clock. */
  readonly status?: GameStatus;
  /** Public game URL. Never linked while the game is unreleased or disabled. */
  readonly url: string;
  /** A game that is not enabled is never shown as playable, whatever its dates say. */
  readonly enabled: boolean;
  /** An always-on game on the platform root (`GameSeed.path`): no release week, never featured. */
  readonly evergreen?: boolean;
}

export interface ScheduledGame extends GameDefinition {
  readonly status: GameStatus;
  /** True only when visitors may follow `url` (live or ended, and enabled). */
  readonly playable: boolean;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Fallback Week 01 start when AFTERCLASS_WEEK1_AT is unset (5 pm ET: after class). */
export const DEFAULT_WEEK1_AT = '2026-12-01T22:00:00.000Z';

// The lineup itself lives in @quad/config (the API reads it too). Dates are derived here (Week 01 +
// 7 days per week) unless the games file pins them. Each id also keys the game's cover art (`covers.tsx`).
const LINEUP = GAMES;

type Env = Record<string, string | undefined>;

/** An always-on game's end date: far enough away to mean "never". */
const EVERGREEN_END = '9999-12-31T00:00:00.000Z';

/** Per-game overrides an operator may set in the JSON file (keyed by game id). */
type Override = Partial<Pick<GameDefinition, 'releaseAt' | 'endsAt' | 'status' | 'url' | 'enabled'>>;

function validIso(value: string | undefined): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

function readOverrides(env: Env): Record<string, Override> {
  const file = env['AFTERCLASS_GAMES_FILE'];
  if (!file) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, Override>) : {};
  } catch {
    // ponytail: a bad file falls back to the derived schedule rather than taking the landing page down.
    return {};
  }
}

/** The configured lineup: derived dates, then any operator overrides from AFTERCLASS_GAMES_FILE. */
export function loadGames(env: Env = process.env, originOf?: (slug: string) => string): readonly GameDefinition[] {
  const week1 = Date.parse(validIso(env['AFTERCLASS_WEEK1_AT']) ?? DEFAULT_WEEK1_AT);
  const parent = env['AFTERCLASS_PLATFORM_HOST']?.trim() || 'afterclass.lol';
  const overrides = readOverrides(env);
  // A campus may list the games it offers (none listed: all of them). A game that no active
  // campus offers is not playable from here, whatever its dates say.
  const campuses = listTenants().filter((t) => t.status === 'active');
  const offered = (id: string): boolean => campuses.some((t) => !t.games || t.games.includes(id));
  return LINEUP.map((seed) => {
    const o = overrides[seed.id] ?? {};
    if (seed.path) {
      // Out since Week 01 and never over: it has no week of its own. Its page is on this same host.
      return {
        ...seed,
        releaseAt: new Date(week1).toISOString(),
        endsAt: EVERGREEN_END,
        ...(o.status === 'archived' ? { status: 'archived' as const } : {}),
        url: seed.path,
        enabled: (o.enabled ?? seed.enabled ?? false) && offered(seed.id),
        evergreen: true,
      };
    }
    const releaseAt = validIso(o.releaseAt) ?? new Date(week1 + (seed.week - 1) * WEEK_MS).toISOString();
    const endsAt = validIso(o.endsAt) ?? new Date(Date.parse(releaseAt) + WEEK_MS).toISOString();
    return {
      ...seed,
      releaseAt,
      endsAt,
      ...(o.status === 'archived' ? { status: 'archived' as const } : {}),
      url: o.url ?? originOf?.(seed.slug) ?? `https://${seed.slug}.${parent}`,
      enabled: (o.enabled ?? seed.enabled ?? false) && offered(seed.id),
    };
  });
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
  // The hero and the countdown follow the weekly lineup; an always-on game sits on the shelf only.
  const weekly = scheduled.filter((g) => !g.evergreen);
  const live = weekly.filter((g) => g.status === 'live');
  const played = weekly.filter((g) => g.playable);
  // A disabled game whose date has passed is delayed, not "next": the countdown would sit at zero.
  const upcoming = weekly.filter((g) => g.status === 'upcoming' && Date.parse(g.releaseAt) > now);
  return {
    featured: live.at(-1) ?? played.at(-1) ?? null,
    next: [...upcoming].sort((a, b) => Date.parse(a.releaseAt) - Date.parse(b.releaseAt))[0] ?? null,
    games: scheduled,
  };
}
