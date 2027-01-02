// apps/web — which host serves which page. One Next app answers on the platform root AND on every
// game host, so the proxy sends each path to the host it belongs on. Pure functions, unit-tested.
//
//   platform root  accounts and everything shared: sign-in, profile, shop, friends, guilds, scores...
//   game host      the game itself (Quad: the canvas, its archive, its moderation console)
//
// Links inside the app can therefore stay relative ("/shop", "/canvas"): the proxy fixes the host.
// A university host that is NOT a subdomain of the platform root shares no cookie with it, so it
// keeps every page to itself and nothing is redirected away.
import { platform } from '@quad/core';
import { GAMES, chalkZone, isPlatformHost, normalizeHost, platformHosts, platformRootFor, resolveTenantByHost } from '@quad/config';

type Env = Record<string, string | undefined>;

/** Pages that live on the platform root. */
export const PLATFORM_PATHS = [
  '/signin', '/start', '/u', '/shop', '/locker', '/friends', '/guilds', '/scores', '/achievements',
  '/events', '/invite', '/ambassadors', '/plus', '/store', '/workshop', '/market', '/settings', '/admin', '/notifications', '/schools', '/you',
  '/terms', '/privacy', '/policy', '/partners', '/games', '/unsubscribe', '/avalanche', '/rps', '/squirrels', '/bus', '/exam', '/sandwich', '/ground', '/bracket', '/blackout', '/valentine', '/daily', '/d', '/drops', '/hunt', '/feed', '/arcade', '/room', '/character', '/wrapped', '/passing', '/party', '/home', '/list', '/whats-on', '/deadline',
] as const;
// '/games' and '/avalanche' have no page since Avalanche (/games/avalanche) was removed. They stay here
// so an old link gets the platform's 404 instead of a redirect to the homepage.

/** Pages that live on a game host. */
export const GAME_PATHS = ['/canvas', '/archives', '/moderation', '/learn'] as const;

/** Old Quad addresses and where they went. Longest prefix first. */
const MOVED: ReadonlyArray<readonly [from: string, to: string]> = [
  ['/friends/add', '/friends'],
  ['/guilds/new', '/guilds'],
  ['/profiles', '/u'],
  ['/onboarding', '/start'],
  ['/leaderboards', '/scores'],
  ['/home', '/canvas'],
  ['/welcome', '/canvas'],
];

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * The scheme players reach this host on. A public host is always https: the edge in front of the app
 * may speak plain http to it, and its forwarded header is not ours to trust. Only a local
 * development host (*.localhost) can be http.
 */
export function schemeFor(rawHost: string | null, forwardedProto: string | null): 'http' | 'https' {
  const host = normalizeHost(rawHost ?? '') ?? '';
  const local = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1';
  return local && forwardedProto?.split(',')[0]?.trim() !== 'https' ? 'http' : 'https';
}

function portOf(rawHost: string): string {
  const port = rawHost.trim().split(':')[1];
  return port ? `:${port}` : '';
}

/** Origins of the platform and of a game, as seen from the current request's host. */
export function siteOrigins(rawHost: string, proto: string, env: Env = process.env): { platform: string; game: (slug: string) => string } {
  const root = platformRootFor(rawHost, env) ?? platformHosts(env)[0] ?? 'afterclass.localhost';
  const port = portOf(rawHost);
  return {
    platform: `${proto}://${root}${port}`,
    game: (slug) => `${proto}://${slug}.${root}${port}`,
  };
}

/** The game this host is, by its subdomain label (e.g. quad.afterclass.lol), if any. */
export function gameOfHost(rawHost: string, env: Env = process.env): string | null {
  const host = normalizeHost(rawHost);
  const root = platformRootFor(rawHost, env);
  if (!host || !root || host === root) return null;
  const label = host.slice(0, -root.length - 1);
  return GAMES.find((g) => g.slug === label)?.id ?? null;
}

export type Routed = { readonly kind: 'next' } | { readonly kind: 'redirect'; readonly to: string };

/** The link in a text message: /t/<code>. The API records the click and sends the browser on. */
const TEXT_LINK = /^\/t\/([0-9a-f]{10})$/;

const NEXT: Routed = { kind: 'next' };

/**
 * Decide where a page request belongs. `search` includes the leading "?" (or is empty).
 * Unknown hosts are left alone: they render the "not configured" page as before.
 */
