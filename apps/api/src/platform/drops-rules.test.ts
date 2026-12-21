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
