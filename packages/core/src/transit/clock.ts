// @quad/core — transit: the campus clock. A service day runs past midnight, so a bus at 1 AM belongs to the day before.
import type { Network } from './types.js';

export interface Local {
  /** YYYY-MM-DD. */
  readonly day: string;
  /** 0 is Sunday. */
  readonly weekday: number;
  readonly minute: number;
  readonly second: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function localOf(ms: number, zone: string): Local {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formats.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p['year']}-${p['month']}-${p['day']}`, weekday: WEEKDAYS.indexOf(p['weekday']!), minute: Number(p['hour']) * 60 + Number(p['minute']), second: Number(p['second']) };
}

/** The instant a campus day's clock reads `minute` (which may pass 1440). */
export function instant(day: string, minute: number, zone: string): number {
  // The clock is asked what it reads at a guess, and the guess moved by the difference; twice, for the days it changes.
  const want = Date.parse(`${day}T00:00:00Z`) + minute * 60_000;
  let guess = want;
  for (let i = 0; i < 2; i++) {
    const l = localOf(guess, zone);
    guess += want - (Date.parse(`${l.day}T00:00:00Z`) + (l.minute * 60 + l.second) * 1000);
  }
  return guess;
}

export const dayBefore = (day: string, n = 1): string => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Whether a line without printed times is running at `ms`, and how often. Null when it is not. */
export function everyAt(service: readonly { days: readonly number[]; from: number; to: number; every: number }[] | undefined, ms: number, zone: string): number | null {
  const l = localOf(ms, zone);
  for (const s of service ?? []) {
    if (s.days.includes(l.weekday) && l.minute >= s.from && l.minute < s.to) return s.every;
    if (s.days.includes((l.weekday + 6) % 7) && l.minute + 1440 >= s.from && l.minute + 1440 < s.to) return s.every;
  }
  return null;
}

/** The ids of the calendars that run on a day. */
export function runningOn(net: Pick<Network, 'calendars'>, day: string): ReadonlySet<string> {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return new Set((net.calendars ?? []).filter((c) => !c.removed.includes(day) && (c.added.includes(day) || (c.days.includes(weekday) && day >= c.from && day <= c.to))).map((c) => c.id));
}
