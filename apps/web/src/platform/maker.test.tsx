// The character maker (docs/CHARACTER.md §4): that everything about a person can be changed in exactly one
// place, that what is offered can be seen, and that nothing a player changes is lost before it is saved.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { character } from '@quad/core';
import type { Player } from './player';

vi.mock('./player', () => ({ usePlayer: () => ({ player: null, refresh: () => Promise.resolve() }) }));

import { Face, Whole, picksOf, tileOf } from './character';
import { Maker } from './maker';
import { GROUPS, STEPS_KEPT, back, draft, keep, now, nudged, opened, parts, picked, settle, step, type Part } from './maker-rules';
import { Avatar } from './pixels';

const LOOK = character.STARTERS[1]!;
const PLAIN = picksOf(LOOK);
const all: readonly Part[] = GROUPS.flatMap((g) => g.parts);
const byField = (field: character.Field): Part => all.find((p) => p.field === field)!;

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('what the maker offers', () => {
  it('has a place for everything about a person, and only one', () => {
    const offered = all.flatMap((p) => [p.field, ...(p.color ? [p.color(PLAIN).field] : []), ...(p.nudge ? [p.nudge.field] : [])]);
    // Metal is one pick for everything that is metal, so it is there with each of those things.
    expect(offered.filter((f) => f === 'metal')).toHaveLength(2);
    expect([...new Set(offered)].sort()).toEqual([...character.FIELDS].sort());
    expect(offered).toHaveLength(character.FIELDS.length + 1);
  });

  it('is a few groups of a few parts, each called one word that no other part has', () => {
    expect(GROUPS.length).toBeLessThanOrEqual(7);
    for (const g of GROUPS) expect(g.parts.length, g.label).toBeLessThanOrEqual(6);
    const names = all.map((p) => p.label);
    expect(new Set(names).size).toBe(names.length);
    for (const name of [...names, ...GROUPS.map((g) => g.label)]) expect(name).toMatch(/^[A-Z][a-z]+$/);
  });

  it('shows colors as colors and the rest as pictures of the player', () => {
    for (const p of all) {
      expect(character.swatches(p.field, PLAIN) !== null, p.field).toBe(p.as !== 'pictures');
      if (p.as === 'pictures') expect(p.crop, p.field).toBeDefined();
      if (p.color) expect(character.swatches(p.color(PLAIN).field, PLAIN), p.field).not.toBeNull();
    }
  });

  it('shows every option differently in the part of the picture it is cut to, wherever the mouth is', () => {
    for (const mouthAt of character.OPTIONS.mouthAt.keys()) {
      const worn: Partial<character.Picks> = { ...PLAIN, hat: 0, glasses: 0, hair: 1, mouthAt };
      for (const p of all) {
        if (p.as !== 'pictures' || !p.crop) continue;
        const crop = p.crop;
        const drawn = character.OPTIONS[p.field].map((_, i) => {
          const picture = character.figure({ ...PLAIN, ...worn, ...p.over, [p.field]: i }, 'big');
          // A crop that ends by the shoulders is cut from the icon, which starts two rows down.
          const down = crop[1] + crop[3] <= character.ICON ? 2 : 0;
          return Array.from({ length: crop[3] }, (_row, y) => picture.cells.slice((crop[1] + down + y) * picture.w + crop[0], (crop[1] + down + y) * picture.w + crop[0] + crop[2])).flat().join();
        });
        expect(new Set(drawn).size, `${p.field} in its crop`).toBe(drawn.length);
      }
    }
  });

  it('takes away only what cannot be seen on this person, and never moves a color that has nothing to color', () => {
    const hijab = { ...PLAIN, hat: 1 };
    const there = (picks: character.Picks): character.Field[] => GROUPS.flatMap((g) => parts(g, picks).map((p) => p.field));
    expect(there(PLAIN)).toEqual(all.map((p) => p.field));
    expect(all.map((p) => p.field).filter((f) => !there(hijab).includes(f)).sort()).toEqual(['aid', 'earrings', 'ears', 'head']);
    expect(all.map((p) => p.field).filter((f) => !there({ ...PLAIN, move: 1 }).includes(f))).toEqual(['height']);
    // The hair is covered and the lap has one shape, but their colors still show, so those two stay.
    expect(byField('hair').gone?.(hijab)).toBe(true);
    expect(byField('hair').gone?.(PLAIN)).toBe(false);
    const off = (field: character.Field, picks: character.Picks): boolean => byField(field).color!(picks).off?.(picks) ?? false;
    expect(off('glasses', { ...PLAIN, glasses: 0 })).toBe(true);
    expect(off('glasses', { ...PLAIN, glasses: 2 })).toBe(false);
    // Piercings are seen under any headwear, so their metal can always be picked with one in.
    expect(off('piercing', { ...hijab, piercing: 1 })).toBe(false);
    // Metal is also the bands of a braid, with no jewelry on the face at all.
    const bare = { ...PLAIN, hat: 0, hair: 1, piercing: 0, earrings: 0, neck: 0 };
    expect(off('earrings', bare)).toBe(true);
    expect(off('earrings', { ...bare, hair: character.OPTIONS.hair.indexOf('One long braid') })).toBe(false);
  });

  it('offers a neck the colors that change what is on it', () => {
    for (const [neck, name] of character.OPTIONS.neck.entries()) {
      const picks = { ...PLAIN, neck };
      const color = byField('neck').color!(picks);
      const seen = new Set(character.OPTIONS[color.field].map((_, i) => character.figure({ ...picks, [color.field]: i }, 'big').cells.join()));
      expect(seen.size > 1, name).toBe(!(color.off?.(picks) ?? false));
      expect(color.off?.(picks) ?? false, name).toBe(name === 'None' || name === 'Pearls');
    }
  });

  it('opens on the part asked for, or the first one this person has', () => {
    const face = GROUPS.find((g) => g.key === 'face')!;
    expect(opened(face, PLAIN, 'mouth')?.field).toBe('mouth');
    expect(opened(face, PLAIN, undefined)?.field).toBe('head');
    expect(opened(face, { ...PLAIN, hat: 1 }, 'ears')?.field).toBe('eyes');
    expect(opened(GROUPS[0]!, PLAIN, undefined)).toBeUndefined();
  });
});

