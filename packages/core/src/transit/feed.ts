// @quad/core — transit: reading a published feed (docs/BUSES.md §2): the schedule (GTFS, a handful of CSV files) and the
// live side (GTFS Realtime, protocol buffers). Both are public formats, so a new bus company is a new address. The
// decoder reads only the few fields the tab uses and steps over the rest, which is how the format is meant to grow.
import { meters } from './geo.js';
import type { Alert, Calendar, LatLon, Line, Network, Place, Trip } from './types.js';

/** CSV as GTFS writes it: quoted cells, doubled quotes, either line ending, a byte order mark. */
export function rows(text: string): Record<string, string>[] {
  const out: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const body = text.replace(/^\ufeff/, '');
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') cell += body[i++];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      out[out.length - 1]!.push(cell.trim());
      cell = '';
      if (c === '\n') out.push([]);
    }    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || out[out.length - 1]!.length > 0) out[out.length - 1]!.push(cell.trim());
  const [head, ...rest] = out;
  return rest.filter((r) => r.some((v) => v !== '')).map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ''])));
}

const seconds = (hms: string): number => {
  const [h = 0, m = 0, s = 0] = hms.split(':').map(Number);
  return h * 3600 + m * 60 + s;
};
const dayOf = (d: string): string => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const hex = (raw: string | undefined, or: string): string => (/^[0-9a-f]{6}$/i.test(raw ?? '') ? `#${raw!.toLowerCase()}` : or);

export interface GtfsFiles {
  readonly [name: string]: string | undefined;
}

/** What the live side needs to tell a bus's line: the lines of each route, and the line of each trip. */
export interface FeedIndex {
  readonly routes: ReadonlyMap<string, readonly string[]>;
  readonly trips: ReadonlyMap<string, string>;
}

const MORE_THAN = 0.15;

