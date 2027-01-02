// @quad/core — transit: a class schedule (docs/BUSES.md §7), read from a calendar file or from any text that has the
// days, times and building in it: a copied page, or the words a phone read off a screenshot. What was read is always
// shown to the student before it is kept, so a line that can't be read is left out rather than guessed.
import type { Place } from './types.js';

export interface Meeting {
  readonly name: string;
  /** 0 is Sunday. */
  readonly days: readonly number[];
  /** Minutes after midnight. */
  readonly start: number;
  readonly end: number;
  /** The building, when it is one we know. Without it the class shows but there is no way there. */
  readonly place: string | null;
  readonly room: string;
}

export const MAX_MEETINGS = 24;
const NAME_MAX = 48;
const ROOM_MAX = 12;

const tidy = (s: string, max: number): string => s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** A schedule somebody sent, held to the shape and to buildings that exist. Null when it is not one. */
export function cleanMeetings(raw: unknown, places: readonly Place[]): Meeting[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_MEETINGS) return null;
  const known = new Set(places.filter((p) => p.kind === 'class').map((p) => p.id));
  const out: Meeting[] = [];
  for (const r of raw as readonly Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') return null;
    const { days, start, end } = r;
    const name = tidy(String(r['name'] ?? ''), NAME_MAX);
    if (!name || !Array.isArray(days) || days.length === 0 || days.length > 7 || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
    if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (end as number) > 1440 || (start as number) >= (end as number)) return null;
    const place = r['place'] ?? null;
    if (place !== null && !known.has(String(place))) return null;
    out.push({ name, days: [...new Set(days as number[])].sort(), start: start as number, end: end as number, place: place === null ? null : String(place), room: tidy(String(r['room'] ?? ''), ROOM_MAX) });
  }
  return out;
}

const WORDS: readonly (readonly [RegExp, number])[] = [[/^(sundays?|sun|su|u)$/i, 0], [/^(mondays?|mon|mo|m)$/i, 1], [/^(tuesdays?|tues?|tu|t)$/i, 2], [/^(wednesdays?|wed|we|w)$/i, 3], [/^(thursdays?|thurs?|thu|th|h|r)$/i, 4], [/^(fridays?|fri|fr|f)$/i, 5], [/^(saturdays?|sat|sa|s)$/i, 6]];
const dayWord = (w: string): number | undefined => WORDS.find(([re]) => re.test(w))?.[1];

/** The days a run of letters names: "MW", "TTh", "TH" (Rutgers writes Thursday as H), "M/W/F", "Mon Wed". */
function daysIn(text: string): number[] {
  const found = new Set<number>();
  for (const w of text.split(/[^A-Za-z]+/).filter(Boolean)) {
    const whole = dayWord(w);
    if (w.length > 2 && whole !== undefined) found.add(whole);
    else if (/^(TH|TTH)$/.test(w)) [2, 4].slice(w === 'TH' ? 1 : 0).forEach((d) => found.add(d));
    else if (/^(M|T|W|H|F|S|U|R|Th|Tu|We|Mo|Fr|Sa|Su){1,6}$/.test(w) && /^[A-Z]/.test(w)) for (const p of w.match(/Th|Tu|We|Mo|Fr|Sa|Su|[MTWHFSUR]/g)!) found.add(dayWord(p)!);
  }
  return [...found].sort();
}

const TIME = /(\d{1,2})[:.](\d{2})\s*([AaPp])?\.?\s*[Mm]?\.?\s*(?:-|–|—|to|until)\s*(\d{1,2})[:.](\d{2})\s*([AaPp])?\.?\s*[Mm]?/;

/** A printed time range in minutes. With only one half marked AM or PM the other follows it; with none, classes are between 8 AM and 10 PM. */
function timesIn(text: string): { start: number; end: number; rest: string } | null {
  const m = TIME.exec(text);
  if (!m) return null;
  const [, h1, m1, a1, h2, m2, a2] = m;
  if (Number(h1) > 23 || Number(h2) > 23 || Number(m1) > 59 || Number(m2) > 59) return null;
  const at = (h: string, min: string, half: string | undefined): number => (Number(h) % 12) * 60 + Number(min) + (half ? (/p/i.test(half) ? 720 : 0) : Number(h) > 12 ? 720 : Number(h) === 12 || Number(h) < 8 ? 720 : 0);
  const end = at(h2!, m2!, a2);
  let start = at(h1!, m1!, a1 ?? a2);
  if (!a1 && start >= end) start = at(h1!, m1!, /p/i.test(a2 ?? '') ? 'a' : undefined);
  if (start >= end || end - start > 6 * 60) return null;
  return { start, end, rest: text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length) };
}

