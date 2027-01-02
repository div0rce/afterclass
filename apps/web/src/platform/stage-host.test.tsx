import { readFileSync } from 'node:fs';
import { character, type platform } from '@quad/core';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { stand, type Who } from './on-stage';
import { StageHostView } from './stage-host';

const QUAD = 'https://quad.afterclass.lol';
const [LOOK, OTHER] = character.STARTERS as readonly [string, string];

type Props = ComponentProps<typeof StageHostView>;
/** The stage's character as the page draws them: the rule first (on-stage.ts), then the drawing. */
const draw = (who: Who, card: platform.NextCard | null = null, more: Partial<Props> & { readonly stage?: boolean; readonly hint?: boolean } = {}): string => {
  const { stage = true, hint = false, ...props } = more;
  const quadUrl = 'quadUrl' in props ? (props.quadUrl ?? null) : QUAD;
  return renderToStaticMarkup(<StageHostView look={who === 'in' ? LOOK : null} quadOnTop {...props} quadUrl={quadUrl} stand={stand({ stage, who, hint, card, quad: quadUrl !== null })} />);
};
/** What a player reads in it. */
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').replace(/ ([.?])/g, '$1').trim();
/** The drawings of the figure, each with its squares. */
const figures = (html: string): readonly string[] => html.match(/<svg class="ac-pixels os-whole[^"]*".*?<\/svg>/gs) ?? [];
const PULSE: platform.NextCard = { kind: 'territory', cells: 14, pulse: { regions: [{ x: 104, y: 56, w: 16, h: 16, cells: 8, painters: 3, latestAt: 0 }], more: 6 } };

