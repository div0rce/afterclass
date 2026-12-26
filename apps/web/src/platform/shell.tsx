'use client';

// apps/web — the frame around every Afterclass room: the wordmark, the tabs, your tickets and you.
// There are three tabs: your room (what you have kept), the feed (what happened) and the arcade (what
// to play). On a phone they are a tab bar under your thumb. Every other room is on one page, /you,
// behind one button: your avatar in the bar. No menus. Any screen that is not a tab or You carries one
// round key that goes back (ways-back.ts), first in the tab bar: bottom left, under the thumb.
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Cheers } from './cheer';
import { Avatar, Sprite, type SpriteName } from './pixels';
import { Motion, useGoing } from './motion';
import { useShellTabs } from './native-tabs';
import { PlayerProvider, usePlayer, type Player } from './player';
import { AVATAR_YOU, ROOMS, TABS, arcadeHolds, roomOfPath, type RoomKey } from './rooms';
import { SiteFoot } from './socials';
import { StreakFlame } from './streak';
import { SignInLink, Tickets, roomStyle } from './ui';
import { parentOf, wayBack, type Trail } from './ways-back';

/** Pages that are one job with no detours: no rooms, no tabs. */
const FOCUSED = ['/signin', '/start', '/character'];
/** First run and signing in fill the screen with a scene of their own (first.tsx): no bar over it either. */
const BARE = ['/signin', '/start'];
// The feed is one card to a screen and scrolls inside itself: nothing sits below it, so the page
// itself has nowhere to scroll to.
const REEL = ['/feed', '/shop'];

type Current = { 'aria-current'?: 'page' | 'true' };

/** How a link to /you is lit: the hub itself, a room it opens, or your own profile. */
function youCurrent(pathname: string, player: Player | null | undefined, rooms: readonly RoomKey[]): Current {
  const here = roomOfPath(pathname);
  if (here === 'you') return { 'aria-current': 'page' };
  const own = player ? pathname === `/u/${encodeURIComponent(player.card.handle)}` : false;
  // The list of drops is the hub's too; a scanned drop (/d/...) is a page of its own.
  return own || pathname === '/drops' || (here !== null && rooms.includes(here)) ? { 'aria-current': 'true' } : {};
}

/** How a tab is lit: its own page, or for the arcade one of its games. */
function tabCurrent(key: RoomKey, pathname: string): Current {
  if (roomOfPath(pathname) === key) return { 'aria-current': 'page' };
  return key === 'games' && arcadeHolds(pathname) ? { 'aria-current': 'true' } : {};
}

/** Your tickets, your streak, your notifications and you. A visitor gets a way to sign in and the same You button. */
export function BarEnd(): ReactElement | null {
  const pathname = usePathname();
  const { player } = usePlayer();
  if (player === undefined) return null;
  if (player === null) {
    return (
      <>
        <SignInLink className="ac-btn ac-btn--small ac-btn--paper" />
        <Link className="ac-me ac-me--open" href="/you" aria-label="You" {...youCurrent(pathname, player, AVATAR_YOU)}>
          <Sprite name="person" size={20} />
        </Link>
      </>
    );
  }
  return (
    <>
      <Link className="ac-bar-tix" href="/shop" aria-label={`${player.tickets.toLocaleString('en-US')} tickets. Open the shop`}>
        <Tickets amount={player.tickets} />
      </Link>
      <StreakFlame />
      <Link
        className="ac-bell"
        href="/notifications"
        aria-label={player.unread > 0 ? `Notifications, ${player.unread} new` : 'Notifications'}
        {...(roomOfPath(pathname) === 'notifications' ? ({ 'aria-current': 'page' } as const) : {})}
      >
        <Sprite name="bell" size={20} />
        {player.unread > 0 ? <span className="ac-bell-dot" /> : null}
      </Link>
      <Link className="ac-me" href="/you" aria-label={`You, @${player.card.handle}`} {...youCurrent(pathname, player, AVATAR_YOU)}>
        <Avatar card={player.card} size={40} />
      </Link>
    </>
  );
}

/**
 * Leaves the screen the way the back key does: a step back to the screen the player came from when that
 * was inside Afterclass, and otherwise to the one this screen hangs from. False when there is neither.
 */
