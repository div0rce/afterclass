// @quad/config — the Afterclass platform: its root host, the games that live under it, and which
// hosts the platform trusts (for the shared session cookie, CSRF origin checks and sign-in return
// URLs). Pure functions over an explicit env, so the web app and the API always agree.
//
// Two independent dimensions (docs/MULTI_TENANCY.md §12a): a GAME is what you play and has a
// subdomain of the platform host; a TENANT is whose campus it is and is resolved by `tenants.ts`.
import type { platform, tenant } from '@quad/core';
import { getTenantById, listTenants, normalizeHost, resolveTenantByHost } from './tenants.js';

type EnvShape = Record<string, string | undefined>;

/** Local-dev stand-in for the platform host. Game hosts hang off it, e.g. quad.afterclass.localhost. */
export const DEV_PLATFORM_HOST = 'afterclass.localhost';

function processEnv(): EnvShape {
  return (globalThis as { process?: { env?: EnvShape } }).process?.env ?? {};
}

/** A game on the platform. `id` is the stable key used in data; `slug` is its subdomain label. */
export interface GameSeed {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly week: number;
  readonly enabled?: boolean;
  /**
   * The game's current tutorial version, read by the API (what completes and pays) and the game
   * (what it offers). Raise it when the tutorial changes enough to be worth taking again.
   */
  readonly tutorialVersion?: number;
  /**
   * Fewest players the game is worth joining with. Below it the live count is hidden and the next
   * live window is shown instead (docs/GAMEPLAY.md "Live counts and live windows"). Default 1.
   */
  readonly minPlayers?: number;
  /** A game played on the platform root at this path (RPS: '/rps'), not on a subdomain of its own. */
  readonly path?: string;
  /**
   * A daily game is played every day and is not part of the weekly lineup: it has no week, no release
   * slot and no cover on the landing page, and it is never "the current game" a guild's week scores.
   *
   * A staged game runs in the week staff open it for (The Hunt: when an admin makes its season), so
   * it has no release slot of its own either.
   *
   * A seasonal game runs on the calendar, the same days every year (Valentine: the two weeks before
   * February 14). It has no week and is never the current game; it is on when an operator enables it.
   *
   * A duel is a head-to-head game (docs/DUELS.md): two players, a match a minute or two long, open at
   * any hour once it is on. It has no week and no release slot.
   *
   * An arcade game is a quick one that stands on the shelf beside the season: open at any hour once it
   * is on, over in about two minutes, with no week and no release slot.
   *
   * An open game is played whenever people get together (party rooms): no week, no release slot, and
   * it is never the current game either.
   *
   * A pair game is played with somebody and not against them, each in their own time (docs/GROUND.md). It is
   * open at any hour once it is on, and has no week either.
   */
  readonly cadence?: 'weekly' | 'daily' | 'staged' | 'seasonal' | 'duel' | 'arcade' | 'open' | 'pair';
  /**
   * Only for players who count as 18 or over (ADR-0050). Nobody else is shown it: it is left
   * out of the public arcade, and its page, rounds, scores and cards ask the account first.
   */
  readonly adults?: true;
  /**
   * What the game is called inside the iPhone app, when that is not `name` (ADR-0062). The server sends this
   * one to the app and the other to the site, so neither ever shows both.
   */
  readonly appName?: string;
  /**
   * The week of the schedule a staged game is planned for (ADR-0031). The arcade lists it in that
   * week; the game still opens only when staff open it, and it never becomes the current game.
   */
  readonly plannedWeek?: number;
  /** When players are asked to come at once, in campus time. */
  readonly liveWindows?: readonly platform.LiveWindowRule[];
}

/** Sunday to Thursday evenings: school nights, when people are in their rooms. */
const SCHOOL_NIGHTS = [0, 1, 2, 3, 4];

