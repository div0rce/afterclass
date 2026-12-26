// Characters (docs/CHARACTER.md): what a saved look may be, that one saved today still draws the same person
// next year, and that every option a player can pick can be seen.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { art, character } from '@quad/core';
import { source } from '../../../../scripts/character/sprites.mjs';

const { FIELDS, OPTIONS, STARTERS, encode, parse } = character;
type Picks = character.Picks;
const base = parse(STARTERS[1]!)!;
const seen = (picks: Picks, size: character.Size = 'big'): string => JSON.stringify(character.figure(picks, size).cells);

/**
 * The options of the first release, written out. A saved look stores places in these lists, so a list may
 * only grow at its end (CHARACTER-INV-2): an option renamed is fine to update here, one moved or removed is
 * somebody's face changing overnight.
 */
const RELEASED: Readonly<Record<character.Field, readonly string[]>> = {
  skin: Array.from({ length: 36 }, (_, i) => `Tone ${i + 1}`),
  head: 'Round|Oval|Heart|Square|Soft'.split('|'),
  ears: 'Regular|Small|Big'.split('|'),
  cheeks: 'Blush|None|Rosy'.split('|'),
  freckles: 'None|A few|Many'.split('|'),
  mark: 'None|Mole, cheek|Mole, other cheek|Mole, lip|Scar, brow|Scar, cheek|Birthmark|Vitiligo|Dimples|Tired eyes|Spots|Cleft chin'.split('|'),
  eyes: 'Dot|Tall|Almond|Big|Sleepy|Happy|Line|Lashes|Wink|Wide|Narrow|Hooded|Downturned'.split('|'),
  eyeColor: 'Black|Dark brown|Brown|Hazel|Green|Blue|Grey|Amber'.split('|'),
  eyeGap: 'Usual|Closer|Wider'.split('|'),
  brows: 'Soft|None|Thick|Bushy|Arched|Straight|Raised|Set'.split('|'),
  nose: 'None|Dot|Nostrils|Line|Wide|Button|Pointed|Big'.split('|'),
  mouth: 'Smile|Cat|Flat|Oh|Grin|Teeth|Lips|Smirk|Tongue|Braces|Frown|Full lips|Laugh'.split('|'),
  lips: 'Natural|Rose|Red|Berry|Plum|Coral|Black'.split('|'),
  hair: 'Bald|Buzz|Crop|Flat top|Bowl|Side part|Quiff|Spiky|Messy|Curls|Curly top|Afro|Short afro|Waves|Bob|Bob with a fringe|Long|Long with a fringe|Long waves|Long curls|To one side|High ponytail|Low ponytail|Pigtails|Puffs|Top bun|Two buns|Box braids|Two braids|Cornrows|Short locs|Long locs|Half up|Mohawk|Curtains|Pixie|Receding|Sides only|Twists|Mullet|One long braid|Wolf cut'.split('|'),
  hairColor: 'Black|Soft black|Dark brown|Chestnut|Light brown|Caramel|Ginger|Auburn|Blonde|Light blonde|Platinum|Grey|Blue|Pink|Purple|Green|Red|Teal'.split('|'),
  beard: 'None|Stubble|Moustache|Goatee|Chin strap|Short beard|Full beard|Long beard|Sideburns|Handlebar'.split('|'),
  beardColor: 'Same as hair|Black|Soft black|Dark brown|Chestnut|Light brown|Caramel|Ginger|Auburn|Blonde|Light blonde|Platinum|Grey|Blue|Pink|Purple|Green|Red|Teal'.split('|'),
  glasses: 'None|Round|Square|Big|Half rim|Shades|Thin'.split('|'),
  glassesColor: 'Black|Tortoise|Gold|Red|Blue|Pink|White'.split('|'),
  hat: 'None|Hijab|Long hijab|Head wrap|Turban|Patka|Kippah|Durag|Beanie|Cap|Cap, backwards|Bucket hat|Headband|Bow|Headphones|Flower'.split('|'),
  hatColor: 'Cream|Black|Grey|Red|Orange|Yellow|Green|Forest|Teal|Sky|Blue|Denim|Purple|Lilac|Pink|Maroon|Brown|Tan'.split('|'),
  earrings: 'None|Studs|Hoops|Drops|One stud'.split('|'),
  piercing: 'None|Nose stud|Septum|Brow|Lip'.split('|'),
  aid: 'None|Hearing aids|Hearing aid|Cochlear implant'.split('|'),
  metal: 'Gold|Silver|Rose gold'.split('|'),
  build: 'Slim|Medium|Curvy|Broad'.split('|'),
  height: 'Short|Medium|Tall'.split('|'),
  top: 'Hoodie|Crew neck|T-shirt|Stripes|Jacket|Flannel|Tank top|Jersey|Turtleneck|Tunic|Cardigan|Dress|Varsity'.split('|'),
  topColor: 'Cream|Black|Grey|Red|Orange|Yellow|Green|Forest|Teal|Sky|Blue|Denim|Purple|Lilac|Pink|Maroon|Brown|Tan'.split('|'),
  bottom: 'Trousers|Shorts|Skirt|Long skirt|Joggers|Wide leg'.split('|'),
  bottomColor: 'Cream|Black|Grey|Red|Orange|Yellow|Green|Forest|Teal|Sky|Blue|Denim|Purple|Lilac|Pink|Maroon|Brown|Tan'.split('|'),
  shoes: 'Sneakers|Boots|Slides|High tops'.split('|'),
  shoeColor: 'Cream|Black|Grey|Red|Orange|Yellow|Green|Forest|Teal|Sky|Blue|Denim|Purple|Lilac|Pink|Maroon|Brown|Tan'.split('|'),
  move: 'None|Wheelchair|Cane|White cane|Prosthetic leg|Prosthetic leg, other side'.split('|'),
  tile: 'Pink|Aqua|Lime|Periwinkle|Peach|Butter|Lilac|Mint|Coral|Cream|Sky|Rose'.split('|'),
  makeup: 'None|Liner|Pink lids|Blue lids|Violet lids|Gold lids|Bindi|Tilak|Glitter'.split('|'),
  neck: 'None|Chain|Pendant|Pearls|Lanyard|Scarf|Tie|Bow tie|Headphones'.split('|'),
  neckColor: 'Cream|Black|Grey|Red|Orange|Yellow|Green|Forest|Teal|Sky|Blue|Denim|Purple|Lilac|Pink|Maroon|Brown|Tan'.split('|'),
  mouthAt: 'Usual|Higher|Lower|Lowest'.split('|'),
};

