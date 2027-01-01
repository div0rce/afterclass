import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';
import { AppBar } from './ui/app-bar';
import { accountChanged, fetchAccount, GameBack, GameMeView, newestAnswer, onAccountMoments } from './game-bar';
import { mainNav } from './main-nav';
import { PLATFORM_PATHS } from '@/platform/routes';

const player = {
  authenticated: true,
  card: { handle: 'mira7' },
  details: { ageLine: true },
  tickets: 1240,
} as unknown as platform.AccountResponse;

afterEach(() => vi.unstubAllGlobals());

describe('GameBack', () => {
  it('is a link to the arcade with a name a screen reader can say', () => {
    const html = renderToStaticMarkup(<GameBack />);
    expect(html).toContain('href="/afterclass"');
    expect(html).toContain('aria-label="Back to the arcade"');
  });
});

describe('GameMeView', () => {
  it('draws nothing until the account has answered', () => {
    expect(renderToStaticMarkup(<GameMeView account={undefined} />)).toBe('');
  });

  it('offers a visitor one way to sign in', () => {
    const html = renderToStaticMarkup(<GameMeView account={{ authenticated: false }} />);
    expect(html).toContain('href="/signin"');
    expect(html).not.toContain('quad-tix');
  });

  it('shows a player their tickets, linked to the shop, and themselves, linked to You', () => {
    const html = renderToStaticMarkup(<GameMeView account={player} />);
    expect(html).toContain('href="/shop"');
    expect(html).toContain('1,240 tickets');
    expect(html).toContain('href="/you"');
    expect(html).toContain('You, @mira7');
    // The handle is the only name on screen: never an email.
    expect(html).not.toContain('@rutgers');
  });
});

describe('the account on a game screen', () => {
  it('is asked for again when the tab is looked at, and when the page says it changed', () => {
    const page = new EventTarget();
    let asked = 0;
    const stop = onAccountMoments(page, () => {
      asked += 1;
    });
    page.dispatchEvent(new Event('focus'));
    page.dispatchEvent(new Event('pageshow'));
    expect(asked).toBe(2);
    // A pixel placed or a practice round finished pays tickets while the page stays open.
    accountChanged(page);
    expect(asked).toBe(3);
    stop();
    accountChanged(page);
    page.dispatchEvent(new Event('focus'));
    expect(asked).toBe(3);
  });
});

describe('an account that quit first run halfway, on a page that asks only for the account', () => {
  const opened = (pathname: string, answer: unknown, status = 200): string[] => {
    const went: string[] = [];
    vi.stubGlobal('window', { location: { pathname, search: '', replace: (to: string) => went.push(to) } });
    vi.stubGlobal('fetch', async () => Response.json(answer, { status }));
    return went;
  };

  it('is taken back to it from the archive, a term and its replay, to return there', async () => {
    for (const page of ['/archives', '/archives/F26', '/archives/F26/replay']) {
      const went = opened(page, { ...player, onboarded: false });
      await fetchAccount();
      expect(went).toEqual([`/start?next=${encodeURIComponent(page)}`]);
    }
  });

  it('is taken back when it finished under a name nobody picked', async () => {
    const went = opened('/archives', { ...player, onboarded: true, card: { handle: 'user_0123456789' } });
    await fetchAccount();
    expect(went).toEqual(['/start?next=%2Farchives']);
  });

  it('is taken back when it finished before the line that Afterclass is 18 and over', async () => {
    const went = opened('/archives', { ...player, onboarded: true, details: { ageLine: false } });
    await fetchAccount();
    expect(went).toEqual(['/start?next=%2Farchives']);
  });

  it('may still read the rules', async () => {
    const went = opened('/policy', { ...player, onboarded: false });
    await expect(fetchAccount()).resolves.toMatchObject({ authenticated: true });
    expect(went).toEqual([]);
  });

  it('is nobody else: a finished account, a visitor and a server that did not answer stay', async () => {
    const finished = opened('/archives', { ...player, onboarded: true });
    await expect(fetchAccount()).resolves.toMatchObject({ card: { handle: 'mira7' } });
    expect(finished).toEqual([]);
    const visitor = opened('/archives', { authenticated: false });
    await expect(fetchAccount()).resolves.toEqual({ authenticated: false });
    expect(visitor).toEqual([]);
    const down = opened('/archives', { error: { message: 'down' } }, 503);
    await expect(fetchAccount()).resolves.toBeNull();
    expect(down).toEqual([]);
  });
});

describe('newestAnswer', () => {
  it('drops an older answer that arrives after a newer one', () => {
    const ask = newestAnswer();
    const beforeThePixel = ask();
    const afterThePixel = ask();
    expect(afterThePixel()).toBe(true);
    // The tab was looked at just before the pixel paid: this one still says the old balance.
    expect(beforeThePixel()).toBe(false);
  });

  it('shows answers that arrive in order, and an earlier one when the later question failed', () => {
    const ask = newestAnswer();
    const first = ask();
    const second = ask();
    const third = ask();
    expect(first()).toBe(true);
    void third; // failed: it never answers
    expect(second()).toBe(true);
  });
});

describe('AppBar', () => {
  it('leads with the way back, then the plate, then Quad’s pages', () => {
    const html = renderToStaticMarkup(<AppBar tenantLabel="Rutgers Quad" nav={mainNav('archive')} />);
    expect(html.indexOf('quad-back')).toBeGreaterThan(-1);
    expect(html.indexOf('quad-back')).toBeLessThan(html.indexOf('quad-plate'));
    expect(html.indexOf('quad-plate')).toBeLessThan(html.indexOf('quad-nav'));
    expect(html).toContain('>Rutgers<');
    expect(html).toMatch(/aria-current="page"[^>]*>Archive</);
  });

  it('keeps the way back with no pages and no player', () => {
    expect(renderToStaticMarkup(<AppBar />)).toContain('href="/afterclass"');
  });
});

describe('mainNav', () => {
  it('lists Quad’s pages and the scoreboards; the arcade is the back key, not an item', () => {
    expect(mainNav('canvas').map((item) => item.label)).toEqual(['Canvas', 'Archive', 'Scores']);
    expect(mainNav('canvas').find((item) => item.active)?.href).toBe('/canvas');
    expect(mainNav().some((item) => item.active)).toBe(false);
  });
});

// A game's pages are served on the game's own address, and Afterclass's rooms on another. A router link
// (`<Link>`) to one of those rooms makes the browser fetch it in the background from the game's address,
// which only answers "it is over there": the fetch is refused by the page's own security policy, every
// time the link is on screen. A plain link is the whole answer: the browser simply goes.
describe('links from a game to Afterclass', () => {
  const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const afterclass = (href: string): boolean => PLATFORM_PATHS.some((room) => href === room || href.startsWith(`${room}/`) || href.startsWith(`${room}?`));
  const pages = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      // Afterclass's own screens link to each other on one address.
      if (entry.isDirectory()) return entry.name === 'platform' || entry.name === '(platform)' ? [] : pages(full);
      return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [full] : [];
    });

  it('are plain links, never router links', () => {
    const found = pages(SRC).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/<Link\b[^>]*?\bhref=["'](\/[^"']*)["']/g)]
        .map((link) => link[1] ?? '')
        .filter(afterclass)
        .map((href) => `${path.relative(SRC, file)} links to ${href} with <Link>`),
    );
    expect(found).toEqual([]);
  });

  it('are marked as leaving in Quad’s nav, which is what makes the bar draw them plain', () => {
    expect(mainNav().filter((item) => afterclass(item.href) && !item.away)).toEqual([]);
  });
});