/** The schedule as a network. Each route's common stop patterns become lines; one that hardly runs is left out. */
export function readGtfs(files: GtfsFiles, places: readonly Place[], zoneOf: (at: LatLon) => string | undefined = () => undefined): { readonly net: Network; readonly index: FeedIndex } {
  const read = (name: string): Record<string, string>[] => rows(files[`${name}.txt`] ?? '');
  const stops = read('stops').filter((s) => (s['location_type'] ?? '') === '' || s['location_type'] === '0').map((s) => {
    const at: LatLon = [Number(s['stop_lat']), Number(s['stop_lon'])];
    const zone = zoneOf(at);
    return { id: s['stop_id']!, name: s['stop_name']!, at, ...(zone ? { zone } : {}) };
  });
  const known = new Set(stops.map((s) => s.id));
  const times = new Map<string, { stop: string; at: number; order: number }[]>();
  for (const r of read('stop_times')) {
    const at = r['departure_time'] || r['arrival_time'];
    if (!known.has(r['stop_id']!)) continue;
    (times.get(r['trip_id']!) ?? times.set(r['trip_id']!, []).get(r['trip_id']!)!).push({ stop: r['stop_id']!, at: at ? seconds(at) : NaN, order: Number(r['stop_sequence']) });
  }
  const shapes = new Map<string, { at: LatLon; order: number }[]>();
  for (const r of read('shapes')) (shapes.get(r['shape_id']!) ?? shapes.set(r['shape_id']!, []).get(r['shape_id']!)!).push({ at: [Number(r['shape_pt_lat']), Number(r['shape_pt_lon'])], order: Number(r['shape_pt_sequence']) });
  const repeats = new Map<string, { from: number; to: number; every: number }[]>();
  for (const r of read('frequencies')) (repeats.get(r['trip_id']!) ?? repeats.set(r['trip_id']!, []).get(r['trip_id']!)!).push({ from: seconds(r['start_time']!), to: seconds(r['end_time']!), every: Math.max(60, Number(r['headway_secs'])) });

  interface Pattern { stops: string[]; shape: string; trips: { id: string; service: string; start: number; secs: number[] }[] }
  const patterns = new Map<string, Map<string, Pattern>>();
  for (const t of read('trips')) {
    const list = times.get(t['trip_id']!)?.sort((a, b) => a.order - b.order);
    if (!list || list.length < 2 || !Number.isFinite(list[0]!.at)) continue;
    // Stops between the printed times share the gap evenly, as the format says to.
    for (let i = 1, from = 0; i < list.length; i++) {
      if (!Number.isFinite(list[i]!.at)) continue;
      for (let j = from + 1; j < i; j++) list[j]!.at = list[from]!.at + ((list[i]!.at - list[from]!.at) * (j - from)) / (i - from);
      from = i;
    }
    if (list.some((x) => !Number.isFinite(x.at))) continue;
    const ids = list.map((x) => x.stop);
    const of = patterns.get(t['route_id']!) ?? patterns.set(t['route_id']!, new Map()).get(t['route_id']!)!;
    const key = ids.join('>');
    const p = of.get(key) ?? of.set(key, { stops: ids, shape: t['shape_id'] ?? '', trips: [] }).get(key)!;
    const secs = list.slice(1).map((x, i) => Math.max(15, x.at - list[i]!.at));
    const again = repeats.get(t['trip_id']!);
    const starts = again ? again.flatMap((f) => Array.from({ length: Math.ceil((f.to - f.from) / f.every) }, (_, i) => f.from + i * f.every)) : [list[0]!.at];
    for (const start of starts) p.trips.push({ id: t['trip_id']!, service: t['service_id']!, start, secs });
  }

  const lines: Line[] = [];
  const trips: Trip[] = [];
  const byRoute = new Map<string, string[]>();
  const byTrip = new Map<string, string>();
  for (const r of read('routes')) {
    const of = [...(patterns.get(r['route_id']!)?.values() ?? [])].sort((a, b) => b.trips.length - a.trips.length);
    const all = of.reduce((n, p) => n + p.trips.length, 0);
    const mine: string[] = [];
    for (const p of of.filter((x) => x.trips.length >= all * MORE_THAN)) {
      const loop = p.stops.length > 2 && p.stops[0] === p.stops[p.stops.length - 1];
      const id = mine.length === 0 ? r['route_id']! : `${r['route_id']}~${mine.length + 1}`;
      const middle = p.trips[0]!.secs.map((_, i) => {
        const s = p.trips.map((t) => t.secs[i]!).sort((a, b) => a - b);
        return s[Math.floor(s.length / 2)]!;
      });
      const path = shapes.get(p.shape)?.sort((a, b) => a.order - b.order).map((x) => x.at);
      const color = hex(r['route_color'], '#3b4cff');
      lines.push({ id, name: r['route_short_name'] || r['route_long_name']!, color, ink: readsOn(color), stops: loop ? p.stops.slice(0, -1) : p.stops, loop, secs: middle, ...(path ? { path: thin(path) } : {}) });
      mine.push(id);
      for (const t of p.trips) {
        trips.push({ line: id, service: t.service, start: t.start });
        byTrip.set(t.id, id);
      }
    }
    byRoute.set(r['route_id']!, mine);
  }
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const calendars = new Map<string, { -readonly [K in keyof Calendar]: Calendar[K] extends readonly (infer T)[] ? T[] : Calendar[K] }>();
  for (const c of read('calendar')) calendars.set(c['service_id']!, { id: c['service_id']!, days: DAYS.flatMap((d, i) => (c[d] === '1' ? [i] : [])), from: dayOf(c['start_date']!), to: dayOf(c['end_date']!), added: [], removed: [] });
  for (const c of read('calendar_dates')) {
    const of = calendars.get(c['service_id']!) ?? calendars.set(c['service_id']!, { id: c['service_id']!, days: [], from: '0', to: '0', added: [], removed: [] }).get(c['service_id']!)!;
    (c['exception_type'] === '1' ? of.added : of.removed).push(dayOf(c['date']!));
  }
  const used = new Set(lines.flatMap((l) => l.stops));
  return { net: { stops: stops.filter((s) => used.has(s.id)), lines, places, trips, calendars: [...calendars.values()] }, index: { routes: byRoute, trips: byTrip } };
}

/** A road's points no closer than 12 m, so the map is a few kilobytes. */
const thin = (path: readonly LatLon[]): LatLon[] => path.reduce<LatLon[]>((out, p, i) => (out.length === 0 || i === path.length - 1 || meters(out[out.length - 1]!, p) >= 12 ? [...out, p] : out), []);

/** Ink or white, whichever reads better on a color. A feed's own text color is often left at black on navy. */
export function readsOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.055 ? '#ffffff' : '#0b0d1c';
}

// ---- protocol buffers, as much as a feed needs ------------------------------------------------------