describe('a look', () => {
  it('goes out and comes back the same', () => {
    for (const look of STARTERS) expect(encode(parse(look)!)).toBe(look);
    let roll = 0.137;
    const next = (): number => (roll = (roll * 9301 + 0.49297) % 1);
    for (let i = 0; i < 200; i++) {
      const look = character.shuffle(next);
      expect(character.isLook(look), look).toBe(true);
      expect(encode(parse(look)!)).toBe(look);
    }
  });

  it('is exactly one version, one length and one known option per field, or it is nothing', () => {
    const good = STARTERS[0]!;
    expect(good).toHaveLength(character.LENGTH);
    for (const bad of [null, undefined, 1, {}, [good], '', good.slice(0, -1), `${good}0`, `0${good.slice(1)}`, `2${good.slice(1)}`]) expect(parse(bad), String(bad)).toBeNull();
    for (let i = 0; i < FIELDS.length; i++) {
      const past = OPTIONS[FIELDS[i]!].length;
      for (const ch of ['-', ' ', '<', 'é', ...(past < character.MOST ? ['0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'[past]!] : [])]) {
        expect(parse(good.slice(0, i + 1) + ch + good.slice(i + 2)), `${FIELDS[i]} ${ch}`).toBeNull();
      }
    }
  });

  it('saved before a field was added is the same person, written the same way', () => {
    // One that was saved by the first release, when a look was 39 characters.
    const first = '1a000000000024200000d00000005b000011030';
    expect(first).toHaveLength(character.LENGTH);
    const picks = parse(first)!;
    expect(picks.mouthAt).toBe(0);
    expect(encode(picks)).toBe(first);
    // A newer pick is written only when it was made, and there is one way to write each person.
    const moved = encode({ ...picks, mouthAt: 2 });
    expect(moved).toBe(`${first}2`);
    expect(parse(moved)).toEqual({ ...picks, mouthAt: 2 });
    expect(parse(`${first}0`)).toBeNull();
    expect(parse(`${moved}0`)).toBeNull();
    expect(parse(`${first}4`)).toBeNull();
  });

  it('refuses to be written with an option there is not', () => {
    for (const n of [-1, 1.5, Number.NaN, OPTIONS.hair.length]) expect(() => encode({ ...base, hair: n })).toThrow(RangeError);
  });

  it('keeps every field and every option in its place for good', () => {
    expect(FIELDS.slice(0, Object.keys(RELEASED).length)).toEqual(Object.keys(RELEASED));
    for (const [field, list] of Object.entries(RELEASED)) expect(OPTIONS[field as character.Field].slice(0, list.length), field).toEqual(list);
  });

  it('can count every list with one character', () => {
    for (const field of FIELDS) expect(OPTIONS[field].length, field).toBeLessThanOrEqual(character.MOST);
    for (const field of FIELDS) expect(new Set(OPTIONS[field]).size, `${field} names two options the same`).toBe(OPTIONS[field].length);
  });
});