// The season's lineup. Adding a game is one line here plus its own code; nothing else on the
// platform (accounts, tickets, friends, guilds, referrals) changes.
export const GAMES: readonly GameSeed[] = [
  { id: 'quad', slug: 'quad', name: 'QUAD', tagline: 'One campus. One canvas.', week: 1, enabled: true, tutorialVersion: 1, minPlayers: 5, liveWindows: [{ days: SCHOOL_NIGHTS, startHour: 21, endHour: 22 }] },
  { id: 'rps', slug: 'rps', name: 'RPS', tagline: 'Rock. Paper. Scissors. One winner.', week: 2, path: '/rps' },
  // The campus bracket: 32 things from campus, voted down to one, a round a day.
  { id: 'bracket', slug: 'bracket', name: 'THE BRACKET', tagline: 'Thirty-two go in. You vote one out.', week: 3, path: '/bracket' },
  // The daily game (docs/DAILY.md). Off until an operator enables it in AFTERCLASS_GAMES_FILE.
  { id: 'daily', slug: 'daily', name: 'CAMPUS RARITY', tagline: 'Say what nobody else will.', week: 0, cadence: 'daily', path: '/daily' },
  // The Hunt (docs/DROPS.md §11): a Monday-to-Friday week of tags to find. Its week is the one staff open it for.
  { id: 'hunt', slug: 'hunt', name: 'THE HUNT', tagline: 'Tags are out on campus. Go find them.', week: 0, cadence: 'staged', plannedWeek: 5, path: '/hunt' },
  // Valentine (docs/VALENTINE.md): fourteen days of small games before February 14, then one match. Off until an operator enables it.
  { id: 'valentine', slug: 'valentine', name: 'VALENTINE', tagline: 'Fourteen games to find a match.', week: 0, cadence: 'seasonal', path: '/valentine' },
  // Squirrels (docs/SQUIRRELS.md): the first head-to-head game. Off until an operator enables it in AFTERCLASS_GAMES_FILE.
  { id: 'squirrels', slug: 'squirrels', name: 'SQUIRRELS', tagline: 'Guard your fries. Send squirrels.', week: 0, cadence: 'duel', path: '/squirrels' },
  // Not on the List (docs/HOUSE.md): talk your way past a house's door. Off until an operator enables it.
  { id: 'list', slug: 'list', name: 'NOT ON THE LIST', tagline: 'Talk your way into the party.', week: 0, cadence: 'arcade', path: '/list' },
  // Last Bus (docs/LAST_BUS.md): the first solo game (docs/RUNS.md). Off until an operator enables it.
  { id: 'bus', slug: 'bus', name: 'LAST BUS', tagline: 'Shove your way on.', week: 0, cadence: 'arcade', path: '/bus' },
  // Eyes Down (docs/EYES_DOWN.md): cheat three exams without getting caught. Off until an operator enables it.
  { id: 'exam', slug: 'exam', name: 'EYES DOWN', tagline: "Cheat the exam. Don't get caught.", week: 0, cadence: 'arcade', path: '/exam' },
  // Fat Sandwich (docs/SANDWICH.md): out-stack a cook in 45 seconds. Off until an operator enables it.
  { id: 'sandwich', slug: 'sandwich', name: 'FAT SANDWICH', tagline: 'Stack it higher than the cook.', week: 0, cadence: 'arcade', path: '/sandwich' },
  // Party rooms (docs/PARTY.md): phones in one place join one room. Off until an operator enables it in AFTERCLASS_GAMES_FILE.
  { id: 'party', slug: 'party', name: 'PREGAME', tagline: 'Every phone in the room. One game.', week: 0, cadence: 'open', path: '/party' },
  // What a party room plays. Each is switched on by its own id; it has no path, since a room is the only way in.
  { id: 'kitchen', slug: 'kitchen', name: 'ORDER UP', tagline: 'One kitchen. Every phone is a station.', week: 0, cadence: 'open' },
  { id: 'passback', slug: 'passback', name: 'PASS IT BACK', tagline: 'The whole row is cheating.', week: 0, cadence: 'open' },
  { id: 'spacebus', slug: 'spacebus', name: 'SPACE BUS', tagline: 'One sky. Every phone is a window.', week: 0, cadence: 'open' },
  { id: 'readroom', slug: 'readroom', name: 'READ THE ROOM', tagline: 'Guess where they put themselves.', week: 0, cadence: 'open' },
  { id: 'due', slug: 'due', name: 'DUE AT 11:59', tagline: 'Your part is on their phone.', week: 0, cadence: 'open' },
  { id: 'snitch', slug: 'snitch', name: 'SNITCH', tagline: 'Somebody knows what you are up to.', week: 0, cadence: 'open' },
  { id: 'firealarm', slug: 'firealarm', name: 'FIRE ALARM', tagline: 'Get it off your phone.', week: 0, cadence: 'open' },
  { id: 'ontrial', slug: 'ontrial', name: 'ON TRIAL', tagline: 'Defend the indefensible.', week: 0, cadence: 'open' },
  // A campus may call this one by a name of its own (`words.wrongStop`).
  { id: 'wrongstop', slug: 'wrongstop', name: 'WRONG STOP', tagline: 'One bus. Nobody can see everything.', week: 0, cadence: 'open' },
  { id: 'noise', slug: 'noise', name: 'NOISE COMPLAINT', tagline: 'One of you has no beat.', week: 0, cadence: 'open' },
  // Common Ground (docs/GROUND.md): two strangers, one camp, for as long as they last. Off until an operator enables it in AFTERCLASS_GAMES_FILE.
  { id: 'ground', slug: 'ground', name: 'COMMON GROUND', tagline: 'Promise first. Find out after.', week: 0, cadence: 'pair', path: '/ground' },
  // Drunk Deadline (docs/DEADLINE.md): a solo game for players who count as 18 or over. Off until an operator enables it.
  { id: 'deadline', slug: 'deadline', name: 'DRUNK DEADLINE', tagline: 'It’s 11:57. Submit it.', week: 0, cadence: 'arcade', path: '/deadline', adults: true, appName: 'DEADLINE' },
];

