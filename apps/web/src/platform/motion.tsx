'use client';

// apps/web — how Afterclass moves between screens. One component, mounted once in the shell:
//
//   a tap on a link answers on that frame (the tab it heads for lights before the page arrives),
//   a new screen slides in from the side its tab sits on,
//   the way to a player's room and back is a bus ride: the red campus bus pulls up
//   on a street under the sky campus has right now, pointed the way the Room tab sits, and drives off,
//   and the room remembers the screen it was opened from, so leaving goes back there.
//
// Nothing here waits on the ride: the next screen loads underneath while the bus crosses. A player
// who asked their phone for less motion gets none of it.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactElement } from 'react';
import { usePathname } from 'next/navigation';
import { tenant } from '@quad/core';
import { getTenantBySlug } from '@quad/config';
import './motion.css';
import { usePlayer } from './player';
import { RideScene, readyRide, rideShape, rideSky, type RideShape, type RideSky } from './ride-scene';
import { ROOM_DOORS } from './room-doors';
import { TABS, roomOfPath, type RoomKey } from './rooms';

export type Side = 'left' | 'right';

/** Where a screen sits among the tabs; null for a screen no tab opens. */
function seat(room: RoomKey | null): number | null {
  const at = room === null ? -1 : TABS.indexOf(room);
  return at < 0 ? null : at;
}

/**
 * The way a change of screen travels. Toward a tab further right, the new screen comes from the
 * right. A screen with no tab of its own (You, the shop) counts as where the player last stood among
 * the tabs, so the room's bus still points the way its tab sits.
 */
export function travel(from: RoomKey | null, to: RoomKey | null, stood: RoomKey | null = null): Side | null {
  const a = seat(from) ?? seat(stood);
  const b = seat(to) ?? seat(stood);
  if (a !== null && b !== null && a !== b) return b > a ? 'right' : 'left';
  // Nothing to compare with: the room rides toward the side of the bar its tab is on.
  const room = seat('room');
  if (room === null || (from !== 'room' && to !== 'room') || from === to) return null;
  const toward: Side = room >= (TABS.length - 1) / 2 ? 'right' : 'left';
  return to === 'room' ? toward : toward === 'right' ? 'left' : 'right';
}

/** What opens from the hallway under the room: coming back from there, a player never left the building. */
const INDOORS: ReadonlySet<RoomKey> = new Set(ROOM_DOORS.filter((d) => d.place !== 'stop' && d.place !== 'post').map((d) => d.room));

/** Whether a change of screen is a bus ride: into the room from outside the dorm, and out of it to another tab. */
export const rides = (from: RoomKey | null, to: RoomKey | null): boolean =>
  (from === 'room') !== (to === 'room') && (to === 'room' ? from === null || !INDOORS.has(from) : to !== null && TABS.includes(to));

/** Pages a player only passes through. */
const ON_THE_WAY = ['/signin', '/start'];

