import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const { PROFILE_CARDS, PROFILE_COLORS, parseProfileLook, profileLookFor, setsProfileLook } = platform;

describe('a profile look', () => {
  it('reads a request: names set, null takes off, anything else is refused', () => {
    expect(parseProfileLook({ color: 'rose', card: 'ticket' })).toEqual({ color: 'rose', card: 'ticket' });
    expect(parseProfileLook({ color: null })).toEqual({ color: null });
    expect(parseProfileLook({})).toEqual({});
    for (const bad of [null, 'rose', [], { color: '#ff0000' }, { color: 'toString' }, { card: 'gold' }, { card: 3 }]) expect(parseProfileLook(bad)).toBeNull();
  });

  it('needs Afterclass+ only to put a choice on, never to take one off', () => {
    expect(setsProfileLook({ color: 'ice' })).toBe(true);
    expect(setsProfileLook({ card: 'photo', color: null })).toBe(true);
    expect(setsProfileLook({ color: null, card: null })).toBe(false);
    expect(setsProfileLook({})).toBe(false);
  });

  it('is sent only while the owner subscribes, and drops a name the lists no longer hold', () => {
    expect(profileLookFor({ color: 'rose', card: 'marquee' }, true)).toEqual({ color: 'rose', card: 'marquee' });
    expect(profileLookFor({ color: 'rose', card: 'marquee' }, false)).toBeUndefined();
    expect(profileLookFor({ color: 'retired', card: null }, true)).toBeUndefined();
    expect(profileLookFor({ color: 'retired', card: 'photo' }, true)).toEqual({ card: 'photo' });
    expect(profileLookFor({ color: null, card: null }, true)).toBeUndefined();
  });

  it('offers eleven colors, each a six-digit hex, and three cuts', () => {
    expect(Object.keys(PROFILE_COLORS)).toHaveLength(11);
    for (const hex of Object.values(PROFILE_COLORS)) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(Object.values(PROFILE_COLORS)).size).toBe(11);
    expect(PROFILE_CARDS).toEqual(['ticket', 'photo', 'marquee']);
  });
});
