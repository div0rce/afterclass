// @quad/core drops — the rules behind a launch code (docs/DROPS.md): what a code is, when a drop is
// open, and the address a sticker carries.
import { describe, expect, it } from 'vitest';
import { drops } from '@quad/core';

const at = (iso: string): Date => new Date(iso);

describe('a drop code', () => {
  it('is twelve characters a person can read off a sticker, five bits from each byte', () => {
    const code = drops.codeFrom(Uint8Array.from({ length: 12 }, (_, i) => i * 21));
    expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{12}$/);
    expect(drops.codeFrom(new Uint8Array(12))).toBe('000000000000');
    expect(() => drops.codeFrom(new Uint8Array(11))).toThrow(RangeError);
  });

  it('reads the same code however it was typed, and refuses what is not a code', () => {
    expect(drops.cleanCode(' ABCD-EFGH 2345 ')).toBe('abcdefgh2345');
    // The letters that look like digits are read as those digits; u is read as v.
    expect(drops.cleanCode('OILU00000000')).toBe('011v00000000');
    expect(drops.cleanCode('short')).toBeNull();
    expect(drops.cleanCode('abcdefgh2345x')).toBeNull();
    expect(drops.cleanCode('abcdefgh234!')).toBeNull();
  });

  it('prints in three groups of four and opens a tagged address', () => {
    expect(drops.printedCode('abcdefgh2345')).toBe('ABCD EFGH 2345');
    expect(drops.stickerUrl('https://afterclass.lol/', 'abcdefgh2345')).toBe('https://afterclass.lol/d/abcdefgh2345?utm_source=qr&utm_medium=sticker&utm_campaign=abcdefgh2345');
  });
});

describe('a drop window', () => {
  const drop = { startsAt: at('2027-01-15T14:00:00Z'), endsAt: at('2027-01-22T14:00:00Z'), endedAt: null };

  it('is upcoming, live, then ended, and ended at once when staff end it', () => {
    expect(drops.dropState(drop, at('2027-01-15T13:59:59Z'))).toBe('upcoming');
    expect(drops.dropState(drop, at('2027-01-15T14:00:00Z'))).toBe('live');
    expect(drops.dropState(drop, at('2027-01-22T13:59:59Z'))).toBe('live');
    expect(drops.dropState(drop, at('2027-01-22T14:00:00Z'))).toBe('ended');
    expect(drops.dropState({ ...drop, endedAt: at('2027-01-16T00:00:00Z') }, at('2027-01-16T00:00:01Z'))).toBe('ended');
  });

  it('refuses a window that is backwards, over, too long or not a time', () => {
    const now = at('2027-01-10T00:00:00Z');
    expect(drops.windowProblem(drop.startsAt, drop.endsAt, now)).toBeNull();
    expect(drops.windowProblem(drop.endsAt, drop.startsAt, now)).toBe('A drop ends after it starts.');
    expect(drops.windowProblem(at('2027-01-01T00:00:00Z'), at('2027-01-09T00:00:00Z'), now)).toBe('A drop cannot end in the past.');
    expect(drops.windowProblem(drop.startsAt, at('2027-06-15T14:00:00Z'), now)).toBe(`A drop stays open ${drops.MAX_DAYS} days at most.`);
    expect(drops.windowProblem(new Date(Number.NaN), drop.endsAt, now)).toBe('startsAt and endsAt are times.');
  });
});