type Value = number | Uint8Array;
/** One message's fields by number. Anything malformed throws, and the caller keeps the last good read. */
function fields(buf: Uint8Array): Map<number, Value[]> {
  const out = new Map<number, Value[]>();
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let i = 0;
  const varint = (): number => {
    let v = 0;
    for (let shift = 0; shift < 70; shift += 7) {
      if (i >= buf.length) throw new RangeError('the feed ends in the middle of a number');
      const b = buf[i++]!;
      if (shift < 53) v += (b & 127) * 2 ** shift;
      if (b < 128) return v;
    }
    throw new RangeError('a number in the feed never ends');
  };
  while (i < buf.length) {
    const tag = varint();
    const no = Math.floor(tag / 8);
    const kind = tag % 8;
    let value: Value;
    if (kind === 0) value = varint();
    else {
      const size = kind === 1 ? 8 : kind === 5 ? 4 : kind === 2 ? varint() : -1;
      if (size < 0 || i + size > buf.length) throw new RangeError('the feed is cut short');
      value = kind === 5 ? view.getFloat32(i, true) : kind === 1 ? view.getFloat64(i, true) : buf.subarray(i, i + size);
      i += size;
    }
    (out.get(no) ?? out.set(no, []).get(no)!).push(value);
  }
  return out;
}
/** UTF-8 by hand: this package has no platform to ask. */
function utf8(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += `%${x.toString(16).padStart(2, '0')}`;
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
}
const sub = (m: Map<number, Value[]> | undefined, no: number): Map<number, Value[]> | undefined => {
  const v = m?.get(no)?.[0];
  return v instanceof Uint8Array ? fields(v) : undefined;
};
const str = (m: Map<number, Value[]> | undefined, no: number): string => {
  const v = m?.get(no)?.[0];
  return v instanceof Uint8Array ? utf8(v) : '';
};
const num = (m: Map<number, Value[]> | undefined, no: number): number | undefined => {
  const v = m?.get(no)?.[0];
  return typeof v === 'number' ? v : undefined;
};
const many = (m: Map<number, Value[]>, no: number): Map<number, Value[]>[] => (m.get(no) ?? []).flatMap((v) => (v instanceof Uint8Array ? [fields(v)] : []));

export interface FeedBus {
  readonly id: string;
  readonly route: string;
  readonly trip: string;
  readonly at: LatLon;
  readonly seen: number;
  readonly full?: number;
  readonly heading?: number;
}

/** Empty, many seats, few seats, standing, crushed, full, as a share of a bus. */
const FULL = [0.05, 0.3, 0.6, 0.75, 0.9, 1];

/** A GTFS Realtime message: its buses, and its alerts in English. */
export function readRealtime(buf: Uint8Array, now: number): { readonly buses: readonly FeedBus[]; readonly alerts: readonly Alert[] } {
  const top = fields(buf);
  const made = num(sub(top, 1), 3);
  const buses: FeedBus[] = [];
  const alerts: Alert[] = [];
  for (const e of many(top, 2)) {
    if (num(e, 2)) continue; // deleted
    const v = sub(e, 4);
    const pos = sub(v, 2);
    const lat = num(pos, 1);
    const lon = num(pos, 2);
    if (v && lat !== undefined && lon !== undefined && (lat !== 0 || lon !== 0)) {
      const trip = sub(v, 1);
      const share = num(v, 10);
      const status = num(v, 9);
      // Many trackers send 0 for "no idea", so north on the dot is left to be worked out from the next sighting.
      const heading = num(pos, 3);
      const full = share !== undefined ? Math.min(1, share / 100) : status !== undefined ? FULL[status] : undefined;
      const seen = (num(v, 5) ?? made ?? Math.floor(now / 1000)) * 1000;
      buses.push({ id: str(sub(v, 8), 1) || str(e, 1), route: str(trip, 5), trip: str(trip, 1), at: [Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6], seen: Math.min(seen, now), ...(full !== undefined ? { full } : {}), ...(heading ? { heading } : {}) });
    }
    const a = sub(e, 5);
    if (!a) continue;
    const periods = many(a, 1);
    if (periods.length > 0 && !periods.some((p) => (num(p, 1) ?? 0) * 1000 <= now && (num(p, 2) || Infinity) * 1000 > now)) continue;
    const words = (no: number): string => {
      const all = many(sub(a, no) ?? new Map(), 1);
      return str(all.find((t) => /^en/i.test(str(t, 2))) ?? all[0], 1);
    };
    const say = words(10) || words(11);
    if (say) alerts.push({ id: str(e, 1), text: say.slice(0, 200), lines: many(a, 5).flatMap((x) => str(x, 2) || []), stops: many(a, 5).flatMap((x) => str(x, 5) || []) });
  }
  return { buses, alerts };
}
