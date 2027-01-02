// @quad/config/games — the weekly release schedule (server-only: it reads a file). The web app shows
// it and the API sends release alerts from it, so both read the same dates from the same env.
//
// The schedule is read at request time from the server environment, so launching a week is a config
// change (AFTERCLASS_WEEK1_AT / AFTERCLASS_GAMES_FILE) and a restart, never a rebuild. A weekly runs
// Monday to Friday on the campus clock (ADR-0031): Week 01 opens at AFTERCLASS_WEEK1_AT, every later
// week at midnight on a Monday, and each closes when its Friday ends. A Monday that falls on a
// LiveOps break is skipped (ADR-0018). A game can run more than once: a re-run week brings one back.
// Until AFTERCLASS_WEEK1_AT holds a real time, launch is not set: no game has a date, none is
// released, and no release alert goes out.
import { readFileSync } from 'node:fs';
import { blackout, daily, household, platform, valentine } from '@quad/core';
import { campusCalendar, promoPushesAllowed } from './liveops.js';
import { forAdults, GAMES, RERUN_WEEKS, WEEKLY_GAMES } from './platform.js';
import { listTenants } from './tenants.js';

export type GameStatus = 'upcoming' | 'live' | 'ended' | 'archived';

/** A configured game. `status` here is only an operator override; see `withStatus` in the web app for the live one. */
export interface GameDefinition {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  /** The week of the lineup the game first runs in. */
  readonly week: number;
  /** When the game first comes out. Null until launch is set (AFTERCLASS_WEEK1_AT): there is no date to show or act on. */
  readonly releaseAt: string | null;
  /** When that first week closes. */
  readonly endsAt: string | null;
  /** Every week the game runs, the first one included, in order. Empty until launch is set. */
  readonly runs: readonly GameRun[];
  /** Operator override. Only 'archived' is honored; every other state is derived from the clock. */
  readonly status?: GameStatus;
  /** Public game URL. Never linked while the game is unreleased or disabled. */
  readonly url: string;
  /** A game that is not enabled is never shown as playable, whatever its dates say. */
  readonly enabled: boolean;
}

/** One week a game runs: it opens at `releaseAt` and closes at `endsAt`. */
export interface GameRun {
  readonly week: number;
  readonly releaseAt: string;
  readonly endsAt: string;
}

/** One week of the lineup. */
export interface WeekSlot {
  readonly week: number;
  /** Null until launch is set. */
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  /** The game that runs this week; null for a re-run week nobody has filled yet. */
  readonly gameId: string | null;
  /** A week that brings an earlier game back. */
  readonly rerun: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Where the launch campus keeps its clock; the lineup's Mondays and Fridays are counted on it. */
const CAMPUS_TZ = campusCalendar(undefined)?.timeZone ?? 'America/New_York';

type Env = Record<string, string | undefined>;

/** Per-game overrides an operator may set in the JSON file (keyed by game id). */
type Override = Partial<Pick<GameDefinition, 'releaseAt' | 'endsAt' | 'status' | 'url' | 'enabled'>> & { readonly app?: unknown; readonly seconds?: unknown; readonly firstDay?: unknown; readonly revealAt?: unknown };

/** The file's one key that is not a game: which game each later week runs (`{ "schedule": { "4": "rps" } }`). */
const SCHEDULE_KEY = 'schedule';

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

/** 0 is Sunday. The day of the week of a campus date, which is the same on every clock. */
function weekday(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

/**
 * The first `count` weeks from Week 01, each with when it opens and closes. Week 01 opens at `week1`
 * itself (launch day need not be a Monday) and closes when its Friday ends. Every later week opens at
 * campus midnight on a Monday and closes at the end of that Friday. A Monday inside a LiveOps break of
 * the launch campus (winter break, recesses) is skipped, not filled: the lineup waits (ADR-0018).
 */
export function weekSlots(week1: number, count: number): { readonly startsAt: number; readonly endsAt: number }[] {
  if (count <= 0) return [];
  const starts = (day: string): number => platform.dayStarts(day, CAMPUS_TZ).getTime();
  const first = platform.localDay(new Date(week1), CAMPUS_TZ);
  // Launching on a Saturday or Sunday would leave no weekdays: Week 01 then runs through the next Friday.
  const toSaturday = ((6 - weekday(first) + 7) % 7) || 7;
  const slots = [{ startsAt: week1, endsAt: starts(platform.addDays(first, toSaturday)) }];
  let monday = platform.addDays(first, ((8 - weekday(first)) % 7) || 7);
  // Week 01 that ran through the following Friday already used that Monday.
  while (starts(monday) < (slots[0] as { endsAt: number }).endsAt) monday = platform.addDays(monday, 7);
  // The calendar ends, and outside it nothing is a break, so this always finishes.
  for (; slots.length < count; monday = platform.addDays(monday, 7)) {
    const at = starts(monday);
    if (promoPushesAllowed(undefined, at)) slots.push({ startsAt: at, endsAt: starts(platform.addDays(monday, 5)) });
  }
  return slots;
}

/** The game an operator named for each week in the games file, for the weeks a seed does not fill. */
function scheduleOverrides(env: Env): ReadonlyMap<number, string> {
  const raw = (readOverrides(env) as Record<string, unknown>)[SCHEDULE_KEY];
  const out = new Map<number, string>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, id] of Object.entries(raw as Record<string, unknown>)) {
    const week = Number(key);
    // Only a registered weekly game can run, and only after its own first week: a game cannot come
    // back before it has come out. A typo leaves the week unfilled rather than broken.
    if (Number.isInteger(week) && week >= 1 && week <= 52 && typeof id === 'string' && WEEKLY_GAMES.some((g) => g.id === id && g.week < week)) out.set(week, id);
  }
  return out;
}

