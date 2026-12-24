// @quad/config — the LiveOps calendar data (docs/LIVEOPS.md): each campus's term and finals dates and
// what LiveOps does in each phase. The logic is `platform.termPhase` and friends in @quad/core.
//
// The term shape (campus code, term code such as "2026FA", year, season FALL/WINTER/SPRING/SUMMER,
// start and end) follows the owner's gradpath repo (backend/app/models.py `Term`, enums.py
// `TermSeason`). gradpath has no recess or finals dates; those are added here from the source below.
import { platform } from '@quad/core';

/**
 * Rutgers–New Brunswick 2026–27. Source: Rutgers Office of Scheduling, Academic Calendar
 * (https://scheduling.rutgers.edu/academic-calendar/), read 2026-12-06. That page covers
 * New Brunswick; it lists no separate term-end date, so a term ends on its last exam day.
 */
export const RUTGERS_NB_2026_27: platform.CampusCalendar = {
  campus: 'NB',
  title: 'Rutgers–New Brunswick',
  timeZone: 'America/New_York',
  source: 'https://scheduling.rutgers.edu/academic-calendar/ (read 2026-12-06)',
  terms: [
    {
      code: '2026FA',
      season: 'FALL',
      year: 2026,
      startsOn: '2026-09-01',
      endsOn: '2026-12-22',
      recesses: [{ name: 'Thanksgiving recess', startsOn: '2026-11-26', endsOn: '2026-11-29' }],
      // Reading days are Fri Dec 11 and Mon Dec 14; the weekend between them has no classes either.
      readingDays: { name: 'Reading days', startsOn: '2026-12-11', endsOn: '2026-12-14' },
      finals: { name: 'Finals week', startsOn: '2026-12-15', endsOn: '2026-12-22' },
    },
    { code: '2026WI', season: 'WINTER', year: 2026, startsOn: '2026-12-23', endsOn: '2027-01-15' },
    {
      code: '2027SP',
      season: 'SPRING',
      year: 2027,
      startsOn: '2027-01-19',
      endsOn: '2027-05-12',
      recesses: [{ name: 'Spring recess', startsOn: '2027-03-13', endsOn: '2027-03-21' }],
      readingDays: { name: 'Reading days', startsOn: '2027-05-04', endsOn: '2027-05-05' },
      finals: { name: 'Finals week', startsOn: '2027-05-06', endsOn: '2027-05-12' },
    },
    { code: '2027SU', season: 'SUMMER', year: 2027, startsOn: '2027-06-01', endsOn: '2027-08-19' },
  ],
};

/** What LiveOps does by phase. */
export const LIVEOPS_RULES: platform.LiveOpsRules = {
  // Every night of reading days and exams, the same hour as Quad's school-night window.
  windows: [{ phase: 'finals', startHour: 21, endHour: 22, reason: 'Finals week study break', reasonShort: 'study break' }],
  // No rival or promotional pushes while people are away. Summer is not quiet: summer-session students are here.
  quietPhases: ['break'],
};

/** Calendars by tenant id. A campus with none gets no LiveOps: today's behaviour. */
export const CAMPUS_CALENDARS: Readonly<Record<string, platform.CampusCalendar>> = { ten_rutgers: RUTGERS_NB_2026_27 };

/** The platform host (no campus) follows the launch campus's calendar, as it does its time zone. */
export const LAUNCH_TENANT_ID = 'ten_rutgers';

export function campusCalendar(tenantId: string | undefined): platform.CampusCalendar | undefined {
  return CAMPUS_CALENDARS[tenantId ?? LAUNCH_TENANT_ID];
}

/**
 * The day Semester Wrapped starts counting from at a campus (docs/WRAPPED.md §1): a term that began
 * before it has no Wrapped. Rutgers launches with spring 2027, so the fall before it has none. A
 * campus not listed here has a Wrapped for every term on its calendar.
 */
export const WRAPPED_SINCE: Readonly<Record<string, string>> = { ten_rutgers: '2027-01-01' };

/**
 * Whether rival and promotional pushes may go out at a campus now (false during breaks). Every
 * sender of a rival or promotional email, in-app push or text calls this before queueing one.
 */
export function promoPushesAllowed(tenantId: string | undefined, now: number): boolean {
  return platform.pushesAllowed(campusCalendar(tenantId), LIVEOPS_RULES, now);
}

/** "This term" at a campus (a season, an ambassador's term); null outside its calendar. */
export function currentAcademicTerm(tenantId: string | undefined, now: number): platform.TermSpan | null {
  const calendar = campusCalendar(tenantId);
  return calendar ? platform.academicTermAt(calendar, now) : null;
}
