// @quad/config/games — the weekly release schedule (server-only: it reads a file). The web app shows
// it and the API sends release alerts from it, so both read the same dates from the same env.
//
// The schedule is read at request time from the server environment, so launching a week is a config
// change (AFTERCLASS_WEEK1_AT / AFTERCLASS_GAMES_FILE) and a restart, never a rebuild. Release slots
// that fall on a LiveOps break are skipped (ADR-0018). Until AFTERCLASS_WEEK1_AT holds a real time,
// launch is not set: no game has a date, none is released, and no release alert goes out.
import { readFileSync } from 'node:fs';
import { daily } from '@quad/core';
import { promoPushesAllowed } from './liveops.js';
import { GAMES, WEEKLY_GAMES } from './platform.js';
import { listTenants } from './tenants.js';

export type GameStatus = 'upcoming' | 'live' | 'ended' | 'archived';

/** A configured game. `status` here is only an operator override; see `withStatus` in the web app for the live one. */
export interface GameDefinition {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly week: number;
  /** Null until launch is set (AFTERCLASS_WEEK1_AT): there is no date to show or act on. */
  readonly releaseAt: string | null;
  readonly endsAt: string | null;
  /** Operator override. Only 'archived' is honored; every other state is derived from the clock. */
  readonly status?: GameStatus;
  /** Public game URL. Never linked while the game is unreleased or disabled. */
  readonly url: string;
  /** A game that is not enabled is never shown as playable, whatever its dates say. */
  readonly enabled: boolean;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

type Env = Record<string, string | undefined>;

/** Per-game overrides an operator may set in the JSON file (keyed by game id). */
type Override = Partial<Pick<GameDefinition, 'releaseAt' | 'endsAt' | 'status' | 'url' | 'enabled'>> & { readonly seconds?: unknown };

function validIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

let warnedInvalid = false;

/**
 * The launch time (Week 01), or null when launch is not set. Unset, empty or invalid all mean "not
 * set": there is no fallback date, so the site never shows a made-up release (ADR-0015). An invalid
 * value is logged once per process so the operator sees the typo.
 */
export function launchAt(env: Env = process.env): number | null {
  const raw = env['AFTERCLASS_WEEK1_AT']?.trim();
  if (!raw) return null;
  const iso = validIso(raw);
  if (iso) return Date.parse(iso);
  if (!warnedInvalid) {
    warnedInvalid = true;
    console.warn(`AFTERCLASS_WEEK1_AT is not a valid date (${JSON.stringify(raw)}); launch is treated as not set.`);
  }
  return null;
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

/**
 * The first `count` weekly release slots from Week 01, skipping every slot that lands on a LiveOps
 * break of the launch campus (winter break, recesses). A skipped slot is not moved earlier or to an
 * odd day: the lineup waits for the next weekly slot after the break (ADR-0018).
 */
export function releaseSlots(week1: number, count: number): number[] {
  const slots: number[] = [];
  // The calendar ends, and outside it nothing is a break, so this always finishes.
  for (let at = week1; slots.length < count; at += WEEK_MS) if (promoPushesAllowed(undefined, at)) slots.push(at);
  return slots;
}

/**
 * The configured lineup: break-aware derived dates, then any operator overrides from
 * AFTERCLASS_GAMES_FILE. Before launch is set every date is null, pinned ones included: a pin is a
 * date in a schedule that does not exist yet.
 */
export function loadGames(env: Env = process.env, originOf?: (slug: string) => string, platformOrigin?: string): readonly GameDefinition[] {
  const week1 = launchAt(env);
  const parent = env['AFTERCLASS_PLATFORM_HOST']?.trim() || 'afterclass.lol';
  const overrides = readOverrides(env);
  const slots = week1 === null ? [] : releaseSlots(week1, Math.max(0, ...WEEKLY_GAMES.map((g) => g.week)));
  // A campus may list the games it offers (none listed: all of them). A game that no active
  // campus offers is not playable from here, whatever its dates say.
  const campuses = listTenants().filter((t) => t.status === 'active');
  const offered = (id: string): boolean => campuses.some((t) => !t.games || t.games.includes(id));
  return WEEKLY_GAMES.map((seed) => {
    const o = overrides[seed.id] ?? {};
    // An operator's pinned date wins, even inside a break: that is a deliberate choice.
    const releaseAt = week1 === null ? null : validIso(o.releaseAt) ?? new Date(slots[seed.week - 1] as number).toISOString();
    const endsAt = releaseAt === null ? null : validIso(o.endsAt) ?? new Date(Date.parse(releaseAt) + WEEK_MS).toISOString();
    return {
      ...seed,
      releaseAt,
      endsAt,
      ...(o.status === 'archived' ? { status: 'archived' as const } : {}),
      // A game with a path lives on the platform root; every other on its own subdomain.
      url: o.url ?? (seed.path ? `${platformOrigin ?? `https://${parent}`}${seed.path}` : originOf?.(seed.slug) ?? `https://${seed.slug}.${parent}`),
      enabled: (o.enabled ?? seed.enabled ?? false) && offered(seed.id),
    };
  });
}

export interface ScheduledGame extends GameDefinition {
  readonly status: GameStatus;
  /** True only when visitors may follow `url`: enabled, and live, ended, or in early access. */
  readonly playable: boolean;
}

/**
 * Derive each game's live status from the clock. A disabled game is never live or playable. Before
 * launch is set (`releaseAt` null) nothing is released: every game is 'upcoming', and an enabled one
 * stays playable as early access, so the players already in are never locked out. The web landing page
 * and the API's homepage card (ADR-0021) both read it.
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

/**
 * Whether a daily game is on: enabled by its registry entry or by an operator in AFTERCLASS_GAMES_FILE
 * (`{ "daily": { "enabled": true } }`), and offered by at least one active campus. A daily game has no
 * release date: turning it on is a config change and a restart, like launching a week.
 */
export function dailyGameEnabled(id: string, env: Env = process.env): boolean {
  const seed = GAMES.find((g) => g.id === id && g.cadence === 'daily');
  if (!seed) return false;
  const offered = listTenants().some((t) => t.status === 'active' && (!t.games || t.games.includes(id)));
  return (readOverrides(env)[id]?.enabled ?? seed.enabled ?? false) && offered;
}

/**
 * Seconds a player has for one prompt of a daily game: the operator's `seconds` for it in
 * AFTERCLASS_GAMES_FILE (`{ "daily": { "enabled": true, "seconds": 15 } }`), or the game's own default.
 * Like every setting in that file it is read at request time and takes a restart to be safe to rely on.
 */
export function dailyPromptSeconds(id: string, env: Env = process.env): number {
  return daily.promptSeconds(readOverrides(env)[id]?.seconds);
}
