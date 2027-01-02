// One campus's buses as the server keeps them (docs/BUSES.md §2 to §6): with a feed, with only riders, and with a feed
// that goes away. The feed here is made by hand, in the same bytes a real one sends.
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { transit as t } from '@quad/core';
import type { BusScoreRow } from '@quad/db';
import { networkOf, type BusSource } from '@quad/config/transit';
import { makeCampus, type Campus } from './campus.js';
import { unzip } from './source.js';

const Z = 'America/New_York';
const MIN = 60_000;
const NOON = t.instant('2027-02-02', 12 * 60, Z);
const net = networkOf('ten_rutgers')!;

/** A zip of text files, packed the way feeds are. */
function zip(files: Readonly<Record<string, string>>): Buffer {
  const body: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const packed = deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    body.push(head, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, ...list, end]);
}

const clock = (secs: number): string => [secs / 3600, (secs / 60) % 60, secs % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
/** The LX as a published schedule would have it: every ten minutes, on its own road. */
function schedule(color = 'A1B2C3'): Buffer {
  const lx = net.lines.find((l) => l.id === 'lx')!;
  const trips = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, start: 8 * 3600 + i * 600 }));
  const stops = [...lx.stops, lx.stops[0]!];
  return zip({
    'feed/stops.txt': ['stop_id,stop_name,stop_lat,stop_lon', ...net.stops.map((s) => `${s.id},${s.name},${s.at[0]},${s.at[1]}`)].join('\n'),
    'feed/routes.txt': `route_id,route_short_name,route_long_name,route_color\nR9,LX,LX,${color}`,
    'feed/trips.txt': ['route_id,service_id,trip_id,shape_id', ...trips.map((x) => `R9,WK,${x.id},s`)].join('\n'),
    'feed/stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap((x) => { let at = x.start; return stops.map((s, i) => { if (i > 0) at += lx.secs[i - 1]!; return `${x.id},${clock(at)},${clock(at)},${s},${i}`; }); })].join('\n'),
    'feed/shapes.txt': ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...[...lx.path!, lx.path![0]!].map((p, i) => `s,${p[0]},${p[1]},${i}`)].join('\n'),
    'feed/calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWK,1,1,1,1,1,0,0,20270119,20270503',
    'feed/notes.txt': 'not read',
  });
}

const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
const bytes = (no: number, b: readonly number[]): number[] => [...varint(no * 8 + 2), ...varint(b.length), ...b];
const str = (no: number, s: string): number[] => bytes(no, [...Buffer.from(s)]);
const int = (no: number, n: number): number[] => [...varint(no * 8), ...varint(n)];
const float = (no: number, n: number): number[] => [...varint(no * 8 + 5), ...new Uint8Array(new Float32Array([n]).buffer)];
const live = (buses: readonly { id: string; at: t.LatLon; seen: number; full: number; heading: number }[]): Buffer =>
  Buffer.from(buses.flatMap((b) => bytes(2, [...str(1, b.id), ...bytes(4, [...bytes(1, str(5, 'R9')), ...bytes(2, [...float(1, b.at[0]), ...float(2, b.at[1]), ...float(3, b.heading)]), ...int(5, Math.floor(b.seen / 1000)), ...bytes(8, str(1, b.id)), ...int(10, Math.round(b.full * 100))])])));

interface Kit {
  readonly campus: Campus;
  readonly stored: Map<string, t.Stat>;
  readonly scores: BusScoreRow[];
  readonly warned: string[];
  feed: { schedule: Buffer | null; live: Buffer | null };
}
function kit(source: BusSource): Kit {
  const stored = new Map<string, t.Stat>();
  const scores: BusScoreRow[] = [];
  const warned: string[] = [];
  const k: Omit<Kit, 'campus'> = { stored, scores, warned, feed: { schedule: schedule(), live: null } };
  const campus = makeCampus({
    tenantId: 'ten_rutgers', zone: Z, source, net, termAt: () => 'class', skyAt: () => '', warn: (m) => void warned.push(m),
    repo: { paces: async () => new Map(stored), savePaces: async (_, p) => p.forEach((v, key) => stored.set(key, v)), addScores: async (_, r) => void scores.push(...r) },
    fetch: async (url) => {
      const got = url.endsWith('zip') ? k.feed.schedule : k.feed.live;
      if (!got) throw new Error('no answer');
      return got;
    },
  });
  return Object.assign(k, { campus });
}
const FEED: BusSource = { kind: 'feed', schedule: 'https://feed.example/g.zip', live: ['https://feed.example/v'] };