/** The weekly lineup: every game that has a release slot. */
export const WEEKLY_GAMES: readonly GameSeed[] = GAMES.filter((g) => g.cadence === undefined || g.cadence === 'weekly');

/**
 * Weeks of the lineup that bring a game back instead of opening a new one (ADR-0031). Which game
 * returns is read from play data once the weeks before it have run, so it is an operator's entry in
 * AFTERCLASS_GAMES_FILE (`{ "schedule": { "4": "rps" } }`), never a default.
 */
export const RERUN_WEEKS: readonly number[] = [4];

/**
 * Games that are drawn and not built: the arcade shows a cover and a line of each, promising no day. Not
 * in the registry above, so none has a week, a page or a date.
 */
export const LATER_GAMES: readonly Pick<GameSeed, 'id' | 'name' | 'tagline'>[] = [
  { id: 'sixdegrees', name: 'SIX DEGREES', tagline: 'Everyone knows someone.' },
  { id: 'outbreak', name: 'OUTBREAK', tagline: "Don't get infected." },
  { id: 'hitman', name: 'HITMAN', tagline: 'Everyone has a target.' },
  { id: 'button', name: 'THE BUTTON', tagline: "Don't let it die." },
];

/** A university's own name. Tenant titles name its Quad ("Rutgers Quad"); the platform says "Rutgers". */
export function universityName(config: Pick<tenant.TenantConfig, 'publicTitle'>): string {
  return config.publicTitle.replace(/\s+Quad$/i, '');
}

/** The game that is live now: the latest enabled one in the weekly lineup. */
export function currentGame(): GameSeed {
  return WEEKLY_GAMES.findLast((g) => g.enabled) ?? (WEEKLY_GAMES[0] as GameSeed);
}

export function getGame(id: string): GameSeed | undefined {
  return GAMES.find((g) => g.id === id);
}

/** Whether a game is only for players who count as 18 or over (ADR-0050). */
export const forAdults = (id: string): boolean => getGame(id)?.adults === true;

/** What a game is called where the reader is: in the iPhone app, or on the site (ADR-0062). */
export function nameOf(id: string, inApp: boolean): string | undefined {
  const game = getGame(id);
  return inApp ? (game?.appName ?? game?.name) : game?.name;
}

/** The same name as it is written in a line of text: "Last Bus", "Not on the List". */
export const titleOf = (id: string, inApp: boolean): string =>
  (nameOf(id, inApp) ?? id).toLowerCase().replace(/\S+/g, (word, at: number) => (at > 0 && /^(on|the|it|at|of)$/.test(word) ? word : /^[b-df-hj-np-tv-z]+$/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)));

/** Whether a campus plays a game: a registered game its list names, or any registered game when it lists none. */
export function campusOffers(tenantId: string, gameId: string): boolean {
  const campus = getTenantById(tenantId as tenant.TenantConfig['id']);
  return getGame(gameId) !== undefined && campus !== undefined && (!campus.games || campus.games.includes(gameId));
}

/** Every host that is the platform root: the configured one, then the local-dev alias. */
export function platformHosts(env: EnvShape = processEnv()): readonly string[] {
  const configured = normalizeHost(env['AFTERCLASS_PLATFORM_HOST'] ?? '');
  return configured && configured !== DEV_PLATFORM_HOST ? [configured, DEV_PLATFORM_HOST] : [DEV_PLATFORM_HOST];
}