export function routePage(rawHost: string | null, pathname: string, search: string, proto: string, env: Env = process.env): Routed {
  if (!rawHost) return NEXT;
  const site = siteOrigins(rawHost, proto, env);
  const text = TEXT_LINK.exec(pathname);
  // Only ever to this same host's API, and only on a host we serve.
  if (text && (isPlatformHost(rawHost, env) || resolveTenantByHost(rawHost))) return { kind: 'redirect', to: `${proto}://${rawHost.trim()}/api/v1/t/${text[1] ?? ''}` };

  if (isPlatformHost(rawHost, env)) {
    if (pathname === '/' || PLATFORM_PATHS.some((p) => under(pathname, p))) return NEXT;
    // A game page asked for on the platform root: Quad is the game those addresses belong to.
    if (GAME_PATHS.some((p) => under(pathname, p))) return { kind: 'redirect', to: `${site.game('quad')}${pathname}${search}` };
    return { kind: 'redirect', to: `${site.platform}/` };
  }

  if (!resolveTenantByHost(rawHost)) return NEXT;

  // "All games": a game's way out to the arcade. A university host that stands alone has no arcade
  // to go to, so it lands on its own front door.
  if (pathname === '/afterclass') return { kind: 'redirect', to: platformRootFor(rawHost, env) ? `${site.platform}/arcade` : `${proto}://${rawHost}/` };

  let path = pathname;
  for (const [from, to] of MOVED) {
    if (under(path, from)) {
      path = `${to}${path.slice(from.length)}`;
      break;
    }
  }
  // Only a game subdomain of the platform shares its sign-in; any other university host stands alone.
  if (platformRootFor(rawHost, env) && PLATFORM_PATHS.some((p) => under(path, p))) {
    const target = new URL(`${site.platform}${path}${search}`);
    // Signing in from a game brings the player back to it afterwards.
    if (path === '/signin' && !target.searchParams.has('next')) target.searchParams.set('next', `${proto}://${rawHost}/canvas`);
    return { kind: 'redirect', to: target.toString() };
  }
  if (path !== pathname) return { kind: 'redirect', to: `${proto}://${rawHost}${path}${search}` };
  return NEXT;
}

/**
 * A chalk address (docs/LAUNCH_PLAN.md "Chalk addresses"): one word on the platform host, written on
 * the ground in one part of a campus. It opens today's game at that campus, never a sign-up form,
 * and carries the zone as campaign tags so the staff page can say which spot brought players.
 * Null for any other path or host.
 */
export function chalkLanding(rawHost: string | null, pathname: string, proto: string, env: Env = process.env): { readonly to: string; readonly tags: platform.CampaignTags } | null {
  if (!rawHost || !isPlatformHost(rawHost, env)) return null;
  const found = chalkZone(pathname);
  if (!found) return null;
  const tags = { source: platform.CHALK_SOURCE, medium: platform.CHALK_MEDIUM, campaign: found.zone.path };
  const to = new URL(`${siteOrigins(rawHost, proto, env).platform}/daily`);
  to.searchParams.set('campus', found.tenant.slug);
  to.searchParams.set('utm_source', tags.source);
  to.searchParams.set('utm_medium', tags.medium);
  to.searchParams.set('utm_campaign', tags.campaign);
  return { to: to.toString(), tags };
}

/** An invite link: /r/CODE (the platform) or /r/CODE/<game> (a game). */
export function parseInvite(pathname: string): { ref: string; gameId: string | null } | null {
  const match = /^\/r\/([0-9A-Za-z]{6,16})(?:\/([a-z0-9]{2,24}))?\/?$/.exec(pathname);
  if (!match) return null;
  const code = (match[1] ?? '').toUpperCase();
  const game = GAMES.find((g) => g.id === match[2] || g.slug === match[2]);
  return { ref: game ? `${code}.${game.id}` : code, gameId: game?.id ?? null };
}

/** Where an invite to a game lands: on the game's own page. What a party room plays has none, since a room is the only way in. */
export function inviteLanding(site: ReturnType<typeof siteOrigins>, gameId: string): string {
  const game = GAMES.find((g) => g.id === gameId);
  if (game?.path) return `${site.platform}${game.path}`;
  return game?.cadence === 'open' ? `${site.platform}/party` : `${site.game(game?.slug ?? gameId)}/`;
}