/**
 * The lineup week by week: each game in the week its registry entry names, the re-run weeks
 * (`RERUN_WEEKS`), and any week an operator added in the games file. An operator's entry wins for a
 * re-run week or a week past the registry; it never replaces a game's own first week.
 */
export function loadWeeks(env: Env = process.env): readonly WeekSlot[] {
  const week1 = launchAt(env);
  const named = scheduleOverrides(env);
  const pins = readOverrides(env);
  // A staged game sits in the week it is planned for; a weekly game's own week wins over it.
  const seeded = new Map([...GAMES.flatMap((g): [number, string][] => (g.plannedWeek ? [[g.plannedWeek, g.id]] : [])), ...WEEKLY_GAMES.map((g): [number, string] => [g.week, g.id])]);
  const last = Math.max(0, ...seeded.keys(), ...RERUN_WEEKS, ...named.keys());
  const slots = week1 === null ? [] : weekSlots(week1, last);
  const weeks: WeekSlot[] = [];
  for (let week = 1; week <= last; week++) {
    const own = seeded.get(week);
    const gameId = own ?? named.get(week) ?? null;
    const slot = slots[week - 1];
    // A week with no seed and no entry is not part of the lineup, unless it is a re-run week waiting to be filled.
    if (gameId === null && !RERUN_WEEKS.includes(week)) continue;
    // An operator's pinned date moves a game's own first week, here as in `loadGames`, so the arcade
    // and the reports count the week from the day the game really opens.
    const pin = own && slot ? pins[own] ?? {} : {};
    const pinned = validIso(pin.releaseAt);
    weeks.push({
      week,
      startsAt: slot ? pinned ?? new Date(slot.startsAt).toISOString() : null,
      endsAt: slot ? validIso(pin.endsAt) ?? (pinned ? new Date(Date.parse(pinned) + 5 * DAY_MS).toISOString() : new Date(slot.endsAt).toISOString()) : null,
      gameId,
      rerun: own === undefined,
    });
  }
  return weeks;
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
  const weeks = loadWeeks(env);
  // A campus may list the games it offers (none listed: all of them). A game that no active
  // campus offers is not playable from here, whatever its dates say.
  const campuses = listTenants().filter((t) => t.status === 'active');
  const offered = (id: string): boolean => campuses.some((t) => !t.games || t.games.includes(id));
  return WEEKLY_GAMES.map((seed) => {
    const o = overrides[seed.id] ?? {};
    const derived = weeks.flatMap((w): GameRun[] => (w.gameId === seed.id && w.startsAt && w.endsAt ? [{ week: w.week, releaseAt: w.startsAt, endsAt: w.endsAt }] : []));
    const own = derived.find((r) => r.week === seed.week);
    // An operator's pinned date wins for the game's first week, even inside a break: that is a deliberate choice.
    const releaseAt = week1 === null || !own ? null : validIso(o.releaseAt) ?? own.releaseAt;
    const endsAt = releaseAt === null || !own ? null : validIso(o.endsAt) ?? (validIso(o.releaseAt) ? new Date(Date.parse(releaseAt) + 5 * DAY_MS).toISOString() : own.endsAt);
    const runs = releaseAt === null || endsAt === null ? [] : derived.map((r) => (r.week === seed.week ? { week: r.week, releaseAt, endsAt } : r));
    return {
      ...seed,
      releaseAt,
      endsAt,
      runs,
      ...(o.status === 'archived' ? { status: 'archived' as const } : {}),
      // A game with a path lives on the platform root; every other on its own subdomain.
      url: o.url ?? (seed.path ? `${platformOrigin ?? `https://${parent}`}${seed.path}` : originOf?.(seed.slug) ?? `https://${seed.slug}.${parent}`),
      enabled: (o.enabled ?? seed.enabled ?? false) && offered(seed.id),
    };
  });
}

export interface ScheduledGame extends GameDefinition {
  readonly status: GameStatus;
  /** The week the game is in now, or the next one it will run in; null when it has no week ahead. */
  readonly run: GameRun | null;
  /** True only when visitors may follow `url`: enabled, and live, ended, or in early access. */
  readonly playable: boolean;
}

/**
 * Derive each game's live status from the clock. A game is live during a week it runs and ended
 * between and after them. A disabled game is never live or playable. Before
 * launch is set (`releaseAt` null) nothing is released: every game is 'upcoming', and an enabled one
 * stays playable as early access, so the players already in are never locked out. The web landing page
 * and the API's homepage card (ADR-0021) both read it.
 */
export function withStatus(games: readonly GameDefinition[], now: number): readonly ScheduledGame[] {
  return games.map((g) => {
    const inRun = g.runs.find((r) => Date.parse(r.releaseAt) <= now && now < Date.parse(r.endsAt));
    const nextRun = g.runs.find((r) => now < Date.parse(r.releaseAt));
    let status: GameStatus;
    if (g.status === 'archived') status = 'archived';
    else if (!g.enabled || g.releaseAt === null || now < Date.parse(g.releaseAt)) status = 'upcoming';
    // Live in any week it runs, its first or a re-run; between them it has ended and can still be opened.
    else if (inRun) status = 'live';
    else status = 'ended';
    const early = g.releaseAt === null && status === 'upcoming';
    return { ...g, status, run: inRun ?? nextRun ?? null, playable: g.enabled && (status === 'live' || status === 'ended' || early) };
  });
}

/**
 * Whether a daily game is on: enabled by its registry entry or by an operator in AFTERCLASS_GAMES_FILE
 * (`{ "daily": { "enabled": true } }`), and offered by at least one active campus. A daily game has no
 * release date: turning it on is a config change and a restart, like launching a week.
 */
export function dailyGameEnabled(id: string, env: Env = process.env): boolean {
  return switchedOn(id, 'daily', env);
}

/**
 * Whether a head-to-head game is on (docs/DUELS.md): the same switch as a daily game's, for a game
 * whose cadence is 'duel' (`{ "squirrels": { "enabled": true } }`).
 */
export function duelGameEnabled(id: string, env: Env = process.env): boolean {
  return switchedOn(id, 'duel', env);
}

/**
 * Whether a quick arcade game is on: the same switch again, for a game whose cadence is 'arcade'
 * (`{ "list": { "enabled": true } }`).
 */
export function arcadeGameEnabled(id: string, env: Env = process.env): boolean {
  return switchedOn(id, 'arcade', env);
}

/**
 * Whether a game for adults (ADR-0050) may be opened in the iPhone app as well as on the site: a second switch,
 * off until an operator sets it (`{ "deadline": { "enabled": true, "app": true } }`), because the App Store's
 * answers and rules are the app's alone (ADR-0062). Every other game is in the app whenever it is on.
 */
export const inAppToo = (id: string, env: Env = process.env): boolean => !forAdults(id) || readOverrides(env)[id]?.app === true;

/** Whether a game played whenever people get together is on (party rooms and what they play, docs/PARTY.md): `{ "party": { "enabled": true } }`. */
export function openGameEnabled(id: string, env: Env = process.env): boolean {
  return switchedOn(id, 'open', env);
}

/** Whether a game for two (docs/GROUND.md) is on: the same switch again, for a game whose cadence is 'pair'. */
export function pairGameEnabled(id: string, env: Env = process.env): boolean {
  return switchedOn(id, 'pair', env);
}

/**
 * The parts of a campus's arcade that are not games: clubs and what's on (`clubs`), the hall race (`halls`)
 * and the top played row (`top`), docs/CLUBS.md; ride share (`rides`) and student drivers in it (`drivers`),
 * docs/RIDES.md. Each is off until an operator enables it in AFTERCLASS_GAMES_FILE
 * (`{ "clubs": { "enabled": true } }`).
 */
export const CAMPUS_PARTS = ['clubs', 'halls', 'top', 'rides', 'drivers'] as const;
export type CampusPart = (typeof CAMPUS_PARTS)[number];
export const campusPartEnabled = (part: CampusPart, env: Env = process.env): boolean => readOverrides(env)[part]?.enabled === true;

function switchedOn(id: string, cadence: 'daily' | 'duel' | 'arcade' | 'open' | 'pair', env: Env): boolean {
  const seed = GAMES.find((g) => g.id === id && g.cadence === cadence);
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

/**
 * Whether a seasonal game is on: enabled by an operator in AFTERCLASS_GAMES_FILE
 * (`{ "valentine": { "enabled": true } }`) and offered by at least one active campus. Its days are the
 * calendar's, so turning it on never sets a date: it only lets the season it is in be played.
 */
export function seasonalGameEnabled(id: string, env: Env = process.env): boolean {
  const seed = GAMES.find((g) => g.id === id && g.cadence === 'seasonal');
  if (!seed) return false;
  const offered = listTenants().some((t) => t.status === 'active' && (!t.games || t.games.includes(id)));
  return (readOverrides(env)[id]?.enabled ?? seed.enabled ?? false) && offered;
}

/**
 * The days an operator pinned for a seasonal game in AFTERCLASS_GAMES_FILE
 * (`{ "valentine": { "firstDay": "2027-01-29", "revealAt": "2027-02-12T22:00:00Z" } }`). Unpinned, the
 * game keeps its own calendar days. A pinned first day moves the whole season, to any dates. The
 * game's rules decide whether a pin is usable.
 */
export function seasonPins(id: string, env: Env = process.env): { readonly firstDay?: string; readonly revealAt?: string } {
  const o = readOverrides(env)[id] ?? {};
  return { ...(typeof o.firstDay === 'string' ? { firstDay: o.firstDay } : {}), ...(typeof o.revealAt === 'string' ? { revealAt: o.revealAt } : {}) };
}

/**
 * Whether Blackout is on: an operator has enabled it in AFTERCLASS_GAMES_FILE
 * (`{ "blackout": { "enabled": true } }`). It is the launch week's event, not a game, so it has no
 * registry entry; its days are the campus's launch day and the three after it (docs/BLACKOUT.md).
 */
export function blackoutEnabled(env: Env = process.env): boolean {
  return readOverrides(env)[blackout.BLACKOUT]?.enabled === true;
}

/**
 * Whether the household is on (docs/HOUSEHOLD.md): an operator has enabled it in AFTERCLASS_GAMES_FILE
 * (`{ "household": { "enabled": true } }`). It is not a game, so it has no registry entry.
 */
export function householdEnabled(env: Env = process.env): boolean {
  return readOverrides(env)[household.HOUSEHOLD]?.enabled === true;
}

/**
 * The first day an operator pinned Blackout to (`{ "blackout": { "enabled": true, "firstDay": "2027-01-12" } }`),
 * to rehearse it on a test site; null to run on the campus's launch day. A value that is not a day is ignored.
 */
export function blackoutFirstDay(env: Env = process.env): string | null {
  const day = readOverrides(env)[blackout.BLACKOUT]?.firstDay;
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? day : null;
}

/** Where Valentine's season stands on a campus's clock. */
export interface ValentineStatus {
  /** Whether an operator has turned the game on. Off, its page only says it is coming. */
  readonly enabled: boolean;
  /** The campus day, and the season that day belongs to. */
  readonly today: string;
  readonly season: valentine.Season;
  readonly phase: valentine.Phase;
  /** The moment the next campus day begins. */
  readonly turnsAt: string;
}

/**
 * Valentine's season at a moment, on the clock of `zone` (the launch campus's when none is named),
 * with any days an operator pinned. The arcade and the room read it to say what is true today.
 */
export function valentineStatus(now: number, env: Env = process.env, zone: string = CAMPUS_TZ): ValentineStatus {
  const today = platform.localDay(new Date(now), zone);
  const season = valentine.seasonOn(today, zone, seasonPins(valentine.VALENTINE_GAME, env));
  return { enabled: seasonalGameEnabled(valentine.VALENTINE_GAME, env), today, season, phase: valentine.phaseOf(season, today, now), turnsAt: valentine.turnsAt(today, zone) };
}
