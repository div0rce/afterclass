// @quad/core — transit: what the tab learns (docs/BUSES.md §4). Every stretch of road is timed every time a bus
// drives it. What is kept is how that compares with the timetable: once for the hour everywhere, for the stretch,
// for the stretch at that hour, and for that hour of that weekday in that part of the semester. An estimate starts
// at the timetable and leans on each of those as far as it has been seen, so a new stretch is sane on its first day
// and a busy one is exact after a few weeks.

/** A running average: how many times seen, the average, and how far from it a time usually falls. */
export interface Stat {
  readonly n: number;
  readonly mean: number;
  readonly dev: number;
}

/** The most one average remembers. Past it old weeks fade, so a road that changes is learned again. */
export const MEMORY = 80;
/** How many times something has to be seen to count as much as what was believed before. */
const TRUST = 6;

export function learn(stat: Stat | undefined, x: number): Stat {
  if (!stat) return { n: 1, mean: x, dev: 0.25 * Math.abs(x) };
  const n = Math.min(stat.n + 1, MEMORY);
  const gap = x - stat.mean;
  const mean = stat.mean + gap / n;
  return { n, mean, dev: Math.sqrt(Math.max(0, stat.dev ** 2 + (gap * (x - mean) - stat.dev ** 2) / n)) };
}

/** When something happened, as the tab files it: the part of the semester, the weekday and the hour. */
export interface Slot {
  readonly term: string;
  readonly weekday: number;
  readonly hour: number;
}

export type Paces = ReadonlyMap<string, Stat>;

export const stretch = (from: string, to: string): string => `${from}>${to}`;

/** The averages one timing feeds, the widest first. */
export const keysOf = (what: string, s: Slot): readonly string[] => [`*|${s.hour}`, what, `${what}|${s.hour}`, `${what}|${s.term}:${s.weekday}:${s.hour}`];

/** How a stretch runs at a time of the week against its timetable: 1.4 is two fifths slower. `seen` is how often the closest average was fed. */
export function usual(paces: Paces, what: string, slot: Slot): Stat {
  let mean = 1;
  let dev = 0.3;
  let seen = 0;
  for (const key of keysOf(what, slot)) {
    const s = paces.get(key);
    if (!s) continue;
    const w = s.n / (s.n + TRUST);
    mean += (s.mean - mean) * w;
    dev += (s.dev - dev) * w;
    seen = s.n;
  }
  return { n: seen, mean, dev: Math.max(0.05, dev) };
}

/** A timing worth learning from: a bus that took six times as long was parked, and one five times as fast was not on the road. */
export const fair = (ratio: number): boolean => ratio > 0.2 && ratio < 6;

/** How the last bus over a stretch compared with what is usual there. That is what traffic is right now. */
export interface Live {
  readonly ratio: number;
  readonly at: number;
}

const AGES = 20 * 60_000;
const AHEAD = 30 * 60_000;

/** What to multiply the usual time by for a bus that drives the stretch at `when`: a jam seen a minute ago counts, one seen an hour ago hardly does, and neither says much about later. */
export function traffic(live: Live | undefined, now: number, when: number): number {
  if (!live) return 1;
  return 1 + (live.ratio - 1) * Math.exp(-Math.max(0, now - live.at) / AGES) * Math.exp(-Math.max(0, when - now) / AHEAD);
}

/** The newest timing counts half, so one odd bus does not swing it. */
export const felt = (was: Live | undefined, ratio: number, at: number): Live => ({ ratio: was && at - was.at < AGES * 2 ? (was.ratio + ratio) / 2 : ratio, at });

/** Rain and snow slow every road about alike, so each is one average: how the roads run in it against how they usually do. */
export const skyKey = (sky: string): string => `sky|${sky}`;
const SKY_TRUST = 15;

/** What to multiply every stretch by in this weather: 1 until enough of it has been driven in. */
export function skyPace(paces: Paces, sky: string): number {
  const s = sky ? paces.get(skyKey(sky)) : undefined;
  return s ? 1 + ((s.mean - 1) * s.n) / (s.n + SKY_TRUST) : 1;
}
