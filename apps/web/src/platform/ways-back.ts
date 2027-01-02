// apps/web — the way back from every Afterclass screen.
//
// Three tabs and You stand at the top: the feed, the arcade, your room, and the page behind your avatar.
// What opens from a thing in your room hangs from the room, and the rest from You. Any other screen shows
// one round key, bottom left, and that key always goes somewhere: to the screen you came from when you came from inside Afterclass, and otherwise to the
// screen it hangs from here (the room for its doors, the arcade for its games, the list for one of its rows).
// A new screen needs no entry: it hangs from You until it is given another place.

import { ROOM_DOORS } from './room-doors';

/** Screens with nothing above them: the tabs and You. */
const TOP = ['/', '/arcade', '/feed', '/you'];

/** Screens that draw their own way out (a room is the whole screen and carries its own keys) or are
 *  one job with no detours (sign-in, first run). The bar leaves them alone. */
const OWN = ['/room', '/home/room', '/signin', '/start'];

/** Where a screen hangs, most specific first. A path matches its own entry and everything under it. */
const UNDER: readonly (readonly [prefix: string, parent: string])[] = [
  ['/admin/events/', '/admin/events'],
  ['/admin/', '/admin'],
  ['/ambassadors/', '/ambassadors'],
  ['/partners/', '/partners'],
  ['/guilds/', '/guilds'],
  ['/events/', '/events'],
  ['/schools/', '/schools'],
  ['/rps/', '/rps'],
  // A scanned tag opens its drop; the season's spots are the list it belongs to.
  ['/d/', '/drops'],
  // The arcade's own games.
  ['/daily', '/arcade'],
  ['/bracket', '/arcade'],
  ['/blackout', '/arcade'],
  ['/hunt', '/arcade'],
  ['/rps', '/arcade'],
  ['/valentine', '/arcade'],
  ['/squirrels', '/arcade'],
  ['/bus', '/arcade'],
  ['/exam', '/arcade'],
  ['/sandwich', '/arcade'],
  ['/ground', '/arcade'],
  ['/list', '/arcade'],
  // What's on is reached from the arcade too; it is the campus's page and not one of the player's own.
  ['/whats-on', '/arcade'],
  ['/deadline', '/arcade'],
  // A party room hangs from the page that starts one, and that page is a game on the shelf.
  ['/party/', '/party'],
  ['/party', '/arcade'],
  // The Terms are where a player meets the content policy.
  ['/policy', '/terms'],
  // Pages a visitor reaches from outside (a shop's pitch, a link in a mail): the front door is behind them.
  ['/partners', '/arcade'],
  ['/unsubscribe', '/arcade'],
  // The other counters of the shop.
  ['/store', '/shop'],
  ['/market', '/shop'],
  ['/workshop', '/shop'],
  ['/plus', '/shop'],
  // Everything else with a door in your room, and a drawing of yourself for the locker.
  ...ROOM_DOORS.filter((d) => d.place !== 'stop' && d.place !== 'post').map((d) => [d.href, '/room'] as const),
];

const under = (pathname: string, prefix: string): boolean => (prefix.endsWith('/') ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`));

/** The screen `pathname` hangs from, or null where the bar shows no way back (TOP and OWN). */
export function parentOf(pathname: string): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (TOP.includes(path) || OWN.some((p) => under(path, p))) return null;
  return UNDER.find(([prefix]) => under(path, prefix))?.[1] ?? '/you';
}

/**
 * Whether the key should step back through history instead of following its link: only when the entry
 * before this one is another Afterclass screen a player can stand on. A sign-in or first-run page is not
 * one (stepping back onto it would bounce straight forward again), and neither is this same screen.
 * `previous` is the path of the entry before this one, or null when there is none or it cannot be known.
 */
export function stepsBack(previous: string | null, here: string): boolean {
  if (previous === null || previous === here) return false;
  return !['/signin', '/start'].some((p) => under(previous, p));
}

/** A browser's own record of where this tab has been on this site (the Navigation API), as far as we read it. */
export interface Trail {
  readonly currentEntry: { readonly index: number } | null;
  entries(): readonly { readonly url: string | null }[];
}

/** Whether this tab was on another page of ours before this one, whichever it was. */
export const hasBefore = (trail: Trail | undefined): boolean => (trail?.currentEntry?.index ?? 0) > 0;

/**
 * The path of the entry before this one on this site, or null: no entry, a browser that keeps no trail, or a
 * page left by a full load, whose address the browser keeps to itself (our Referrer-Policy is no-referrer).
 */
export function previousPath(trail: Trail | undefined): string | null {
  const index = trail?.currentEntry?.index ?? 0;
  const url = index > 0 ? trail?.entries()[index - 1]?.url : null;
  if (!url) return null;
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}

/** The parent's address for a visitor whose address names a campus: the campus comes along. */
export function withCampus(href: string, search: string): string {
  const campus = new URLSearchParams(search).get('campus');
  return campus ? `${href}?campus=${encodeURIComponent(campus)}` : href;
}

/** What pressing the key does: step back through history, or take the screen it hangs from. */
export type WayBack = { readonly step: 'back' } | { readonly step: 'up'; readonly href: string };

/** What anybody stops to read, halfway through first run too. Nothing on it bounces: back is where they were. */
const READ = ['/terms', '/privacy', '/policy'];

/**
 * Where the key goes from `pathname`, or null where there is no key. Going up takes this screen's place
 * in history (a replace, never a push): pushed, the screen just left would be the one behind the new one,
 * and the next press would step straight back onto it.
 */
export function wayBack(pathname: string, search: string, trail: Trail | undefined): WayBack | null {
  const parent = parentOf(pathname);
  if (parent === null) return null;
  const previous = previousPath(trail);
  const back = READ.includes(pathname) ? hasBefore(trail) && previous !== pathname : stepsBack(previous, pathname);
  return back ? { step: 'back' } : { step: 'up', href: withCampus(parent, search) };
}
