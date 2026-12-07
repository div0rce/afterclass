// apps/web — the words for a game's live line (docs/FRONTEND.md "Live line"): a real count of people
// here, or when people are asked to come. Pure, so the timezone and day-boundary cases are tested.
import type { platform } from '@quad/core';

/** Afterclass launches at Rutgers: the time zone used when the browser does not give one. */
export const CAMPUS_TZ = 'America/New_York';

export interface LiveLine {
  readonly text: string;
  /** The same in a few characters, for the game's LIVE light on a phone. */
  readonly short: string;
  /** Spoken in place of `text`, which is terse. */
  readonly label: string;
  /** A live window is on now: the card is lit. */
  readonly lit: boolean;
}

const tidy = (s: string): string => s.replace(/[  ]/g, ' ');

function parts(ms: number, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12', weekday: 'short', timeZoneName: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p['year']}-${p['month']}-${p['day']}`, hour: Number(p['hour']), minute: p['minute'] ?? '00', period: p['dayPeriod'] ?? '', weekday: p['weekday'] ?? '', zone: p['timeZoneName'] ?? '' };
}

/** "9", "9:30": the minutes only when there are some. */
const clock = (p: ReturnType<typeof parts>): string => (p.minute === '00' ? String(p.hour) : `${p.hour}:${p.minute}`);

/** "9–10 PM EST", "11 AM–1 PM EST". */
export function hourRange(startMs: number, endMs: number, timeZone: string): string {
  const a = parts(startMs, timeZone);
  const b = parts(endMs, timeZone);
  return tidy(a.period === b.period ? `${clock(a)}–${clock(b)} ${b.period} ${b.zone}` : `${clock(a)} ${a.period}–${clock(b)} ${b.period} ${b.zone}`);
}

/** "tonight", "today", "tomorrow" or "Sun": the start's day as seen from `now`, in `timeZone`. */
export function dayWord(startMs: number, now: number, timeZone: string): string {
  const start = parts(startMs, timeZone);
  const today = parts(now, timeZone).date;
  if (start.date === today) return start.period === 'PM' && start.hour !== 12 && start.hour >= 5 ? 'tonight' : 'today';
  // The next calendar date, not now + 24 hours: a daylight-saving day is 23 or 25 hours long.
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  if (start.date === `${next.getUTCFullYear()}-${next.getUTCMonth() + 1}-${next.getUTCDate()}`) return 'tomorrow';
  return start.weekday;
}

/**
 * What a game's card says. A count is shown only when the server sent one (at or above the game's
 * minimum); otherwise the next live window, else nothing at all.
 */
export function liveLine(game: platform.GameLive, now: number, timeZone: string): LiveLine | null {
  const w = game.window;
  const lit = !!w && Date.parse(w.startsAt) <= now && now < Date.parse(w.endsAt);
  if (game.here !== null) {
    const n = game.here;
    // During a calendar window the count says why people are here.
    const why = lit && w?.reason ? ` · ${w.reason}` : '';
    return { text: `${n} here now${why}`, short: `${n} here`, label: `${n} signed-in ${n === 1 ? 'player' : 'players'} here now${why}`, lit };
  }
  if (!w || Date.parse(w.endsAt) <= now) return null;
  if (lit) {
    const until = tidy(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric' }).format(new Date(w.endsAt))).replace(':00', '');
    if (w.reason) return { text: `${w.reason} now, till ${until}`, short: w.reasonShort ?? 'live hour', label: `${w.reason} on now, until ${until}`, lit };
    return { text: `Live hour now, till ${until}`, short: 'live hour', label: `Live hour on now, until ${until}`, lit };
  }
  const day = dayWord(Date.parse(w.startsAt), now, timeZone);
  const when = `${day} ${hourRange(Date.parse(w.startsAt), Date.parse(w.endsAt), timeZone)}`;
  const startClock = tidy(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric' }).format(new Date(w.startsAt))).replace(':00', '');
  const shortDay = day === 'tonight' || day === 'today' ? '' : day === 'tomorrow' ? 'tmrw ' : `${day} `;
  // A calendar window says why it is there: "Finals week study break, tonight 9–10 PM EST".
  if (w.reason) return { text: `${w.reason}, ${when}`, short: `next ${shortDay}${startClock}`, label: `Next live hour, ${w.reason.toLowerCase()}: ${when}`, lit };
  return { text: `Live ${when}`, short: `next ${shortDay}${startClock}`, label: `Next live hour: ${when}`, lit };
}

/** The viewer's own zone, else campus time. */
export function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || CAMPUS_TZ;
  } catch {
    return CAMPUS_TZ;
  }
}