describe('the starting characters', () => {
  it('are eighteen different people, not one in eighteen colors', () => {
    expect(new Set(STARTERS).size).toBe(18);
    const shape = (look: string): string => {
      const p = parse(look)!;
      return [p.hair, p.hat, p.eyes, p.brows, p.mouth, p.beard, p.glasses, p.head].join();
    };
    expect(new Set(STARTERS.map(shape)).size).toBe(18);
    // Every depth of skin has somebody, and so do head coverings and mobility aids.
    const picks = STARTERS.map((l) => parse(l)!);
    for (const [from, to] of [[0, 6], [6, 12], [12, 18], [18, 24], [24, 33]] as const) expect(picks.some((p) => p.skin >= from && p.skin < to), `skin ${from} to ${to}`).toBe(true);
    for (const hat of [1, 4]) expect(picks.some((p) => p.hat === hat), OPTIONS.hat[hat]).toBe(true);
    expect(picks.some((p) => p.move > 0)).toBe(true);
    expect(picks.some((p) => p.aid > 0)).toBe(true);
  });
});

describe('the character a name gets', () => {
  const who = (name: string): string => {
    const p = parse(character.called(name))!;
    return [p.hair, p.hat, p.skin].join();
  };

  it('is somebody else with every letter typed, whatever the name', () => {
    // First run draws it while the name is being typed: a letter that changes nothing looks broken.
    let roll = 7;
    for (let n = 0; n < 400; n++) {
      let name = '';
      for (let i = 0; i < 24; i++) {
        roll = (roll * 1103515245 + 12345) % 2147483648;
        const before = who(name);
        name += 'abcdefghijklmnopqrstuvwxyz0123456789_-'[Math.floor(roll / 65536) % 38];
        if (name.length > 1) expect(who(name), name).not.toBe(before);
      }
    }
    // One letter over and over, too.
    for (let i = 1; i < 24; i++) expect(who('a'.repeat(i + 1))).not.toBe(who('a'.repeat(i)));
  });

  it('is the same for the same name, whatever its capitals, and everybody turns up about evenly', () => {
    expect(character.called('NightBus')).toBe(character.called('nightbus'));
    expect(character.isLook(character.called(''))).toBe(true);
    const faces = new Map<string, number>();
    for (let i = 0; i < 1800; i++) faces.set(who(`player${i}`), (faces.get(who(`player${i}`)) ?? 0) + 1);
    expect(faces.size).toBe(18);
    expect(Math.min(...faces.values())).toBeGreaterThan(50);
  });
});