describe('a tap, a rotating code and a rare colour', () => {
  it('takes a tap only in the shape a tag writes', () => {
    expect(drops.tapParams('AB'.repeat(16), 'CD'.repeat(8))).toEqual({ e: 'ab'.repeat(16), c: 'cd'.repeat(8) });
    expect(drops.tapParams('ab'.repeat(15), 'cd'.repeat(8))).toBeNull();
    expect(drops.tapParams('zz'.repeat(16), 'cd'.repeat(8))).toBeNull();
    expect(drops.tapParams(undefined, 'cd'.repeat(8))).toBeNull();
    expect(drops.isDropKind('tag')).toBe(true);
    expect(drops.isDropKind('beacon')).toBe(false);
  });

  it('writes the tag link with the two holes the tag fills, and the rotating link', () => {
    const link = drops.tagTemplate('https://afterclass.lol/', 'abcdefgh2345');
    expect(link).toBe(`https://afterclass.lol/d/abcdefgh2345?e=${'0'.repeat(32)}&c=${'0'.repeat(16)}`);
    expect(drops.rotatingUrl('https://afterclass.lol', 'abcdefgh2345', 'abc123')).toBe('https://afterclass.lol/d/abcdefgh2345?r=abc123');
    expect(drops.rotatingStep(new Date(59_999))).toBe(1);
    expect(drops.rotatingStep(new Date(60_000))).toBe(2);
  });

  it('rolls the rare colour for exactly one outcome in N, for odds from 2 to 1000', () => {
    for (const oneIn of [2, 20, 1000]) {
      let rare = 0;
      for (let roll = 0; roll < oneIn; roll++) if (drops.rolledRare(roll, oneIn)) rare += 1;
      expect(rare, String(oneIn)).toBe(1);
    }
    expect(drops.validOdds(1)).toBe(false);
    expect(drops.validOdds(1001)).toBe(false);
    expect(drops.validOdds(2.5)).toBe(false);
    expect(drops.validOdds('20')).toBe(false);
    expect(drops.rolledRare(0, 1)).toBe(false);
  });
});

describe('a season and The Hunt', () => {
  it('keeps a season to sixty days and a spot inside its season', () => {
    const now = at('2027-02-01T00:00:00Z');
    expect(drops.seasonProblem(at('2027-02-15T00:00:00Z'), at('2027-03-15T00:00:00Z'), now)).toBeNull();
    expect(drops.seasonProblem(at('2027-02-15T00:00:00Z'), at('2027-05-15T00:00:00Z'), now)).toMatch(/60 days/);
    expect(drops.seasonProblem(at('2027-01-01T00:00:00Z'), at('2027-01-15T00:00:00Z'), now)).toMatch(/past/);
    expect(drops.seasonProblem(at('nope'), at('2027-01-15T00:00:00Z'), now)).toMatch(/times/);
    const season = { startsAt: at('2027-02-15T00:00:00Z'), endsAt: at('2027-03-15T00:00:00Z') };
    expect(drops.inSeasonProblem(season, season)).toBeNull();
    expect(drops.inSeasonProblem({ startsAt: at('2027-02-14T00:00:00Z'), endsAt: at('2027-03-01T00:00:00Z') }, season)).not.toBeNull();
    expect(drops.inSeasonProblem({ startsAt: at('2027-02-16T00:00:00Z'), endsAt: at('2027-03-16T00:00:00Z') }, season)).not.toBeNull();
  });

  it('opens The Hunt on a Monday and ends it that Friday', () => {
    expect(drops.huntWeekProblem(1, 5, 5)).toBeNull();
    expect(drops.huntWeekProblem(2, 5, 4)).not.toBeNull();
    expect(drops.huntWeekProblem(1, 6, 6)).not.toBeNull();
    expect(drops.huntWeekProblem(1, 5, 12)).not.toBeNull();
  });
});

describe('a tag\'s link', () => {
  it('tells the writer where each placeholder starts, and never puts both in the same place', () => {
    const link = drops.tagTemplate('https://afterclass.lol/', 'abcdefghjkmn');
    const at = drops.tagHoles(link);
    expect(link.slice(at.e, at.e + 32)).toBe(drops.TAG_E_HOLE);
    expect(link.slice(at.c, at.c + 16)).toBe(drops.TAG_C_HOLE);
    expect(link.slice(at.e - 3, at.e)).toBe('?e=');
    expect(link.slice(at.c - 3, at.c)).toBe('&c=');
    expect(at.c).toBe(at.e + 32 + 3);
    expect(link.length).toBe(at.c + 16);
  });
});