describe("the character on the arcade's stage", () => {
  it('is not drawn where no game is on a stage', () => {
    expect(draw('in', { kind: 'play_quad' }, { stage: false })).toBe('');
    expect(draw('out', null, { stage: false })).toBe('');
  });

  it('stands a grey stand-in there for a visitor, who says nothing and leads nowhere', () => {
    const html = draw('out');
    expect(html).toContain('data-figure="nobody"');
    expect(html).toContain('<span class="os-you" aria-hidden="true">');
    expect(figures(html)).toHaveLength(1);
    expect(figures(html)[0]).toContain('<path');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('os-note');
    expect(words(html)).toBe('');
    // Nobody in particular: the same figure whoever visits.
    expect(draw('loading')).toBe(html);
  });

  it('keeps the place empty while a returning player is read, so they are never shown a stranger first', () => {
    const html = draw('loading', null, { hint: true });
    expect(html).toContain('data-figure="wait"');
    expect(html).toContain('<span class="os-you" aria-hidden="true"></span>');
    expect(figures(html)).toHaveLength(0);
  });

  it("stands the player's own character there with nothing to say: they idle, and blink", () => {
    const html = draw('in');
    expect(html).toContain('data-figure="you"');
    expect(html).not.toContain('data-says');
    expect(html).not.toContain('os-note');
    expect(html).not.toContain('<a ');
    const [own, blink] = figures(html);
    expect(figures(html)).toHaveLength(2);
    expect(blink).toContain('class="ac-pixels os-whole os-blink"');
    // The blink is the same person with their eyes shut, and the person is this player.
    expect(blink?.replace(' os-blink', '')).not.toBe(own);
    expect(draw('in', null, { look: OTHER })).not.toBe(html);
    // Unlike the stand-in.
    expect(own).not.toBe(figures(draw('out'))[0]);
  });

  it("has them ask for today's pixel in a bubble that is the key, and pressed they are a way in too", () => {
    const html = draw('in', { kind: 'play_quad' });
    expect(html).toContain('data-says="play_quad"');
    expect(html).toContain('<aside class="os-note" aria-label="What next">');
    expect(html).toContain(`<a class="os-say" href="${QUAD}">`);
    expect(words(html)).toBe('No pixel today? Place');
    expect(html).toContain('<span class="os-go">Place</span>');
    expect(html).toContain('aria-label="An empty square on Quad."');
    // The figure goes where the bubble goes, but is no second stop for a keyboard or a screen reader.
    expect(html).toContain(`<a class="os-you" href="${QUAD}" tabindex="-1" aria-hidden="true">`);
    expect(html.match(/<a /g)).toHaveLength(2);
    // Asking, and back to their own face while pressed. No blink over a face that is not their own.
    const [asking, glad] = figures(html);
    expect(figures(html)).toHaveLength(2);
    expect(glad).toContain('class="ac-pixels os-whole os-glad"');
    expect(glad?.replace(' os-glad', '')).toBe(figures(draw('in'))[0]);
    expect(asking).not.toBe(glad?.replace(' os-glad', ''));
    expect(html).not.toContain('os-blink');
  });

  it('names Quad when another game is on the stage', () => {
    expect(words(draw('in', { kind: 'play_quad' }, { quadOnTop: false }))).toBe('No Quad today? Place');
  });

  it('says how many pixels were painted over, in true numbers', () => {
    expect(words(draw('in', { kind: 'territory', cells: 1 }))).toBe('We lost a pixel. Fix it');
    const many = draw('in', { kind: 'territory', cells: 12480 });
    expect(words(many)).toBe('We lost 12,480 pixels. Fix it');
    expect(many).toContain('data-says="territory"');
    expect(many).toContain(`<a class="os-say" href="${QUAD}">`);
    expect(many).toContain('aria-label="Your Quad pixels, painted over."');
  });

  it('only says the line of Quad Pulse: its places are links of their own, off the stage', () => {
    const html = draw('in', PULSE);
    expect(words(html)).toBe('We lost 14 pixels.');
    expect(html).toContain('<div class="os-say">');
    expect(html).toContain('<span class="os-you" aria-hidden="true">');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('os-go');
    // Nothing to press, so no second face for a press.
    expect(figures(html)).toHaveLength(1);
  });

  it('says an offer from the stage in its room color, with who it is for', () => {
    for (const [kind, said, href] of [
      ['plus_offer', 'Afterclass+ is open. See it For 18 or older. Everything free stays free.', '/plus'],
      ['store_offer', 'The store is open. See it For 18 or older. Everything free stays free.', '/store'],
    ] as const) {
      const html = draw('in', { kind });
      expect(words(html)).toBe(said);
      expect(html).toContain(`data-says="${kind}"`);
      expect(html).toContain(`<a class="os-say" href="${href}">`);
      expect(html).toContain('<p class="os-fine">For 18 or older. Everything free stays free.</p>');
      expect(html).toMatch(/<div class="os-host"[^>]* style="--note:#[0-9a-f]{6}"/i);
      // Their own face says it, so they still blink.
      expect(html).toContain('os-blink');
    }
    // An offer needs no Quad.
    expect(words(draw('in', { kind: 'plus_offer' }, { quadUrl: null }))).toContain('Afterclass+ is open.');
  });

  it("says a next step in another game: the game's name over its line, its small cover, and the way there", () => {
    const step: platform.NextCard = { kind: 'play_game', game: 'bus', name: 'Last Bus', line: "You haven't caught today's bus.", sub: 'The whole campus gets the same one.', key: "Play today's", href: '/bus?run=today' };
    const html = draw('in', step);
    expect(html).toContain('data-says="play_game"');
    // (The cover is a picture with the game's name drawn on it, and no screen reader is read it.)
    // The key is written first: on a phone it stands beside the game's name, over the line.
    expect(words(html.replace(/<span class="ac-whatnext-cover" aria-hidden="true">.*?<\/svg><\/span>/s, ''))).toBe("Play Last Bus You haven't caught today's bus.");
    expect(html).toContain('<span class="ac-whatnext-name">Last Bus</span>');
    expect(html).toContain('<span class="os-go">Play</span>');
    // The bubble and the character both lead where the server said the step is taken.
    expect(html).toContain('<a class="os-say" href="/bus?run=today">');
    expect(html).toContain('<a class="os-you" href="/bus?run=today" tabindex="-1" aria-hidden="true">');
    // Whose line it is: the game's own cover, small, and the bubble in no color but its own.
    expect(html).toMatch(/<a class="os-say" href="[^"]*"><span class="os-go">Play<\/span><span class="ac-whatnext-cover" aria-hidden="true"><svg/);
    expect(html).not.toContain('os-fine');
    // Their own face says it, so they still blink.
    expect(html).toContain('os-blink');
    // It needs no Quad, and is said over Quad's stage or any other.
    expect(draw('in', step, { quadUrl: null })).toBe(html);
    expect(draw('in', step, { quadOnTop: false })).toBe(html);
    // The daily game has a room and no cover: its room's small picture stands in.
    const daily = draw('in', { ...step, game: 'daily', name: 'The Daily', href: '/daily' });
    expect(daily).not.toContain('ac-whatnext-cover');
    expect(daily).toMatch(/<a class="os-say" href="\/daily"><span class="os-go">Play<\/span><svg[^>]* class="ac-sprite[^"]*"/);
  });

  it("never says a sponsor's line, and says nothing about Quad with no Quad to go to: they idle", () => {
    const idle = draw('in');
    expect(draw('in', { kind: 'sponsor_offer', id: 'p1', sponsor: 'A shop', text: 'Coffee till late.', href: '/api/v1/slots/click/p1' })).toBe(idle);
    expect(draw('in', { kind: 'play_quad' }, { quadUrl: null })).toBe(idle);
    expect(draw('in', { kind: 'territory', cells: 3 }, { quadUrl: null })).toBe(idle);
  });

  it('never has a visitor speak, whatever was answered', () => {
    expect(draw('out', { kind: 'play_quad' })).toBe(draw('out'));
    expect(draw('loading', { kind: 'plus_offer' }, { hint: true })).toBe(draw('loading', null, { hint: true }));
  });

  it('stands a stand-in rather than nobody for a player whose character could not be read', () => {
    const html = draw('in', null, { look: null });
    expect(html).toContain('data-figure="you"');
    expect(figures(html)).toEqual(figures(draw('out')));
  });

  it('marks a note and a character that came after the page, so only those move in', () => {
    const still = draw('in', { kind: 'play_quad' });
    expect(still).not.toContain('data-arriving');
    expect(still).not.toContain('data-rose');
    expect(draw('in', { kind: 'play_quad' }, { arriving: true })).toContain('<aside class="os-note" aria-label="What next" data-arriving="true">');
    expect(draw('in', null, { rose: true })).toContain('data-rose="true"');
  });

  it('is left in the before-and-after pictures: nothing on it changes from visit to visit', () => {
    const step: platform.NextCard = { kind: 'play_game', game: 'ground', name: 'Common Ground', line: 'Day 4 is waiting on you.', key: 'Take your turn', href: '/ground' };
    for (const html of [draw('out'), draw('in'), draw('in', { kind: 'play_quad' }), draw('in', { kind: 'plus_offer' }), draw('in', PULSE), draw('in', step)]) expect(html).not.toContain('data-look');
  });

  it('moves only for a player who has not asked for less motion, and blinks with eyes that start open', () => {
    const css = readFileSync(new URL('./on-stage.css', import.meta.url), 'utf8');
    const [still = '', moving = ''] = css.split('@media (prefers-reduced-motion: no-preference)');
    expect(still).not.toMatch(/animation:(?! none)/);
    expect(still).not.toContain('transition:');
    expect(moving).toContain('.os-blink');
    expect(moving).toContain('.os-note[data-arriving]');
    expect(moving).toContain('.os-host[data-rose] .os-you');
    // Held still (less motion, or a camera with animations off) the shut eyes are not shown.
    expect(still).toMatch(/\.os-blink \{\s*opacity: 0;/);
  });
});
