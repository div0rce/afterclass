// @quad/core — transit: every bus there is, and when it will be where (docs/BUSES.md §3 and §5). `observe` takes one
// sighting and says what it proves: which stops were reached when, how long a stretch took, whether a break is over.
// `outlook` follows every bus forward through its stops once, so each answer after that is a lookup.
import { dayBefore, everyAt, instant, localOf, runningOn } from './clock.js';
import { bearing, headingAt, lay, locate, walkSecs, type Track } from './geo.js';
import { skyPace, stretch, traffic, usual, type Live, type Paces, type Slot, type Stat } from './pace.js';
import type { LatLon, Network, Sighting, Stop } from './types.js';

export interface Bus {
  readonly id: string;
  readonly line: string;
  readonly at: LatLon;
  readonly along: number;
  readonly seen: number;
  readonly source: 'feed' | 'rider';
  readonly full?: number;
  /** Where and since when it has not really moved. */
  readonly rest: { readonly at: LatLon; readonly since: number };
  /** When it passed its last stop, and which: what the next timing starts from. */
  readonly last?: { readonly i: number; readonly at: number };
  /** Meters it has been seen to move. A rider's bus shows only after it has driven some of its line. */
  readonly moved: number;
  /** Whether it is known which way it is driving, on a road its line drives both ways. */
  readonly sure: boolean;
}

/** Somebody said this bus is on break. */
export interface Break {
  readonly reportedAt: number;
}

/** Somebody at a stop said the bus there is on break, and nothing tracks it. It is believed for a while, not until it moves. */
export interface Said {
  readonly line: string;
  readonly stop: string;
  readonly since: number;
  /** The last time anybody said so. */
  readonly again: number;
}

export interface World {
  readonly net: Network;
  readonly zone: string;
  readonly stops: ReadonlyMap<string, Stop>;
  readonly tracks: ReadonlyMap<string, Track>;
  /** Stops a transfer can walk between, with the seconds. */
  readonly near: ReadonlyMap<string, readonly (readonly [string, number])[]>;
  readonly buses: Map<string, Bus>;
  readonly breaks: Map<string, Break>;
  /** By line and stop. */
  readonly said: Map<string, Said>;
  readonly live: Map<string, Live>;
  paces: Map<string, Stat>;
  /** The source sees every bus, so a line with none on the road is not running. */
  whole: boolean;
  term: string;
  /** 'rain' or 'snow' while it falls, '' otherwise. */
  sky: string;
}

const NEAR_SECS = 240;

export function makeWorld(net: Network, zone: string): World {
  const stops = new Map(net.stops.map((s) => [s.id, s]));
  const near = new Map(net.stops.map((s) => [s.id, net.stops.filter((o) => o.id !== s.id).map((o) => [o.id, walkSecs(s.at, o.at)] as const).filter(([, w]) => w <= NEAR_SECS)]));
  return { net, zone, stops, near, tracks: new Map(net.lines.map((l) => [l.id, lay(l, stops)])), buses: new Map(), breaks: new Map(), said: new Map(), live: new Map(), paces: new Map(), whole: false, term: 'class', sky: '' };
}

export const slotAt = (w: Pick<World, 'zone' | 'term'>, ms: number): Slot => {
  const l = localOf(ms, w.zone);
  return { term: w.term, weekday: l.weekday, hour: Math.floor(l.minute / 60) };
};

/** A bus farther than this from a line's road is not on it. */
const OFF_ROAD_M = 90;
const OFF_ROUGH_M = 350;
/** Within this of where it stood, a bus has not moved: a parked phone's fix wanders. */
export const STILL_M = 60;
/** At a stop, or just short of it. */
const AT_STOP_M = 40;
const TOP_MPS = 32;
/** A sighting older than this says nothing about now (the age GTFS Realtime asks feeds to stay under). */
export const STALE_MS = 90_000;
/** Then the bus is gone. */
export const GONE_MS = 4 * 60_000;
/** A reported bus has to have stood this long; one nobody reported is taken to be resting after this long. */
export const REPORT_STILL_MS = 60_000;
export const ASSUME_MS = 6 * 60_000;
/** A rider's bus is shown once it has driven this far along its line. */
export const PROVEN_M = 250;

