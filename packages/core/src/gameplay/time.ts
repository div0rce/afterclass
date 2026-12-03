// @quad/core — campus-local time for the rules that follow the clock on the wall (Power Hour, the
// director's night hours, "per calendar day"). Pure: an instant and an IANA zone in, numbers out.

export interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

export function localParts(ms: number, timeZone: string): LocalParts {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  const parts: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') parts[p.type] = Number(p.value);
  return { year: parts['year'] ?? 0, month: parts['month'] ?? 1, day: parts['day'] ?? 1, hour: parts['hour'] ?? 0, minute: parts['minute'] ?? 0 };
}

/** The instant a local wall-clock hour falls on, for a local calendar date (day may overflow the month). */
export function zonedInstant(year: number, month: number, day: number, hour: number, timeZone: string): number {
  const wanted = Date.UTC(year, month - 1, day, hour);
  let guess = wanted;
  // Two passes settle the offset on either side of a daylight-saving change.
  for (let i = 0; i < 2; i += 1) {
    const p = localParts(guess, timeZone);
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return guess;
}

/** Midnight that began the local calendar day `ms` falls in. */
export function localDayStart(ms: number, timeZone: string): number {
  const p = localParts(ms, timeZone);
  return zonedInstant(p.year, p.month, p.day, 0, timeZone);
}
