// The people in first run are the flat ones every other screen has (docs/FRONTEND.md §9b). Shaded to match the bus,
// they looked frightening. The iPhone app is held to the same pictures by apps/ios/Checks/StartChecks.swift.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { character } from '@quad/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { nobodyWhole, picksOf, Whole } from './character';
import { PARTY, SCRIPT } from './first-beat';
import { PERSON, Somebody } from './first-people';
import { FRIENDS } from './regulars';

const colors = (html: string): string[] => [...new Set([...html.matchAll(/fill="(#[0-9a-f]{6})"/gi)].map((m) => m[1]!))].sort();
const own = (picture: character.Picture): string[] => [...new Set(picture.cells.filter((c) => c !== null))].sort();
const picture = (html: string): string => /<svg.*<\/svg>/.exec(html)![0];

/** What somebody picked, in the maker's own words. */
const said = (look: string): Record<string, string> => Object.fromEntries(Object.entries(picksOf(look)).map(([field, n]) => [field, character.OPTIONS[field as character.Field][n]!]));

describe('the three friends', () => {
  it('are who they were cast as, in this order, the first two side by side', () => {
    const [girl, guy, boy] = FRIENDS.map(said);
    expect(girl).toMatchObject({ hair: 'Long with a fringe', hairColor: 'Black', top: 'Cardigan', topColor: 'Purple', hat: 'None', beard: 'None' });
    expect(guy).toMatchObject({ hair: 'Twists', hairColor: 'Dark brown', skin: 'Tone 15', head: 'Heart', brows: 'Bushy', neck: 'Pearls', earrings: 'Studs', metal: 'Silver', topColor: 'Denim', shoeColor: 'Sky', hat: 'None', beard: 'None' });
    expect(boy).toMatchObject({ hair: 'Messy', hairColor: 'Light brown', eyeColor: 'Blue', hat: 'Headphones', hatColor: 'Red', top: 'Hoodie', topColor: 'Red', bottom: 'Joggers', bottomColor: 'Grey' });
  });

  it('are three different people, none of them a starting person as they stand', () => {
    expect(new Set(FRIENDS).size).toBe(3);
    for (const face of FRIENDS) expect(character.STARTERS).not.toContain(face);
  });
});

describe('somebody in first run', () => {
  it('is the picture every other screen draws, mark for mark, with every face they make', () => {
    for (const acts of [...SCRIPT, ...PARTY]) {
      acts.forEach(({ pose, over }, i) => {
        const drawn = renderToStaticMarkup(<Somebody who={FRIENDS[i]!} at={[0, 0]} pose={pose} over={over} />);
        expect(picture(drawn)).toBe(renderToStaticMarkup(<Whole look={FRIENDS[i]!} pose={pose} {...(over ? { over } : {})} />));
        // Flat: no color that is not one of their own.
        expect(colors(drawn)).toEqual(own(character.figure({ ...picksOf(FRIENDS[i]!), ...over }, 'big', pose)));
      });
    }
  });

  it('is one flat grey before they have a name', () => {
    for (const pose of ['sit', 'stand'] as const) {
      const drawn = renderToStaticMarkup(<Somebody who="nobody" at={[0, 0]} pose={pose} />);
      expect(colors(drawn)).toEqual(own(nobodyWhole(pose)));
      expect(colors(drawn)).toHaveLength(3);
    }
  });

  it('is three of the drawing\'s pixels to a cell', () => {
    const { w, h } = character.figure(picksOf(FRIENDS[0]!), 'big', 'sit');
    expect([w * 3, h * 3]).toEqual([PERSON.w, PERSON.h]);
  });

  it('has no light laid over them by the sheet: one flat shadow behind, and nothing else', () => {
    const css = readFileSync(fileURLToPath(new URL('./first-scene.css', import.meta.url)), 'utf8');
    const rules = [...css.matchAll(/([^{}]*\.fs-person[^{}]*)\{([^}]*)\}/g)];
    expect(rules.map((m) => m[2]!.replace(/\s+/g, ' ').trim())).toEqual([
      'filter: drop-shadow(calc(7 * var(--u)) calc(3 * var(--u)) 0 rgb(11 13 28 / 0.28));',
      'display: block; width: 100%; height: 100%;',
    ]);
  });
});