/** Where a bus on a line is `secs` into its lap at the timetable's own pace. */
function on(line: string, secs: number): { at: t.LatLon; heading: number } {
  const track = t.lay(net.lines.find((l) => l.id === line)!, new Map(net.stops.map((s) => [s.id, s])));
  let left = secs % track.line.secs.reduce((a, b) => a + b, 0);
  let i = 0;
  while (left >= track.line.secs[i]!) left -= track.line.secs[i++]!;
  const along = track.stops[i]! + ((track.stops[i + 1] ?? track.length) - track.stops[i]!) * (left / track.line.secs[i]!);
  return { at: t.pointAt(track, along), heading: t.headingAt(track, along) };
}

describe('the schedule’s zip', () => {
  it('gives the files that are read, wherever the folder, and nothing else', () => {
    const files = unzip(schedule());
    expect(Object.keys(files).sort()).toEqual(['calendar.txt', 'routes.txt', 'shapes.txt', 'stop_times.txt', 'stops.txt', 'trips.txt']);
    expect(files['routes.txt']).toContain('A1B2C3');
  });
  it('throws on a page sent in its place, and on one cut short', () => {
    expect(() => unzip(Buffer.from('<html>Sign in</html>'.repeat(5)))).toThrow('not a zip');
    expect(() => unzip(Buffer.concat([schedule().subarray(200)]))).toThrow();
  });
});

describe('with a feed', () => {
  const drive = async (k: Kit, from: number, to: number, slower = 1, full = 0.5): Promise<void> => {
    for (let now = from; now <= to; now += 10_000) {
      k.feed.live = live([{ id: '41', seen: now, full, ...on('lx', (now - NOON) / 1000 / slower) }]);
      await k.campus.tick(now);
      await k.campus.store(now);
    }
  };

  it('draws the feed’s own routes and colors, and says the map has changed', async () => {
    const k = kit(FEED);
    expect(k.campus.version()).toBe('own');
    await drive(k, NOON, NOON);
    expect(k.campus.version()).not.toBe('own');
    expect(k.campus.world().net.lines).toEqual([expect.objectContaining({ name: 'LX', color: '#a1b2c3' })]);
    expect([...k.campus.world().buses.keys()]).toEqual(['41']);
    expect(k.campus.world().whole).toBe(true);
    expect(k.warned).toEqual([]);
  });

  it('scores its own guesses, and learns a road that runs slow', async () => {
    const k = kit(FEED);
    await drive(k, NOON, NOON + 50 * MIN, 1.5);
    await k.campus.store(NOON + 51 * MIN, true);
    const five = k.scores.filter((s) => s.ahead === 5).reduce((a, s) => ({ n: a.n + s.n, close: a.close + s.close }), { n: 0, close: 0 });
    expect(five.n).toBeGreaterThan(6);
    expect(five.close / five.n).toBeGreaterThan(0.6);
    expect(k.stored.get('*|12')!.mean).toBeGreaterThan(1.35);
    // A new process starts from what the last one learned.
    const again = makeCampus({ tenantId: 'x', zone: Z, source: { kind: 'riders' }, net, termAt: () => 'class', skyAt: () => '', warn: () => undefined, fetch: async () => Buffer.alloc(0), repo: { paces: async () => new Map(k.stored), savePaces: async () => undefined, addScores: async () => undefined } });
    await again.outlook(NOON);
    expect(again.world().paces.get('*|12')!.mean).toBeGreaterThan(1.35);
  });

  it('carries on by the timetable when the feed goes down, and keeps the map when the schedule does', async () => {
    const k = kit(FEED);
    await drive(k, NOON, NOON + MIN);
    k.feed = { schedule: null, live: null };
    for (let now = NOON + MIN; now < NOON + 8 * MIN; now += 10_000) await k.campus.tick(now);
    expect(k.campus.world().whole).toBe(false);
    expect(k.campus.world().buses.size).toBe(0);
    expect((await k.campus.outlook(NOON + 8 * MIN)).rides.some((r) => r.kind === 'table')).toBe(true);
    await k.campus.tick(NOON + 13 * 60 * MIN);
    expect(k.campus.world().net.lines).toHaveLength(1);
    expect(k.warned).toContain('the bus schedule could not be read');
  });

  it('counts the phones on a bus against what the feed says, and never calls that stored name by name', async () => {
    const k = kit(FEED);
    await drive(k, NOON, NOON);
    const ids = Array.from({ length: 3 }, () => k.campus.startRide('R9', NOON)!);
    for (const id of ids) k.campus.ridePoints(id, [{ ...on('lx', 0), seen: NOON }], NOON);
    for (let now = NOON + 10_000; now <= NOON + 12 * MIN; now += 10_000) {
      await drive(k, now, now);
      for (const id of ids) expect(k.campus.ridePoints(id, [{ ...on('lx', (now - NOON) / 1000), seen: now }], now)).toMatchObject({ bus: '41', state: 'on' });
    }
    expect(k.campus.phonesOn('41')).toBe(3);
    expect([...k.campus.world().buses.keys()]).toEqual(['41']);
    await k.campus.store(NOON + 13 * MIN, true);
    expect(k.stored.get('seen:R9')!.mean).toBeCloseTo(3 / 30, 2);
    for (const key of k.stored.keys()) for (const id of ids) expect(key).not.toContain(id);
  });
});

