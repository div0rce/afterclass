// @quad/core — transit: wait, take the other bus, or change buses (docs/BUSES.md §5). Every way is scored by when a
// student would really get there: the walk, the wait, and for a change the chance that the second bus is missed and what
// happens then. So "the F, then the A or H" wins only when it is faster on average, not when everything goes right.
import { walkSecs } from './geo.js';
import { about, type Call, type Outlook, type Ride } from './world.js';

/** A stop and the seconds it takes to walk there (or from there to the door). */
export interface Foot {
  readonly stop: string;
  readonly secs: number;
}

export interface Leg {
  readonly line: string;
  /** Lines that do just as well from here: "the A or H". The first is `line`. */
  readonly or: readonly string[];
  readonly bus: string | null;
  readonly kind: Ride['kind'];
  readonly on: string;
  readonly off: string;
  /** When it leaves `on` and reaches `off`. */
  readonly leaves: number;
  readonly arrives: number;
}

export interface Way {
  readonly legs: readonly Leg[];
  /** When to walk out of the door. */
  readonly leave: number;
  /** When you are there: on average, and nine times in ten at the latest. */
  readonly arrive: number;
  readonly late: number;
  /** Seconds on foot before the first bus and after the last. */
  readonly walk: readonly [number, number];
  /** The chance the change is made, 1 without one. */
  readonly makes: number;
}

export interface Question {
  readonly from: readonly Foot[];
  readonly to: readonly Foot[];
  readonly at: number;
}

/** Be at the stop this long before the bus. */
const CUSHION_MS = 45_000;
/** A change has to win by this much: it is more work, and it can go wrong. */
const CHANGE_COSTS_MS = 90_000;
/** Nobody is told to walk instead of ride to save less than this. */
const WALK_COSTS_MS = 5 * 60_000;
/** Two buses this close are as good as each other. */
const AS_GOOD_MS = 4 * 60_000;
/** Nobody is sent for a bus they have less than an even chance of catching. */
const CATCH = 0.5;

/** The chance that a normal thing with this spread is above zero by `gap`. */
export function chance(gap: number, dev: number): number {
  const z = gap / Math.max(1, dev);
  // Logistic stand-in for the normal curve, within a percent of it.
  return 1 / (1 + Math.exp(-1.702 * z));
}

interface Hop {
  readonly ride: Ride;
  readonly on: Call;
  readonly off: Call;
  /** At the door. */
  readonly arrive: number;
  readonly foot: number;
}

/** Everything leaving `stop` from about `ready` that calls somewhere in `to`. */
function hops(o: Outlook, stop: string, ready: number, slack: number, to: ReadonlyMap<string, number>): Hop[] {
  const out: Hop[] = [];
  const take = (ride: Ride, k: number): void => {
    const on = ride.calls[k]!;
    if (on.leave < ready - slack) return;
    let best: Hop | null = null;
    for (let j = k + 1; j < ride.calls.length; j++) {
      const off = ride.calls[j]!;
      if (off.stop === stop) break; // a whole loop back to where it began
      const foot = to.get(off.stop);
      if (foot === undefined) continue;
      const arrive = off.at + foot * 1000;
      if (!best || arrive < best.arrive) best = { ride, on, off, arrive, foot };
    }
    if (best) out.push(best);
  };
  for (const { ride, k } of o.at.get(stop) ?? []) take(ride, k);
  for (const { ride, k } of about(o, stop, ready)) take(ride, k);
  return out.sort((a, b) => a.arrive - b.arrive);
}

interface Onward {
  readonly first: Hop;
  readonly or: readonly string[];
  readonly walk: number;
  readonly arrive: number;
  readonly late: number;
  readonly makes: number;
}

