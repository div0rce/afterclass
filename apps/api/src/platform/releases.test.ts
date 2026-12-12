import { describe, expect, it } from 'vitest';
import type { GameDefinition } from '@quad/config/games';
import { freshReleases } from './releases.js';

const game = (id: string, releaseAt: string) => ({ id, releaseAt, enabled: true }) as unknown as GameDefinition;

describe('freshReleases', () => {
  it('leaves out a release pinned inside a break, even when the pass runs after the break', () => {
    const now = Date.parse('2027-01-19T06:00:00Z'); // spring classes have started (New York)
    const games = [game('pinned', '2027-01-18T22:00:00Z'), game('after', '2027-01-19T05:30:00Z')];
    expect(freshReleases(games, now).map((g) => g.id)).toEqual(['after']);
  });
});
