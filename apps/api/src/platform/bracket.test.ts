import { describe, expect, it } from 'vitest';
import type { EventMatchRow } from '@quad/db';
import { bracketDone, bracketRanks, buildBracket, drawOrder, report, roundsFor, seedPositions, settle } from './bracket.js';

const NONE: ReadonlySet<string> = new Set();
const at = new Date('2026-12-01T00:00:00Z');
const field = (n: number): string[] => Array.from({ length: n }, (_, i) => `e${i + 1}`);
const find = (matches: readonly EventMatchRow[], round: number, slot: number): EventMatchRow => {
  const match = matches.find((m) => m.round === round && m.slot === slot);
  if (!match) throw new Error(`no match ${round}:${slot}`);
  return match;
};
/** Report a match and insist it was accepted. */
function play(matches: readonly EventMatchRow[], round: number, slot: number, winner: string, out: ReadonlySet<string> = NONE): EventMatchRow[] {
  const next = report(matches, out, { round, slot, winner, by: 'staff', at });
  if (typeof next === 'string') throw new Error(`report refused: ${next}`);
  return next;
}

describe('the draw', () => {
  it('is the same every time, whatever order the entries arrive in, and differs by event', () => {
    const ids = field(9);
    expect(drawOrder('ev1', ids)).toEqual(drawOrder('ev1', [...ids].reverse()));
    expect([...drawOrder('ev1', ids)].sort()).toEqual([...ids].sort());
    expect(drawOrder('ev1', ids)).not.toEqual(drawOrder('ev2', ids));
  });

  it('needs as many rounds as it takes to halve the field to one', () => {
    expect([0, 1, 2, 3, 4, 5, 8, 9, 256].map(roundsFor)).toEqual([0, 0, 1, 2, 2, 3, 3, 4, 8]);
  });

  it('keeps the top two seeds apart until the final', () => {
    expect(seedPositions(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedPositions(1)).toEqual([1]);
  });
});

describe('building a bracket', () => {
  it('pairs a full field with nothing decided', () => {
    const matches = buildBracket(field(8));
    expect(matches).toHaveLength(7);
    expect(matches.filter((m) => m.round === 1).map((m) => [m.entryAId, m.entryBId, m.status])).toEqual([
      ['e1', 'e8', 'ready'], ['e4', 'e5', 'ready'], ['e2', 'e7', 'ready'], ['e3', 'e6', 'ready'],
    ]);
    expect(matches.filter((m) => m.round > 1).every((m) => m.status === 'pending' && m.winnerEntryId === null)).toBe(true);
  });

  it('gives the byes to the top seeds and walks them into round two', () => {
    const matches = buildBracket(field(5));
    // Eight places, five entries: seeds 1, 2 and 3 have nobody to play.
    expect(matches.filter((m) => m.round === 1).map((m) => [m.entryAId, m.entryBId, m.status, m.winnerEntryId])).toEqual([
      ['e1', null, 'decided', 'e1'], ['e4', 'e5', 'ready', null], ['e2', null, 'decided', 'e2'], ['e3', null, 'decided', 'e3'],
    ]);
    // A bye is nobody's report.
    expect(find(matches, 1, 0).reportedByUserId).toBeNull();
    expect(find(matches, 2, 1)).toMatchObject({ entryAId: 'e2', entryBId: 'e3', status: 'ready' });
    expect(find(matches, 2, 0)).toMatchObject({ entryAId: 'e1', entryBId: null, status: 'pending' });
  });

  it('never pairs two byes', () => {
    for (let n = 2; n <= 33; n++) {
      const empty = buildBracket(field(n)).filter((m) => m.round === 1 && m.entryAId === null && m.entryBId === null);
      expect(empty, `a field of ${n}`).toEqual([]);
    }
  });

  it('has no match for a field of one or none', () => {
    expect(buildBracket(field(1))).toEqual([]);
    expect(buildBracket([])).toEqual([]);
  });
});

describe('reporting', () => {
  it('advances winners to a champion and places everyone', () => {
    let matches = buildBracket(field(4)); // e1 v e4, e2 v e3
    matches = play(matches, 1, 0, 'e4');
    expect(find(matches, 2, 0)).toMatchObject({ entryAId: 'e4', entryBId: null, status: 'pending' });
    matches = play(matches, 1, 1, 'e2');
    expect(find(matches, 2, 0)).toMatchObject({ entryAId: 'e4', entryBId: 'e2', status: 'ready' });
    expect(bracketDone(matches)).toBe(false);
    matches = play(matches, 2, 0, 'e2');
    expect(bracketDone(matches)).toBe(true);
    expect(Object.fromEntries(bracketRanks(matches, field(4)))).toEqual({ e2: 1, e4: 2, e1: 3, e3: 3 });
  });

  it('keeps the scores it was given', () => {
    const next = report(buildBracket(field(2)), NONE, { round: 1, slot: 0, winner: 'e1', scoreA: 3, scoreB: 1, by: 'staff', at });
    expect(next).toEqual([expect.objectContaining({ winnerEntryId: 'e1', scoreA: 3, scoreB: 1, reportedByUserId: 'staff', reportedAt: at, status: 'decided' })]);
  });

  it('refuses a match that does not exist, is not ready, or a winner who is not in it', () => {
    const matches = buildBracket(field(4));
    expect(report(matches, NONE, { round: 5, slot: 0, winner: 'e1', by: 's', at })).toBe('not_found');
    expect(report(matches, NONE, { round: 2, slot: 0, winner: 'e1', by: 's', at })).toBe('not_ready');
    expect(report(matches, NONE, { round: 1, slot: 0, winner: 'e2', by: 's', at })).toBe('not_in_match');
    // A bye was never played, so there is nothing to report.
    expect(report(buildBracket(field(3)), NONE, { round: 1, slot: 0, winner: 'e1', by: 's', at })).toBe('not_ready');
  });

  it('lets a result be corrected until the next match has been reported', () => {
    let matches = buildBracket(field(4));
    matches = play(matches, 1, 0, 'e1');
    matches = play(matches, 1, 0, 'e4');
    expect(find(matches, 2, 0).entryAId).toBe('e4');
    matches = play(matches, 1, 1, 'e2');
    matches = play(matches, 2, 0, 'e4');
    expect(report(matches, NONE, { round: 1, slot: 0, winner: 'e1', by: 's', at })).toBe('too_late');
    // The final has no next match: it can still be corrected.
    expect(Object.fromEntries(bracketRanks(play(matches, 2, 0, 'e2'), field(4)))).toMatchObject({ e2: 1, e4: 2 });
  });
});

describe('forfeits and disqualifications', () => {
  it('hands the opponent a walkover', () => {
    const matches = settle(buildBracket(field(4)), new Set(['e1']));
    expect(find(matches, 1, 0)).toMatchObject({ status: 'decided', winnerEntryId: 'e4', reportedByUserId: null });
    expect(find(matches, 2, 0)).toMatchObject({ entryAId: 'e4', status: 'pending' });
  });

  it('leaves a reported result alone and walks the next opponent over instead', () => {
    let matches = buildBracket(field(4));
    matches = play(matches, 1, 0, 'e1');
    matches = play(matches, 1, 1, 'e2');
    const out = new Set(['e1']);
    matches = settle(matches, out);
    expect(find(matches, 1, 0)).toMatchObject({ winnerEntryId: 'e1', reportedByUserId: 'staff' });
    expect(find(matches, 2, 0)).toMatchObject({ status: 'decided', winnerEntryId: 'e2', reportedByUserId: null });
    expect(bracketDone(matches)).toBe(true);
    // The entry that is out has no place; the one it beat keeps theirs.
    expect(Object.fromEntries(bracketRanks(matches, ['e2', 'e3', 'e4']))).toEqual({ e2: 1, e3: 3, e4: 3 });
  });

  it('cannot be named the winner of anything', () => {
    expect(report(buildBracket(field(2)), new Set(['e1']), { round: 1, slot: 0, winner: 'e1', by: 's', at })).toBe('not_in_match');
  });

  it('decides a match with nobody left in it for nobody', () => {
    const matches = settle(buildBracket(field(4)), new Set(['e1', 'e4']));
    expect(find(matches, 1, 0)).toMatchObject({ status: 'decided', winnerEntryId: null });
    // The other semi-final's winner then has nobody to meet in the final.
    const done = play(matches, 1, 1, 'e3', new Set(['e1', 'e4']));
    expect(find(done, 2, 0)).toMatchObject({ status: 'decided', winnerEntryId: 'e3' });
    expect(Object.fromEntries(bracketRanks(done, ['e2', 'e3']))).toEqual({ e3: 1, e2: 3 });
  });
});

describe('places', () => {
  it('share a place among everyone who went out in the same round', () => {
    let matches = buildBracket(field(8));
    for (const [slot, winner] of [[0, 'e1'], [1, 'e4'], [2, 'e2'], [3, 'e3']] as const) matches = play(matches, 1, slot, winner);
    matches = play(matches, 2, 0, 'e1');
    matches = play(matches, 2, 1, 'e2');
    matches = play(matches, 3, 0, 'e1');
    expect(Object.fromEntries(bracketRanks(matches, field(8)))).toEqual({ e1: 1, e2: 2, e4: 3, e3: 3, e8: 5, e5: 5, e7: 5, e6: 5 });
  });

  it('give a field of one the win and an unfinished bracket no winner', () => {
    expect(Object.fromEntries(bracketRanks([], ['solo']))).toEqual({ solo: 1 });
    expect(bracketRanks([], ['a', 'b']).size).toBe(0);
    expect(bracketRanks(buildBracket(field(2)), field(2)).size).toBe(0);
  });
});
