// @quad/core — what a player tells us about themselves: graduation year, whether they are 18 or
// older, and an optional Instagram handle (docs/PROFILES.md "Details"). The API decides every one of
// these again on each write; a page only uses them to draw the right form.

/** What a player last said about their age. Null on the account: never asked. */
export type AgeAnswer = 'adult' | 'minor';

/** The signed-in player's own details (GET /api/v1/account). Never on anyone else's view of them. */
export interface AccountDetails {
  readonly graduationYear: number | null;
  readonly age: AgeAnswer | null;
  /** Whether they have gone past the line that Afterclass is for people 18 or older (ADR-0059). Until then every page sends them to it. */
  readonly ageLine: boolean;
  /** Their Instagram handle, without the @. Null: none, the default. */
  readonly instagram: string | null;
}

/** How many graduation years are offered, starting with the class that graduates next. */
export const GRADUATION_YEARS = 8;

/**
 * The graduation years a player may pick at `now`: the class graduating next, then seven more. From
 * July on, this year's class has graduated, so the list starts a year later.
 */
export function graduationYears(now: Date): number[] {
  const first = now.getUTCFullYear() + (now.getUTCMonth() >= 6 ? 1 : 0);
  return Array.from({ length: GRADUATION_YEARS }, (_, i) => first + i);
}

export const isGraduationYear = (raw: unknown, now: Date): raw is number => typeof raw === 'number' && graduationYears(now).includes(raw);

/** Instagram's own rule: 1 to 30 letters, digits, dots and underscores; no dot first, last or doubled. */
const INSTAGRAM = /^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}(?<!\.)$/;

/**
 * An Instagram handle as stored: lowercase, no @. Null for anything that is not one. A link is not
 * accepted: only the handle is ever kept, and nothing is fetched from Instagram.
 */
export function cleanInstagram(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const handle = raw.trim().replace(/^@/, '').toLowerCase();
  return INSTAGRAM.test(handle) ? handle : null;
}

/** Whether an account may hold an Instagram handle: only one that said it is 18 or older. */
export const mayShowInstagram = (age: AgeAnswer | null): boolean => age === 'adult';
