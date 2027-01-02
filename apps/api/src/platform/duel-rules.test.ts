// What every head-to-head game shares (docs/DUELS.md), on the pure functions in @quad/core: ratings
// and lobbies, who meets whom, how strong the computer plays, and where a command is filed.
import { describe, expect, it } from 'vitest';
import { duel } from '@quad/core';

describe('duels: ratings', () => {
  it('moves both players by the same amount, more for an upset', () => {
    expect(duel.rated(1000, 1000, 1, duel.K_PLAYER)).toBe(1016);
    expect(duel.rated(1000, 1000, 0, duel.K_PLAYER)).toBe(984);
    expect(duel.rated(1000, 1000, 0.5, duel.K_PLAYER)).toBe(1000);
    const upset = duel.rated(1000, 1400, 1, duel.K_PLAYER) - 1000;
    const expected = duel.rated(1400, 1000, 1, duel.K_PLAYER) - 1400;
    expect(upset).toBeGreaterThan(expected);
    expect(upset + (duel.rated(1400, 1000, 0, duel.K_PLAYER) - 1400)).toBe(0);
    expect(duel.rated(duel.MIN_RATING, 3000, 0, duel.K_PLAYER)).toBe(duel.MIN_RATING);
  });

  it('counts half as much against the computer', () => {
    expect(duel.rated(1000, 1000, 1, duel.K_COMPUTER) - 1000).toBe((duel.rated(1000, 1000, 1, duel.K_PLAYER) - 1000) / 2);
    expect(duel.scoreFor(0, 0)).toBe(1);
    expect(duel.scoreFor(0, 1)).toBe(0);
    expect(duel.scoreFor(null, 1)).toBe(0.5);
  });

  it('keeps a standing: results, the run of wins, and the run against the computer', () => {
    let s = duel.NEW_STANDING;
    s = duel.standingAfter(s, 700, 1, true);
    expect(s).toMatchObject({ played: 1, won: 1, lost: 0, streak: 1, computerStreak: 1 });
    expect(s.rating).toBeGreaterThan(duel.START_RATING);
    s = duel.standingAfter(s, 1000, 0, false);
    // A match against a student leaves the run against the computer alone.
    expect(s).toMatchObject({ played: 2, won: 1, lost: 1, streak: 0, computerStreak: 1 });
    s = duel.standingAfter(s, 900, 0, true);
    s = duel.standingAfter(s, 900, 0, true);
    expect(s.computerStreak).toBe(-2);
    s = duel.standingAfter(s, 900, 0.5, true);
    expect(s).toMatchObject({ played: 5, won: 1, lost: 3, computerStreak: 0 });
    s = duel.standingAfter(s, 900, 1, true);
    expect(s.computerStreak).toBe(1);
  });

  it('puts a rating in a lobby and says how far the next one is', () => {
    expect(duel.tierOf(0).id).toBe('freshman');
    expect(duel.tierOf(duel.START_RATING).id).toBe('freshman');
    expect(duel.tierOf(1100).id).toBe('sophomore');
    expect(duel.tierOf(5000).id).toBe('super');
    expect(duel.nextTier(1000)).toEqual({ tier: duel.TIERS[1], away: 100 });
    expect(duel.nextTier(1600)).toBeNull();
    expect(duel.TIERS.map((t) => t.from)).toEqual([...duel.TIERS.map((t) => t.from)].sort((a, b) => a - b));
  });
});

describe('duels: casual matches, seasons and sets', () => {
  it('a casual match counts as played and leaves the rating alone', () => {
    const s = duel.standingAfter({ ...duel.NEW_STANDING, rating: 1200, peak: 1200 }, 1500, 1, false, true);
    expect(s).toMatchObject({ rating: 1200, peak: 1200, played: 1, won: 1, streak: 1 });
  });

  it('a season is a month: half the lead over the start is carried, once, and nobody is raised', () => {
    const jan = { ...duel.NEW_STANDING, rating: 1401, season: '2027-01', peak: 1500 };
    expect(duel.seasonOf('2027-02-14')).toBe('2027-02');
    expect(duel.inSeason(jan, '2027-01')).toBe(jan);
    const feb = duel.inSeason(jan, '2027-02');
    expect(feb).toMatchObject({ rating: 1201, peak: 1201, lastPeak: 1500, season: '2027-02' });
    expect(duel.inSeason(feb, '2027-02')).toBe(feb);
    expect(duel.inSeason({ ...jan, rating: 850 }, '2027-02').rating).toBe(850);
    // A standing from before there were seasons keeps its rating through its first one.
    expect(duel.inSeason({ ...duel.NEW_STANDING, rating: 1400 }, '2027-02')).toMatchObject({ rating: 1400, peak: 1400, lastPeak: null });
    expect(duel.standingAfter(feb, 1000, 1, false).peak).toBeGreaterThan(feb.peak);
    expect(duel.standingAfter(feb, 1000, 0, false).peak).toBe(feb.peak);
  });

  it('a set goes to whoever wins two', () => {
    let wins = duel.NO_WINS;
    for (const w of [0, null, 1] as const) wins = duel.setAfter(wins, w);
    expect([wins, duel.setWinner(wins)]).toEqual([[1, 1], null]);
    expect(duel.setWinner(duel.setAfter(wins, 1))).toBe(1);
  });
});