describe('with only riders', () => {
  const ride = (k: Kit, id: string, secs: number, line = 'lx'): t.RideView | null => k.campus.ridePoints(id, [{ ...on(line, secs), seen: NOON + secs * 1000 }], NOON + secs * 1000);

  it('puts a bus on the map once it has driven its line, and makes one bus of two riders', async () => {
    const k = kit({ kind: 'riders' });
    await k.campus.tick(NOON);
    const ana = k.campus.startRide('lx', NOON)!;
    const ben = k.campus.startRide('lx', NOON)!;
    expect(ride(k, ana, 10)!.bus).toBeNull();
    let last: t.RideView | null = null;
    for (let s = 20; s <= 180; s += 10) {
      last = ride(k, ana, s);
      if (s > 60) ride(k, ben, s);
    }
    expect(last).toMatchObject({ line: 'lx', state: 'on', bus: expect.stringMatching(/^rider-/) });
    expect(k.campus.world().buses.size).toBe(1);
    expect(k.campus.phonesOn(last!.bus!)).toBe(2);
    // Neither phone's own key is on the map.
    expect(last!.bus).not.toContain(ana);
    const o = await k.campus.outlook(NOON + 180_000);
    expect(o.rides.find((r) => r.bus === last!.bus)).toMatchObject({ kind: 'rider', line: 'lx' });
  });

  it('ends by itself when the phone leaves the road, and when it goes quiet', async () => {
    const k = kit({ kind: 'riders' });
    await k.campus.tick(NOON);
    const id = k.campus.startRide('lx', NOON)!;
    ride(k, id, 10);
    const away = (s: number): t.RideView | null => k.campus.ridePoints(id, [{ at: [40.44, -74.2], seen: NOON + s * 1000 }], NOON + s * 1000);
    expect(away(20)!.state).toBe('on');
    away(30);
    expect(away(40)!.state).toBe('off');
    expect(away(50)).toBeNull();
    const quiet = k.campus.startRide('lx', NOON)!;
    await k.campus.tick(NOON + 5 * MIN);
    expect(k.campus.ridePoints(quiet, [], NOON + 5 * MIN)).toBeNull();
  });

  it('takes a wrong tap back: somebody who stayed at the stop is not on the bus that left', async () => {
    const k = kit({ kind: 'riders' });
    await k.campus.tick(NOON);
    const ana = k.campus.startRide('lx', NOON)!;
    const ben = k.campus.startRide('lx', NOON)!;
    const stop = on('lx', 0);
    for (let s = 10; s <= 200; s += 10) {
      ride(k, ana, s);
      k.campus.ridePoints(ben, [{ ...stop, seen: NOON + s * 1000 }], NOON + s * 1000);
    }
    const buses = [...k.campus.world().buses.values()];
    const moving = buses.find((b) => b.moved > 500)!;
    expect(k.campus.phonesOn(moving.id)).toBe(1);
    expect(t.meters(moving.at, on('lx', 200).at)).toBeLessThan(80);
  });

  it('learns from them, and has nothing to learn from made-up buses', async () => {
    const k = kit({ kind: 'riders' });
    await k.campus.tick(NOON);
    const id = k.campus.startRide('lx', NOON)!;
    for (let s = 10; s <= 900; s += 10) ride(k, id, s);
    await k.campus.store(NOON + 20 * MIN, true);
    expect(k.stored.get('*|12')!.n).toBeGreaterThan(1);
    const made = kit({ kind: 'rehearsal' });
    for (let i = 0; i < 90; i++) await made.campus.tick(NOON + i * 10_000);
    await made.campus.store(NOON + 20 * MIN, true);
    expect(made.campus.world().buses.size).toBeGreaterThan(20);
    expect(made.stored.size + made.scores.length).toBe(0);
  });
});
