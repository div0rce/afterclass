// apps/api — the buses as the app is sent them (docs/BUSES.md §5, shapes in @quad/core transit/wire.ts). Nothing here
// stores or fetches: one look ahead and one question in, one answer out.
import { transit as t } from '@quad/core';
import type { EtaTrip } from '@quad/db';
import type { Campus } from './campus.js';

const MIN = 60_000;
/** Classes are planned for this far ahead; before that the app only says which one is next. */
const PLAN_AHEAD_MS = 90 * MIN;
const DUE_MAX = 8;
/** Stops somebody would walk to from a building. */
const WALK_TO_S = 12 * 60;
const STOPS_MAX = 4;

const iso = (ms: number): string => new Date(ms).toISOString();
const signOf = (w: t.World, line: string): t.Sign => {
  const { id, name, color, ink } = w.tracks.get(line)!.line;
  return { line: id, name, color, ink };
};
/** One sign for each name: the A going out and the A coming back read the same on the front of the bus. */
const signsOf = (w: t.World, lines: readonly string[]): t.Sign[] => {
  const all = lines.map((l) => signOf(w, l));
  return all.filter((s, i) => all.findIndex((x) => x.name === s.name) === i);
};

export function networkView(c: Campus): t.NetworkView {
  const { net, tracks } = c.world();
  return {
    version: c.version(),
    stops: net.stops,
    lines: net.lines.map((l) => ({ line: l.id, name: l.name, color: l.color, ink: l.ink, stops: l.stops, loop: l.loop, path: l.path ?? l.stops.map((_, i) => t.pointAt(tracks.get(l.id)!, tracks.get(l.id)!.stops[i]!)) })),
    places: net.places.map(({ id, name, zone, at, kind }) => ({ id, name, zone, at, kind })),
    rehearsal: c.source.kind === 'rehearsal',
    live: c.world().whole,
  };
}

/** Where somebody is going: a place by its nearest stops, or a stop itself. */
export function destination(w: t.World, id: string): { readonly id: string; readonly name: string; readonly zone: string; readonly home: boolean; readonly feet: readonly t.Foot[] } | null {
  const place = w.net.places.find((p) => p.id === id);
  const stop = place ? undefined : w.stops.get(id);
  const at = place?.at ?? stop?.at;
  if (!at) return null;
  const all = w.net.stops.map((s) => ({ stop: s.id, secs: t.walkSecs(at, s.at) })).sort((a, b) => a.secs - b.secs);
  const feet = all.filter((f, i) => i === 0 || f.secs <= WALK_TO_S).slice(0, STOPS_MAX);
  return { id, name: place?.name ?? stop!.name, zone: place?.zone ?? stop?.zone ?? '', home: place?.kind === 'home', feet };
}

function wayView(w: t.World, way: t.Way): t.WayView {
  const name = (stop: string): string => w.stops.get(stop)!.name;
  // The average counts luck with an earlier bus; what is said never comes before the bus that is shown.
  const last = way.legs[way.legs.length - 1];
  const arrive = Math.max(way.arrive, last ? last.arrives + way.walk[1] * 1000 : 0);
  return {
    say: t.sayWay(w, way),
    legs: way.legs.map((l) => ({ signs: signsOf(w, l.or), bus: l.bus, kind: l.kind, on: { stop: l.on, name: name(l.on), at: iso(l.leaves) }, off: { stop: l.off, name: name(l.off), at: iso(l.arrives) } })),
    leaveAt: iso(way.leave), arriveAt: iso(arrive), lateAt: iso(Math.max(way.late, arrive)),
    walkMin: Math.round((way.walk[0] + way.walk[1]) / 60), sure: t.saySure(way), tight: way.makes < 0.8,
  };
}

/** What a bus is heading for, said as a student would: the next part of campus, or the end of the line. */
function toward(w: t.World, calls: readonly t.Call[]): string {
  const here = w.stops.get(calls[0]!.stop)?.zone;
  const next = calls.find((c) => w.stops.get(c.stop)?.zone !== here);
  return (next && w.stops.get(next.stop)?.zone) || w.stops.get(calls[calls.length - 1]!.stop)!.name;
}

