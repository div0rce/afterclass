// @quad/config/games — the weekly release schedule (server-only: it reads a file). The web app shows
// it and the API sends release alerts from it, so both read the same dates from the same env.
//
// The schedule is read at request time from the server environment, so launching a week is a config
// change (AFTERCLASS_WEEK1_AT / AFTERCLASS_GAMES_FILE) and a restart, never a rebuild. Release slots
// that fall on a LiveOps break are skipped (ADR-0018).
import { readFileSync } from 'node:fs';
import { promoPushesAllowed } from './liveops.js';
import { GAMES } from './platform.js';
import { listTenants } from './tenants.js';

export type GameStatus = 'upcoming' | 'live' | 'ended' | 'archived';

/** A configured game. `status` here is only an operator override; see `withStatus` in the web app for the live one. */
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
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Fallback Week 01 start when AFTERCLASS_WEEK1_AT is unset (5 pm ET: after class). */
export const DEFAULT_WEEK1_AT = '2026-12-01T22:00:00.000Z';

type Env = Record<string, string | undefined>;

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

/** The configured lineup: break-aware derived dates, then any operator overrides from AFTERCLASS_GAMES_FILE. */
export function loadGames(env: Env = process.env, originOf?: (slug: string) => string): readonly GameDefinition[] {
  const week1 = Date.parse(validIso(env['AFTERCLASS_WEEK1_AT']) ?? DEFAULT_WEEK1_AT);
  const parent = env['AFTERCLASS_PLATFORM_HOST']?.trim() || 'afterclass.lol';
  const overrides = readOverrides(env);
  const slots = releaseSlots(week1, Math.max(0, ...GAMES.map((g) => g.week)));
  // A campus may list the games it offers (none listed: all of them). A game that no active
  // campus offers is not playable from here, whatever its dates say.
  const campuses = listTenants().filter((t) => t.status === 'active');
  const offered = (id: string): boolean => campuses.some((t) => !t.games || t.games.includes(id));
  return GAMES.map((seed) => {
    const o = overrides[seed.id] ?? {};
    // An operator's pinned date wins, even inside a break: that is a deliberate choice.
    const releaseAt = validIso(o.releaseAt) ?? new Date(slots[seed.week - 1] as number).toISOString();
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