export type Seen =
  | { readonly kind: 'reached'; readonly line: string; readonly stop: string; readonly bus: string; readonly at: number }
  | { readonly kind: 'timed'; readonly what: string; readonly secs: number; readonly base: number; readonly at: number }
  | { readonly kind: 'rested'; readonly secs: number; readonly at: number };

/** Take one sighting in. Null when the bus is on none of its lines' roads. */
export function observe(w: World, s: Sighting): readonly Seen[] | null {
  const was = w.buses.get(s.id);
  if (was && s.seen <= was.seen) return [];
  // Which way it is going: as the source says, or as it has really moved since it last stood.
  const gone = was && walkedFrom(was.rest.at, s.at) >= 30 ? was.rest.at : was && walkedFrom(was.at, s.at) >= 30 ? was.at : null;
  const going = gone ? bearing(gone, s.at) : s.heading;
  const tried = s.lines.flatMap((id) => {
    const track = w.tracks.get(id);
    const hit = track && locate(track, s.at, was?.line === id ? was.along : undefined, going);
    return track && hit && hit.off <= (w.net.rough ? OFF_ROUGH_M : OFF_ROAD_M) ? [{ track, ...hit }] : [];
  });
  // It stays on the line it was on while that still fits.
  const on = tried.find((t) => t.track.line.id === was?.line) ?? tried.sort((a, b) => a.off - b.off)[0];
  if (!on) return null;
  const { track } = on;
  const fresh = (): void => void w.buses.set(s.id, { id: s.id, line: track.line.id, at: s.at, along: on.along, seen: s.seen, source: s.source, ...(s.full !== undefined ? { full: s.full } : {}), rest: { at: s.at, since: s.seen }, moved: 0, sure: on.sure });
  const secs = was ? (s.seen - was.seen) / 1000 : 0;
  if (!was || was.line !== track.line.id || secs > GONE_MS / 1000) {
    fresh();
    return [];
  }
  let step = on.along - was.along;
  if (track.line.loop) step = ((step % track.length) + track.length) % track.length;
  // Backwards on a loop is almost a whole lap forward: a shaky fix, and it stays where it was.
  if (track.line.loop ? step > track.length - 300 : step < 0) step = 0;
  // It turns out to be on the other side of the road: start again from there, with nothing timed.
  if (!was.sure && on.sure && step > 300) {
    fresh();
    return [];
  }
  if (step / Math.max(1, secs) > TOP_MPS) {
    fresh();
    return [];
  }
  const out: Seen[] = [];
  const stood = walkedFrom(was.rest.at, s.at) <= STILL_M;
  let rest = was.rest;
  if (!stood) {
    const resting = restingSince(w, was, s.seen) !== null;
    if (resting) out.push({ kind: 'rested', secs: Math.round((was.seen - was.rest.since) / 1000), at: s.seen });
    w.breaks.delete(s.id);
    // A bus nobody could see until a rider got on: standing where one was said to be resting, and off it goes.
    if (was.seen - was.rest.since >= REPORT_STILL_MS) for (const [k, b] of w.said) if (b.line === was.line && walkedFrom(w.stops.get(b.stop)!.at, was.rest.at) <= AT_STOP_M + STILL_M) w.said.delete(k);
    rest = { at: s.at, since: s.seen };
  }
  const broke = out.length > 0;
  let last = broke ? undefined : was.last;
  const n = track.stops.length;
  for (let i = 0; i < n; i++) {
    let gap = track.stops[i]! - was.along;
    if (track.line.loop) gap = ((gap % track.length) + track.length) % track.length;
    // At along 0 a loop's first stop is one lap ahead, not under the wheels.
    if (gap <= 0 || gap > step) continue;
    const at = Math.round(was.seen + (gap / step) * (s.seen - was.seen));
    out.push({ kind: 'reached', line: track.line.id, stop: track.line.stops[i]!, bus: s.id, at });
    const before = track.line.loop ? (i + n - 1) % n : i - 1;
    if (last && last.i === before && before >= 0) {
      out.push({ kind: 'timed', what: stretch(track.line.stops[before]!, track.line.stops[i]!), secs: (at - last.at) / 1000, base: track.line.secs[before]!, at });
    }
    last = { i, at };
  }
  w.buses.set(s.id, {
    id: s.id, line: track.line.id, at: s.at, along: (was.along + step) % (track.length || 1), seen: s.seen, source: s.source,
    ...(s.full !== undefined ? { full: s.full } : {}), rest, ...(last ? { last } : {}), moved: was.moved + step, sure: was.sure || on.sure,
  });
  return out;
}

