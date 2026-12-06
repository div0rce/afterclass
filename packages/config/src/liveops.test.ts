import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { LIVEOPS_RULES, RUTGERS_NB_2026_27 as NB, campusCalendar, currentAcademicTerm, promoPushesAllowed } from './liveops.js';

const at = (iso: string): number => Date.parse(iso);
const phase = (iso: string) => platform.termPhase(NB, at(iso));

describe('the Rutgers calendar data', () => {
  it('is in date order with no overlaps, and every inner span sits inside its term', () => {
    NB.terms.forEach((t, i) => {
      expect(t.startsOn <= t.endsOn).toBe(true);
      const next = NB.terms[i + 1];
      if (next) expect(t.endsOn < next.startsOn).toBe(true);
      for (const s of [...(t.recesses ?? []), t.readingDays, t.finals].filter((x) => x !== undefined)) {
        expect(t.startsOn <= s.startsOn && s.startsOn <= s.endsOn && s.endsOn <= t.endsOn).toBe(true);
      }
    });
  });

  it('belongs to the Rutgers tenant, and the platform host follows it', () => {
    expect(campusCalendar('ten_rutgers')).toBe(NB);
    expect(campusCalendar(undefined)).toBe(NB);
    expect(campusCalendar('ten_other')).toBeUndefined();
  });
});

describe('termPhase', () => {
  it('changes at local midnight in New York, not UTC midnight', () => {
    // 11:30 pm Mon Dec 14 EST is 04:30 Tue UTC: still a reading day in New Brunswick.
    expect(phase('2026-12-15T04:30:00Z')).toEqual({ phase: 'finals', label: 'Reading days', term: '2026FA' });
    expect(phase('2026-12-15T05:00:00Z')).toEqual({ phase: 'finals', label: 'Finals week', term: '2026FA' });
    // Last class day, then reading days.
    expect(phase('2026-12-11T04:59:00Z').phase).toBe('classes');
    expect(phase('2026-12-11T05:00:00Z').label).toBe('Reading days');
    // Last exam day, then winter break.
    expect(phase('2026-12-23T04:59:00Z').label).toBe('Finals week');
    expect(phase('2026-12-23T05:00:00Z')).toEqual({ phase: 'break', label: 'Winter break', term: '2026WI' });
  });

  it('holds across daylight saving: spring recess begins the Saturday before clocks go forward', () => {
    // Fri Mar 12 2027 11:59 pm EST, then midnight Sat Mar 13.
    expect(phase('2027-03-13T04:59:00Z').phase).toBe('classes');
    expect(phase('2027-03-13T05:00:00Z')).toEqual({ phase: 'break', label: 'Spring recess', term: '2027SP' });
    // Sun Mar 21 is the last recess day; midnight Mon Mar 22 is 04:00 UTC once clocks are on EDT.
    expect(phase('2027-03-22T03:59:00Z').label).toBe('Spring recess');
    expect(phase('2027-03-22T04:00:00Z').phase).toBe('classes');
  });

  it('knows Thanksgiving, the gaps between terms, summer and the calendar edges', () => {
    expect(phase('2026-11-26T17:00:00Z').label).toBe('Thanksgiving recess');
    expect(phase('2026-11-30T17:00:00Z').phase).toBe('classes');
    // Sat Jan 16 to Mon Jan 18 2027: after the winter session, before spring classes.
    expect(phase('2027-01-17T17:00:00Z')).toEqual({ phase: 'break', label: 'Break', term: null });
    expect(phase('2027-01-19T17:00:00Z').label).toBe('Spring 2027 classes');
    // After spring finals and before the summer session.
    expect(phase('2027-05-20T17:00:00Z')).toEqual({ phase: 'summer', label: 'Summer', term: null });
    expect(phase('2027-07-01T17:00:00Z').phase).toBe('summer');
    expect(phase('2026-08-31T17:00:00Z').phase).toBeNull();
    expect(phase('2027-08-20T17:00:00Z').phase).toBeNull();
  });
});

describe('upcomingDates', () => {
  it('lists the phase starts ahead, from the day after today', () => {
    const dates = platform.upcomingDates(NB, at('2026-12-06T17:00:00Z'), 4);
    expect(dates.map((d) => [d.date, d.phase.label])).toEqual([
      ['2026-12-11', 'Reading days'],
      ['2026-12-15', 'Finals week'],
      ['2026-12-23', 'Winter break'],
      ['2027-01-16', 'Break'],
    ]);
  });
});