describe('moving the mouth and the eyes', () => {
  it('goes one step at a time through every place, from one end to the other, and stops there', () => {
    const nudges = all.flatMap((p) => (p.nudge ? [p.nudge] : []));
    expect(nudges.map((n) => n.field)).toEqual(['eyeGap', 'mouthAt']);
    for (const nudge of nudges) {
      expect([...nudge.order].sort()).toEqual([...character.OPTIONS[nudge.field].keys()]);
      let look = LOOK;
      for (let next = nudged(look, nudge, -1); next; next = nudged(look, nudge, -1)) look = next;
      const places = [look];
      for (let next = nudged(look, nudge, 1); next; next = nudged(look, nudge, 1)) places.push((look = next));
      expect(places.map((l) => picksOf(l)[nudge.field])).toEqual(nudge.order);
      expect(new Set(places.map((l) => renderToStaticMarkup(<Face look={l} />))).size).toBe(places.length);
    }
  });

  it('moves the mouth the way the key says', () => {
    const { nudge } = byField('mouth');
    const topOfMouth = (look: string): number => {
      const [on, off] = [0, 2].map((mouth) => character.icon({ ...picksOf(look), glasses: 0, mouth }).cells) as [readonly (string | null)[], readonly (string | null)[]];
      return Math.floor(on.findIndex((c, i) => c !== off[i]) / 40);
    };
    expect(nudge!.keys.map((k) => k.label)).toEqual(['Mouth up', 'Mouth down']);
    expect(topOfMouth(nudged(LOOK, nudge!, -1)!)).toBe(topOfMouth(LOOK) - 1);
    expect(topOfMouth(nudged(LOOK, nudge!, 1)!)).toBe(topOfMouth(LOOK) + 1);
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

  // A save answered after the player left and came back took what they had changed since with it.
  it('are let go once saved, unless something was changed after that was sent', () => {
    const sent = picked(LOOK, 'hair', 3);
    keep('ana', sent);
    settle('ana', sent);
    expect(draft('ana')).toBeNull();
    keep('ana', picked(sent, 'eyes', 5));
    settle('ana', sent);
    expect(draft('ana')).toBe(picked(sent, 'eyes', 5));
    keep('ana', null);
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
    expect(again.match(/data-tab="[a-z]+" aria-selected="true"/g)).toEqual(['data-tab="hair" aria-selected="true"', 'data-tab="hair" aria-selected="true"']);
    expect(again).toContain('>Done<');
  });

  it('is a row of groups and a row of parts, one open in each, each option a labeled radio key with one on', () => {
    const page = html(player(true));
    expect(page.match(/role="tablist"/g)).toHaveLength(2);
    expect(page.match(/role="tab"/g)).toHaveLength(GROUPS.length + GROUPS.find((g) => g.key === 'hair')!.parts.length);
    // Each open tab names a panel that is there, and the panel names its tab.
    const panels = [...page.matchAll(/role="tabpanel" id="([^"]+)" aria-labelledby="([^"]+)"/g)].map(([, id, by]) => [by, id]);
    const open = [...page.matchAll(/role="tab" id="([^"]+)" data-tab="[^"]+" aria-selected="true" aria-controls="([^"]+)"/g)].map(([, id, of]) => [id, of]);
    expect(open).toHaveLength(2);
    expect(panels).toEqual(open);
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
