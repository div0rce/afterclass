// @quad/core — the LiveOps calendar (docs/LIVEOPS.md). Pure: a campus's academic calendar, an instant
// and the LiveOps rules in; the term phase, the dates ahead, study-break windows and whether
// promotional pushes may go out. Every date is a calendar day on the campus's own wall clock, so a
// phase changes at local midnight whatever the daylight-saving offset is.
import { localParts, zonedInstant } from '../gameplay/time.js';
import type { LiveWindow } from './live.js';
import { addDays, localDay } from './streaks.js';

/** A term's season, as gradpath names them (`TermSeason`). */
export type TermSeason = 'FALL' | 'WINTER' | 'SPRING' | 'SUMMER';

/** A local calendar date, "YYYY-MM-DD". */
export type LocalDate = string;

export interface DateSpan {
  readonly name: string;
  /** First day, inclusive. */
  readonly startsOn: LocalDate;
  /** Last day, inclusive. */
  readonly endsOn: LocalDate;
}

/**
 * One term, in gradpath's shape (campus + code + year + season + start/end), with the dates
 * LiveOps needs added: recesses, reading days and final exams. Fall and spring have classes; the
 * winter session is a break for LiveOps and the summer session is summer.
 */
export interface AcademicTerm {
  /** gradpath / WebReg term code, e.g. "2026FA". */
  readonly code: string;
  readonly season: TermSeason;
  readonly year: number;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly recesses?: readonly DateSpan[];
  readonly readingDays?: DateSpan;
  readonly finals?: DateSpan;
}

export interface CampusCalendar {
  /** gradpath campus code, e.g. "NB". */
  readonly campus: string;
  readonly title: string;
  readonly timeZone: string;
  /** Where the dates were read from. */
  readonly source: string;
  /** In date order, not overlapping. */
  readonly terms: readonly AcademicTerm[];
}

/** Reading days count as finals: they are the study days before the exams. */
export type TermPhase = 'classes' | 'finals' | 'break' | 'summer';

export interface PhaseAnswer {
  /** Null outside the calendar's dates: LiveOps then does nothing special. */
  readonly phase: TermPhase | null;
  /** "Fall 2026 classes", "Thanksgiving recess", "Winter break", "Reading days"… */
  readonly label: string;
  /** The term the day belongs to; null in a gap between terms. */
  readonly term: string | null;
}

/** A LiveOps window tied to a phase: every day of that phase, whole hours in campus time. */
export interface PhaseWindowRule {
  readonly phase: TermPhase;
  readonly startHour: number;
  readonly endHour: number;
  /** Shown to players as the window's reason, e.g. "Finals week study break". */
  readonly reason: string;
  /** The same in a word or two, for the game's LIVE light. */
  readonly reasonShort: string;
}

export interface LiveOpsRules {
  readonly windows: readonly PhaseWindowRule[];
  /** Phases with no rival or promotional pushes. */
  readonly quietPhases: readonly TermPhase[];
}

