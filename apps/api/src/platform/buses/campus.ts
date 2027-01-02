// apps/api — one campus's buses, held in memory and moved on every ten seconds (docs/BUSES.md §2 to §6). It asks the
// feed, takes in what riders on a bus send, learns from both and keeps one worked-out look ahead that every answer
// reads. What is stored is only the averages and the scores: no sighting, no rider and no ride is ever written down.
import { randomBytes } from 'node:crypto';
import { transit as t } from '@quad/core';
import type { BusScoreRow, PlatformRepository } from '@quad/db';
import type { BusSource } from '@quad/config/transit';
import { askLive, askSchedule, type Fetch } from './source.js';

const MIN = 60_000;
/** The schedule is asked for again this often, and after a failure this soon. */
const SCHEDULE_MS = 12 * 3_600_000;
const AGAIN_MS = 5 * MIN;
/** With no good answer for this long, the feed is taken to be down and the timetable and riders carry on alone. */
const DOWN_MS = 2 * MIN;
const STORE_MS = MIN;
/** An answer this old is worked out again. */
const FRESH_MS = 5000;

/** Guesses are marked this many minutes ahead (§4). */
const AHEAD = [5, 15] as const;
const CLOSE_S = 120;

/** How near a phone has to be to a bus to be on it, and how far before it is not. */
const ON_FEED_M = 150;
const ON_RIDER_M = 80;
const LEFT_M = 300;
const SAME_TIME_MS = 45_000;
/** Points off the bus in a row before the ride is over, and the silence that ends one. */
const MISSES = 3;
const SILENT_MS = 4 * MIN;
const MOST_RIDES = 5000;
export const POINTS_MAX = 20;

export interface Point {
  readonly at: t.LatLon;
  readonly seen: number;
  readonly heading?: number;
}

interface Ride {
  readonly lines: readonly string[];
  /** The name the bus gets while nobody else has one for it. Not the ride's own id, which only its phone knows. */
  readonly alone: string;
  bus: string;
  heard: number;
  misses: number;
}

export interface Deps {
  readonly tenantId: string;
  readonly zone: string;
  readonly source: BusSource;
  /** The campus's own drawing, until the feed's schedule replaces it. */
  readonly net: t.Network;
  readonly repo: Pick<PlatformRepository['buses'], 'paces' | 'savePaces' | 'addScores'>;
  readonly fetch: Fetch;
  readonly termAt: (now: number) => string;
  /** 'rain', 'snow' or ''. */
  readonly skyAt: (now: number) => string;
  readonly warn: (message: string, err: unknown) => void;
}

export interface Campus {
  readonly tenantId: string;
  readonly zone: string;
  readonly source: BusSource;
  readonly world: () => t.World;
  /** Changes whenever the map has to be asked for again. */
  readonly version: () => string;
  readonly alerts: () => readonly t.Alert[];
  /** Everything worked out, at most a few seconds old. The first one waits for the first look at the buses. */
  readonly outlook: (now: number) => Promise<t.Outlook>;
  readonly tick: (now: number) => Promise<void>;
  readonly store: (now: number, force?: boolean) => Promise<void>;
  readonly changed: () => void;
  readonly startRide: (line: string, now: number) => string | null;
  readonly ridePoints: (id: string, points: readonly Point[], now: number) => t.RideView | null;
  readonly endRide: (id: string) => void;
  readonly phonesOn: (bus: string) => number;
}

