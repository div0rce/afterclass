import { describe, expect, it } from 'vitest';
import { feed } from '@quad/core';

describe('where a sponsored card may sit', () => {
  it('is the fourth card of the catch-up, and absent from a shorter one', () => {
    expect(feed.SPONSOR_CATCH_UP_SLOT).toBe(4);
    expect(feed.catchUpPlace(0)).toBeNull();
    expect(feed.catchUpPlace(2)).toBeNull();
    expect(feed.catchUpPlace(3)).toBe(3);
    expect(feed.catchUpPlace(12)).toBe(3);
  });

  it('is at most one card in eight below the line, never first and never two together', () => {
    const run: string[] = [];
    for (let slot = 0; slot < 70; slot += 1) {
      run.push('card');
      if (feed.spotAfter(slot) !== null) run.push('sponsor');
    }
    expect(run[0]).toBe('card');
    expect(run.indexOf('sponsor')).toBe(7);
    for (let i = 1; i < run.length; i += 1) expect(run[i] === 'sponsor' && run[i - 1] === 'sponsor').toBe(false);
    for (let i = 0; i + 8 <= run.length; i += 1) expect(run.slice(i, i + 8).filter((c) => c === 'sponsor').length).toBeLessThanOrEqual(1);
    expect(feed.spotAfter(6)).toBe(1);
    expect(feed.spotAfter(13)).toBe(2);
    expect(feed.spotAfter(-1)).toBeNull();
    expect(feed.spotAfter(6.5)).toBeNull();
  });
});

describe('which shop fills a slot', () => {
  const a = { placementId: 'p_a', sponsorId: 's_a', weight: 3 };
  const b = { placementId: 'p_b', sponsorId: 's_b', weight: 1 };

  it('draws in proportion to the shares each shop bought', () => {
    let forA = 0;
    for (let i = 0; i < 4000; i += 1) if (feed.pickSponsor([b, a], new Map(), feed.spotSeed(`u${i}`, '2027-01-12', 1))?.sponsorId === 's_a') forA += 1;
    expect(forA / 4000).toBeGreaterThan(0.7);
    expect(forA / 4000).toBeLessThan(0.8);
  });

  it('is the same draw for the same player, day and slot, in any order of candidates', () => {
    const seed = feed.spotSeed('u1', '2027-01-12', 2);
    expect(feed.pickSponsor([a, b], new Map(), seed)).toEqual(feed.pickSponsor([b, a], new Map(), seed));
  });

  it('leaves out a shop a player has been served twice today, and shows nothing when all are', () => {
    expect(feed.SPONSOR_DAILY_CAP).toBe(2);
    for (let i = 0; i < 50; i += 1) expect(feed.pickSponsor([a, b], new Map([['s_a', 2]]), i)?.sponsorId).toBe('s_b');
    expect(feed.pickSponsor([a, b], new Map([['s_a', 2], ['s_b', 2]]), 1)).toBeNull();
    expect(feed.pickSponsor([a], new Map([['s_a', 1]]), 1)?.sponsorId).toBe('s_a');
    expect(feed.pickSponsor([], new Map(), 1)).toBeNull();
  });
});
