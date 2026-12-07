'use client';

// apps/web — the frame around every Afterclass room: the wordmark, the rooms, your tickets and you.
// On a phone the rooms move to a tab bar under your thumb. Everything that is yours (and every room
// the bar has no space for) is on one page, /you, that the You tab and your avatar both open: no menus.
import type { ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Avatar, Sprite } from './pixels';
import { PlayerProvider, usePlayer, type Player } from './player';
import { AVATAR_YOU, ROOMS, TAB_YOU, roomOfPath, type RoomKey } from './rooms';
import { SiteFoot } from './socials';
import { StreakFlame } from './streak';
import { SignInLink, Tickets, roomStyle } from './ui';

const BAR: readonly RoomKey[] = ['games', 'shop', 'scores', 'friends', 'guilds', 'events'];
const TABS: readonly RoomKey[] = ['games', 'shop', 'scores', 'friends'];

/** Pages that are one job with no detours: no rooms, no tabs. */
const FOCUSED = ['/signin', '/start'];

type Current = { 'aria-current'?: 'page' | 'true' };

/** How a link to /you is lit: the hub itself, a room it opens, or your own profile. */
function youCurrent(pathname: string, player: Player | null | undefined, rooms: readonly RoomKey[]): Current {
  const here = roomOfPath(pathname);
  if (here === 'you') return { 'aria-current': 'page' };
  const own = player ? pathname === `/u/${encodeURIComponent(player.card.handle)}` : false;
  return own || (here !== null && rooms.includes(here)) ? { 'aria-current': 'true' } : {};
}

/** Your tickets, your streak, your notifications and you (or a way to sign in). */
export function BarEnd(): ReactElement | null {
  const pathname = usePathname();
  const { player } = usePlayer();
  if (player === undefined) return null;
  if (player === null) return <SignInLink className="ac-btn ac-btn--small ac-btn--paper" />;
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

/** The rooms under your thumb (phones only). */
export function TabBar(): ReactElement {
  const pathname = usePathname();
  const { player } = usePlayer();
  const here = roomOfPath(pathname);
  return (
    <nav className="ac-tabs" aria-label="Rooms">
      {TABS.map((key) => (
        <Link key={key} href={ROOMS[key].href} style={roomStyle(key)} {...(here === key ? ({ 'aria-current': 'page' } as const) : {})}>
          <Sprite name={ROOMS[key].icon} size={22} />
          {ROOMS[key].label}
        </Link>
      ))}
      <Link href="/you" style={roomStyle('you')} {...youCurrent(pathname, player, TAB_YOU)}>
        <Sprite name="person" size={22} />
        You
      </Link>
    </nav>
  );
}

/** The bar along the top of every page: the name, the rooms (wide screens) and you. On the
 *  homepage the name is the page's heading. */
export function TopBar({ focused = false, home = false }: { readonly focused?: boolean; readonly home?: boolean }): ReactElement {
  const pathname = usePathname();
  const here = roomOfPath(pathname);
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
          {BAR.map((key) => (
            <Link key={key} href={ROOMS[key].href} style={roomStyle(key)} {...(here === key ? ({ 'aria-current': 'page' } as const) : {})}>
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
  const focused = FOCUSED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  return (
    <>
      <TopBar focused={focused} home={home} />
      {home ? children : <main className="ac-page">{children}</main>}
      {focused ? null : <SiteFoot />}
      {focused ? null : <TabBar />}
    </>
  );
}

export function Shell({ fonts, children }: { readonly fonts: string; readonly children: ReactNode }): ReactElement {
  const home = usePathname() === '/';
  return (
    <PlayerProvider>
      <div className={`ac-root ${home ? '' : 'ac-app '}${fonts}`}>
        <Frame home={home}>{children}</Frame>
      </div>
    </PlayerProvider>
  );
}
