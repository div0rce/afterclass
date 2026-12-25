// The character maker (docs/CHARACTER.md §4): that everything about a person can be changed in exactly one
// place, that what is offered can be seen, and that nothing a player changes is lost before it is saved.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { character } from '@quad/core';
import type { Player } from './player';

vi.mock('./player', () => ({ usePlayer: () => ({ player: null, refresh: () => Promise.resolve() }) }));

import { Face, Whole, picksOf, tileOf } from './character';
import { Maker } from './maker';
import { STEPS_KEPT, TABS, back, draft, keep, now, picked, step, type Section } from './maker-rules';
import { Avatar } from './pixels';

const LOOK = character.STARTERS[1]!;
const PLAIN = picksOf(LOOK);
const sections: readonly Section[] = TABS.flatMap((t) => t.sections);

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('what the maker offers', () => {
  it('has a place for everything about a person, and only one', () => {
    const offered = sections.flatMap((s) => [s.field, ...(s.color ? [s.color.field] : [])]);
    expect([...offered].sort()).toEqual([...character.FIELDS].sort());
  });

  it('shows colors as colors and the rest as pictures of the player', () => {
    for (const s of sections) {
      expect(character.swatches(s.field, PLAIN) !== null, s.field).toBe(s.as !== 'pictures');
      if (s.as === 'pictures') expect(s.crop, s.field).toBeDefined();
      if (s.color) expect(character.swatches(s.color.field, PLAIN), s.color.field).not.toBeNull();
    }
  });

  it('shows every option differently in the part of the picture its section crops to', () => {
    const worn: Partial<character.Picks> = { ...PLAIN, hat: 0, glasses: 0, hair: 1 };
    for (const s of sections) {
      if (s.as !== 'pictures' || !s.crop) continue;
      const crop = s.crop;
      const drawn = character.OPTIONS[s.field].map((_, i) => {
        const picture = character.figure({ ...PLAIN, ...worn, ...s.over, [s.field]: i }, 'big');
        // A crop that ends by the shoulders is cut from the icon, which starts two rows down.
        const down = crop[1] + crop[3] <= character.ICON ? 2 : 0;
        return Array.from({ length: crop[3] }, (_row, y) => picture.cells.slice((crop[1] + down + y) * picture.w + crop[0], (crop[1] + down + y) * picture.w + crop[0] + crop[2])).flat().join();
      });
      expect(new Set(drawn).size, `${s.field} in its crop`).toBe(drawn.length);
    }
  });

  it('takes away only what cannot be seen on this person, and never moves a color that has nothing to color', () => {
    const byField = (field: character.Field): Section => sections.find((s) => s.field === field)!;
    const hijab = { ...PLAIN, hat: 1 };
    expect(byField('hair').gone?.(PLAIN)).toBe(false);
    expect(byField('hair').gone?.(hijab)).toBe(true);
    for (const field of ['ears', 'earrings', 'aid', 'head'] as const) expect(byField(field).gone?.(hijab), field).toBe(true);
    expect(byField('height').gone?.({ ...PLAIN, move: 1 })).toBe(true);
    expect(byField('glasses').color?.off?.({ ...PLAIN, glasses: 0 })).toBe(true);
    expect(byField('glasses').color?.off?.({ ...PLAIN, glasses: 2 })).toBe(false);
    // Piercings are seen under any headwear, so their metal can always be picked with one in.
    expect(byField('piercing').color?.off?.({ ...hijab, piercing: 1 })).toBe(false);
    // Metal is also the chain round a neck and the bands of a braid, with no jewelry on the face at all.
    const bare = { ...PLAIN, hat: 0, hair: 1, piercing: 0, earrings: 0, neck: 0 };
    const metal = byField('piercing').color!.off!;
    expect(metal(bare)).toBe(true);
    expect(metal({ ...bare, neck: character.OPTIONS.neck.indexOf('Chain') })).toBe(false);
    expect(metal({ ...bare, hair: character.OPTIONS.hair.indexOf('One long braid') })).toBe(false);
  });
});

