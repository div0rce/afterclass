import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { campusMidnight, weekStart } from './http.js';
import { lastClosedWeek } from './guilds.js';

const { cleanInstagram, graduationYears, isGraduationYear, mayShowInstagram } = platform;

describe('player details', () => {
  it('offers the class graduating next and seven more, moving on in July', () => {
    expect(graduationYears(new Date('2027-01-19T12:00:00Z'))).toEqual([2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034]);
    expect(graduationYears(new Date('2027-07-01T00:00:00Z'))[0]).toBe(2028);
    const now = new Date('2027-01-19T12:00:00Z');
    expect([2027, 2034, 2026, 2035, '2028', 2028.5, null].map((y) => isGraduationYear(y, now))).toEqual([true, true, false, false, false, false, false]);
  });

  it('keeps only an Instagram handle: lowercase, no @, never a link or free text', () => {
    expect(cleanInstagram(' @Scarlet.Knight_27 ')).toBe('scarlet.knight_27');
    for (const bad of ['', '.dot', 'dot.', 'two..dots', 'has space', 'https://instagram.com/x', 'a'.repeat(31), 'name@mail.com', 7, null]) expect(cleanInstagram(bad)).toBeNull();
  });

  it('lets only an account that said 18 or older show one', () => {
    expect([mayShowInstagram('adult'), mayShowInstagram('minor'), mayShowInstagram(null)]).toEqual([true, false, false]);
  });
});

describe('the week on a campus clock', () => {
  const ET = 'America/New_York';
  const iso = (d: Date): string => d.toISOString();

  it('starts on the campus Monday, not at 00:00 UTC', () => {
    // Sunday 9 pm in New York is already Monday in UTC: the campus week has not turned over.
    const sundayNight = new Date('2027-01-25T02:00:00Z');
    expect(iso(weekStart(sundayNight, ET))).toBe('2027-01-18T00:00:00.000Z');
    expect(iso(weekStart(sundayNight))).toBe('2027-01-25T00:00:00.000Z');
    // Five hours later it is Monday on campus too.
    expect(iso(weekStart(new Date('2027-01-25T05:00:00Z'), ET))).toBe('2027-01-25T00:00:00.000Z');
  });

  it('knows the instant a campus day begins, across a clock change', () => {
    expect(iso(campusMidnight(new Date('2027-01-25T00:00:00Z'), ET))).toBe('2027-01-25T05:00:00.000Z');
    // Daylight time starts Mar 14, 2027: the Monday after begins four hours behind UTC.
    expect(iso(campusMidnight(new Date('2027-03-15T00:00:00Z'), ET))).toBe('2027-03-15T04:00:00.000Z');
    expect(iso(campusMidnight(new Date('2027-01-25T00:00:00Z'), 'UTC'))).toBe('2027-01-25T00:00:00.000Z');
  });

  it('closes a guild week ten minutes after the campus Monday begins', () => {
    expect(iso(lastClosedWeek(new Date('2027-01-25T05:05:00Z'), ET))).toBe('2027-01-11T00:00:00.000Z');
    expect(iso(lastClosedWeek(new Date('2027-01-25T05:11:00Z'), ET))).toBe('2027-01-18T00:00:00.000Z');
  });
});
