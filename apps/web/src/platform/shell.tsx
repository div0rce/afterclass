'use client';

// apps/web — the frame around every Afterclass room: the wordmark, the rooms, your tickets and you.
// On a phone the rooms move to a tab bar under your thumb.
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api } from './api';
import { Avatar, Sprite } from './pixels';
import { PlayerProvider, usePlayer, type Player } from './player';
import { ROOMS, roomOfPath, type RoomKey } from './rooms';
import { SignInLink, Tickets, roomStyle } from './ui';

const BAR: readonly RoomKey[] = ['games', 'shop', 'scores', 'friends', 'guilds', 'events'];
const TABS: readonly RoomKey[] = ['games', 'shop', 'scores', 'friends'];
const MENU: readonly RoomKey[] = ['locker', 'achievements', 'guilds', 'events', 'invite', 'workshop', 'settings'];

/** Pages that are one job with no detours: no rooms, no tabs. */
const FOCUSED = ['/signin', '/start'];

function AccountMenu({ player }: { readonly player: Player }): ReactElement {
  const menu = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const { refresh } = usePlayer();
  async function signOut(): Promise<void> {
    await api('POST', '/api/v1/auth/signout');
    menu.current?.hidePopover();
    await refresh();
    router.push('/');
  }
  // Following a link inside the menu should put it away.
  useEffect(() => {
    if (menu.current?.matches(':popover-open')) menu.current.hidePopover();
  }, [pathname]);
  const staff = player.role !== 'participant';
  return (
    <>
      <button type="button" className="ac-me" popoverTarget="ac-account" aria-label={`Your account, @${player.card.handle}`}>
        <Avatar card={player.card} size={40} />
      </button>
      <div id="ac-account" ref={menu} popover="auto" className="ac-menu">
        <Link className="ac-menu-me" href={`/u/${encodeURIComponent(player.card.handle)}`}>
          <Avatar card={player.card} size={48} />
          <span>
            <strong>@{player.card.handle}</strong>
            <span>See your profile</span>
          </span>
        </Link>
        <nav aria-label="Your account">
          {[...MENU, ...(staff ? (['admin'] as const) : [])].map((key) => (
            <Link key={key} href={ROOMS[key].href} style={roomStyle(key)}>
              <Sprite name={ROOMS[key].icon} size={18} />
              {ROOMS[key].label}
            </Link>
          ))}
        </nav>
        <button type="button" className="ac-menu-out" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </>
  );
}

/** Your tickets, your notifications and you (or a way to sign in). */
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
      <Link
        className="ac-bell"
        href="/notifications"
        aria-label={player.unread > 0 ? `Notifications, ${player.unread} new` : 'Notifications'}
        {...(roomOfPath(pathname) === 'notifications' ? ({ 'aria-current': 'page' } as const) : {})}
      >
        <Sprite name="bell" size={20} />
        {player.unread > 0 ? <span className="ac-bell-dot" /> : null}
      </Link>
      <AccountMenu player={player} />
    </>
  );
}

/** The rooms under your thumb (phones only). */
export function TabBar(): ReactElement {
  const pathname = usePathname();
  const { player } = usePlayer();
  const here = roomOfPath(pathname);
  const me = player ? `/u/${encodeURIComponent(player.card.handle)}` : '/signin';
  return (
    <nav className="ac-tabs" aria-label="Rooms">
      {TABS.map((key) => (
        <Link key={key} href={ROOMS[key].href} style={roomStyle(key)} {...(here === key ? ({ 'aria-current': 'page' } as const) : {})}>
          <Sprite name={ROOMS[key].icon} size={22} />
          {ROOMS[key].label}
        </Link>
      ))}
      <Link href={me} style={roomStyle('account')} {...(player && pathname === me ? ({ 'aria-current': 'page' } as const) : {})}>
        <Sprite name="person" size={22} />
        {player ? 'You' : 'Sign in'}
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

function Frame({ children }: { readonly children: ReactNode }): ReactElement {
  const pathname = usePathname();
  const focused = FOCUSED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  return (
    <>
      <TopBar focused={focused} />
      <main className="ac-page">{children}</main>
      {focused ? null : <TabBar />}
    </>
  );
}

export function Shell({ fonts, children }: { readonly fonts: string; readonly children: ReactNode }): ReactElement {
  return (
    <PlayerProvider>
      <div className={`ac-root ac-app ${fonts}`}>
        <Frame>{children}</Frame>
      </div>
    </PlayerProvider>
  );
}