/** What getting off at `stop` leads to: whichever bus comes, taken in turn, each with the chance of catching it. */
function onward(o: Outlook, stop: string, at: number, dev: number, to: ReadonlyMap<string, number>, not: string): Onward | null {
  const all = [[stop, 0] as const, ...(o.world.near.get(stop) ?? [])].flatMap(([s, walk]) =>
    hops(o, s, at + walk * 1000, 2 * dev + 60_000, to).filter((h) => h.ride.line !== not).map((h) => ({ h, walk, p: chance(h.on.leave - at - walk * 1000 - 20_000, Math.hypot(dev, h.on.dev)) })),
  ).filter((c) => c.p > 0.05).sort((a, b) => a.h.arrive - b.h.arrive);
  const pick = all.find((c) => c.p >= CATCH);
  if (!pick) return null;
  let left = 1;
  let sum = 0;
  let late = 0;
  let end = 0;
  for (const c of all) {
    // The next bus of a line is not caught because the one before was missed by luck alone: it is later, so it is likelier.
    sum += left * c.p * c.h.arrive;
    left *= 1 - c.p;
    end = c.h.arrive;
    if (late === 0 && left <= 0.1) late = c.h.arrive + c.h.off.dev;
    if (left < 0.02) break;
  }
  // Nothing more can be seen after the last one: a missed bus then costs about a quarter of an hour.
  sum += left * (end + 15 * 60_000);
  if (late === 0) late = end + 15 * 60_000;
  const or = [...new Set(all.filter((c) => c.p >= CATCH && c.h.arrive <= pick.h.arrive + AS_GOOD_MS).map((c) => c.h.ride.line))];
  return { first: pick.h, or: [pick.h.ride.line, ...or.filter((l) => l !== pick.h.ride.line)], walk: pick.walk, arrive: sum, late, makes: pick.p };
}

const legOf = (h: Hop, or: readonly string[]): Leg => ({ line: h.ride.line, or, bus: h.ride.bus, kind: h.ride.kind, on: h.on.stop, off: h.off.stop, leaves: h.on.leave, arrives: h.off.at });

/** The longest walk offered as a way there. */
const WALKABLE_S = 25 * 60;
const FAR_BEHIND_MS = 25 * 60_000;

/** Seconds to walk the whole way: to a stop near here, across to one near there, and on. */
function footing(o: Outlook, q: Question): number {
  let best = Infinity;
  for (const f of q.from) for (const t of q.to) {
    const a = o.world.stops.get(f.stop);
    const b = o.world.stops.get(t.stop);
    // The detour by both stops is a little longer than going straight, so a fifth of it comes off.
    if (a && b) best = Math.min(best, Math.round((f.secs + walkSecs(a.at, b.at) + t.secs) * 0.8));
  }
  return best;
}

