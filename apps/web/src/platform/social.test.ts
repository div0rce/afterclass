import { describe, expect, it } from 'vitest';
import { dayLabel, inkOn, lit, timeAgo } from './social';

const NOW = Date.parse('2026-12-03T15:00:00Z');

describe('timeAgo', () => {
  it('counts in the largest unit that fits, then gives the date', () => {
    expect(timeAgo('2026-12-03T14:59:30Z', NOW)).toBe('just now');
    expect(timeAgo('2026-12-03T14:55:00Z', NOW)).toBe('5 minutes ago');
    expect(timeAgo('2026-12-03T07:00:00Z', NOW)).toBe('8 hours ago');
    expect(timeAgo('2026-12-02T15:00:00Z', NOW)).toBe('yesterday');
    expect(timeAgo('2026-11-20T15:00:00Z', NOW)).toBe('Nov 20, 2026');
  });
});

describe('dayLabel', () => {
  it('names today and yesterday by the UTC day the server counts in', () => {
    expect(dayLabel('2026-12-03', NOW)).toBe('today');
    expect(dayLabel('2026-12-02', NOW)).toBe('yesterday');
    expect(dayLabel('2026-11-28', NOW)).toBe('Nov 28');
    expect(dayLabel('2025-11-28', NOW)).toBe('Nov 28, 2025');
  });
});

describe('colors a guild or a player picked', () => {
  it('puts dark type on a light color and light type on a dark one', () => {
    expect(inkOn('#ffd635')).toBe('#0b0d1c');
    expect(inkOn('#2743ff')).toBe('#f7f4ea');
  });

  it('never lights a button with a color as dark as the page, or with anything that is not a color', () => {
    expect(lit('#2743ff')).toBe('#2743ff');
    expect(lit('#0b0d1c')).toBe('#f7f4ea');
    expect(lit('#0b0d1c', '#ff4d8f')).toBe('#ff4d8f');
    expect(lit('url(x)')).toBe('#f7f4ea');
  });
});
