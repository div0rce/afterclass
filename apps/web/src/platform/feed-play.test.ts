// The reel's play (docs/FEED.md §7.11, §7.12): how a call is judged and worded from the two counts
// the card carries, and where a run's marks fall.
import { describe, expect, it } from 'vitest';
import { CALL_WORD, CLOSE, callLine, callOutcome } from './feed-call';
import { AUTO_MS, MARKS, isMark, lastMark, nextMark } from './feed-run';
import { MIX_ROOM } from './feed-mix';
import { isCalm, pref, prefDefault, setCalm, setPref } from './feed-juice';

const card = (a: number, b: number) => ({ sides: [{ id: 'a', answer: 'Pizza', count: a }, { id: 'b', answer: 'Wings', count: b }] as const });

describe('feed: a call', () => {
  it('is right when the side picked is the one more players said', () => {
    expect(callOutcome(card(74, 61), 'a')).toBe('right');
    expect(callOutcome(card(61, 74), 'b')).toBe('right');
    expect(callOutcome(card(74, 41), 'b')).toBe('wrong');
  });

  it('a miss within a tenth of both counts is said as close', () => {
    expect(CLOSE).toBe(0.1);
    expect(callOutcome(card(52, 48), 'b')).toBe('close');
    expect(callOutcome(card(55, 45), 'b')).toBe('close');
    expect(callOutcome(card(56, 44), 'b')).toBe('wrong');
    expect(callOutcome(card(2, 1), 'b')).toBe('wrong');
  });

  it('the line gives both counts as they came, larger first, whatever was picked', () => {
    expect(callLine(card(74, 61), 'a')).toBe('Right. 74 said Pizza, 61 said Wings.');
    expect(callLine(card(41, 74), 'a')).toBe('Not this time. 74 said Wings, 41 said Pizza.');
    expect(callLine(card(1048, 1200), 'a')).toBe('Off by 152. 1,200 said Wings, 1,048 said Pizza.');
  });

  it('has one poster word for each state, and sits in the daily room', () => {
    expect(CALL_WORD).toEqual({ open: 'Call it', right: 'Right', close: 'Close', wrong: 'Miss' });
    expect(MIX_ROOM.call).toBe('daily');
    expect(MIX_ROOM.hint).toBe('drop');
    expect(MIX_ROOM.room).toBe('room');
  });
});

describe('feed: a run', () => {
  it('counts toward the next mark and remembers the last one passed', () => {
    expect(MARKS).toEqual([3, 5, 10, 15, 20, 30]);
    expect(nextMark(0)).toBe(3);
    expect(nextMark(3)).toBe(5);
    expect(nextMark(29)).toBe(30);
    expect(nextMark(30)).toBe(40);
    expect(nextMark(47)).toBe(50);
    expect(lastMark(0)).toBe(0);
    expect(lastMark(4)).toBe(3);
    expect(lastMark(30)).toBe(30);
    expect(lastMark(47)).toBe(40);
  });

  it('marks 3, 5, 10, 15, 20, 30 and every ten after', () => {
    expect(Array.from({ length: 61 }, (_, i) => i).filter(isMark)).toEqual([3, 5, 10, 15, 20, 30, 40, 50, 60]);
  });

  it('the next card comes by itself a moment after a play, long enough to read the result', () => {
    expect(AUTO_MS).toBeGreaterThanOrEqual(1500);
    expect(AUTO_MS).toBeLessThanOrEqual(2500);
  });
});

describe('feed: the reel\'s switches', () => {
  it('start on, and a choice holds for the visit in a browser that keeps nothing', () => {
    // No window here, as in a browser whose storage throws: reading falls back to on.
    expect(pref('sound')).toBe(true);
    expect(pref('auto')).toBe(true);
    setPref('auto', false);
    expect(pref('auto')).toBe(false);
    expect(pref('sound')).toBe(true);
    setPref('auto', true);
    expect(pref('auto')).toBe(true);
  });
});

describe('feed: the calm reel', () => {
  it('turns "Next card by itself" off until the reader turns it on, and leaves sound alone', () => {
    expect(isCalm()).toBe(false);
    expect(prefDefault('auto')).toBe(true);
    setCalm(true);
    expect(isCalm()).toBe(true);
    expect(prefDefault('auto')).toBe(false);
    expect(prefDefault('sound')).toBe(true);
    // The test above left a choice of "on" for this visit: a choice wins over the default.
    expect(pref('auto')).toBe(true);
    setCalm(false);
    expect(prefDefault('auto')).toBe(true);
  });
});
