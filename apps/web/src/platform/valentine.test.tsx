import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { valentine } from '@quad/core';
import { COVERS } from './covers';
import { ROOMS } from './rooms';
import { ValentineRoom, valentineLine } from './valentine';
import { ValentineCover, ValentineHeart } from './valentine-art';

const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
const at = (iso: string) => Date.parse(iso);
const count = (html: string, part: string) => html.split(part).length - 1;

describe("Valentine's art", () => {
  it('draws the heart as two halves: fourteen bands, and a dashed outline with a question mark', () => {
    const html = renderToStaticMarkup(<ValentineHeart />);
    expect(html).toContain('aria-hidden="true"');
    // One band for each day's game, inside the clipped half.
    expect(count(html, '<rect ')).toBe(valentine.GAME_DAYS);
    expect(valentine.GAME_DAYS).toBe(14);
    expect(count(html, 'stroke-dasharray')).toBe(1);
    expect(html).toContain('>?</text>');
    // The half that is not there yet casts no shadow: one ink shape, the left half's.
    expect(count(html, 'fill="#0b0d1c" transform="translate(6 6)"')).toBe(1);
  });

  it('gives every heart on a page its own clip, so one never cuts another', () => {
    const html = renderToStaticMarkup(
      <>
        <ValentineHeart />
        <ValentineCover />
      </>,
    );
    const ids = [...html.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`clip-path="url(#${id})"`);
  });

  it('is a 3:4 cover like every other game, in the room\'s pink, lettered with its name and its day', () => {
    const html = renderToStaticMarkup(<ValentineCover />);
    expect(html).toContain('class="ac-art" viewBox="0 0 300 400"');
    expect(html).toContain(`<rect width="300" height="400" fill="${ROOMS.valentine.color}"`);
    expect(html).toMatch(/>\s*VALENTINE\s*<\/text>/);
    expect(html).toMatch(/>\s*FEB 14\s*<\/text>/);
    expect(count(html, '<rect ')).toBe(1 + valentine.GAME_DAYS);
    expect(COVERS['valentine']).toMatchObject({ color: ROOMS.valentine.color, ink: ROOMS.valentine.ink, Art: ValentineCover });
    // It is never the game on top, so it brings no stage and no lettering of its own.
    expect(COVERS['valentine']).not.toHaveProperty('Stage');
  });

  it('moves under a mouse like every other cover: the missing half leans in', () => {
    const css = readFileSync(new URL('./platform.css', import.meta.url), 'utf8');
    expect(count(renderToStaticMarkup(<ValentineCover />), 'class="ac-v-half"')).toBe(1);
    expect(css).toMatch(/\.ac-game:hover \.ac-v-half \{\s*transform: translate\(/);
  });
});

describe("Valentine's room", () => {
  it('says it is coming from December to the fourteenth, and that it is closed the rest of the year', () => {
    expect(valentineLine(at('2026-12-24T12:00:00Z'), env)).toBe('Coming soon.');
    expect(valentineLine(at('2027-02-13T12:00:00Z'), env)).toBe('Coming soon.');
    expect(valentineLine(at('2027-02-14T12:00:00Z'), env)).toBe('Closed for now.');
    expect(valentineLine(at('2027-06-01T12:00:00Z'), env)).toBe('Closed for now.');
    expect(valentineLine(at('2026-11-30T12:00:00Z'), env)).toBe('Closed for now.');
  });

  it('is the heart, one heading, one line and the tagline, in the room\'s color, with nothing to press', () => {
    const html = renderToStaticMarkup(<ValentineRoom now={at('2026-12-24T12:00:00Z')} />);
    expect(count(html, '<h1')).toBe(1);
    expect(html).toContain('<h1 class="vl-name">Valentine</h1>');
    expect(html).toContain('class="vl-heart"');
    expect(html).toContain('<p class="vl-line">Coming soon.</p>');
    expect(html).toContain('<p class="vl-small">Fourteen games to find a match.</p>');
    expect(html).toContain(`--room:${ROOMS.valentine.color}`);
    expect(html).toContain(`--room-ink:${ROOMS.valentine.ink}`);
    // The art comes before the words, and nothing here is a link, a button or a form.
    expect(html.indexOf('vl-heart')).toBeLessThan(html.indexOf('vl-line'));
    expect(html).not.toMatch(/<a |<button|<form|<input/);
  });

  it('never asks for or shows anything about a player', () => {
    const html = renderToStaticMarkup(<ValentineRoom now={at('2027-02-01T12:00:00Z')} />);
    expect(html).toContain('Coming soon.');
    expect(html).not.toMatch(/instagram|snapchat|phone|match with|@/i);
  });
});
