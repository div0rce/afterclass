// What proves a tap (docs/DROPS.md §8): the tag's signature, checked against NXP's own published
// example and the standard's CMAC examples, and the rotating code.
import { describe, expect, it } from 'vitest';
import { drops } from '@quad/core';
import { cleanHold, cmac, holdHash, newHold, readTap, rotatingCode, rotatingOk, signTap, tagKeys } from './drop-tags.js';

const hex = (s: string): Buffer => Buffer.from(s.replace(/\s/g, ''), 'hex');

describe('AES-128 CMAC', () => {
  // RFC 4493 §4, examples 1 to 4.
  const key = hex('2b7e151628aed2a6abf7158809cf4f3c');
  const message = hex('6bc1bee22e409f96e93d7e117393172a ae2d8a571e03ac9c9eb76fac45af8e51 30c81c46a35ce411e5fbc1191a0a52ef f69f2445df4f9b17ad2b417be66c3710');
  it.each([
    [0, 'bb1d6929e95937287fa37d129b756746'],
    [16, '070a16b46b4d4144f79bdd9dd04a287c'],
    [40, 'dfa66747de9ae63030ca32611497c827'],
    [64, '51f0bebf7e3b9d92fc49741779363cfe'],
  ])('signs %i bytes as the standard does', (length, want) => {
    expect(cmac(key, message.subarray(0, length)).toString('hex')).toBe(want);
  });
});

describe('a tap', () => {
  const zero = { meta: Buffer.alloc(16), file: Buffer.alloc(16) };

  it("reads NXP's published example: the tag's id and that it has been read 61 times", () => {
    // AN12196 §3.4.2 and §3.4.4, a tag with factory keys.
    expect(readTap(zero, 'EF963FF7828658A599F3041510671E88', '94EED9EE65337086')).toEqual({ uid: '04de5f1eacc040', counter: 61 });
  });

  it('is refused when one character of the signature or of the data is changed', () => {
    expect(readTap(zero, 'EF963FF7828658A599F3041510671E88', '94EED9EE65337087')).toBeNull();
    expect(readTap(zero, 'EF963FF7828658A599F3041510671E89', '94EED9EE65337086')).toBeNull();
    expect(readTap(zero, 'not hex', '94EED9EE65337086')).toBeNull();
    expect(readTap(zero, 'EF963FF7828658A599F3041510671E88', '')).toBeNull();
  });

  it('signed for one drop reads for that drop and no other', () => {
    const keys = tagKeys('a-secret-of-at-least-32-characters!!', 'abcdefgh2345');
    const tap = signTap(keys, { uid: '04a1b2c3d4e5f6', counter: 7 });
    expect(drops.tapParams(tap.e, tap.c)).toEqual(tap);
    expect(readTap(keys, tap.e, tap.c)).toEqual({ uid: '04a1b2c3d4e5f6', counter: 7 });
    expect(readTap(tagKeys('a-secret-of-at-least-32-characters!!', 'abcdefgh2346'), tap.e, tap.c)).toBeNull();
    expect(readTap(tagKeys('another-secret-of-32-characters!!!!!', 'abcdefgh2345'), tap.e, tap.c)).toBeNull();
  });

  it('carries its counter, so two taps of one tag are two different links', () => {
    const keys = tagKeys('a-secret-of-at-least-32-characters!!', 'abcdefgh2345');
    const first = signTap(keys, { uid: '04a1b2c3d4e5f6', counter: 1 });
    const second = signTap(keys, { uid: '04a1b2c3d4e5f6', counter: 2 });
    expect(first.c).not.toBe(second.c);
    // A signature from one tap does not pass with the data of another.
    expect(readTap(keys, second.e, first.c)).toBeNull();
    expect(readTap(keys, signTap(keys, { uid: '04a1b2c3d4e5f6', counter: 0xffffff }).e, signTap(keys, { uid: '04a1b2c3d4e5f6', counter: 0xffffff }).c)?.counter).toBe(0xffffff);
    expect(() => signTap(keys, { uid: '04a1', counter: 1 })).toThrow(RangeError);
  });
});

describe('a rotating code', () => {
  const secret = 'a-secret-of-at-least-32-characters!!';
  const at = (s: number): Date => new Date(Date.UTC(2027, 1, 16, 19, 0, s));

  it('is six characters, changes every half minute, and differs between drops', () => {
    const now = drops.rotatingStep(at(0));
    expect(rotatingCode(secret, 'drop1', now)).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(rotatingCode(secret, 'drop1', now)).toBe(rotatingCode(secret, 'drop1', drops.rotatingStep(at(29))));
    expect(rotatingCode(secret, 'drop1', now)).not.toBe(rotatingCode(secret, 'drop1', drops.rotatingStep(at(30))));
    expect(rotatingCode(secret, 'drop1', now)).not.toBe(rotatingCode(secret, 'drop2', now));
  });

  it('is taken in its own half minute and the next, and not after', () => {
    const code = rotatingCode(secret, 'drop1', drops.rotatingStep(at(0)));
    expect(rotatingOk(secret, 'drop1', code, at(5))).toBe(true);
    expect(rotatingOk(secret, 'drop1', code, at(59))).toBe(true);
    expect(rotatingOk(secret, 'drop1', code, at(60))).toBe(false);
    expect(rotatingOk(secret, 'drop2', code, at(5))).toBe(false);
    expect(drops.cleanRotating(' ABC123 ')).toBe('abc123');
    expect(drops.cleanRotating('abc12')).toBeNull();
    expect(drops.cleanRotating('abc12!')).toBeNull();
  });
});

describe('a hold', () => {
  it('is a token only its holder has; the server keeps the hash', () => {
    const a = newHold();
    expect(cleanHold(a.token)).toBe(a.token);
    expect(a.hash).toBe(holdHash(a.token));
    expect(a.hash).not.toContain(a.token);
    expect(newHold().token).not.toBe(a.token);
    expect(cleanHold('short')).toBeNull();
    expect(cleanHold(undefined)).toBeNull();
  });
});