/** The ways there, best first. At most one for each set of buses. */
export function plan(o: Outlook, q: Question, most = 4): readonly Way[] {
  const to = new Map<string, number>();
  for (const f of q.to) to.set(f.stop, Math.min(f.secs, to.get(f.stop) ?? Infinity));
  const found = new Map<string, Way & { readonly score: number }>();
  const keep = (key: string, way: Way): void => {
    const score = way.arrive + (way.legs.length > 1 ? CHANGE_COSTS_MS : way.legs.length === 0 ? WALK_COSTS_MS : 0);
    const was = found.get(key);
    if (!was || score < was.score) found.set(key, { ...way, score });
  };
  const memo = new Map<string, Onward | null>();
  for (const f of q.from) {
    const ready = q.at + f.secs * 1000;
    const begin = (c: Call): number => Math.max(q.at, c.leave - Math.min(c.dev * 0.6, 120_000) - CUSHION_MS - f.secs * 1000);
    const direct = hops(o, f.stop, ready, 0, to);
    for (const h of direct) {
      const p = chance(h.on.leave - ready + 15_000, h.on.dev);
      if (p < CATCH) continue;
      const again = direct.find((x) => x !== h && x.ride.line === h.ride.line && x.on.leave > h.on.leave)?.arrive ?? h.arrive + 15 * 60_000;
      const arrive = p * h.arrive + (1 - p) * again;
      keep(`${h.ride.line}`, { legs: [legOf(h, [h.ride.line])], leave: begin(h.on), arrive, late: p < 0.9 ? Math.max(again, h.arrive + h.off.dev) : h.arrive + 1.28 * h.off.dev, walk: [f.secs, h.foot], makes: 1 });
    }
    const first = [...(o.at.get(f.stop) ?? []), ...about(o, f.stop, ready)];
    // The soonest two of each line are enough to change from: a later one only ever gets there later.
    const used = new Map<string, number>();
    for (const { ride, k } of first) {
      const on = ride.calls[k]!;
      if (on.leave < ready || chance(on.leave - ready + 15_000, on.dev) < CATCH) continue;
      const n = used.get(ride.line) ?? 0;
      if (n >= 2) continue;
      used.set(ride.line, n + 1);
      for (let j = k + 1; j < ride.calls.length; j++) {
        const off = ride.calls[j]!;
        if (off.stop === f.stop) break;
        if (to.has(off.stop)) continue;
        const id = `${off.stop} ${Math.round(off.at / 30_000)} ${Math.round(off.dev / 20_000)} ${ride.line}`;
        let next = memo.get(id);
        if (next === undefined) memo.set(id, (next = onward(o, off.stop, off.at, off.dev, to, ride.line)));
        if (!next) continue;
        keep(`${ride.line}>${[...next.or].sort().join('/')}`, {
          legs: [{ line: ride.line, or: [ride.line], bus: ride.bus, kind: ride.kind, on: f.stop, off: off.stop, leaves: on.leave, arrives: off.at }, legOf(next.first, next.or)],
          leave: begin(on), arrive: next.arrive, late: next.late, walk: [f.secs, next.first.foot], makes: next.makes,
        });
      }
    }
  }
  const onFoot = footing(o, q);
  if (onFoot <= WALKABLE_S) keep('walk', { legs: [], leave: q.at, arrive: q.at + onFoot * 1000, late: q.at + onFoot * 1100, walk: [onFoot, 0], makes: 1 });
  // A bus that gets there long after walking is not a way there, and neither is a walk past most of it.
  const all = [...found.values()].filter((w) => w.legs.length === 0 || (w.arrive < q.at + onFoot * 1000 + 2 * WALK_COSTS_MS && w.walk[0] + w.walk[1] < onFoot * 0.8)).sort((a, b) => a.score - b.score);
  const out: Way[] = [];
  for (const { legs, leave, arrive, late, walk, makes } of all) {
    const way: Way = { legs, leave, arrive, late, walk, makes };
    // A change that starts with a bus already on the list and gets there no sooner says nothing new.
    if (way.legs.length > 1 && out.some((w) => w.legs[0]?.line === way.legs[0]!.line && w.arrive <= way.arrive)) continue;
    // Nor does changing to the very line already on the list, or a way that comes in far behind.
    const last = way.legs[1];
    if (last && out.some((w) => w.legs.length === 1 && ((last.bus !== null && w.legs[0]!.bus === last.bus) || last.or.includes(w.legs[0]!.line)) && w.arrive <= way.arrive)) continue;
    if (out[0] && arrive > out[0].arrive + FAR_BEHIND_MS) continue;
    out.push(way);
    if (out.length === most) break;
  }
  return out;
}

const STEP_MS = 3 * 60_000;
const EARLIEST_MS = 100 * 60_000;
/** In your seat this long before it starts. */
export const SEATED_MS = 2 * 60_000;

/** The latest you can leave and still be on time nine days in ten. `late` is by how much you will not be, when it is too late for that. */
export function arriveBy(o: Outlook, q: Omit<Question, 'at'>, now: number, by: number): { readonly way: Way; readonly late: number } | null {
  const goal = by - SEATED_MS;
  let best: Way | null = null;
  for (let at = goal - STEP_MS; at >= Math.max(now, goal - EARLIEST_MS); at -= STEP_MS) {
    for (const way of plan(o, { ...q, at })) if (way.late <= goal && (!best || way.leave > best.leave)) best = way;
    if (best && at < best.leave - 2 * STEP_MS) break;
  }
  if (!best) {
    const nowWays = plan(o, { ...q, at: now });
    const way = nowWays.find((w) => w.late <= goal) ?? nowWays[0];
    if (!way) return null;
    return { way, late: way.arrive > by ? Math.round((way.arrive - by) / 1000) : 0 };
  }
  return { way: best, late: 0 };
}
