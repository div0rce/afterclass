// The stored cards' shared rules (docs/FEED.md §3a): which part of the canvas, and a film's moments.
import { describe, expect, it } from 'vitest';
import { feed } from '@quad/core';

const { CAMPUS_KINDS, YOURS_KINDS, canvasPart, isStoredCard, timelapseSeqs, TIMELAPSE_FRAMES } = feed;
type FeedCard = feed.FeedCard;

describe('the part of a canvas', () => {
  it('is the ninth the middle of the cells falls in', () => {
    expect(canvasPart([{ x: 0, y: 0 }, { x: 5, y: 3 }], 100, 100)).toBe('top-left');
    expect(canvasPart([{ x: 50, y: 50 }], 100, 100)).toBe('middle');
    expect(canvasPart([{ x: 99, y: 0 }], 100, 100)).toBe('top-right');
    expect(canvasPart([{ x: 10, y: 99 }, { x: 20, y: 90 }], 100, 100)).toBe('bottom-left');
    expect(canvasPart([{ x: 99, y: 50 }], 100, 100)).toBe('right');
    // Two far corners meet in the middle.
    expect(canvasPart([{ x: 0, y: 0 }, { x: 99, y: 99 }], 100, 100)).toBe('middle');
  });
  it('is the middle with nothing to go on', () => {
    expect(canvasPart([], 100, 100)).toBe('middle');
    expect(canvasPart([{ x: 1, y: 1 }], 0, 0)).toBe('middle');
  });
});

describe("a film's moments", () => {
  it('shows a short log whole', () => {
    expect(timelapseSeqs(1, 3)).toEqual([1, 2, 3]);
    expect(timelapseSeqs(7, 7)).toEqual([7]);
    expect(timelapseSeqs(0, 0)).toEqual([0]);
  });
  it('spaces a long one evenly and ends on the last placement', () => {
    const seqs = timelapseSeqs(1, 1201);
    expect(seqs).toHaveLength(TIMELAPSE_FRAMES);
    expect(seqs[0]).toBe(101);
    expect(seqs.at(-1)).toBe(1201);
    expect(seqs.every((s, i) => i === 0 || s > (seqs[i - 1] ?? 0))).toBe(true);
  });
});

describe('stored kinds', () => {
  it('are yours or the campus\'s, never both, and never Today or the news', () => {
    expect(YOURS_KINDS.filter((k) => (CAMPUS_KINDS as readonly string[]).includes(k))).toEqual([]);
    expect(isStoredCard({ kind: 'note' } as FeedCard)).toBe(true);
    expect(isStoredCard({ kind: 'territory' } as FeedCard)).toBe(true);
    expect(isStoredCard({ kind: 'today' } as FeedCard)).toBe(false);
    expect(isStoredCard({ kind: 'knockout.rps' } as FeedCard)).toBe(false);
  });
});