const walkedFrom = (a: LatLon, b: LatLon): number => Math.hypot((a[0] - b[0]) * 111_195, (a[1] - b[1]) * 111_195 * Math.cos((a[0] * Math.PI) / 180));

/** Since when a bus has been on break, or null. A report needs it to be standing; without one it has to have stood far longer. */
export function restingSince(w: Pick<World, 'breaks'>, bus: Bus, now: number): number | null {
  const stood = now - bus.rest.since;
  if (w.breaks.has(bus.id) && stood >= REPORT_STILL_MS) return bus.rest.since;
  return stood >= ASSUME_MS ? bus.rest.since : null;
}

/** How long a break nothing tracks is believed after the last person who saw it, and at the most. */
export const SAID_MS = 12 * 60_000;
const SAID_MOST_MS = 40 * 60_000;

/** Somebody at a stop says this line's bus is resting there. False when the line does not go from there. */
export function sayBreak(w: World, line: string, stop: string, now: number): boolean {
  const l = w.tracks.get(line)?.line;
  const i = l ? l.stops.indexOf(stop) : -1;
  if (!l || i === -1 || (!l.loop && i === l.stops.length - 1)) return false;
  const key = `${line}|${stop}`;
  const was = w.said.get(key);
  w.said.set(key, { line, stop, since: was && now - was.again <= SAID_MS ? was.since : now, again: now });
  return true;
}

/** The breaks still believed, for one line or all. */
export const saidNow = (w: Pick<World, 'said'>, now: number, line?: string): readonly Said[] =>
  [...w.said.values()].filter((b) => (line === undefined || b.line === line) && now - b.again <= SAID_MS && now - b.since <= SAID_MOST_MS);

/** How long a break lasts when none has been timed yet. */
const BREAK_SECS = 12 * 60;

/** Seconds until a resting bus moves, and how unsure that is. The longer past the usual it has stood, the less is known. */
export function restLeft(paces: Paces, stoodSecs: number): { readonly secs: number; readonly dev: number } {
  const s = paces.get('rest');
  const usualSecs = s && s.n >= 5 ? s.mean : BREAK_SECS;
  const dev = s && s.n >= 5 ? Math.max(90, s.dev) : 240;
  return { secs: Math.max(180, usualSecs - stoodSecs), dev };
}

/** One stop of a bus to come. `at` is when it gets there and `leave` when it goes: they differ only where it is resting. */
export interface Call {
  readonly stop: string;
  readonly at: number;
  readonly leave: number;
  /** How far off that usually is, in milliseconds. */
  readonly dev: number;
}

export interface Ride {
  readonly line: string;
  /** The bus, when there is one to see. */
  readonly bus: string | null;
  /** live: the feed's. rider: somebody is on it. table: a printed time. about: it runs every so often. */
  readonly kind: 'live' | 'rider' | 'table' | 'about';
  readonly calls: readonly Call[];
}

export const HORIZON_MS = 95 * 60_000;