/** The building a line names, by its code ("HLL 114", "ARC-103") or its whole name. */
function placeIn(text: string, places: readonly Place[]): { place: string; room: string } | null {
  const all = places.filter((p) => p.kind === 'class');
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,4})\s*[- ]\s*([A-Z]?\d{1,4}[A-Z]?)\b/g)) {
    const p = all.find((x) => x.codes?.includes(m[1]!));
    if (p) return { place: p.id, room: m[2]! };
  }
  const low = text.toLowerCase();
  const named = all.filter((p) => low.includes(p.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
  if (!named) return null;
  const after = text.slice(low.indexOf(named.name.toLowerCase()) + named.name.length);
  return { place: named.id, room: /\b(?:room|rm\.?|-)?\s*([A-Z]?\d{2,4}[A-Z]?)\b/i.exec(after)?.[1] ?? '' };
}

const NOT_A_NAME = /^(?:section|index|credits?|instructor|professor|campus|busch|livingston|college ave(?:nue)?|cook\/?douglass|lecture|recitation|lab|open|closed|online|days?|times?|room|building|total|schedule|status|registered|units?|[\d\s:.,/()-]+)\b[\s:]*[\w\d -]*$/i;

/** Every class in some text. A class is a line with a time range; its days, building and name are on that line or next to it. */
export function readSchedule(text: string, places: readonly Place[]): Meeting[] {
  const lines = text.slice(0, 20_000).split(/\r?\n/).map((l) => tidy(l, 200)).filter(Boolean);
  const out: Meeting[] = [];
  let name = '';
  lines.forEach((line, i) => {
    const t = timesIn(line);
    if (!t) {
      const words = line.replace(/\b\d{2}:\d{3}:\d{3}(?::\w+)?\b/g, '').trim();
      if (/[A-Za-z]{3}/.test(words) && !NOT_A_NAME.test(words) && daysIn(words).length === 0 && !placeIn(words, places)) name = words;
      return;
    }
    const near = [t.rest, lines[i - 1] ?? '', lines[i + 1] ?? ''].map((l, k) => (k > 0 && timesIn(l) ? '' : l));
    // Days are looked for before the time first: what follows it is where.
    const days = near.map((l, k) => daysIn(k === 0 ? line.slice(0, TIME.exec(line)!.index) : l)).find((d) => d.length > 0) ?? [];
    const where = near.map((l) => placeIn(l, places)).find(Boolean) ?? lines.slice(i + 1, i + 4).filter((l) => !timesIn(l)).map((l) => placeIn(l, places)).find(Boolean) ?? null;
    if (days.length === 0) return;
    const title = tidy(name || 'Class', NAME_MAX);
    const was = out.findIndex((m) => m.name === title && m.start === t.start && m.end === t.end && m.place === (where?.place ?? null));
    const meeting = { name: title, days, start: t.start, end: t.end, place: where?.place ?? null, room: where?.room ?? '' };
    if (was === -1) out.push(meeting);
    else out[was] = { ...meeting, days: [...new Set([...out[was]!.days, ...days])].sort() };
  });
  return out.slice(0, MAX_MEETINGS);
}

const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Every weekly class in a calendar file. Times are read as the campus's own clock, which is how schools export them. */
export function readIcs(text: string, places: readonly Place[], utcToLocal: (ms: number) => { readonly weekday: number; readonly minute: number }): Meeting[] {
  const lines = text.slice(0, 400_000).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out: Meeting[] = [];
  let event: Record<string, string> | null = null;
  const when = (v: string | undefined): { weekday: number; minute: number } | null => {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(v ?? '');
    if (!m) return null;
    const ms = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
    return m[7] ? utcToLocal(ms) : { weekday: new Date(ms).getUTCDay(), minute: +m[4]! * 60 + +m[5]! };
  };
  const plain = (v: string | undefined): string => (v ?? '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') event = {};
    else if (line === 'END:VEVENT' && event) {
      const from = when(event['DTSTART']);
      const to = when(event['DTEND']);
      const name = tidy(plain(event['SUMMARY']), NAME_MAX);
      if (from && to && name && from.minute < to.minute) {
        const by = /BYDAY=([A-Z,]+)/.exec(event['RRULE'] ?? '')?.[1]?.split(',').map((d) => ICS_DAYS.indexOf(d)).filter((d) => d >= 0);
        const where = placeIn(plain(event['LOCATION']), places);
        const days = by?.length ? by : [from.weekday];
        const same = out.findIndex((m) => m.name === name && m.start === from.minute && m.end === to.minute);
        const meeting = { name, days: [...new Set([...(out[same]?.days ?? []), ...days])].sort(), start: from.minute, end: to.minute, place: where?.place ?? null, room: where?.room ?? '' };
        if (same === -1) out.push(meeting);
        else out[same] = meeting;
      }
      event = null;
    } else if (event) {
      const at = line.indexOf(':');
      if (at > 0) event[line.slice(0, at).split(';')[0]!] = line.slice(at + 1);
    }
  }
  return out.slice(0, MAX_MEETINGS);
}

/** A class stays the next one until it has been going this long: late is still going. */
const STILL_GOING = 10;

/** The next class to go to today, by the campus clock. */
export function nextClass(meetings: readonly Meeting[], now: { readonly weekday: number; readonly minute: number }): Meeting | null {
  return meetings.filter((m) => m.days.includes(now.weekday) && m.start + STILL_GOING > now.minute).sort((a, b) => a.start - b.start)[0] ?? null;
}