const SEASON_TITLE: Readonly<Record<TermSeason, string>> = { FALL: 'Fall', WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer' };

const within = (date: LocalDate, s: { startsOn: LocalDate; endsOn: LocalDate }): boolean => s.startsOn <= date && date <= s.endsOn;

/** The phase of one local calendar day. ISO dates compare as strings. */
export function phaseOn(calendar: CampusCalendar, date: LocalDate): PhaseAnswer {
  const terms = calendar.terms;
  const first = terms[0];
  const last = terms[terms.length - 1];
  if (!first || !last || date < first.startsOn || date > last.endsOn) return { phase: null, label: 'Outside the calendar', term: null };
  for (const t of terms) {
    if (!within(date, t)) continue;
    const name = `${SEASON_TITLE[t.season]} ${t.year}`;
    if (t.season === 'WINTER') return { phase: 'break', label: 'Winter break', term: t.code };
    if (t.season === 'SUMMER') return { phase: 'summer', label: `${name} session`, term: t.code };
    const recess = t.recesses?.find((r) => within(date, r));
    if (recess) return { phase: 'break', label: recess.name, term: t.code };
    if (t.readingDays && within(date, t.readingDays)) return { phase: 'finals', label: t.readingDays.name, term: t.code };
    if (t.finals && within(date, t.finals)) return { phase: 'finals', label: t.finals.name, term: t.code };
    return { phase: 'classes', label: `${name} classes`, term: t.code };
  }
  // Between terms: after spring it is summer; any other gap is a break.
  const before = [...terms].reverse().find((t) => t.endsOn < date);
  return before?.season === 'SPRING' ? { phase: 'summer', label: 'Summer', term: null } : { phase: 'break', label: 'Break', term: null };
}

/** The phase at an instant, on the campus's wall clock. */
export function termPhase(calendar: CampusCalendar, now: number): PhaseAnswer {
  return phaseOn(calendar, localDay(new Date(now), calendar.timeZone));
}

export interface CalendarDay {
  readonly date: LocalDate;
  readonly phase: PhaseAnswer;
}

/**
 * Every day from `from` for `days` days where the phase changes (the first day always listed): the
 * dates ahead, as phase starts. Pass `days` up to a year.
 */
export function phaseChanges(calendar: CampusCalendar, from: LocalDate, days: number): readonly CalendarDay[] {
  const out: CalendarDay[] = [];
  let prev: PhaseAnswer | null = null;
  for (let i = 0; i < days; i += 1) {
    const date = addDays(from, i);
    const phase = phaseOn(calendar, date);
    if (!prev || prev.label !== phase.label || prev.phase !== phase.phase) out.push({ date, phase });
    prev = phase;
  }
  return out;
}

/** The dates ahead of `now`, phase starts after today, at most `limit` of them within a year. */
export function upcomingDates(calendar: CampusCalendar, now: number, limit = 6): readonly CalendarDay[] {
  const today = localDay(new Date(now), calendar.timeZone);
  return phaseChanges(calendar, today, 366).filter((d) => d.date > today).slice(0, limit);
}

export interface TermSpan {
  readonly code: string;
  readonly title: string;
  /** Local midnight that starts the term's first day of classes. */
  readonly startsAt: number;
  /** Local midnight that starts the next fall or spring term (exclusive); else the day after the calendar ends. */
  readonly endsAt: number;
}

/**
 * "This term", for anything that runs by term (a season, an ambassador's term): a fall or spring
 * term from its first day to the first day of the next one, so the breaks and summer after it
 * belong to it and every instant inside the calendar is in exactly one term. Null before the first
 * fall or spring term and after the calendar ends.
 */
export function academicTermAt(calendar: CampusCalendar, now: number): TermSpan | null {
  const main = calendar.terms.filter((t) => t.season === 'FALL' || t.season === 'SPRING');
  const last = calendar.terms[calendar.terms.length - 1];
  if (!last) return null;
  const midnight = (d: LocalDate): number => {
    const [y, m, day] = d.split('-').map(Number) as [number, number, number];
    return zonedInstant(y, m, day, 0, calendar.timeZone);
  };
  for (let i = 0; i < main.length; i += 1) {
    const t = main[i] as AcademicTerm;
    const startsAt = midnight(t.startsOn);
    const endsAt = midnight(main[i + 1]?.startsOn ?? addDays(last.endsOn, 1));
    if (startsAt <= now && now < endsAt) return { code: t.code, title: `${SEASON_TITLE[t.season]} ${t.year}`, startsAt, endsAt };
  }
  return null;
}

/** The phase window running at `now`, else the next to start within a week; null when none. */
export function phaseWindow(calendar: CampusCalendar, rules: LiveOpsRules, now: number): LiveWindow | null {
  const tz = calendar.timeZone;
  const today = localParts(now, tz);
  let best: { start: number; end: number; rule: PhaseWindowRule } | null = null;
  for (let d = 0; d <= 7; d += 1) {
    const start0 = zonedInstant(today.year, today.month, today.day + d, 12, tz); // noon: always on that day
    const phase = phaseOn(calendar, localDay(new Date(start0), tz)).phase;
    for (const r of rules.windows) {
      if (r.phase !== phase || !(r.endHour > r.startHour)) continue;
      const start = zonedInstant(today.year, today.month, today.day + d, r.startHour, tz);
      const end = zonedInstant(today.year, today.month, today.day + d, r.endHour, tz);
      if (end > now && (!best || start < best.start)) best = { start, end, rule: r };
    }
  }
  return best ? { startsAt: new Date(best.start).toISOString(), endsAt: new Date(best.end).toISOString(), live: best.start <= now, reason: best.rule.reason, reasonShort: best.rule.reasonShort } : null;
}

/** Of a game's weekly window and the calendar's, the one that comes first; a tie goes to the calendar's (it has a reason). */
export function earlierWindow(weekly: LiveWindow | null, calendar: LiveWindow | null): LiveWindow | null {
  if (!weekly) return calendar;
  if (!calendar) return weekly;
  return Date.parse(calendar.startsAt) <= Date.parse(weekly.startsAt) ? calendar : weekly;
}

/**
 * Whether rival and promotional pushes (email, in-app, text) may go out now. False during a quiet
 * phase (breaks). Sign-in mail, receipts, and replies a player asked for are not pushes and never
 * check this. Without a calendar the answer is yes: today's behaviour.
 */
export function pushesAllowed(calendar: CampusCalendar | undefined, rules: LiveOpsRules, now: number): boolean {
  if (!calendar) return true;
  const phase = termPhase(calendar, now).phase;
  return phase === null || !rules.quietPhases.includes(phase);
}
