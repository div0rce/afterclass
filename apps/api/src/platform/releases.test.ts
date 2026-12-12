import { describe, expect, it, vi } from 'vitest';
import { loadGames, type GameDefinition } from '@quad/config/games';
import type { Platform } from './platform.js';
import { freshReleases, runReleaseAlerts } from './releases.js';

const game = (id: string, releaseAt: string) => ({ id, releaseAt, enabled: true }) as unknown as GameDefinition;

describe('freshReleases', () => {
  it('leaves out a release pinned inside a break, even when the pass runs after the break', () => {
    const now = Date.parse('2027-01-19T06:00:00Z'); // spring classes have started (New York)
    const games = [game('pinned', '2027-01-18T22:00:00Z'), game('after', '2027-01-19T05:30:00Z')];
    expect(freshReleases(games, now).map((g) => g.id)).toEqual(['after']);
  });
});

describe('before launch is set', () => {
  // Dec 1 is the placeholder Week 01 the host used to carry; a week later, out of any break.
  const times = ['2026-12-01T22:05:00Z', '2026-12-08T22:05:00Z'].map(Date.parse);

  it('treats no game as released, whether the launch time is unset, empty or invalid', () => {
    for (const week1 of [undefined, '', '  ', 'not a date']) {
      const games = loadGames({ AFTERCLASS_WEEK1_AT: week1 });
      for (const now of times) expect(freshReleases(games, now)).toEqual([]);
    }
  });

  it('sends no inbox line, email or text', async () => {
    const touched = vi.fn(async () => []);
    let now = 0;
    const platform = {
      now: () => new Date(now),
      hashSecret: 'secret',
      repo: { releases: { recipients: touched, claim: touched, emailed: touched, textRecipients: touched } },
      texts: { available: true, request: touched },
    } as unknown as Platform;
    for (now of times) await runReleaseAlerts(platform, loadGames({}));
    expect(touched).not.toHaveBeenCalled();
  });
});
