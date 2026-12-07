// @quad/core — campus ambassador terms and the words that go with the program (docs/AMBASSADORS.md).
// Pure: the API hands in the campus day and time zone; nothing here reads a clock.
import type { PlayerCard } from './index.js';
import { addDays, nextMidnight } from './streaks.js';

/**
 * An ambassador term, on the campus calendar. Three a year, like the semester cadence every campus
 * has today: Spring (January to May), Summer (June to August), Fall (September to December).
 */
export interface Term {
  /** "F26", "S27", "U27": the same shape as a Quad canvas's term label. */
  readonly label: string;
  /** "Fall 2026". */
  readonly name: string;
  /** First campus day of the term, `YYYY-MM-DD`. */
  readonly startDay: string;
  /** First campus day after it. */
  readonly endDay: string;
}

const SEASONS = [
  { letter: 'S', name: 'Spring', from: 1, to: 6 },
  { letter: 'U', name: 'Summer', from: 6, to: 9 },
  { letter: 'F', name: 'Fall', from: 9, to: 13 },
] as const;

const pad = (n: number): string => String(n).padStart(2, '0');
const firstOf = (year: number, month: number): string => (month === 13 ? `${year + 1}-01-01` : `${year}-${pad(month)}-01`);

function make(year: number, season: (typeof SEASONS)[number]): Term {
  return { label: `${season.letter}${pad(year % 100)}`, name: `${season.name} ${year}`, startDay: firstOf(year, season.from), endDay: firstOf(year, season.to) };
}

/** The term a campus day (`YYYY-MM-DD`) falls in. */
export function termOf(day: string): Term {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const season = SEASONS.find((s) => month >= s.from && month < s.to) ?? SEASONS[0];
  return make(year, season);
}

/** A term by its label, or null for anything that is not one. Years 2000 to 2099. */
export function termByLabel(label: string): Term | null {
  const m = /^([SUF])(\d{2})$/.exec(label);
  const season = m ? SEASONS.find((s) => s.letter === m[1]) : undefined;
  return m && season ? make(2000 + Number(m[2]), season) : null;
}

/** The instant a campus day begins (midnight on the campus clock). */
export function dayStarts(day: string, timeZone: string): Date {
  // ponytail: midday UTC of the day before is still that day on every campus clock within ±11 hours
  // of UTC, which is every campus we serve. A campus beyond that needs an offset table here.
  return nextMidnight(new Date(`${addDays(day, -1)}T12:00:00Z`), timeZone);
}

/** The line an ambassador can put on a resume. `n` is their true count of real sign-ups. */
export function resumeLine(n: number): string {
  return `Campus Ambassador, Afterclass — brought ${n} ${n === 1 ? 'student' : 'students'} who played`;
}

/** The program's rules, shown on the page before anyone applies and repeated in the terms. */
export const AMBASSADOR_RULES: readonly string[] = [
  'Ambassadors are players. It is not a job: there is no pay in money, no hours and nothing you have to do.',
  'Your link is your usual invite link. Share it however you like, in your own words. Never spam, and never promise anything we do not.',
  'A sign-up counts when someone creates an account through your link while you are an ambassador, and plays before the term ends.',
  'You earn tickets and a cosmetic for sign-ups that play. Tickets have no cash value.',
  'Staff may decline an application or end an ambassadorship. The tickets you already earned stay yours.',
];

export type AmbassadorState = 'pending' | 'active' | 'declined' | 'removed';

/** The true numbers of one ambassadorship. */
export interface AmbassadorNumbers {
  readonly opens: number;
  readonly signups: number;
  readonly played: number;
}

/** GET /api/v1/ambassadors — the program page, for the signed-in player. */
export interface AmbassadorsResponse {
  readonly term: { readonly label: string; readonly name: string; readonly endsAt: string };
  /** This term's record, if they applied. */
  readonly me: {
    readonly status: AmbassadorState;
    readonly appliedAt: string;
    readonly approvedAt?: string;
    /** Only once approved. */
    readonly numbers?: AmbassadorNumbers;
    /** Their ordinary invite link, while active. */
    readonly link?: string;
  } | null;
  /** Earlier terms they were approved for, newest first. */
  readonly past: ReadonlyArray<{ readonly term: string; readonly name: string; readonly played: number; readonly certificate: boolean }>;
  /** This term's campus board: active ambassadors by real sign-ups. */
  readonly board: ReadonlyArray<{ readonly card: PlayerCard; readonly played: number; readonly me: boolean }>;
  readonly reward: { readonly tickets: number; readonly termCap: number; readonly item?: { readonly name: string } };
  readonly rules: readonly string[];
}

/** GET /api/v1/ambassadors/certificate/:term — only for an ended term with at least one real sign-up. */
export interface AmbassadorCertificate {
  readonly term: string;
  readonly termName: string;
  readonly university: string;
  readonly card: PlayerCard;
  readonly numbers: AmbassadorNumbers;
  readonly resumeLine: string;
  readonly from: string;
  readonly to: string;
}

/** GET /api/v1/staff/ambassadors — one campus's applications or ambassadors for one term. */
export interface StaffAmbassadorsResponse {
  /** The term listed: `?term=` when it names one, else the current term. */
  readonly term: string;
  /** Every term this campus has an application for, newest first (the listed one included). */
  readonly terms: readonly string[];
  readonly ambassadors: ReadonlyArray<{
    readonly id: string;
    readonly card: PlayerCard;
    readonly term: string;
    readonly status: AmbassadorState;
    readonly reason: string;
    readonly appliedAt: string;
    readonly numbers?: AmbassadorNumbers;
  }>;
}