export function makeCampus(d: Deps): Campus {
  // Made-up buses teach nothing and are never scored: what they "drive" is the timetable itself.
  const real = d.source.kind !== 'rehearsal';
  let world = t.makeWorld(d.net, d.zone);
  let index: t.FeedIndex | null = null;
  let schedule = { version: 'own', askedAt: Number.NEGATIVE_INFINITY, wait: 0 };
  let alerts: readonly t.Alert[] = [];
  let goodAt = Number.NEGATIVE_INFINITY;
  let seen: t.Outlook | null = null;
  let first: Promise<void> | null = null;
  let loaded = false;
  let storedAt = Number.NEGATIVE_INFINITY;
  const dirty = new Map<string, t.Stat>();
  const scores = new Map<string, { -readonly [K in keyof BusScoreRow]: BusScoreRow[K] }>();
  const guesses = new Map<string, { readonly at: number; readonly ahead: number; readonly bus: string; readonly stop: string }>();
  const rides = new Map<string, Ride>();

  const phonesOn = (bus: string): number => [...rides.values()].reduce((n, r) => n + (r.bus === bus ? 1 : 0), 0);

  function take(s: t.Sighting): boolean {
    const was = world.buses.get(s.id);
    const got = t.observe(world, s.full === undefined && was?.full !== undefined ? { ...s, full: was.full } : s);
    if (!got) return false;
    if (!real) return true;
    for (const [k, v] of t.absorb(world, got)) dirty.set(k, v);
    for (const e of got) {
      if (e.kind !== 'reached') continue;
      const bus = world.buses.get(e.bus)!;
      if (bus.source === 'feed' && bus.full !== undefined) {
        for (const [k, v] of t.teach(world.paces, e.line, t.slotAt(world, e.at), bus.full, phonesOn(e.bus))) {
          world.paces.set(k, v);
          dirty.set(k, v);
        }
      }
      for (const ahead of AHEAD) {
        const key = `${e.bus}|${e.stop}|${ahead}`;
        const guess = guesses.get(key);
        if (!guess) continue;
        guesses.delete(key);
        const late = Math.round((e.at - guess.at) / 1000);
        const day = t.localOf(e.at, d.zone).day;
        const row = scores.get(`${day}|${ahead}`) ?? { day, ahead, n: 0, close: 0, offSecs: 0, lateSecs: 0 };
        scores.set(`${day}|${ahead}`, { ...row, n: row.n + 1, close: row.close + (Math.abs(late) <= CLOSE_S ? 1 : 0), offSecs: row.offSecs + Math.abs(late), lateSecs: row.lateSecs + late });
      }
    }
    return true;
  }

  function guess(o: t.Outlook): void {
    for (const ride of o.rides) {
      if (!ride.bus) continue;
      for (const c of ride.calls) {
        const ahead = AHEAD.find((a) => c.at - o.now > (a - 0.5) * MIN && c.at - o.now <= a * MIN);
        const key = `${ride.bus}|${c.stop}|${ahead}`;
        if (ahead && !guesses.has(key)) guesses.set(key, { at: c.at, ahead, bus: ride.bus, stop: c.stop });
      }
    }
    // One whose bus went home is no miss of ours: nobody can say when it would have come.
    for (const [k, g] of guesses) if (o.now > g.at + 30 * MIN) guesses.delete(k);
  }

  /** The feed's own stops, roads and times take the place of the drawing, and keep what was learned. */
  async function readSchedule(now: number): Promise<void> {
    if (d.source.kind !== 'feed' || now - schedule.askedAt < schedule.wait) return;
    schedule = { ...schedule, askedAt: now, wait: AGAIN_MS };
    try {
      const near = (at: t.LatLon): string | undefined => t.spotNear(d.net, at)?.zone;
      const { net, index: of } = t.readGtfs(await askSchedule(d.fetch, d.source.schedule, d.source.key), d.net.places, near);
      if (net.lines.length === 0) throw new Error('the schedule has no routes in it');
      const next = t.makeWorld(net, d.zone);
      next.paces = world.paces;
      next.term = world.term;
      next.sky = world.sky;
      const same = JSON.stringify(net.lines) === JSON.stringify(world.net.lines) && JSON.stringify(net.stops) === JSON.stringify(world.net.stops);
      for (const r of rides.values()) if (!r.lines.some((l) => next.tracks.has(l))) r.misses = MISSES;
      // Buses and breaks stay when only the days or times changed.
      if (same) for (const k of ['buses', 'breaks', 'said', 'live'] as const) for (const [id, v] of world[k]) (next[k] as Map<string, unknown>).set(id, v);
      world = next;
      index = of;
      schedule = { version: same ? schedule.version : now.toString(36), askedAt: now, wait: SCHEDULE_MS };
    } catch (err) {
      d.warn('the bus schedule could not be read', err);
    }
  }

  async function readLive(now: number): Promise<void> {
    if (d.source.kind !== 'feed' || !index) return;
    try {
      const { live, key } = d.source;
      const got = (await Promise.all(live.map((url) => askLive(d.fetch, url, key)))).map((buf) => t.readRealtime(buf, now));
      for (const b of got.flatMap((g) => g.buses)) {
        const line = index.trips.get(b.trip);
        const lines = line ? [line] : (index.routes.get(b.route) ?? []);
        if (lines.length > 0) take({ id: b.id, lines, at: b.at, seen: b.seen, source: 'feed', ...(b.full !== undefined ? { full: b.full } : {}), ...(b.heading !== undefined ? { heading: b.heading } : {}) });
      }
      alerts = got.flatMap((g) => g.alerts);
      goodAt = now;
    } catch (err) {
      d.warn('the live buses could not be read', err);
    }
  }

  async function step(now: number): Promise<void> {
    if (!loaded && real) {
      world.paces = new Map([...(await d.repo.paces(d.tenantId)), ...world.paces]);
      loaded = true;
    }
    world.term = d.termAt(now);
    world.sky = d.skyAt(now);
    await readSchedule(now);
    await readLive(now);
    if (!real) for (const s of t.rehearse(world, now)) take(s);
    world.whole = !real || now - goodAt < DOWN_MS;
    if (now - goodAt > 10 * MIN) alerts = [];
    for (const [id, r] of rides) if (now - r.heard > SILENT_MS) rides.delete(id);
    for (const [id, b] of world.buses) if (now - b.seen > t.GONE_MS) {
      world.buses.delete(id);
      world.breaks.delete(id);
    }
    const still = new Set(t.saidNow(world, now));
    for (const [k, b] of world.said) if (!still.has(b)) world.said.delete(k);
    seen = t.outlook(world, now);
    if (real) guess(seen);
  }

  return {
    tenantId: d.tenantId, zone: d.zone, source: d.source, phonesOn,
    world: () => world,
    version: () => schedule.version,
    alerts: () => alerts,
    changed: () => void (seen = null),
    tick: (now) => (first ??= step(now)).then(() => (seen?.now === now ? undefined : step(now))),
    async outlook(now) {
      await (first ??= step(now));
      if (!seen || now - seen.now > FRESH_MS || now < seen.now) seen = t.outlook(world, now);
      return seen;
    },
    async store(now, force = false) {
      if (!real || (!force && now - storedAt < STORE_MS)) return;
      storedAt = now;
      const paces = new Map(dirty);
      const rows = [...scores.values()];
      dirty.clear();
      scores.clear();
      try {
        if (paces.size > 0) await d.repo.savePaces(d.tenantId, paces);
        if (rows.length > 0) await d.repo.addScores(d.tenantId, rows);
      } catch (err) {
        // Newer averages win over the ones put back.
        for (const [k, v] of paces) if (!dirty.has(k)) dirty.set(k, v);
        d.warn('what the buses taught could not be stored', err);
      }
    },
    startRide(line, now) {
      const name = world.tracks.get(line)?.line.name;
      if (!name || rides.size >= MOST_RIDES) return null;
      const id = randomBytes(12).toString('base64url');
      const alone = `rider-${randomBytes(6).toString('base64url')}`;
      // The sign says "A"; whether that is the A going out or coming back is for the road to say.
      rides.set(id, { lines: world.net.lines.filter((l) => l.name === name).map((l) => l.id), alone, bus: alone, heard: now, misses: 0 });
      return id;
    },
    ridePoints(id, points, now) {
      const ride = rides.get(id);
      if (!ride) return null;
      ride.heard = now;
      for (const p of [...points].sort((a, b) => a.seen - b.seen)) {
        if (ride.bus !== ride.alone) {
          const bus = world.buses.get(ride.bus);
          // Apart from it: another bus, or off it. The next points say which.
          if (!bus || (Math.abs(bus.seen - p.seen) < SAME_TIME_MS && t.meters(bus.at, p.at) > LEFT_M)) ride.bus = ride.alone;
        }
        if (ride.bus === ride.alone) {
          const other = [...world.buses.values()]
            .filter((b) => b.id !== ride.alone && ride.lines.includes(b.line) && Math.abs(b.seen - p.seen) < SAME_TIME_MS)
            .map((b) => ({ b, gap: t.meters(b.at, p.at) }))
            .filter(({ b, gap }) => gap <= (b.source === 'feed' ? ON_FEED_M : ON_RIDER_M))
            .sort((x, y) => x.gap - y.gap)[0];
          // Somebody already has a name for this bus: two phones on one bus are one bus.
          if (other && phonesOn(ride.alone) <= 1) {
            world.buses.delete(ride.alone);
            ride.bus = other.b.id;
          }
        }
        const bus = world.buses.get(ride.bus);
        const on = take({ id: ride.bus, lines: bus ? [bus.line] : ride.lines, at: p.at, seen: p.seen, source: bus?.source ?? 'rider', ...(p.heading !== undefined ? { heading: p.heading } : {}) });
        ride.misses = on ? 0 : ride.misses + 1;
      }
      seen = null;
      const bus = world.buses.get(ride.bus);
      const off = ride.misses >= MISSES;
      if (off) rides.delete(id);
      return { id, line: bus?.line ?? ride.lines[0]!, bus: bus && t.shown(bus, now) ? bus.id : null, state: off ? 'off' : 'on' };
    },
    endRide(id) {
      const ride = rides.get(id);
      rides.delete(id);
      // With nobody left on it, a bus only riders could see is where it was for a while, and then gone.
      if (ride) seen = null;
    },
  };
}