describe('the pictures', () => {
  it('are the ones in scripts/character, drawn again', () => {
    const now = readFileSync(new URL('../../../../packages/core/src/character/parts.ts', import.meta.url), 'utf8');
    expect(now === source(), 'out of date: node scripts/build-character-art.mjs').toBe(true);
  });

  it('show every option as something of its own', () => {
    // What has to be worn for the color of it, or a small thing beside it, to be seen.
    const with_: Partial<Record<character.Field, Partial<Picks>>> = {
      beardColor: { beard: 6 }, glassesColor: { glasses: 1 }, hatColor: { hat: 8 }, neckColor: { neck: 5 }, metal: { earrings: 2 }, lips: { mouth: 11 }, eyeColor: { eyes: 3, glasses: 0 },
    };
    for (const field of FIELDS) {
      if (field === 'tile') continue;
      const look = { ...base, glasses: 0, ...with_[field] };
      const pictures = OPTIONS[field].map((_, i) => seen({ ...look, [field]: i }));
      // "Same as hair" is the hair's own color, so it matches one of the others by design.
      const same = field === 'beardColor' ? 1 : 0;
      expect(new Set(pictures).size, field).toBe(pictures.length - same);
    }
  });

  it('are whole at both sizes for anybody a shuffle can make', () => {
    let roll = 0.71;
    const next = (): number => (roll = (roll * 9301 + 0.49297) % 1);
    for (let i = 0; i < 150; i++) {
      const look = character.shuffle(next);
      const picks = parse(look)!;
      for (const size of ['big', 'room'] as const) {
        const { w, h, cells } = character.figure(picks, size);
        expect([w, h]).toEqual([character.FRAME[size].w, character.FRAME[size].h]);
        expect(cells).toHaveLength(w * h);
        // One check for the whole picture: a check for each of its cells takes seconds.
        expect(cells.filter((c) => c !== null && !/^#[0-9a-f]{6}$/.test(c)), look).toEqual([]);
        // Feet on the floor and nothing hanging in the air above the frame.
        const rows = Array.from({ length: h }, (_, y) => cells.slice(y * w, (y + 1) * w).some(Boolean));
        expect(rows.lastIndexOf(true), `${look} ${size}`).toBeGreaterThanOrEqual(h - 4);
        expect(rows.indexOf(true), `${look} ${size}`).toBeLessThan(h / 3);
      }
    }
  });

  it('cut the same icon whatever the height, and cover hair and ears only under what covers them', () => {
    const icons = [0, 1, 2].map((height) => JSON.stringify(character.icon({ ...base, height })));
    expect(new Set(icons).size).toBe(1);
    expect(character.icon(base).cells).toHaveLength(40 * character.ICON);
    for (const hat of OPTIONS.hat.keys()) {
      const under = character.covered({ ...base, hat });
      const hairs = new Set([2, 11, 16].map((hair) => seen({ ...base, hat, hair })));
      expect(hairs.size === 1, `${OPTIONS.hat[hat]} hides hair`).toBe(under.hair);
      const ears = new Set([0, 2].map((e) => seen({ ...base, hat, ears: e, glasses: 0 })));
      expect(ears.size === 1, `${OPTIONS.hat[hat]} hides ears`).toBe(under.ears);
    }
  });

  it('come out of `paths` cell for cell', () => {
    const picture = character.icon(base);
    const back: (string | null)[] = new Array(picture.w * picture.h).fill(null);
    for (const { fill, d } of character.paths(picture)) {
      for (const [, x, y, n] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let i = 0; i < Number(n); i++) back[Number(y) * picture.w + Number(x) + i] = fill;
    }
    expect(back).toEqual(picture.cells);
  });

  it('offer a swatch for every color option, in its own place', () => {
    for (const field of FIELDS) {
      const colors = character.swatches(field, base);
      if (field.endsWith('Color') || ['skin', 'lips', 'metal', 'tile'].includes(field)) {
        expect(colors, field).toHaveLength(OPTIONS[field].length);
        for (const c of colors!) expect(c, field).toMatch(/^#[0-9a-f]{6}$/i);
      } else expect(colors, field).toBeNull();
    }
    expect(character.swatches('beardColor', base)![0]).toBe(character.swatches('hairColor', base)![base.hairColor]);
  });
});

describe('a nose and a mouth', () => {
  /** The cells that change when `field` goes from one option to another: where that part is drawn. */
  const where = (picks: Picks, field: 'nose' | 'mouth', none: number, size: character.Size): Set<number> => {
    const [on, off] = [character.figure(picks, size).cells, character.figure({ ...picks, [field]: none }, size).cells];
    return new Set(on.flatMap((c, i) => (c === off[i] ? [] : [i])));
  };

  it('never touch, whichever they are and wherever the mouth is, with glasses or without', () => {
    for (const size of ['big', 'room'] as const) {
      const { w } = character.FRAME[size];
      const near = [-w - 1, -w, -w + 1, -1, 0, 1, w - 1, w, w + 1];
      for (const glasses of [0, 1, 4]) {
        for (let mouthAt = 0; mouthAt < OPTIONS.mouthAt.length; mouthAt++) {
          for (let nose = 1; nose < OPTIONS.nose.length; nose++) {
            for (let mouth = 0; mouth < OPTIONS.mouth.length; mouth++) {
              const picks: Picks = { ...base, glasses, nose, mouth, mouthAt };
              const lips = where(picks, 'mouth', mouth === 2 ? 1 : 2, size);
              const touching = [...where(picks, 'nose', 0, size)].filter((cell) => near.some((d) => lips.has(cell + d)));
              expect(touching.length, `${size}: ${OPTIONS.nose[nose]} and ${OPTIONS.mouth[mouth]}, ${OPTIONS.mouthAt[mouthAt]}, ${OPTIONS.glasses[glasses]}`).toBe(0);
            }
          }
        }
      }
    }
  }, 60_000); // Every nose with every mouth: a busy machine takes longer than the usual five seconds.

  it('can both be seen on everybody, behind glasses and in the darkest beard', () => {
    for (let mouthAt = 0; mouthAt < OPTIONS.mouthAt.length; mouthAt++) {
      for (let nose = 1; nose < OPTIONS.nose.length; nose++) expect(where({ ...base, glasses: 1, nose, mouthAt }, 'nose', 0, 'big').size, `${OPTIONS.nose[nose]} ${mouthAt}`).toBeGreaterThan(0);
      for (const beard of [6, 7]) {
        for (const skin of [2, 34]) {
          // A smile is only a line: in ink on black hair it would not be there.
          const [on, off] = [0, 2].map((mouth) => character.figure({ ...base, skin, beard, beardColor: 1, mouth, mouthAt }, 'big').cells) as [readonly (string | null)[], readonly (string | null)[]];
          const smile = new Set(on.filter((c, i) => c !== off[i] && off[i] === character.HAIR[0]![1]));
          expect(smile.size, `${OPTIONS.beard[beard]} on tone ${skin + 1}, ${OPTIONS.mouthAt[mouthAt]}`).toBeGreaterThan(0);
          for (const color of smile) expect(parseInt(color!.slice(3, 5), 16), `${color} on black hair`).toBeGreaterThan(100);
        }
      }
    }
  });

  it('move together with what is worn on them, and the rest of the face stays', () => {
    const rows = (picks: Picks, plain: Picks): number[] => {
      const [on, off] = [character.figure(picks, 'big'), character.figure(plain, 'big')];
      return [...new Set(on.cells.flatMap((c, i) => (c === off.cells[i] ? [] : [Math.floor(i / on.w)])))];
    };
    const top = (over: Partial<Picks>, without: Partial<Picks>): number => Math.min(...rows({ ...base, glasses: 0, ...over }, { ...base, glasses: 0, ...over, ...without }));
    for (const [what, worn, off, goes] of [
      ['lip piercing', { piercing: 4 }, { piercing: 0 }, [0, -1, 1, 2]],
      ['mole by the lip', { mark: 3 }, { mark: 0 }, [0, -1, 1, 2]],
      ['nose stud', { piercing: 1 }, { piercing: 0 }, [0, -1, 0, 0]],
      ['moustache', { beard: 2 }, { beard: 0 }, [0, -1, 0, 0]],
      ['brow piercing', { piercing: 3 }, { piercing: 0 }, [0, 0, 0, 0]],
    ] as const) {
      const usual = top({ ...worn, mouthAt: 0 }, off);
      expect(goes.map((_, mouthAt) => top({ ...worn, mouthAt }, off) - usual), what).toEqual(goes);
    }
  });
});

describe('the icons', () => {
  it('are the only kind of item put away', () => {
    expect(art.SHELVED_KINDS).toEqual(['avatar']);
    expect(art.ITEM_KINDS.filter((k) => art.isShelved(k))).toEqual(['avatar']);
  });
});

describe('the poses of the big picture', () => {
  const POSES: readonly character.Pose[] = ['stand', 'sit', 'play', 'laugh', 'cheer'];
  const { w, h } = character.FRAME.big;
  const posed = (picks: Picks, pose: character.Pose): readonly (string | null)[] => character.figure(picks, 'big', pose).cells;
  const sitting = POSES.slice(1, 4);
  /** The last row anything is drawn on. */
  const soles = (cells: readonly (string | null)[]): number => Math.floor(cells.findLastIndex((c) => c !== null) / w);

  it('are five different pictures of the same person, standing unless told otherwise', () => {
    for (const look of STARTERS) {
      const picks = parse(look)!;
      const pictures = POSES.map((pose) => posed(picks, pose).join());
      // In a wheelchair, sitting is how they are already.
      expect(new Set(pictures).size, look).toBe(picks.move === 1 ? 4 : 5);
      expect(character.figure(picks, 'big').cells.join()).toBe(pictures[0]);
      // The face is where it was: the middle of the head, clear of any arm.
      const face = (pose: character.Pose): string => posed({ ...picks, height: 1 }, pose).filter((_, i) => i < 30 * w && i % w > 9 && i % w < 30).join();
      for (const pose of POSES) expect(face(pose), `${look} ${pose}`).toBe(face('stand'));
    }
  });

  it('put everybody on the same seat, tall or short, in anything they can wear', () => {
    for (let height = 0; height < OPTIONS.height.length; height++) {
      for (let bottom = 0; bottom < OPTIONS.bottom.length; bottom++) {
        for (let top = 0; top < OPTIONS.top.length; top++) {
          for (const pose of sitting) {
            const cells = posed({ ...base, height, bottom, top }, pose);
            expect(soles(cells), `${height} ${OPTIONS.bottom[bottom]} ${OPTIONS.top[top]} ${pose}`).toBe(53);
            expect(cells.slice(character.SEAT * w, (character.SEAT + 1) * w).filter(Boolean).length).toBeGreaterThan(10);
          }
        }
      }
    }
    expect(soles(posed({ ...base, height: 1 }, 'cheer'))).toBeLessThan(h);
  });

  it('leave a wheelchair, a cane and a prosthetic leg with the person whose they are', () => {
    for (const pose of POSES) {
      for (let move = 1; move < OPTIONS.move.length; move++) {
        expect(posed({ ...base, move }, pose).join(), `${OPTIONS.move[move]} ${pose}`).not.toBe(posed({ ...base, move: 0 }, pose).join());
      }
      const wheel = (cells: readonly (string | null)[]): string => cells.filter((_, i) => i % w < 9 && i >= 42 * w).join();
      expect(wheel(posed({ ...base, move: 1 }, pose)), pose).toBe(wheel(posed({ ...base, move: 1 }, 'stand')));
    }
  });

  it('are drawn in full for every body and sleeve, inside the frame', () => {
    for (let build = 0; build < OPTIONS.build.length; build++) {
      for (let top = 0; top < OPTIONS.top.length; top++) {
        const at = (pose: character.Pose): string => posed({ ...base, build, top }, pose).join();
        expect(new Set(POSES.map(at)).size, `${OPTIONS.build[build]} ${OPTIONS.top[top]}`).toBe(5);
      }
    }
    // The room has its own small picture, and nobody sits in it.
    expect(character.figure(base, 'room', 'sit').cells.join()).toBe(character.figure(base, 'room').cells.join());
  });
});
