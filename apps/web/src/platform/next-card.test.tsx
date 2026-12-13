import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ago, askFor, followsLink, jumpHref, NextCardView } from './next-card';

const QUAD = 'https://quad.afterclass.lol';
const NOW = Date.parse('2026-12-12T15:00:00Z');

describe('the what-next card', () => {
  it('renders nothing at all for NO_ACTION', () => {
    expect(renderToStaticMarkup(<NextCardView card={null} quadUrl={QUAD} now={NOW} />)).toBe('');
  });

  it('asks to play Quad, linking to the game', () => {
    const html = renderToStaticMarkup(<NextCardView card={{ kind: 'play_quad' }} quadUrl={QUAD} now={NOW} />);
    expect(html).toContain('aria-label="What next"');
    expect(html).toContain(`href="${QUAD}"`);
    expect(html).toContain('>Play Quad</a>');
  });

  it('says how many of your cells changed, in true numbers', () => {
    const one = renderToStaticMarkup(<NextCardView card={{ kind: 'territory', cells: 1 }} quadUrl={QUAD} now={NOW} />);
    expect(one).toContain('<strong>1 of your cells</strong> on Quad was painted over');
    const many = renderToStaticMarkup(<NextCardView card={{ kind: 'territory', cells: 1200 }} quadUrl={QUAD} now={NOW} />);
    expect(many).toContain('<strong>1,200 of your cells</strong> on Quad were painted over');
    expect(many).toContain('>See the canvas</a>');
  });

  it('shows nothing when there is no Quad link to send the player to', () => {
    expect(renderToStaticMarkup(<NextCardView card={{ kind: 'play_quad' }} quadUrl={null} now={NOW} />)).toBe('');
  });

  it('labels a sponsor offer as sponsored, through the click counter', () => {
    const html = renderToStaticMarkup(
      <NextCardView card={{ kind: 'sponsor_offer', id: 'p1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/api/v1/slots/go/p1' }} quadUrl={null} now={NOW} />,
    );
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Presented by <strong>Hansel n Griddle</strong>');
    expect(html).toContain('href="/api/v1/slots/go/p1"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
  });

  it('offers Afterclass+ or the store as a plain line to its page: who it is for, and no price, count or deadline', () => {
    const plus = renderToStaticMarkup(<NextCardView card={{ kind: 'plus_offer' }} quadUrl={null} now={NOW} />);
    expect(plus).toContain('<strong>Afterclass+</strong> is open.');
    expect(plus).toContain('href="/plus"');
    const store = renderToStaticMarkup(<NextCardView card={{ kind: 'store_offer' }} quadUrl={QUAD} now={NOW} />);
    expect(store).toContain('href="/store"');
    for (const html of [plus, store]) {
      expect(html).toContain('For 18 or older. Everything free stays free.');
      // Outside the age line: no price, number, scarcity or deadline.
      const text = html.replace(/<[^>]+>|&#x27;/g, ' ').replace('For 18 or older.', '');
      expect(text).not.toMatch(/\$|\d|left|only|hurry|ends|today/i);
    }
  });

    it('counts a click or a middle click on a link as following the card, never a right click', () => {
    const link = { closest: (sel: string) => (sel === 'a' ? {} : null) } as unknown as EventTarget;
    const text = { closest: () => null } as unknown as EventTarget;
    expect(followsLink({ type: 'click', button: 0, target: link })).toBe(true);
    expect(followsLink({ type: 'auxclick', button: 1, target: link })).toBe(true);
    expect(followsLink({ type: 'auxclick', button: 2, target: link })).toBe(false);
    expect(followsLink({ type: 'click', button: 0, target: text })).toBe(false);
  });

  it('asks once per player: a repeat for the same player reuses the request, another player asks again', () => {
    let asks = 0;
    const ask = () => {
      asks += 1;
      return Promise.resolve(null);
    };
    const first = askFor(null, 'rutgers:ana', ask);
    expect(askFor(first, 'rutgers:ana', ask)).toBe(first);
    expect(asks).toBe(1);
    const other = askFor(first, 'rutgers:bob', ask);
    expect(other).not.toBe(first);
    expect(other.who).toBe('rutgers:bob');
    expect(asks).toBe(2);
  });
});

describe('Quad Pulse on the territory card', () => {
  const HOUR = 3_600_000;
  const pulse = {
    regions: [
      { x: 118, y: 40, w: 6, h: 9, cells: 14, painters: 3, latestAt: NOW - 2 * HOUR },
      { x: 3, y: 200, w: 1, h: 1, cells: 1, painters: 1, latestAt: NOW - 30_000 },
    ],
    more: 4,
  };

  it('lists each region with its true why and a link that opens the canvas on it', () => {
    const html = renderToStaticMarkup(<NextCardView card={{ kind: 'territory', cells: 19, pulse }} quadUrl={QUAD} now={NOW} />);
    expect(html).toContain('<strong>19 of your cells</strong> on Quad were painted over');
    expect(html).toContain('aria-label="Where it changed"');
    expect(html).toContain('Near (121, 44)');
    expect(html).toContain('<span>14 cells</span> · <span>3 painters</span> · <span>2 hours ago</span>');
    expect(html).toContain('<span>1 cell</span> · <span>1 painter</span> · <span>just now</span>');
    expect(html).toContain(`href="${QUAD}/canvas?at=118%2C40%2C6%2C9"`);
    expect(html).toContain('And 4 more cells elsewhere.');
    expect(html).toContain('Most of your cells first, then most painters, then newest.');
    // The jump links replace the plain button; nothing else on the card.
    expect(html).not.toContain('See the canvas');
  });

  it('is the plain count for a player in the holdout, who gets no regions', () => {
    const html = renderToStaticMarkup(<NextCardView card={{ kind: 'territory', cells: 19 }} quadUrl={QUAD} now={NOW} />);
    expect(html).not.toContain('Where it changed');
    expect(html).toContain('>See the canvas</a>');
  });

  it('says how long ago in plain words', () => {
    expect(ago(NOW, NOW)).toBe('just now');
    expect(ago(NOW - 60_000, NOW)).toBe('1 minute ago');
    expect(ago(NOW - 59 * 60_000, NOW)).toBe('59 minutes ago');
    expect(ago(NOW - 25 * HOUR, NOW)).toBe('1 day ago');
    expect(ago(NOW + HOUR, NOW)).toBe('just now');
  });

  it('builds the jump link on the game host, whatever its form', () => {
    expect(jumpHref('https://quad.afterclass.lol/', { x: 1, y: 2, w: 3, h: 4 })).toBe('https://quad.afterclass.lol/canvas?at=1%2C2%2C3%2C4');
  });
});