/** How long a stretch will take a bus that starts it at `when`. */
function takes(w: World, line: string, i: number, now: number, when: number): { ms: number; dev: number } {
  const { line: l } = w.tracks.get(line)!;
  const what = stretch(l.stops[i]!, l.stops[(i + 1) % l.stops.length]!);
  const u = usual(w.paces, what, slotAt(w, when));
  const ms = l.secs[i]! * 1000 * u.mean * skyPace(w.paces, w.sky) * traffic(w.live.get(what), now, when);
  return { ms, dev: l.secs[i]! * 1000 * u.dev };
}

/** The calls from stop `i` on, given when it gets there. Errors on separate stretches partly cancel. */
function follow(w: World, line: string, i: number, at: number, leave: number, dev: number, now: number, until: number): Call[] {
  const l = w.tracks.get(line)!.line;
  const out: Call[] = [{ stop: l.stops[i]!, at, leave, dev }];
  let t = leave;
  let spread = dev;
  for (let k = i; l.loop || k + 1 < l.stops.length; k = (k + 1) % l.stops.length) {
    const leg = takes(w, line, k, now, t);
    t += leg.ms;
    spread = Math.hypot(spread, leg.dev);
    if (t > until) break;
    out.push({ stop: l.stops[(k + 1) % l.stops.length]!, at: Math.round(t), leave: Math.round(t), dev: Math.round(spread) });
  }
  return out;
}

/** A bus followed forward from where it was last seen. */
function ahead(w: World, bus: Bus, now: number): Ride {
  const track = w.tracks.get(bus.line)!;
  const n = track.stops.length;
  const ride = (calls: readonly Call[]): Ride => ({ line: bus.line, bus: bus.id, kind: bus.source === 'feed' ? 'live' : 'rider', calls });
  const since = restingSince(w, bus, now);
  const wait = since === null ? { secs: 0, dev: 0 } : restLeft(w.paces, (now - since) / 1000);
  const go = now + wait.secs * 1000;
  // Standing at a stop, it is there now and can be boarded until it goes.
  const here = track.stops.findIndex((m) => {
    const d = Math.abs(m - bus.along);
    return Math.min(d, track.line.loop ? track.length - d : d) <= AT_STOP_M;
  });
  if (here !== -1 && now - bus.rest.since >= 10_000) return ride(follow(w, bus.line, here, now, since === null ? now + 15_000 : go, wait.dev * 1000, now, now + HORIZON_MS));
  let next = -1;
  let gap = Infinity;
  for (let i = 0; i < n; i++) {
    let d = track.stops[i]! - bus.along;
    if (track.line.loop) d = ((d % track.length) + track.length) % track.length;
    if (d > 0 && d < gap) [next, gap] = [i, d];
  }
  if (next === -1) return ride([]);
  const from = track.line.loop ? (next + n - 1) % n : next - 1;
  if (from < 0) return ride(follow(w, bus.line, next, now, now, 30_000, now, now + HORIZON_MS));
  const leg = takes(w, bus.line, from, now, go);
  const span = ((track.stops[next]! - track.stops[from]! + track.length) % track.length) || track.length;
  const part = Math.min(1, gap / span);
  // Where it was seen is already some seconds old, and it kept driving.
  const at = Math.max(now, (since === null ? bus.seen : go) + leg.ms * part);
  return ride(follow(w, bus.line, next, Math.round(at), Math.round(at), Math.hypot(wait.dev * 1000, leg.dev * part, 15_000), now, now + HORIZON_MS));
}

/** Everything that will stop anywhere, worked out at one moment. */
export interface Outlook {
  readonly now: number;
  readonly world: World;
  readonly rides: readonly Ride[];
  /** By stop: which ride calls there and where in its calls, soonest first. */
  readonly at: ReadonlyMap<string, readonly { readonly ride: Ride; readonly k: number }[]>;
}

/** Whether a bus is shown: seen lately, and a rider's only once it has really driven its line. */
export const shown = (bus: Bus, now: number): boolean => now - bus.seen <= GONE_MS && (bus.source === 'feed' || bus.moved >= PROVEN_M);

