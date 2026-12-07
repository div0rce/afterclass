import { describe, expect, it } from 'vitest';
import { dayEnd, overtakes, readUnsubscribeToken, rivalCopy, standing, unsubscribeToken } from './rivals.js';
import { rank } from './ranking.js';

const board = (scores: Record<string, number>) => rank(Object.entries(scores).map(([id, score]) => ({ id, score, key: id })));

describe('overtakes', () => {
  it('counts the players who were at or behind you and are now ahead', () => {
    const before = board({ ana: 50, ben: 40, cy: 30, dee: 10 });
    const after = board({ ana: 55, ben: 41, cy: 60, dee: 45, eve: 70 });
    const passed = overtakes(before, after);
    // ben (#2) was passed by cy, dee and the newcomer eve; ana (#1) by cy and eve.
    expect(passed.get('ben')).toEqual({ passed: 3, was: 2, rank: 5 });
    expect(passed.get('ana')).toEqual({ passed: 2, was: 1, rank: 3 });
    // cy passed people and was passed by eve, who was not on the board: that still counts.
    expect(passed.get('cy')).toEqual({ passed: 1, was: 3, rank: 2 });
    expect(passed.has('eve')).toBe(false);
  });

  it('does not count someone who was already ahead, or a tie that stays a tie', () => {
    const before = board({ ana: 50, ben: 40, cy: 40 });
    const after = board({ ana: 90, ben: 45, cy: 45 });
    expect(overtakes(before, after).size).toBe(0);
  });

  it('counts a tie broken against you', () => {
    expect(overtakes(board({ ana: 40, ben: 40 }), board({ ana: 40, ben: 41 })).get('ana')).toEqual({ passed: 1, was: 1, rank: 2 });
  });

  it('says nothing to a player who was not on the board before the day', () => {
    expect(overtakes([], board({ ana: 5, ben: 9 })).size).toBe(0);
  });
});

describe('standing', () => {
  const week = (slug: string, points: number, players: number) => ({ tenantId: `ten_${slug}`, slug, title: `${slug} U`, points, players });

  it('shows nothing when only one campus scored', () => {
    expect(standing([week('rutgers', 900, 40)])).toEqual([]);
    expect(standing([week('rutgers', 900, 40), week('other', 0, 0)])).toEqual([]);
  });

  it('ranks two or more campuses by points with real names', () => {
    const table = standing([week('other', 300, 9), week('rutgers', 900, 40)]);
    expect(table).toEqual([
      { slug: 'rutgers', name: 'Rutgers', rank: 1, points: 900, players: 40 },
      { slug: 'other', name: 'other U', rank: 2, points: 300, players: 9 },
    ]);
  });
});

describe('rivalCopy', () => {
  it('states the true numbers', () => {
    const copy = rivalCopy({ passed: 3, was: 4, rank: 7, painted: 12, painters: 2 }, '7 PM EST');
    expect(copy.subject).toBe('3 players passed you on Quad');
    expect(copy.lines).toEqual([
      "3 players passed you on Quad's weekly board in the day to 7 PM EST. You are #7 now, down from #4.",
      '12 of your pixels were painted over in the day to 7 PM EST, by 2 other players.',
    ]);
  });

  it('says a player moved up when they passed others while being passed', () => {
    expect(rivalCopy({ passed: 1, was: 3, rank: 2, painted: 0, painters: 0 }, '7 PM EST').lines[0]).toBe(
      "1 player passed you on Quad's weekly board in the day to 7 PM EST. You are #2 now, up from #3.",
    );
    expect(rivalCopy({ passed: 1, was: 2, rank: 2, painted: 0, painters: 0 }, '7 PM EST').lines[0]).toContain('You are still #2.');
  });

  it('uses the painted count alone when nobody passed you', () => {
    expect(rivalCopy({ painted: 10, painters: 1 }, '7 PM EST')).toEqual({
      subject: '10 of your pixels got painted over',
      lines: ['10 of your pixels were painted over in the day to 7 PM EST, by 1 other player.'],
    });
  });

  it('names the end of the UTC day on the campus clock, across daylight saving', () => {
    expect(dayEnd(new Date('2026-12-07T00:00:00Z'), 'America/New_York')).toBe('7 PM EST');
    expect(dayEnd(new Date('2026-07-07T00:00:00Z'), 'America/New_York')).toBe('8 PM EDT');
  });
});

describe('unsubscribe tokens', () => {
  const secret = 'x'.repeat(32);
  it('round-trips and refuses anything altered', () => {
    const token = unsubscribeToken(secret, 'user_1', 'rival');
    expect(readUnsubscribeToken(secret, token)).toEqual({ userId: 'user_1', kind: 'rival' });
    expect(readUnsubscribeToken(secret, token.replace('rival', 'weekly'))).toBeNull();
    expect(readUnsubscribeToken(secret, token.replace('user_1', 'user_2'))).toBeNull();
    expect(readUnsubscribeToken('y'.repeat(32), token)).toBeNull();
    expect(readUnsubscribeToken(secret, 'junk')).toBeNull();
    expect(readUnsubscribeToken(secret, 42)).toBeNull();
    // Same character count as a real signature, more bytes: refused, not thrown.
    expect(readUnsubscribeToken(secret, `${token.slice(0, -1)}é`)).toBeNull();
  });
});
