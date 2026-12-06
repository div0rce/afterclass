import { describe, expect, it } from 'vitest';
import { platform as p } from '@quad/core';
import { currentTerm } from './ambassadors.js';

describe('ambassador terms', () => {
  it('splits the year into Spring, Summer and Fall on the campus calendar', () => {
    expect(p.termOf('2026-01-01')).toEqual({ label: 'S26', name: 'Spring 2026', startDay: '2026-01-01', endDay: '2026-06-01' });
    expect(p.termOf('2026-05-31').label).toBe('S26');
    expect(p.termOf('2026-06-01')).toEqual({ label: 'U26', name: 'Summer 2026', startDay: '2026-06-01', endDay: '2026-09-01' });
    expect(p.termOf('2026-12-31')).toEqual({ label: 'F26', name: 'Fall 2026', startDay: '2026-09-01', endDay: '2027-01-01' });
  });

  it('reads a label back, and refuses anything else', () => {
    expect(p.termByLabel('F26')).toEqual(p.termOf('2026-10-01'));
    for (const bad of ['', 'F2026', 'X26', 'f26', 'F26 ', 'constructor']) expect(p.termByLabel(bad)).toBeNull();
  });

  it('starts and ends a term at midnight on the campus clock', () => {
    expect(p.dayStarts('2027-01-01', 'America/New_York').toISOString()).toBe('2027-01-01T05:00:00.000Z');
    expect(p.dayStarts('2026-06-01', 'America/New_York').toISOString()).toBe('2026-06-01T04:00:00.000Z'); // daylight time
    // 11pm on 31 December in New York is already 1 January in UTC, and still Fall there.
    const term = currentTerm('ten_rutgers', new Date('2027-01-01T04:00:00Z'));
    expect(term.label).toBe('F26');
    expect(term.endsAt.toISOString()).toBe('2027-01-01T05:00:00.000Z');
  });

  it('writes the resume line with the true count', () => {
    expect(p.resumeLine(1)).toBe('Campus Ambassador, Afterclass — brought 1 student who played');
    expect(p.resumeLine(12)).toBe('Campus Ambassador, Afterclass — brought 12 students who played');
  });
});