/** The next of every line from the stops nearby, each from the nearest stop it uses. */
function dueAt(o: t.Outlook, from: readonly t.Foot[]): t.DueView[] {
  const w = o.world;
  const found = new Map<string, t.DueView & { readonly ms: number }>();
  for (const { stop } of [...from].sort((a, b) => a.secs - b.secs)) {
    for (const { ride, k } of [...(o.at.get(stop) ?? []), ...t.about(o, stop, o.now)]) {
      const call = ride.calls[k]!;
      if (call.leave < o.now || k === ride.calls.length - 1) continue;
      const sign = signOf(w, ride.line);
      const key = `${sign.name}>${toward(w, ride.calls.slice(k))}`;
      const was = found.get(key);
      if (was && (was.stop !== stop || was.ms <= call.leave)) continue;
      const bus = ride.bus ? w.buses.get(ride.bus) : undefined;
      found.set(key, {
        sign, stop, toward: toward(w, ride.calls.slice(k)), at: iso(call.leave), bus: ride.bus, kind: ride.kind, ms: call.leave,
        rest: bus ? t.restingSince(w, bus, o.now) !== null : t.saidNow(w, o.now, ride.line).some((b) => b.stop === stop),
      });
    }
  }
  return [...found.values()].sort((a, b) => a.ms - b.ms).slice(0, DUE_MAX).map(({ sign, stop, toward: to, at, bus, kind, rest }) => ({ sign, stop, toward: to, at, bus, kind, rest }));
}

function busViews(c: Campus, o: t.Outlook): t.BusView[] {
  const w = o.world;
  const next = new Map(o.rides.flatMap((r) => (r.bus ? [[r.bus, r.calls[0]?.stop ?? null] as const] : [])));
  return [...w.buses.values()].filter((b) => t.shown(b, o.now)).map((b) => {
    const since = t.restingSince(w, b, o.now);
    const phones = c.phonesOn(b.id);
    const counted = b.full === undefined ? t.estimate(w.paces, b.line, t.slotAt(w, o.now), phones) : t.roomOf(b.full);
    return {
      id: b.id, line: b.line, at: b.at, heading: Math.round(t.facing(w, b)), seenAt: iso(b.seen), next: next.get(b.id) ?? null,
      restSince: since === null ? null : iso(since), canReport: since === null && o.now - b.rest.since >= t.REPORT_STILL_MS,
      room: counted, guess: b.full === undefined && counted !== null, riders: phones > 0,
    };
  });
}

export interface Ask {
  readonly from: readonly t.Foot[];
  readonly to: string | null;
  readonly classes: readonly t.Meeting[];
}

const EMPTY = { to: null, klass: null, ways: [], why: '', lateMin: 0 } as const;

type Trip = Pick<t.NowView, 'state' | 'to' | 'klass' | 'ways' | 'why' | 'lateMin'>;

