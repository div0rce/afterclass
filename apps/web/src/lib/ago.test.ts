import { describe, expect, it } from 'vitest';
import { ago } from './ago';

describe('ago', () => {
  const now = Date.parse('2027-01-20T18:00:00Z');
  it('uses the largest unit that fits, and never goes negative', () => {
    expect(ago('2027-01-20T17:59:40Z', now)).toBe('now');
    expect(ago('2027-01-20T17:55:00Z', now)).toBe('5m');
    expect(ago('2027-01-20T15:00:00Z', now)).toBe('3h');
    expect(ago('2027-01-18T15:00:00Z', now)).toBe('2d');
    expect(ago('2027-01-20T19:00:00Z', now)).toBe('now');
  });
});
