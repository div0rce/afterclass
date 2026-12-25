import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { beatMs, nextToPlay, PLAY_MS } from './arcade-motion';
import { COVERS, ENCORE, LATER } from './covers';

const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'platform.css'), 'utf8');

/** The parts a selector moves: `.ac-game:hover .ac-r-hand` moves `ac-r-hand`. */
function partsMovedBy(when: string): string[] {
  const escaped = when.replace(/[.[\]:]/g, '\\$&');
  return [...css.matchAll(new RegExp(`${escaped} \\.(ac-[a-z-]+)`, 'g'))].map((m) => m[1]!).sort();
}

const covers = [...Object.entries(COVERS).map(([id, c]) => ({ id, ...c })), ...LATER, { id: 'encore', ...ENCORE }];
const classesIn = (html: string) => new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1]!.split(' ')));

// The covers once moved only under a mouse, so on a phone, where the arcade is mostly played, they
// never did.
describe('The covers move', () => {
  const inTurn = partsMovedBy('.ac-game[data-play]');

  it('makes every move under a pointer and on a phone', () => {
    expect(inTurn).toEqual(partsMovedBy('.ac-game:hover'));
    expect(inTurn).toContain('ac-cover');
  });

  it.each(covers)('$id has a part that moves', ({ Art }) => {
    const parts = classesIn(renderToStaticMarkup(<Art />));
    expect(inTurn.filter((c) => parts.has(c))).not.toEqual([]);
  });

  it.each(covers.filter((c) => c.Stage))('$id moves on its stage too', ({ Stage }) => {
    const parts = [...classesIn(renderToStaticMarkup(Stage!()))].filter((c) => c.startsWith('ac-st-'));
    expect(parts).not.toEqual([]);
    for (const part of parts) expect(partsMovedBy('.ac-hero[data-play]')).toContain(part);
  });
});

describe('Taking turns', () => {
  it('goes round the pieces on screen in page order', () => {
    expect(nextToPlay(['a', 'b', 'c'], null)).toBe('a');
    expect(nextToPlay(['a', 'b', 'c'], 'b')).toBe('c');
    expect(nextToPlay(['a', 'b', 'c'], 'c')).toBe('a');
  });

  it('starts again from the top when the last one has scrolled away, and has no turn with nothing on screen', () => {
    expect(nextToPlay(['c', 'd'], 'a')).toBe('c');
    expect(nextToPlay([], 'a')).toBeNull();
  });

  it('never starts a move before the last one has ended, and gives one alone a longer rest', () => {
    for (const n of [0, 1, 2, 4, 8]) expect(beatMs(n)).toBeGreaterThan(PLAY_MS);
    expect(beatMs(1)).toBeGreaterThan(beatMs(4));
  });
});
