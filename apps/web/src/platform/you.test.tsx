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
    pathname = '/shop';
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

  it('reads You for visitors too, so the rooms are never out of reach', () => {
    pathname = '/shop';
    const tabs = renderToStaticMarkup(<TabBar />);
    expect(tabs).toContain('href="/you"');
    expect(tabs).toContain('>You<');
  });
});
