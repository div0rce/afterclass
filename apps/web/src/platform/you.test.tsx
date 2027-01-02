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

vi.mock('./api', async (original) => ({
  ...(await original<object>()),
  useApi: (path: string | null) => ({ data: path?.startsWith('/api/v1/players/') ? { card: player?.card, relation: 'self', limited: false, friends: 0, games: [] } : undefined, error: null, status: 200, loading: false, reload: () => Promise.resolve() }),
}));

const { default: YouPage } = await import('@/app/(platform)/you/page');
const { BarEnd, TabBar } = await import('./shell');
const { ROOMS } = await import('./rooms');
const { ROOM_DOORS } = await import('./room-doors');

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
  // Jan 2, 2027: an edit left open on your page was laid over the next account that signed in, and Save wrote it there.
  it('starts over when another account signs in, so an edit not saved yet is never theirs', () => {
    const page = (handle: string): string | null => {
      player = { ...ada('participant'), card: { handle } } as unknown as Player;
      return YouPage()?.key ?? null;
    };
    expect(page('ada')).toBe('ada');
    expect(page('bo')).toBe('bo');
  });

  it('shows a visitor every door of the dorm and a way in, and nothing that needs an account', () => {
    const html = renderToStaticMarkup(<YouPage />);
    for (const door of ROOM_DOORS.filter((d) => !d.needs)) expect(html, door.id).toContain(`href="${door.href}"`);
    for (const href of ['/schools', '/ambassadors', '/signin']) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('Sign out');
    expect(html).not.toContain('href="/admin"');
  });

  it('is a player\'s own card and not a wall of doors', () => {
    player = ada('participant');
    const html = renderToStaticMarkup(<YouPage />);
    expect(html).toContain('<article class="pc"');
    expect(html).toContain('href="/room"');
    for (const door of ['/shop', '/scores', '/guilds', '/workshop', '/wrapped']) expect(html, door).not.toContain(`href="${door}"`);
  });

  it('gives a player settings and sign-out behind the gear, and staff their desk', () => {
    player = ada('participant');
    const html = renderToStaticMarkup(<YouPage />);
    expect(html).toContain('href="/settings"');
    expect(html).toContain('Sign out');
    expect(html).not.toContain('href="/admin"');

    player = ada('moderator');
    expect(renderToStaticMarkup(<YouPage />)).toContain('href="/admin"');
  });

  it('says so while nobody has made the face yet', () => {
    player = ada('participant');
    expect(renderToStaticMarkup(<YouPage />)).toContain('Make it you');
    player = { ...player, characterMade: true };
    expect(renderToStaticMarkup(<YouPage />)).not.toContain('Make it you');
  });
});

describe('the way to You', () => {
  it('is a plain link from the avatar in the bar, never a menu and never a tab', () => {
    player = ada('participant');
    pathname = '/feed';
    const bar = renderToStaticMarkup(<BarEnd />);
    const tabs = renderToStaticMarkup(<TabBar />);
    expect(bar).toContain('href="/you"');
    expect(tab(bar, '/you')).not.toContain('aria-current');
    expect(bar + tabs).not.toContain('popover');
    // Three tabs: Feed, Arcade, Room, in the order players know.
    expect([...tabs.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(['/feed', '/arcade', '/room']);
  });

  it('stays lit in every room the hub opens, and on your own profile', () => {
    player = ada('participant');
    for (const path of ['/you', '/locker', '/settings', '/guilds', '/drops', '/u/ada']) {
      pathname = path;
      expect(tab(renderToStaticMarkup(<BarEnd />), '/you'), path).toContain('aria-current');
    }
    pathname = '/u/someone-else';
    expect(tab(renderToStaticMarkup(<BarEnd />), '/you')).not.toContain('aria-current');
  });

  it('carries the way back first in the tab bar on every page that is not a tab or You, and never on one that is', () => {
    player = ada('participant');
    const links = (): (string | undefined)[] => [...renderToStaticMarkup(<TabBar />).matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const [path, up] of [['/shop', '/room'], ['/settings', '/you'], ['/daily', '/arcade'], ['/guilds/owls', '/guilds']] as const) {
      pathname = path;
      expect(links(), path).toEqual([up, '/feed', '/arcade', '/room']);
      expect(tab(renderToStaticMarkup(<TabBar />), up), path).toContain('aria-label="Back"');
    }
    for (const path of ['/feed', '/arcade', '/you']) {
      pathname = path;
      expect(links(), path).toEqual(['/feed', '/arcade', '/room']);
    }
  });

  it('leaves the arcade lit in each of its games, so every door of the hub opens on a lit bar', () => {
    player = ada('participant');
    for (const path of ['/daily', '/rps', '/rps/cup', '/hunt', '/bracket', '/valentine', '/squirrels', '/bus', '/exam', '/sandwich', '/ground', '/list', '/deadline']) {
      pathname = path;
      // The back key of a game leads to the arcade too; the tab is the one after it.
      const tabs = renderToStaticMarkup(<TabBar />).replace(/<a class="ac-back".*?<\/a>/, '');
      expect(tab(tabs, '/arcade'), path).toContain('aria-current="true"');
      expect(tab(tabs, '/arcade'), path).toContain('data-lit');
      expect(tab(tabs, '/feed'), path).not.toContain('aria-current');
    }
    // Only its own page is the arcade itself.
    pathname = '/arcade';
    expect(tab(renderToStaticMarkup(<TabBar />), '/arcade')).toContain('aria-current="page"');
  });

  it('lights the button in every hub room but the one the bell lights', () => {
    player = ada('participant');
    const lit = (html: string): boolean => tab(html, '/you').includes('aria-current');
    // Written out, not read from rooms.ts, so a wrong list there fails here.
    const hub = ['shop', 'scores', 'friends', 'guilds', 'events', 'locker', 'character', 'achievements', 'invite', 'plus', 'store', 'ambassadors', 'workshop', 'market', 'settings', 'admin', 'schools', 'terms', 'privacy', 'policy', 'wrapped', 'passing', 'household'];
    for (const key of Object.keys(ROOMS)) {
      if (key === 'you') continue;
      for (const path of [ROOMS[key as keyof typeof ROOMS].href, `${ROOMS[key as keyof typeof ROOMS].href}/nested`]) {
        pathname = path;
        expect(lit(renderToStaticMarkup(<BarEnd />)), `button on ${path}`).toBe(hub.includes(key));
      }
    }
    for (const path of ['/you', '/u/ada']) {
      pathname = path;
      expect(lit(renderToStaticMarkup(<BarEnd />)), `button on ${path}`).toBe(true);
    }
  });

  it('gives a visitor the same button beside Sign in, so the rooms are never out of reach', () => {
    pathname = '/shop';
    const bar = renderToStaticMarkup(<BarEnd />);
    expect(bar).toContain('href="/signin');
    expect(tab(bar, '/you')).toContain('aria-label="You"');
    expect(tab(bar, '/you')).toContain('aria-current');
    pathname = '/feed';
    expect(tab(renderToStaticMarkup(<BarEnd />), '/you')).not.toContain('aria-current');
  });
});