export function outlook(w: World, now: number): Outlook {
  const rides: Ride[] = [];
  const running = new Set<string>();
  for (const bus of w.buses.values()) {
    if (!shown(bus, now)) continue;
    // Until it is known which way it drives, it is on the map and in no answer.
    if (bus.sure) rides.push(ahead(w, bus, now));
    running.add(bus.line);
  }
  for (const b of saidNow(w, now)) {
    const left = restLeft(w.paces, (now - b.since) / 1000);
    rides.push({ line: b.line, bus: null, kind: 'about', calls: follow(w, b.line, w.tracks.get(b.line)!.line.stops.indexOf(b.stop), now, now + left.secs * 1000, left.dev * 1000, now, now + HORIZON_MS) });
  }
  // Printed times fill in for lines nobody can see a bus on.
  const today = localOf(now, w.zone).day;
  const nets = w.net.trips ?? [];
  if (nets.length > 0) {
    for (const day of [dayBefore(today), today]) {
      const on = runningOn(w.net, day);
      const zero = instant(day, 0, w.zone);
      for (const t of nets) {
        if (!on.has(t.service) || running.has(t.line)) continue;
        const start = zero + t.start * 1000;
        if (start > now + HORIZON_MS || start < now - 2 * HORIZON_MS) continue;
        const calls = tableCalls(w, t.line, start).filter((c) => c.leave >= now - 60_000);
        if (calls.length > 0) rides.push({ line: t.line, bus: null, kind: 'table', calls });
      }
    }
  }
  const at = new Map<string, { ride: Ride; k: number }[]>();
  for (const ride of rides) ride.calls.forEach((c, k) => void (at.get(c.stop) ?? at.set(c.stop, []).get(c.stop)!).push({ ride, k }));
  for (const list of at.values()) list.sort((a, b) => a.ride.calls[a.k]!.leave - b.ride.calls[b.k]!.leave);
  return { now, world: w, rides, at };
}

/** One printed run, at the timetable's own pace. */
function tableCalls(w: World, line: string, start: number): Call[] {
  const l = w.tracks.get(line)!.line;
  let t = start;
  const last = l.loop ? l.stops.length : l.stops.length - 1;
  const out: Call[] = [];
  for (let i = 0; i <= last; i++) {
    out.push({ stop: l.stops[i % l.stops.length]!, at: t, leave: t, dev: 120_000 });
    t += (l.secs[i] ?? 0) * 1000;
  }
  return out;
}

/**
 * The next of a line that only runs "about every 10 minutes", for somebody at the stop from `ready`: half
 * that wait is the fair guess. Used where no bus can be seen: later than any can be followed, or with no feed.
 */
export function about(o: Outlook, stop: string, ready: number): readonly { readonly ride: Ride; readonly k: 0 }[] {
  const w = o.world;
  const out: { ride: Ride; k: 0 }[] = [];
  for (const l of w.net.lines) {
    if (!l.service) continue;
    const i = l.stops.indexOf(stop);
    if (i === -1 || (!l.loop && i === l.stops.length - 1)) continue;
    // Where every bus is seen, the next hour is what is on the road and nothing else.
    if (w.whole && ready < o.now + HORIZON_MS / 2) continue;
    const every = everyAt(l.service, ready, w.zone);
    if (every === null) continue;
    // With the bus that is due standing still, the wait is for the one after it.
    const leave = ready + every * (saidNow(w, o.now, l.id).length > 0 ? 60_000 : 30_000);
    out.push({ k: 0, ride: { line: l.id, bus: null, kind: 'about', calls: follow(w, l.id, i, leave, leave, every * 60_000 * 0.29, o.now, leave + HORIZON_MS) } });
  }
  return out;
}

/** A bus as the map draws it. */
export const facing = (w: World, bus: Bus): number => headingAt(w.tracks.get(bus.line)!, bus.along);