/**
 * True only for the platform root host. Fail-closed: a host that resolves to a university tenant is
 * never the platform, whatever the env says.
 */
export function isPlatformHost(rawHost: string | null | undefined, env: EnvShape = processEnv()): boolean {
  const host = normalizeHost(rawHost ?? '');
  if (!host || resolveTenantByHost(host)) return false;
  return platformHosts(env).includes(host);
}

/** The platform root this host sits under (itself or its parent), or undefined for an outside host. */
export function platformRootFor(rawHost: string | null | undefined, env: EnvShape = processEnv()): string | undefined {
  const host = normalizeHost(rawHost ?? '');
  if (!host) return undefined;
  return platformHosts(env).find((root) => host === root || host.endsWith(`.${root}`));
}

/**
 * Hosts the platform serves and therefore trusts: a platform root, a registered game's subdomain of
 * one, or a configured tenant host. Anything else is foreign, including an unregistered subdomain.
 */
export function isTrustedHost(rawHost: string | null | undefined, env: EnvShape = processEnv()): boolean {
  const host = normalizeHost(rawHost ?? '');
  if (!host) return false;
  if (resolveTenantByHost(host)) return true;
  return platformHosts(env).some((root) => host === root || GAMES.some((g) => host === `${g.slug}.${root}`));
}

/** Every trusted host, for documentation and diagnostics. */
export function trustedHosts(env: EnvShape = processEnv()): readonly string[] {
  const roots = platformHosts(env);
  return [...new Set([...roots, ...roots.flatMap((r) => GAMES.map((g) => `${g.slug}.${r}`)), ...listTenants().flatMap((t) => t.hosts)])];
}

/**
 * The `Domain` for the session cookie on this request host: the platform root when the host sits
 * under one (so one sign-in covers every game subdomain), otherwise undefined for a host-only cookie.
 */
export function sessionCookieDomain(rawHost: string | null | undefined, env: EnvShape = processEnv()): string | undefined {
  return platformRootFor(rawHost, env);
}

/** The production platform root. A staging copy lives under a `staging` label: quad.staging.afterclass.lol. */
export const PRODUCTION_ROOT = 'afterclass.lol';

/**
 * True for the production root and every host one label under it (quad.afterclass.lol,
 * www.afterclass.lol): the hosts real players use. Load-test sign-ins are refused on these whatever
 * else is configured (docs/TESTING.md "Synthetic accounts").
 */
export function isProductionHost(rawHost: string | null | undefined): boolean {
  const host = normalizeHost(rawHost ?? '');
  if (!host) return false;
  return host === PRODUCTION_ROOT || (host.endsWith(`.${PRODUCTION_ROOT}`) && !host.slice(0, -PRODUCTION_ROOT.length - 1).includes('.'));
}

function isLocalHost(host: string): boolean {
  return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1';
}

/**
 * The origin of the platform root a request arrived under, or of one game's subdomain of it. This
 * is what links handed to players (invite links, "play now") are built on. The host always comes
 * from the configured list, never from the request's own Host header, which a client controls;
 * outside every platform root it is the configured root. Only a local-development root is plain
 * http and keeps the request's port.
 */
export function platformOrigin(rawHost: string | null | undefined, gameSlug?: string, env: EnvShape = processEnv()): string {
  const root = platformRootFor(rawHost, env) ?? (platformHosts(env)[0] as string);
  const host = gameSlug ? `${gameSlug}.${root}` : root;
  if (!isLocalHost(root)) return `https://${host}`;
  const port = /:(\d{1,5})$/.exec((rawHost ?? '').trim())?.[1];
  return `http://${host}${port ? `:${port}` : ''}`;
}

/**
 * Validate where a sign-in may send the player back to. Returns a same-site path ("/shop") or an
 * absolute URL on a trusted host, else null. Never trust this value without calling this first: an
 * unchecked return URL is an open redirect.
 */
export function safeReturnUrl(raw: string | null | undefined, env: EnvShape = processEnv()): string | null {
  const value = (raw ?? '').trim();
  // Control characters and backslashes are how "/\evil.example" style bypasses get through parsers.
  if (!value || value.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
  if (value.startsWith('/')) return value.startsWith('//') ? null : value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) return null;
  return isTrustedHost(url.hostname, env) ? url.toString() : null;
}