/** Where to, and how: the place asked for, or else the next class today. */
function trip(c: Campus, o: t.Outlook, q: Ask): Trip {
  const w = o.world;
  const to = q.to ? destination(w, q.to) : null;
  if (to) {
    const ways = q.from.length > 0 ? t.plan(o, { from: q.from, to: to.feet, at: o.now }) : [];
    return { ...EMPTY, state: ways.length > 0 || q.from.length === 0 ? 'go' : 'none', to: { id: to.id, name: to.name }, ways: ways.map((x) => wayView(w, x)), why: t.sayWhy(o, ways) };
  }
  const local = t.localOf(o.now, c.zone);
  const next = t.nextClass(q.classes, local);
  if (!next) return { ...EMPTY, state: 'quiet' };
  const starts = t.instant(local.day, next.start, c.zone);
  const klass = { name: next.name, room: next.room, startsAt: iso(starts) };
  const room = next.place ? destination(w, next.place) : null;
  const base: Trip = { ...EMPTY, state: 'class', to: room && { id: room.id, name: room.name }, klass };
  if (!room || q.from.length === 0 || starts - o.now > PLAN_AHEAD_MS) return base;
  const best = t.arriveBy(o, { from: q.from, to: room.feet }, o.now, starts);
  if (!best) return base;
  // Beside the one to take, what there is if they walk out at the same time.
  const say = t.sayWay(w, best.way);
  const others = t.plan(o, { from: q.from, to: room.feet, at: Math.max(o.now, best.way.leave - 2 * MIN) }).filter((x) => t.sayWay(w, x) !== say);
  const ways = [best.way, ...others].slice(0, 4);
  return { ...base, ways: ways.map((x) => wayView(w, x)), why: t.sayWhy(o, ways), lateMin: best.late > 0 ? Math.ceil(best.late / 60) : 0 };
}

export function nowView(c: Campus, o: t.Outlook, q: Ask): t.NowView {
  const w = o.world;
  return {
    net: c.version(), at: iso(o.now), ...trip(c, o, q), due: dueAt(o, q.from), buses: busViews(c, o),
    breaks: t.saidNow(w, o.now).map((b) => ({ sign: signOf(w, b.line), stop: b.stop, name: w.stops.get(b.stop)!.name, since: iso(b.since) })),
    alerts: c.alerts().map((a) => a.text), staleAt: iso(o.now + t.STALE_MS),
  };
}

export function glanceView(c: Campus, o: t.Outlook, q: Ask): t.GlanceView {
  const { state, ways, klass, to } = trip(c, o, q);
  const way = ways[0];
  const leg = way?.legs[0];
  const sign = leg?.signs[0];
  const soon = way && Date.parse(way.leaveAt);
  return {
    state: way ? (state === 'class' ? 'class' : 'go') : 'quiet',
    leaveAt: way?.leaveAt ?? null, line: sign ? { name: sign.name, color: sign.color, ink: sign.ink } : null, stop: leg?.on.name ?? '', to: klass?.name ?? to?.name ?? '',
    arriveAt: way?.arriveAt ?? null,
    // A bus to come is worth asking about again a few times before it is time to walk out.
    staleAt: iso(soon ? Math.max(o.now + 2 * MIN, Math.min(o.now + 15 * MIN, o.now + (soon - o.now) / 2)) : o.now + 30 * MIN),
    say: way?.say ?? '',
  };
}

/** What an arrival link keeps. A home is only ever the part of campus it is in. */
export function etaTrip(o: t.Outlook, from: readonly t.Foot[], to: string, say: string): { readonly trip: EtaTrip; readonly arriveAt: number } | null {
  const w = o.world;
  const where = destination(w, to);
  if (!where) return null;
  const ways = t.plan(o, { from, to: where.feet, at: o.now });
  const way = ways.find((x) => t.sayWay(w, x) === say) ?? ways[0];
  if (!way) return null;
  const last = way.legs[way.legs.length - 1];
  return {
    arriveAt: Math.round(way.arrive),
    trip: { to: where.home ? where.zone : where.name, say: t.sayWay(w, way), signs: way.legs.flatMap((l) => signsOf(w, l.or.slice(0, 1))), last: last?.bus ? { bus: last.bus, line: last.line, off: last.off, foot: way.walk[1] } : null },
  };
}

/** When they get there as their bus stands now, or as they last told us. */
export function etaNow(o: t.Outlook, trip: EtaTrip, told: number): number {
  const ride = trip.last && o.rides.find((r) => r.bus === trip.last!.bus && r.line === trip.last!.line);
  const call = ride?.calls.find((c) => c.stop === trip.last!.off);
  const at = call ? call.at + trip.last!.foot * 1000 : told;
  // A loop's bus that has just left their stop comes by again in half an hour: they got off.
  return Math.abs(at - told) > 15 * MIN ? told : at;
}
