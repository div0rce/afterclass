// The grey person who stands in for a player who has not typed a name (docs/CHARACTER.md §1).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { character } from '@quad/core';
import { Face, NOBODY_TILE, Nobody, tileOf } from './character';

describe('nobody yet', () => {
  const html = renderToStaticMarkup(<Nobody />);
  const fills = [...html.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);

  it('is an ink outline, one grey and the question mark, and nothing of a person', () => {
    expect(fills).toHaveLength(3);
    expect(fills).toContain(character.INK);
    const skins = new Set<string>(character.SKIN);
    expect(fills.some((f) => skins.has(f!))).toBe(false);
  });

  it('cannot be taken for any player, in front or behind', () => {
    for (const look of character.STARTERS) {
      expect(renderToStaticMarkup(<Face look={look} />)).not.toBe(html);
      expect(tileOf(look)).not.toBe(NOBODY_TILE);
    }
  });
});