describe('academicTermAt (this term)', () => {
  it('runs a fall term from its first day to the first day of spring, breaks included', () => {
    const fall = currentAcademicTerm('ten_rutgers', at('2026-12-30T12:00:00Z'));
    expect(fall).toMatchObject({ code: '2026FA', title: 'Fall 2026' });
    expect(new Date(fall?.startsAt ?? 0).toISOString()).toBe('2026-09-01T04:00:00.000Z'); // EDT midnight
    expect(new Date(fall?.endsAt ?? 0).toISOString()).toBe('2027-01-19T05:00:00.000Z'); // EST midnight
    expect(currentAcademicTerm('ten_rutgers', at('2027-01-19T05:00:00Z'))?.code).toBe('2027SP');
    expect(currentAcademicTerm('ten_rutgers', at('2027-01-19T04:59:59Z'))?.code).toBe('2026FA');
  });

  it('keeps spring through the summer to the end of the calendar, and is null outside it', () => {
    expect(currentAcademicTerm('ten_rutgers', at('2027-07-04T12:00:00Z'))?.code).toBe('2027SP');
    expect(currentAcademicTerm('ten_rutgers', at('2027-08-20T12:00:00Z'))).toBeNull();
    expect(currentAcademicTerm('ten_rutgers', at('2026-08-01T12:00:00Z'))).toBeNull();
    expect(currentAcademicTerm('ten_other', at('2026-12-01T12:00:00Z'))).toBeNull();
  });
});

describe('phaseWindow (finals study breaks)', () => {
  it('opens every night of reading days and finals at 9 pm New York time', () => {
    // Sun Dec 6: the first one is Fri Dec 11, 9 pm EST.
    expect(platform.phaseWindow(NB, LIVEOPS_RULES, at('2026-12-06T17:00:00Z'))).toEqual({
      startsAt: '2026-12-12T02:00:00.000Z',
      endsAt: '2026-12-12T03:00:00.000Z',
      live: false,
      reason: 'Finals week study break',
      reasonShort: 'study break',
    });
    // Saturday of reading weekend still has one (no school-night rule here).
    expect(platform.phaseWindow(NB, LIVEOPS_RULES, at('2026-12-12T17:00:00Z'))?.startsAt).toBe('2026-12-13T02:00:00.000Z');
    expect(platform.phaseWindow(NB, LIVEOPS_RULES, at('2026-12-16T02:30:00Z'))?.live).toBe(true);
  });

  it('stops after the last exam night', () => {
    expect(platform.phaseWindow(NB, LIVEOPS_RULES, at('2026-12-22T20:00:00Z'))?.startsAt).toBe('2026-12-23T02:00:00.000Z');
    expect(platform.phaseWindow(NB, LIVEOPS_RULES, at('2026-12-23T03:00:00Z'))).toBeNull();
  });

  it('is on EDT in May', () => {
    expect(platform.phaseWindow(NB, LIVEOPS_RULES, at('2027-05-04T12:00:00Z'))?.startsAt).toBe('2027-05-05T01:00:00.000Z');
  });

  it('beats the weekly window when it comes first, and ties go to the calendar', () => {
    const weekly = { startsAt: '2026-12-16T02:00:00.000Z', endsAt: '2026-12-16T03:00:00.000Z', live: false };
    const finals = platform.phaseWindow(NB, LIVEOPS_RULES, at('2026-12-15T20:00:00Z'));
    expect(platform.earlierWindow(weekly, finals)?.reason).toBe('Finals week study break');
    expect(platform.earlierWindow(weekly, null)).toBe(weekly);
    const later = { ...weekly, startsAt: '2026-12-17T02:00:00.000Z' };
    expect(platform.earlierWindow({ ...weekly, startsAt: '2026-12-15T02:00:00.000Z' }, { ...later, reason: 'x' })?.reason).toBeUndefined();
  });
});

describe('promoPushesAllowed', () => {
  it('holds rival and promotional pushes during breaks only', () => {
    expect(promoPushesAllowed('ten_rutgers', at('2026-12-07T17:00:00Z'))).toBe(true); // classes
    expect(promoPushesAllowed('ten_rutgers', at('2026-12-16T17:00:00Z'))).toBe(true); // finals
    expect(promoPushesAllowed('ten_rutgers', at('2026-11-27T17:00:00Z'))).toBe(false); // Thanksgiving
    expect(promoPushesAllowed('ten_rutgers', at('2026-12-28T17:00:00Z'))).toBe(false); // winter break
    expect(promoPushesAllowed('ten_rutgers', at('2027-03-16T17:00:00Z'))).toBe(false); // spring recess
    expect(promoPushesAllowed('ten_rutgers', at('2027-07-01T17:00:00Z'))).toBe(true); // summer session
  });

  it('allows them where there is no calendar or outside its dates (today\'s behaviour)', () => {
    expect(promoPushesAllowed('ten_other', at('2026-12-28T17:00:00Z'))).toBe(true);
    expect(promoPushesAllowed('ten_rutgers', at('2027-09-01T17:00:00Z'))).toBe(true);
  });
});
