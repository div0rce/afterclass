import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Player } from './player';

// Who is signed in, and where they are, for each case.
let player: Player | null = null;
let pathname = '/you';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => pathname }));
vi.mock('./player', () => ({
  usePlayer: () => ({ player, refresh: () => Promise.resolve() }),
  PlayerProvider: ({ children }: { children: unknown }) => children,
}));

const { default: YouPage } = await import('@/app/(platform)/you/page');
const { BarEnd, TabBar } = await import('./shell');
const { ROOMS } = await import('./rooms');

const ada = (role: string): Player => ({ role, tickets: 120, unread: 0, card: { handle: 'ada', displayName: 'Ada' } }) as unknown as Player;

/** The opening tag of the link to `href`. */
const tab = (html: string, href: string): string => {
  const at = html.indexOf(`href="${href}"`);
  return html.slice(html.lastIndexOf('<a', at), html.indexOf('>', at) + 1);
};

beforeEach(() => {
  player = null;
  pathname = '/you';
});

describe('the You hub', () => {
  it('shows a visitor every room and a way in, and nothing that needs an account', () => {
    const html = renderToStaticMarkup(<YouPage />);
    for (const href of ['/locker', '/achievements', '/invite', '/workshop', '/guilds', '/events', '/schools']) expect(html).toContain(`href="${href}"`);
    expect(html).toContain('href="/signin"');
    expect(html).toContain('Sign in to open');
    expect(html).not.toContain('Sign out');
    expect(html).not.toContain('href="/admin"');
  });

  it('gives a player their profile, settings and sign-out, and staff their desk', () => {
    player = ada('participant');
    const html = renderToStaticMarkup(<YouPage />);
    expect(html).toContain('href="/u/ada"');
    expect(html).toContain('href="/settings"');
    expect(html).toContain('Sign out');
    expect(html).not.toContain('href="/admin"');

    player = ada('moderator');
    expect(renderToStaticMarkup(<YouPage />)).toContain('href="/admin"');
  });
});

describe('the way to You', () => {
  it('is a plain link from the avatar and the last tab, never a menu', () => {
    player = ada('participant');
    pathname = '/feed';
    const bar = renderToStaticMarkup(<BarEnd />);
    const tabs = renderToStaticMarkup(<TabBar />);
    expect(bar).toContain('href="/you"');
    expect(bar + tabs).not.toContain('popover');
    expect(tabs).toContain('href="/you"');
    expect(tab(tabs, '/you')).not.toContain('aria-current');
  });

  it('stays lit in every room the hub opens, and on your own profile', () => {
    player = ada('participant');
    for (const path of ['/you', '/locker', '/settings', '/guilds', '/u/ada']) {
      pathname = path;
      expect(tab(renderToStaticMarkup(<TabBar />), '/you'), path).toContain('aria-current');
    }
    pathname = '/u/someone-else';
    expect(tab(renderToStaticMarkup(<TabBar />), '/you')).not.toContain('aria-current');
  });

  it('lights the tab in every hub room and the avatar only in rooms the bar has no other light for', () => {
    player = ada('participant');
    const lit = (html: string): boolean => tab(html, '/you').includes('aria-current');
    // Written out, not read from rooms.ts, so a wrong list there fails here.
    const hub = ['shop', 'scores', 'friends', 'guilds', 'events', 'locker', 'achievements', 'invite', 'plus', 'store', 'ambassadors', 'workshop', 'market', 'settings', 'admin', 'schools', 'terms', 'privacy', 'wrapped'];
    const tabOnly = ['notifications']; // the bell lights itself
    for (const key of Object.keys(ROOMS)) {
      if (key === 'you') continue;
      for (const path of [ROOMS[key as keyof typeof ROOMS].href, `${ROOMS[key as keyof typeof ROOMS].href}/nested`]) {
        pathname = path;
        expect(lit(renderToStaticMarkup(<TabBar />)), `tab on ${path}`).toBe(hub.includes(key) || tabOnly.includes(key));
        expect(lit(renderToStaticMarkup(<BarEnd />)), `avatar on ${path}`).toBe(hub.includes(key));
      }
    }
    for (const path of ['/you', '/u/ada']) {
      pathname = path;
      expect(lit(renderToStaticMarkup(<BarEnd />)), `avatar on ${path}`).toBe(true);
    }
  });

  it('reads You for visitors too, so the rooms are never out of reach', () => {
    pathname = '/shop';
    const tabs = renderToStaticMarkup(<TabBar />);
    expect(tabs).toContain('href="/you"');
    expect(tabs).toContain('>You<');
  });
});
