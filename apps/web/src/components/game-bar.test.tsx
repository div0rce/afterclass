import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { AppBar } from './ui/app-bar';
import { accountChanged, GameBack, GameMeView, onAccountMoments } from './game-bar';
import { mainNav } from './main-nav';

const player = {
  authenticated: true,
  card: { handle: 'mira7' },
  tickets: 1240,
} as unknown as platform.AccountResponse;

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
