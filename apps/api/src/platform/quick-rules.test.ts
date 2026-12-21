// The quick match's rules (docs/FEED.md §7.6), on the pure functions in @quad/core.
import { describe, expect, it } from 'vitest';
import { feed, quick, rps } from '@quad/core';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';

const hand = (text: string): quick.Hand => quick.unpackHand(text) as quick.Hand;

describe('the quick match: judging two hands', () => {
  it('goes throw against throw, and the hand that takes more throws wins', () => {
    expect(quick.judge(hand('rps'), hand('srp'))).toEqual({ mine: 3, theirs: 0, outcome: 'won' });
    expect(quick.judge(hand('rrr'), hand('rps'))).toEqual({ mine: 1, theirs: 1, outcome: 'drew' });
    expect(quick.judge(hand('rrp'), hand('ppp'))).toEqual({ mine: 0, theirs: 2, outcome: 'lost' });
    expect(quick.judge(hand('sss'), hand('sss'))).toEqual({ mine: 0, theirs: 0, outcome: 'drew' });
  });

  it('is the same match from either side', () => {
    const letters = ['r', 'p', 's'];
    const hands = letters.flatMap((a) => letters.flatMap((b) => letters.map((c) => hand(a + b + c))));
    expect(hands).toHaveLength(27);
    for (const a of hands) for (const b of hands) {
      const [ab, ba] = [quick.judge(a, b), quick.judge(b, a)];
      expect(ba).toEqual({ mine: ab.theirs, theirs: ab.mine, outcome: quick.flip(ab.outcome) });
    }
  });

  it('no hand is better than another: each wins, draws and loses against as many', () => {
    const letters = ['r', 'p', 's'];
    const hands = letters.flatMap((a) => letters.flatMap((b) => letters.map((c) => hand(a + b + c))));
    for (const a of hands) {
      const tally = { won: 0, lost: 0, drew: 0 };
      for (const b of hands) tally[quick.judge(a, b).outcome]++;
      expect(tally.won).toBe(tally.lost);
      expect(tally).toEqual({ won: 10, lost: 10, drew: 7 });
    }
  });

  it('a hand is exactly three throws, and is stored as three letters', () => {
    expect(quick.isHand(['rock', 'paper', 'scissors'])).toBe(true);
    for (const bad of [null, 'rps', [], ['rock', 'paper'], ['rock', 'paper', 'scissors', 'rock'], ['rock', 'paper', 'well']]) expect(quick.isHand(bad)).toBe(false);
    for (const a of rps.MOVES) for (const b of rps.MOVES) for (const c of rps.MOVES) {
      expect(quick.unpackHand(quick.packHand([a, b, c]))).toEqual([a, b, c]);
    }
    for (const bad of ['', 'rp', 'rpsr', 'rpx', 'RPS']) expect(quick.unpackHand(bad)).toBeNull();
  });

  it('hands left today never go below zero', () => {
    expect(quick.handsLeft(20, 0)).toBe(20);
    expect(quick.handsLeft(20, 19)).toBe(1);
    expect(quick.handsLeft(20, 25)).toBe(0);
    expect(quick.handsLeft(0, 0)).toBe(0);
  });

  it('hands a day is a setting between none and fifty', () => {
    expect(DEFAULT_REWARDS.quick.perDay).toBe(20);
    expect(mergeRewards({ quick: { perDay: 0 } }).quick.perDay).toBe(0);
    expect(mergeRewards({ quick: { perDay: 500 } }).quick.perDay).toBe(50);
    expect(mergeRewards({ quick: { perDay: -1 } }).quick.perDay).toBe(20);
  });
});

describe('the quick match on the feed', () => {
  const event = (id: string, actorId: string, subjectId: string, day: string, hour: number): feed.FeedEvent =>
    ({ id, kind: 'quick.won', at: new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`), actorId, subjectId, ref: feed.quickRef(day, id) });
  const now = new Date('2027-01-20T23:00:00Z');

  it("a day's quick matches are one card, and the reader's own are another", () => {
    const events = [event('m1', 'a', 'b', '2027-01-20', 10), event('m2', 'c', 'd', '2027-01-20', 11), event('m3', 'a', 'me', '2027-01-20', 12), event('m4', 'me', 'c', '2027-01-20', 13), event('m5', 'a', 'b', '2027-01-19', 13)];
    const folds = feed.catchUp(events, { userId: 'me', friends: new Set(), crew: new Set() }, now);
    expect(folds.map((f) => [f.closeness, f.ref, f.events.map((e) => e.id)])).toEqual([
      ['you', '2027-01-20', ['m4', 'm3']],
      ['campus', '2027-01-20', ['m2', 'm1']],
      ['campus', '2027-01-19', ['m5']],
    ]);
  });

  it('the filler takes a slot only when the rules leave nothing else', () => {
    const match: feed.Candidate = { kind: 'match', item: 'm' };
    const board: feed.Candidate = { kind: 'board', item: 'b' };
    const before = (...kinds: feed.MixKind[]): feed.MixInput['before'] => kinds.map((kind) => ({ kind, known: false }));
    // Two of a kind never sit together while another kind may be shown.
    expect(feed.allowedKinds([match, board], before('match')).map((c) => c.kind)).toEqual(['board']);
    // With nothing else, the quick match carries on.
    expect(feed.allowedKinds([match], before('match', 'match', 'match')).map((c) => c.kind)).toEqual(['match']);
    // Another kind is never repeated to fill a slot.
    expect(feed.allowedKinds([board], before('board'))).toEqual([]);
  });
});