export function useStepBack(): () => boolean {
  const pathname = usePathname();
  const router = useRouter();
  return () => {
    const way = wayBack(pathname, window.location.search, (window as { navigation?: Trail }).navigation);
    if (way?.step === 'back') router.back();
    else if (way) router.replace(way.href);
    return way !== null;
  };
}

/**
 * The way back: one round key where the name stands, on every screen that is not a tab or You. It is a
 * real link to the screen this one hangs from, so it works before the page wakes up and never leads
 * nowhere; pressed, it steps back to the screen the player came from when that was inside Afterclass.
 */
export function BackKey({ className = 'ac-back', icon = 'undo' }: { readonly className?: string; readonly icon?: SpriteName }): ReactElement | null {
  const parent = parentOf(usePathname());
  const stepBack = useStepBack();
  if (parent === null) return null;
  const go = (event: MouseEvent<HTMLAnchorElement>): void => {
    // A new tab or window is the player's call: the link is the answer.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (stepBack()) event.preventDefault();
  };
  // `replace`: going up takes this screen's place, so the next press goes on up instead of back down here.
  return (
    <Link className={className} href={parent} replace aria-label="Back" onClick={go}>
      <Sprite name={icon} size={20} />
    </Link>
  );
}

/** The rooms under your thumb (phones only), after the way back on a screen that has one. */
export function TabBar(): ReactElement {
  const pathname = usePathname();
  const here = roomOfPath(pathname);
  // The tab a tap is heading for lights on the tap, before its screen arrives (platform/motion.tsx).
  const going = useGoing();
  const lit = going !== null && TABS.includes(going) ? going : arcadeHolds(pathname) ? 'games' : here;
  return (
    <nav className="ac-tabs" aria-label="Rooms">
      <BackKey />
      {TABS.map((key) => (
        // Loaded ahead whole: a tab opens from what is already here, not from a round trip.
        <Link key={key} href={ROOMS[key].href} prefetch style={roomStyle(key)} {...tabCurrent(key, pathname)} {...(lit === key ? { 'data-lit': '' } : {})}>
          <Sprite name={ROOMS[key].icon} size={22} />
          {ROOMS[key].label}
        </Link>
      ))}
    </nav>
  );
}

/** The bar along the top of every page: the name, the rooms (wide screens) and you.
 *  On the homepage the name is the page's heading. */
export function TopBar({ focused = false, home = false }: { readonly focused?: boolean; readonly home?: boolean }): ReactElement {
  const pathname = usePathname();
  const mark = (
    <Link className="ac-bar-mark" href="/">
      Afterclass
    </Link>
  );
  return (
    <header className="ac-bar">
      {home ? <h1 className="ac-bar-name">{mark}</h1> : mark}
      {focused ? null : (
        <nav className="ac-nav" aria-label="Rooms">
          {TABS.map((key) => (
            <Link key={key} href={ROOMS[key].href} style={roomStyle(key)} {...tabCurrent(key, pathname)}>
              {ROOMS[key].label}
            </Link>
          ))}
        </nav>
      )}
      <div className="ac-bar-end">{focused ? null : <BarEnd />}</div>
    </header>
  );
}

// The homepage lives inside this frame too, so moving between it and a room keeps the same bar
// (and the same signed-in player) instead of building a new one: the bar never flashes. The homepage
// lays out its own wide shelf, so it skips the room column.
function Frame({ children, home }: { readonly children: ReactNode; readonly home: boolean }): ReactElement {
  const pathname = usePathname();
  const under = (p: string): boolean => pathname === p || pathname.startsWith(`${p}/`);
  const focused = FOCUSED.some(under);
  useShellTabs(!focused);
  return (
    <>
      {BARE.some(under) ? null : <TopBar focused={focused} home={home} />}
      {home ? children : <main className="ac-page">{children}</main>}
      {focused || REEL.includes(pathname) ? null : <SiteFoot />}
      {focused ? null : <TabBar />}
    </>
  );
}

export function Shell({ fonts, children }: { readonly fonts: string; readonly children: ReactNode }): ReactElement {
  const pathname = usePathname();
  // The arcade lays out its own wide shelf, at the front door and at its own address.
  const home = pathname === '/' || pathname === ROOMS.games.href;
  return (
    <PlayerProvider>
      <div className={`ac-root ${home ? '' : 'ac-app '}${fonts}`}>
        <Frame home={home}>{children}</Frame>
        <Motion />
        <Cheers />
      </div>
    </PlayerProvider>
  );
}