/** A path on this site that a link may send the player back to. */
export function safeBack(path: string | null | undefined): string | null {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null;
  const at = path.split(/[?#]/, 1)[0] ?? '';
  // Signing in and first run send a player on by themselves: going back there would bounce straight
  // into the room again.
  if (ON_THE_WAY.some((p) => at === p || at.startsWith(`${p}/`))) return null;
  return roomOfPath(at) === 'room' ? null : path;
}

const BACK_KEY = 'ac_back';
const FALLBACK = '/feed';

interface Ride {
  readonly side: Side;
  /** `in`: the bus is pulling up. `out`: the next screen is there and the street is leaving. */
  readonly phase: 'in' | 'out';
  readonly since: number;
  /** Whether the ride ends in the room or leaves it. */
  readonly toRoom: boolean;
  /** What the bus's sign reads, the sky over it, and the drawing that fits the screen. */
  readonly sign: string;
  readonly sky: RideSky;
  readonly shape: RideShape;
}

interface State {
  readonly going: RoomKey | null;
  readonly ride: Ride | null;
  readonly back: string;
  /** The room is on its address and still asking for what is in it. */
  readonly opening: boolean;
}

let state: State = { going: null, ride: null, back: FALLBACK, opening: false };
const SERVER: State = state;
const listeners = new Set<() => void>();
function set(next: Partial<State>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}
function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
const read = (): State => state;
const readServer = (): State => SERVER;

/** The room a tapped link is heading for, until its screen arrives. */
export function useGoing(): RoomKey | null {
  return useSyncExternalStore(subscribe, read, readServer).going;
}

/** Where leaving the room goes: the screen it was opened from, the feed when there was none. */
export function useWayBack(): string {
  return useSyncExternalStore(subscribe, read, readServer).back;
}

/** Held by a room that has nothing to show yet: the bus stays until it has. */
export function useOpening(): void {
  useLayoutEffect(() => {
    set({ opening: true });
    return () => set({ opening: false });
  }, []);
}

/** How long the bus takes to pull up, and to leave: long enough to see it, and the next screen loads meanwhile. */
export const RIDE_IN_MS = 520;
export const RIDE_OUT_MS = 320;
/** A screen that never arrives (a dropped connection) is not left under the street. */
const RIDE_GIVE_UP_MS = 5000;

const calm = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The campus whose buses this player rides; undefined on a campus with none listed. */
function useCampus(): tenant.TenantConfig | undefined {
  const { player } = usePlayer();
  const campus = player ? getTenantBySlug(player.university.slug) : undefined;
  return campus?.transit ? campus : undefined;
}

/** Keep the address the player stands on as the way back out of the room, when it is one to go back to. */
function keepBack(path: string): boolean {
  const back = safeBack(path);
  if (back === null) return false;
  try {
    window.sessionStorage.setItem(BACK_KEY, back);
  } catch {
    // A browser that keeps nothing still has the way back for as long as the page is open.
  }
  set({ back });
  return true;
}

export function Motion(): ReactElement | null {
  const pathname = usePathname();
  const { ride, opening } = useSyncExternalStore(subscribe, read, readServer);
  const campus = useCampus();
  const campusRef = useRef(campus);
  const was = useRef<string | null>(null);
  const stood = useRef<RoomKey | null>(null);
  useEffect(() => {
    campusRef.current = campus;
  }, [campus]);

  // The pictures of the next ride are fetched once the page is quiet, and only for a player who will see one.
  useEffect(() => {
    if (!campus || calm()) return undefined;
    const ready = window.setTimeout(() => readyRide(rideSky(new Date(), campus), rideShape(window.innerWidth, window.innerHeight)), 1200);
    return () => window.clearTimeout(ready);
  }, [campus, pathname]);

  // A tap answers at once: the tab lights, and a ride to or from the room sets off.
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return;
      // A key that opens over this screen goes nowhere: no tab lights and no bus sets off.
      if ('stay' in link.dataset) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      const from = roomOfPath(window.location.pathname);
      const to = roomOfPath(url.pathname);
      // A filter changes the address without changing the page, so the way back is read as the player goes.
      if (to === 'room') keepBack(`${window.location.pathname}${window.location.search}`);
      // A screen that never arrives does not leave its tab lit for good.
      window.setTimeout(() => {
        if (state.going === to && window.location.pathname !== url.pathname) set({ going: null });
      }, RIDE_GIVE_UP_MS);
      const buses = campusRef.current;
      // A door in the hallway is headed straight for what is behind it: the bus is between the tabs.
      const side = buses?.transit && !calm() && rides(from, to) ? travel(from, to, stood.current) : null;
      if (!side || !buses?.transit) {
        set({ going: to });
        return;
      }
      // Where a player lives is not on the account yet: until it is, every bus is the campus's own route.
      const sign = tenant.busSign(buses.transit, null, new Date(), buses.timeZone);
      set({ going: to, ride: { side, phase: 'in', since: performance.now(), toRoom: to === 'room', sign, sky: rideSky(new Date(), buses), shape: rideShape(window.innerWidth, window.innerHeight) } });
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  // A new screen: remember the way back, bring it in from its side, and let the street leave.
  useLayoutEffect(() => {
    const before = was.current;
    was.current = pathname;
    const here = roomOfPath(pathname);
    if (here !== null && TABS.includes(here) && here !== 'room') stood.current = here;
    if (keepBack(`${pathname}${window.location.search}`)) {
      set({ going: null });
    } else {
      let kept: string | null = null;
      try {
        kept = window.sessionStorage.getItem(BACK_KEY);
      } catch {
        kept = null;
      }
      set({ going: null, ...(before === null ? { back: safeBack(kept) ?? FALLBACK } : {}) });
    }
    if (before === null || before === pathname) return;
    if (state.ride) return;
    if (calm()) return;
    const side = travel(roomOfPath(before), here, stood.current);
    const page = document.querySelector('.ac-root main');
    if (!(page instanceof HTMLElement) || typeof page.animate !== 'function') return;
    // Short and one-way: the screen is whole from its first frame and only travels the last few pixels.
    const start = side === null ? 'translateY(8px)' : `translateX(${side === 'right' ? 18 : -18}px)`;
    page.animate([{ transform: start, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }, [pathname]);

  // The ride: the street leaves once the bus has pulled up and the next screen is underneath.
  useEffect(() => {
    if (!ride) return undefined;
    if (ride.phase === 'out') {
      const done = window.setTimeout(() => set({ ride: null }), RIDE_OUT_MS);
      return () => window.clearTimeout(done);
    }
    const arrived = (roomOfPath(pathname) === 'room') === ride.toRoom && !(ride.toRoom && opening);
    const wait = Math.max(0, (arrived ? RIDE_IN_MS : RIDE_GIVE_UP_MS) - (performance.now() - ride.since));
    const leave = window.setTimeout(() => set({ ride: { ...ride, phase: 'out' }, going: null }), wait);
    return () => window.clearTimeout(leave);
  }, [ride, pathname, opening]);

  // A player in a hurry taps the street away.
  const riding = ride?.phase === 'in';
  useEffect(() => {
    if (!riding) return undefined;
    const hurry = (): void => {
      if (state.ride?.phase === 'in') set({ ride: { ...state.ride, phase: 'out' }, going: null });
    };
    document.addEventListener('pointerdown', hurry);
    return () => document.removeEventListener('pointerdown', hurry);
  }, [riding]);

  if (!ride) return null;
  const look = { '--mo-in': `${RIDE_IN_MS}ms`, '--mo-out': `${RIDE_OUT_MS}ms` } as CSSProperties;
  return (
    <div className="mo-ride" data-layout="free" data-side={ride.side} data-phase={ride.phase} data-sky={ride.sky} style={look} aria-hidden="true">
      <RideScene sky={ride.sky} shape={ride.shape} side={ride.side} sign={ride.sign} />
    </div>
  );
}