describe('the steps a player takes', () => {
  it('go forward one at a time and back the same way, never past the first', () => {
    const one = picked(LOOK, 'hair', 11);
    const two = picked(one, 'tile', 3);
    const steps = step(step([LOOK], one), two);
    expect(now(steps)).toBe(two);
    expect(step(steps, two)).toBe(steps);
    expect(now(back(steps))).toBe(one);
    expect(now(back(back(back(steps))))).toBe(LOOK);
    let long: readonly string[] = [LOOK];
    for (let i = 0; i < STEPS_KEPT * 2; i++) long = step(long, picked(LOOK, 'skin', i % 36));
    expect(long).toHaveLength(STEPS_KEPT);
  });

  it('change one thing and leave the rest, and ignore an option there is not', () => {
    expect(picksOf(picked(LOOK, 'eyes', 5))).toEqual({ ...PLAIN, eyes: 5 });
    expect(picked(LOOK, 'eyes', 99)).toBe(LOOK);
  });

  it('are kept in this browser until they are saved, for this player only', () => {
    expect(draft('ana')).toBeNull();
    keep('ana', picked(LOOK, 'hair', 3));
    expect(draft('Ana')).toBe(picked(LOOK, 'hair', 3));
    expect(draft('ben')).toBeNull();
    keep('ana', null);
    expect(draft('ana')).toBeNull();
    store.set('afterclass.character.ana', 'from another year');
    expect(draft('ana')).toBeNull();
  });

  it('work without storage', () => {
    vi.stubGlobal('window', { get localStorage(): never { throw new Error('blocked'); } });
    expect(() => keep('ana', LOOK)).not.toThrow();
    expect(draft('ana')).toBeNull();
  });
});

describe('the maker', () => {
  const player = (characterMade: boolean, look = LOOK): Player => ({ card: { handle: 'ana', look }, characterMade }) as unknown as Player;
  const html = (p: Player): string => renderToStaticMarkup(<Maker player={p} title="Your character" lead={<a href="/you">Back</a>} onDone={() => undefined} />);

  it('opens on the starting people for somebody new, and on hair for somebody who has been here', () => {
    const fresh = html(player(false));
    expect(fresh.match(/ch-option--back/g)).toHaveLength(character.STARTERS.length);
    expect(fresh).toContain('>Save<');
    const again = html(player(true));
    expect(again).toMatch(/aria-selected="true"[^>]*>(?:(?!<\/button>).)*Hair/);
    expect(again).toContain('>Done<');
  });

  it('is a set of tabs, one of them open, each option a labeled radio key with one on', () => {
    const page = html(player(true));
    expect(page.match(/role="tab"/g)).toHaveLength(TABS.length);
    expect(page.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(page.match(/role="tabpanel"/g)).toHaveLength(1);
    for (const set of page.match(/<fieldset.*?<\/fieldset>/gs) ?? []) {
      expect(set).toMatch(/<legend[^>]*>[^<]+<\/legend>/);
      expect(set.match(/checked=""/g)).toHaveLength(1);
    }
    expect(page.match(/<fieldset/g)).toHaveLength(2);
  });

  it('picks up what was changed and not saved', () => {
    const kept = picked(LOOK, 'tile', 4);
    keep('ana', kept);
    const page = html(player(true));
    expect(page).toContain(`--tile:${tileOf(kept)}`);
    expect(page).toContain('>Save<');
  });

  it('says where the hair went when headwear covers it, and still offers its color', () => {
    const page = html(player(true, picked(LOOK, 'hat', 1)));
    expect(page).toContain('Your headwear covers your hair.');
    expect(page.match(/<fieldset/g)).toHaveLength(1);
  });
});

describe('a player drawn on a page', () => {
  it('is an icon on their own color, a head on theirs, and a whole person', () => {
    expect(renderToStaticMarkup(<Avatar card={{ look: LOOK }} size={40} />)).toContain(`background:${tileOf(LOOK)}`);
    expect(renderToStaticMarkup(<Face look={LOOK} />)).toContain('viewBox="0 0 40 40"');
    expect(renderToStaticMarkup(<Whole look={LOOK} />)).toContain('viewBox="0 0 40 54"');
  });

  it('is somebody even when a newer server sends a look this page has no art for', () => {
    const page = renderToStaticMarkup(<Face look="9zzz" />);
    expect(page).toBe(renderToStaticMarkup(<Face look={character.STARTERS[0]!} />));
  });
});
