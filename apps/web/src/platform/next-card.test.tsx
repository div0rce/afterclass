import { readFileSync } from 'node:fs';
import { character } from '@quad/core';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COVERS } from './covers';
import { ago, askFor, followsLink, jumpHref, NextCardView } from './next-card';

const QUAD = 'https://quad.afterclass.lol';
const NOW = Date.parse('2026-12-12T15:00:00Z');
const [LOOK, OTHER] = character.STARTERS as readonly [string, string];

type Props = ComponentProps<typeof NextCardView>;
/** The card as a page draws it, for a player with a character of their own. */
const draw = (card: Props['card'], more: Partial<Props> = {}): string => renderToStaticMarkup(<NextCardView card={card} quadUrl={QUAD} look={LOOK} now={NOW} {...more} />);
/** What a player reads on it. */
const words = (html: string): string => html.replace(/(<span class="ac-whatnext-cover"[^>]*>)<svg.*?<\/svg>/gs, '$1').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').replace(/ ([.?])/g, '$1').trim();
/** How many squares of the picture are somebody else's color. */
const taken = (html: string): number => (/<svg class="ac-whatnext-patch".*?<\/svg>/s.exec(html)?.[0].match(/<rect x=/g) ?? []).length;

describe('the what-next card', () => {
  it('renders nothing at all for NO_ACTION', () => {
    expect(draw(null)).toBe('');
  });

  it("has the player's own character ask for today's pixel, the whole band one link to the game", () => {
    const html = draw({ kind: 'play_quad' }, { quadOnTop: true });
    expect(html).toContain('aria-label="What next"');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain(`<a class="ac-whatnext-band" href="${QUAD}">`);
    expect(words(html)).toBe('No pixel today? Place');
    expect(html).toContain('aria-label="An empty square on Quad."');
    // Two drawings of this player, the second their own face for while it is pressed, and neither read aloud.
    expect(html).toMatch(/<span class="ac-whatnext-you" aria-hidden="true">/);
    const faces = html.match(/<svg[^>]*ac-whatnext-face.*?<\/svg>/gs) ?? [];
    expect(faces).toHaveLength(2);
    expect(faces[0]).not.toBe(faces[1]?.replace(' ac-whatnext-glad', ''));
    expect(draw({ kind: 'play_quad' }, { look: OTHER })).not.toBe(draw({ kind: 'play_quad' }));
  });

  it("gives any game's next step its own cover and key, with no Quad to link to", () => {
    const card = { kind: 'play_game', game: 'bus', name: 'Last Bus', line: '12 coins to Shoes.', sub: 'Walk faster.', key: 'Play Last Bus', href: '/bus' } as const;
    const html = draw(card, { quadUrl: null });
    expect(words(html)).toBe('Last Bus 12 coins to Shoes. Play');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('<a class="ac-whatnext-band" href="/bus">');
    expect(html).toMatch(/class="ac-whatnext-cover" aria-hidden="true"><svg/);
    expect(html).toContain(`--note:${COVERS['bus']?.color}`);
    // A game this page has no drawing for is still a card that works.
    expect(words(draw({ ...card, game: 'tomorrow' }, { quadUrl: null }))).toBe('Last Bus 12 coins to Shoes. Play');
  });

  it('names Quad when another game is on the stage under it', () => {
    expect(words(draw({ kind: 'play_quad' }))).toBe('No Quad today? Place');
  });

  it('says how many of your pixels were painted over, in true numbers and as many squares', () => {
    const one = draw({ kind: 'territory', cells: 1 });
    expect(words(one)).toBe('We lost a pixel. Fix it');
    expect(taken(one)).toBe(1);
    const five = draw({ kind: 'territory', cells: 5 });
    expect(words(five)).toBe('We lost 5 pixels. Fix it');
    expect(taken(five)).toBe(5);
    const many = draw({ kind: 'territory', cells: 1200 });
    expect(words(many)).toBe('We lost 1,200 pixels. Fix it');
    // The picture has nine squares, and one stays yours: it never says everything is gone.
    expect(taken(many)).toBe(8);
    expect(many).toContain(`<a class="ac-whatnext-band" href="${QUAD}">`);
  });

  it('shows nothing when there is no Quad link to send the player to', () => {
    expect(draw({ kind: 'play_quad' }, { quadUrl: null })).toBe('');
    expect(draw({ kind: 'territory', cells: 3 }, { quadUrl: null })).toBe('');
  });

  it('labels a sponsor offer as sponsored, through the click counter, and never in the player\'s own words', () => {
    const html = draw({ kind: 'sponsor_offer', id: 'p1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/api/v1/slots/go/p1' }, { quadUrl: null });
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Presented by <strong>Hansel n Griddle</strong>');
    expect(html).toContain('href="/api/v1/slots/go/p1"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
    expect(html).not.toContain('ac-whatnext-face');
    expect(html).not.toContain('ac-whatnext-say');
  });

  it('offers Afterclass+ or the store as a plain line to its page: who it is for, and no price, count or deadline', () => {
    const plus = draw({ kind: 'plus_offer' }, { quadUrl: null });
    expect(words(plus)).toContain('Afterclass+ is open. See it');
    expect(plus).toContain('href="/plus"');
    const store = draw({ kind: 'store_offer' });
    expect(words(store)).toContain('The store is open. See it');
    expect(store).toContain('href="/store"');
    for (const html of [plus, store]) {
      expect(html).toContain('For 18 or older. Everything free stays free.');
      // Outside the age line: no price, number, scarcity or deadline.
      expect(words(html).replace('For 18 or older.', '')).not.toMatch(/\$|\d|left|only|hurry|ends|today/i);
      // The field is the room's own color, so an offer is never mistaken for Quad's note.
      expect(html).toMatch(/style="--note:#[0-9a-f]{6}"/i);
    }
    expect(/--note:(#\w+)/.exec(plus)?.[1]).not.toBe(/--note:(#\w+)/.exec(store)?.[1]);
  });

  it('opens its own room only when it comes after the page did', () => {
    expect(draw({ kind: 'play_quad' }, { arriving: true })).toContain('data-arriving="true"');
    expect(draw({ kind: 'play_quad' })).not.toContain('data-arriving');
  });

  it('is compared by the look check, all but a sponsor\'s line, which changes from visit to visit', () => {
    for (const card of [{ kind: 'play_quad' }, { kind: 'territory', cells: 4 }, { kind: 'plus_offer' }, { kind: 'store_offer' }] as const) expect(draw(card)).not.toContain('data-look');
    expect(draw({ kind: 'sponsor_offer', id: 'p1', sponsor: 'A', text: 'B', href: '/api/v1/slots/go/p1' })).toContain('data-look="live"');
  });

  it('moves only for a player who has not asked for less motion', () => {
    const css = readFileSync(new URL('./next-card.css', import.meta.url), 'utf8');
    const [still = '', moving = ''] = css.split('@media (prefers-reduced-motion: no-preference)');
    expect(still).not.toMatch(/animation:(?! none)/);
    expect(moving).toContain('.ac-whatnext[data-arriving]');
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
    const html = draw({ kind: 'territory', cells: 19, pulse });
    expect(words(html)).toMatch(/^We lost 19 pixels\. /);
    expect(html).toContain('aria-label="Where it changed"');
    expect(html).toContain('Near (121, 44)');
    expect(html).toContain('<span>14 pixels ·</span> <span>3 painters ·</span> <span>2 hours ago</span>');
    expect(html).toContain('<span>1 pixel ·</span> <span>1 painter ·</span> <span>just now</span>');
    expect(html).toContain(`href="${QUAD}/canvas?at=118%2C40%2C6%2C9"`);
    expect(html).toContain('And 4 more pixels elsewhere.');
    expect(html).toContain('Most of your pixels first, then most painters, then newest.');
    // Each place is a link of its own, so the line over them is only a line: no key, no link.
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(html).not.toContain('Fix it');
  });

  it('is the plain count for a player in the holdout, who gets no regions', () => {
    const html = draw({ kind: 'territory', cells: 19 });
    expect(html).not.toContain('Where it changed');
    expect(words(html)).toBe('We lost 19 pixels. Fix it');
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