describe('duels: who meets whom', () => {
  const w = (id: string, rating: number, since = 0): duel.Waiting => ({ id, rating, since });

  it('is the nearest rating, never yourself', () => {
    const me = w('me', 1000);
    expect(duel.meet(me, [me, w('far', 1070), w('near', 1020)], 0)?.id).toBe('near');
    expect(duel.meet(me, [me], 0)).toBeNull();
    expect(duel.meet(me, [], 0)).toBeNull();
  });

  it('reaches further the longer both have waited', () => {
    const me = w('me', 1000);
    const them = w('them', 1200, 2000);
    expect(duel.reach(0)).toBe(80);
    expect(duel.reach(2999)).toBe(200);
    expect(duel.meet(me, [them], 1000)).toBeNull();
    // I have waited long enough; they have only just arrived.
    expect(duel.meet(me, [them], 2500)).toBeNull();
    expect(duel.meet(me, [them], 4000)?.id).toBe('them');
  });

  it('on a tie, takes whoever has waited longest', () => {
    expect(duel.meet(w('me', 1000), [w('late', 1010, 50), w('early', 990, 10)], 100)?.id).toBe('early');
  });
});

describe('duels: the computer', () => {
  it('reads a rating as a skill and back', () => {
    for (const rating of [700, 1000, 1300, 1700]) expect(duel.ratingOf(duel.skillOf(rating))).toBe(rating);
    expect(duel.skillOf(0)).toBe(duel.MIN_SKILL);
    expect(duel.skillOf(9000)).toBe(duel.MAX_SKILL);
  });

  it('goes easy on a first match', () => {
    expect(duel.computerSkill({ rating: 1000, played: 0, computerStreak: 0 })).toBe(duel.FIRST_MATCH_SKILL);
    expect(duel.FIRST_MATCH_SKILL).toBeLessThan(duel.skillOf(duel.START_RATING));
  });

  it('plays at the player’s level, a step under it after losses in a row, a step over after wins', () => {
    const at = (computerStreak: number, rating = 1200): number => duel.computerSkill({ rating, played: 9, computerStreak });
    const base = duel.skillOf(1200);
    expect(at(0)).toBe(base);
    expect(at(-1)).toBe(base);
    expect(at(2)).toBe(base);
    expect(at(-2)).toBeCloseTo(base - 0.1);
    expect(at(-3)).toBeLessThan(at(-2));
    expect(at(-50)).toBeCloseTo(base - 0.25);
    expect(at(3)).toBeCloseTo(base + 0.06);
    expect(at(50)).toBeCloseTo(base + 0.12);
    expect(at(-50, 100)).toBe(duel.MIN_SKILL);
    expect(at(50, 9000)).toBe(duel.MAX_SKILL);
  });

  it('eases off when it is ahead and bears down when it is behind', () => {
    expect(duel.leaned(0.5, 0)).toBe(0.5);
    expect(duel.leaned(0.5, 0.4)).toBeCloseTo(0.3);
    expect(duel.leaned(0.5, -0.4)).toBeCloseTo(0.7);
    expect(duel.leaned(0.1, 1)).toBe(duel.MIN_SKILL);
    expect(duel.leaned(0.9, -5)).toBe(duel.MAX_SKILL);
  });
});

describe('duels: a page that went away', () => {
  it('is told apart from one that is only slow, and noticed while its seat can still be had back', () => {
    // One ping lost on the way is not a player gone: silence is two pings missed and a second over.
    expect(duel.SILENT_MS).toBeGreaterThanOrEqual(2 * duel.PING_MS + 1_000);
    // A quiet page is noticed, and its socket let go, with seconds of its ten still left: the page that was
    // only slow has time to open a new one, four tries of which take under seven seconds (duel-client).
    expect(duel.AWAY_MS - duel.SILENT_MS).toBeGreaterThanOrEqual(4_000);
    // The ten seconds are the rule the player is told in words ("more than 10 seconds"), in whole seconds.
    expect(duel.AWAY_MS % 1000).toBe(0);
    // A page asleep from the moment it asked is still out of reach when the computer would step in.
    expect(duel.COMPUTER_AFTER_MS).toBeGreaterThanOrEqual(duel.SILENT_MS);
  });
});

describe('duels: where a command is filed', () => {
  it('at the time its page says, inside what the server can vouch for', () => {
    expect(duel.fileAt(9_900, 10_000, 0)).toBe(9_900);
    expect(duel.fileAt(9_900.4, 10_000, 0)).toBe(9_900);
    // Too old: moved up to the edge of the window. From the future: now.
    expect(duel.fileAt(2_000, 10_000, 0)).toBe(10_000 - duel.MAX_LAG_MS);
    expect(duel.fileAt(99_000, 10_000, 0)).toBe(10_000);
    // Never before the same seat's last command.
    expect(duel.fileAt(9_700, 10_000, 9_800)).toBe(9_800);
    expect(duel.VERDICT_GRACE_MS).toBeGreaterThan(duel.MAX_LAG_MS);
  });

  it('goes into the log after everything at or before its time', () => {
    const log = [{ seat: 0, at: 10 }, { seat: 1, at: 20 }, { seat: 0, at: 20 }, { seat: 1, at: 30 }] as const;
    expect([5, 10, 15, 20, 25, 30, 99].map((at) => duel.slot(log, at))).toEqual([0, 1, 1, 3, 3, 4, 4]);
    expect(duel.slot([], 5)).toBe(0);
  });
});
