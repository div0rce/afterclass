// The bracket page's own arithmetic and picture (docs/BRACKET.md): the split a slab shows, the time
// left, which matchups are still to vote on, the link a result is shared with, and the tree.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import type { vote } from '@quad/core';
import { ballot, campusOf, refreshIn, shareUrl, split, timeLeft } from './bracket';
import { BracketTree, blankField, layout } from './bracket-art';
import { nextMonday, readField } from './desk-bracket';

describe('the split', () => {
  it('is whole percents that add to 100, and even with no votes', () => {
    expect(split(0, 0)).toEqual([50, 50]);
    expect(split(5, 0)).toEqual([100, 0]);
    expect(split(1, 2)).toEqual([33, 67]);
    expect(split(2, 1)).toEqual([67, 33]);
    for (const [a, b] of [[1, 6], [7, 9], [123, 456]] as const) expect(split(a, b)[0] + split(a, b)[1]).toBe(100);
  });
});

describe('time left', () => {
  const now = Date.parse('2027-02-01T15:00:00Z');
  it('is in days, hours or minutes, and empty once it has passed', () => {
    expect(timeLeft('2027-02-02T05:00:00Z', now)).toBe('14h');
    expect(timeLeft('2027-02-01T15:40:00Z', now)).toBe('40m');
    expect(timeLeft('2027-02-05T15:00:00Z', now)).toBe('4d');
    expect(timeLeft('2027-02-01T15:00:00Z', now)).toBe('');
    expect(timeLeft('nonsense', now)).toBe('');
  });
});

describe("today's ballot", () => {
  const m = (round: number, slot: number, extra: Partial<vote.BracketMatchup> = {}): vote.BracketMatchup => ({ round, slot, a: 'a', b: 'b', winner: null, ...extra });
  it('holds the open matchups of the open round the player has not voted on', () => {
    const view: vote.BracketView = { state: 'voting', round: 2, matchups: [m(1, 0, { winner: 'a' }), m(2, 0, { pick: 'a' }), m(2, 1), m(2, 2, { b: null }), m(3, 0)] };
    expect(ballot(view).map((x) => [x.round, x.slot])).toEqual([[2, 1]]);
    expect(ballot({ state: 'none' })).toEqual([]);
  });
});

describe('links', () => {
  it('reads a campus only when it is shaped like one', () => {
    expect(campusOf('campus=Rutgers')).toBe('rutgers');
    expect(campusOf('campus=../x')).toBeNull();
    expect(campusOf('')).toBeNull();
  });

  it('shares the page at the campus, tagged so the visit is counted as a share', () => {
    expect(shareUrl('https://afterclass.lol', 'rutgers')).toBe('https://afterclass.lol/bracket?campus=rutgers&utm_source=bracket&utm_medium=share');
  });
});

describe('the tree', () => {
  it('places every leaf inside the picture and the sides apart', () => {
    for (const rounds of [2, 3, 4, 5]) {
      const { x, y } = layout(rounds);
      const leaves = 2 ** (rounds - 1);
      expect(y(0, 0)).toBeGreaterThan(0);
      expect(y(0, leaves - 1)).toBeLessThan(240);
      expect(x(rounds - 1, false)).toBeLessThan(200);
      expect(x(rounds - 1, true)).toBeGreaterThan(200);
    }
  });

  it('draws one square an entry, hollow once it is out, and the cup in the winner’s colour', () => {
    const field = blankField(4);
    const html = renderToStaticMarkup(createElement(BracketTree, field));
    expect(html.match(/<rect/g)).toHaveLength(4);
    expect(html).toContain('aria-hidden="true"');
    const played = field.matchups.map((m) => (m.round === 1 ? { ...m, winner: m.a } : { ...m, a: 'e0', b: 'e2', winner: 'e2' }));
    const done = renderToStaticMarkup(createElement(BracketTree, { entries: field.entries, matchups: played }));
    expect(done.match(/<rect[^>]*fill="none"/g)).toHaveLength(3);
    expect(done).toContain(`fill="${field.entries[2]?.color}" stroke="#0b0d1c" stroke-width="3"`);
  });

  it('builds a blank field of any size a bracket may have', () => {
    expect(blankField(32).matchups).toHaveLength(31);
    expect(blankField(32).entries).toHaveLength(32);
    expect(blankField(4).matchups.map((m) => [m.round, m.slot])).toEqual([[1, 0], [1, 1], [2, 0]]);
  });
});

describe('the staff desk', () => {
  it('reads the field a line an entry, with an optional colour', () => {
    expect(readField('The bus loop\n\n  The quad | #FF5C5C \nThe steps|')).toEqual([{ name: 'The bus loop' }, { name: 'The quad', color: '#ff5c5c' }, { name: 'The steps' }]);
    expect(readField('')).toEqual([]);
  });

  it('offers the next Monday as the first day', () => {
    expect(nextMonday('2026-12-23')).toBe('2026-12-28');
    expect(nextMonday('2026-12-28')).toBe('2027-01-04');
    expect(nextMonday('2026-12-27')).toBe('2026-12-28');
  });
});

describe('refreshIn', () => {
  const now = Date.parse('2027-02-01T15:00:00Z');
  const pair = { round: 1, slot: 0, a: 'a', b: 'b', winner: null, votesA: 0, votesB: 0 } as unknown as vote.BracketMatchup;

  it('asks again a second after voting starts or today\'s round closes', () => {
    expect(refreshIn({ state: 'soon', at: '2027-02-01T15:00:30Z' }, now)).toBe(31_000);
    expect(refreshIn({ state: 'voting', round: 1, at: '2027-02-02T05:00:00Z', matchups: [pair] }, now)).toBe(14 * 3_600_000 + 1000);
  });

  it('keeps asking while a round is still being closed', () => {
    // The deadline has passed and the closing pass has not run yet.
    expect(refreshIn({ state: 'voting', round: 1, at: '2027-02-01T14:59:50Z', matchups: [pair] }, now)).toBe(20_000);
    // The next round is on the clock but its matchups have no entries yet.
    expect(refreshIn({ state: 'voting', round: 2, at: '2027-02-02T05:00:00Z', matchups: [{ ...pair, round: 2, a: null, b: null }] }, now)).toBe(20_000);
  });

  it('never asks again for a finished bracket, none at all, or a start too far off for a timer', () => {
    expect(refreshIn({ state: 'done' }, now)).toBeNull();
    expect(refreshIn({ state: 'none' }, now)).toBeNull();
    expect(refreshIn(null, now)).toBeNull();
    expect(refreshIn({ state: 'soon', at: '2027-06-01T05:00:00Z' }, now)).toBeNull();
  });
});
