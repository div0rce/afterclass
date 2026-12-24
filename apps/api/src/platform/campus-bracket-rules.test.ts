import { describe, expect, it } from 'vitest';
import { platform, vote } from '@quad/core';

const { buildBracket, bracketDone } = platform;
const { BY_VOTE, called, closeRound, decide, fitsWeek, roundDay, roundName, roundOn, roundsOf, weekday } = vote;

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `e${i + 1}`);
const seeds = (n: number): Map<string, number> => new Map(ids(n).map((id, i) => [id, i + 1]));

describe('the days of a bracket', () => {
  it('opens one round a day from its first day', () => {
    expect(roundDay('2027-02-01', 1)).toBe('2027-02-01');
    expect(roundDay('2027-02-01', 5)).toBe('2027-02-05');
    expect(roundOn('2027-02-01', 5, '2027-01-31')).toBe(0);
    expect(roundOn('2027-02-01', 5, '2027-02-01')).toBe(1);
    expect(roundOn('2027-02-01', 5, '2027-02-05')).toBe(5);
    expect(roundOn('2027-02-01', 5, '2027-02-06')).toBe(6);
    expect(roundOn('2027-02-01', 5, '2027-03-01')).toBe(6);
  });

  it('knows the weekday, and fits a field into Monday to Friday', () => {
    expect(weekday('2027-02-01')).toBe(1);
    expect(weekday('2027-02-05')).toBe(5);
    expect(weekday('2027-02-07')).toBe(7);
    expect(weekday('1969-12-29')).toBe(1);
    expect(fitsWeek('2027-02-01', roundsOf(32))).toBe(true);
    expect(fitsWeek('2027-02-02', roundsOf(32))).toBe(false);
    expect(fitsWeek('2027-02-02', roundsOf(16))).toBe(true);
    expect(fitsWeek('2027-02-06', roundsOf(4))).toBe(false);
  });

  it('takes only full fields', () => {
    expect([4, 8, 16, 32].map(roundsOf)).toEqual([2, 3, 4, 5]);
    expect([0, 2, 3, 12, 31, 33, 64].map(roundsOf)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('names rounds by what is left', () => {
    expect([1, 2, 3, 4, 5].map((r) => roundName(r, 5))).toEqual(['Round of 32', 'Round of 16', 'Round of 8', 'Final four', 'Final']);
  });
});

describe('closing a round', () => {
  it('sends the side with more votes through, and the better seed on a tie', () => {
    expect(decide({ id: 'a', seed: 1, votes: 2 }, { id: 'b', seed: 8, votes: 3 })).toBe('b');
    expect(decide({ id: 'a', seed: 1, votes: 3 }, { id: 'b', seed: 8, votes: 3 })).toBe('a');
    expect(decide({ id: 'a', seed: 9, votes: 0 }, { id: 'b', seed: 8, votes: 0 })).toBe('b');
  });

  it('decides every matchup of the round from its votes and opens the next', () => {
    const start = buildBracket(ids(4)); // 1 v 4 in slot 0, 2 v 3 in slot 1
    const tallies = new Map([[0, new Map([['e4', 5], ['e1', 2]])]]);
    const after = closeRound(start, 1, tallies, seeds(4), new Date('2027-02-02T05:00:00Z'));
    const r1 = after.filter((m) => m.round === 1);
    expect(r1.map((m) => [m.winnerEntryId, m.scoreA, m.scoreB, m.reportedByUserId])).toEqual([['e4', 2, 5, BY_VOTE], ['e2', 0, 0, BY_VOTE]]);
    const final = after.find((m) => m.round === 2);
    expect([final?.entryAId, final?.entryBId, final?.status]).toEqual(['e4', 'e2', 'ready']);
    const done = closeRound(after, 2, new Map([[0, new Map([['e2', 1]])]]), seeds(4), new Date('2027-02-03T05:00:00Z'));
    expect(bracketDone(done)).toBe(true);
    expect(done.find((m) => m.round === 2)?.winnerEntryId).toBe('e2');
  });

  it('leaves a round alone until the one before it is closed, and a closed round as it stands', () => {
    const start = buildBracket(ids(4));
    expect(closeRound(start, 2, new Map(), seeds(4), new Date())).toEqual(start);
    const once = closeRound(start, 1, new Map([[0, new Map([['e4', 1]])]]), seeds(4), new Date('2027-02-02T05:00:00Z'));
    expect(closeRound(once, 1, new Map([[0, new Map([['e1', 9]])]]), seeds(4), new Date('2027-02-09T05:00:00Z'))).toEqual(once);
  });
});

describe('calls', () => {
  it('counts the right ones among decided matchups only', () => {
    const start = buildBracket(ids(4));
    const after = closeRound(start, 1, new Map([[0, new Map([['e4', 1]])]]), seeds(4), new Date());
    const picks = new Map([['1:0', 'e4'], ['1:1', 'e3'], ['2:0', 'e4']]);
    expect(called(picks, after)).toEqual({ right: 1, of: 2 });
    expect(called(new Map(), after)).toEqual({ right: 0, of: 0 });
  });
});
