// The brain of the Rides tab (docs/BUSES.md): following buses, what is learned, and the answer. Each of the product
// owner's own cases is here by name, on a small campus made for it, and the whole Rutgers network is driven for an hour.
import { beforeEach, describe, expect, it } from 'vitest';
import { transit as t } from '@quad/core';
import { networkOf, busSource } from '@quad/config/transit';

const Z = 'America/New_York';
const MIN = 60_000;
const NOON = t.instant('2027-02-02', 12 * 60, Z); // a Tuesday
const net = networkOf('ten_rutgers')!;
const placeAt = (id: string): t.LatLon => net.places.find((p) => p.id === id)!.at;
const feet = (at: t.LatLon): t.Foot[] => net.stops.map((s) => ({ stop: s.id, secs: t.walkSecs(at, s.at) })).filter((f) => f.secs < 600).sort((a, b) => a.secs - b.secs).slice(0, 4);

/** A world with only the buses named: each on its line, `part` of the way from one stop to the next. */
function campus(buses: readonly { readonly id: string; readonly line: string; readonly from: string; readonly part?: number; readonly full?: number }[], now = NOON): t.World {
  const w = t.makeWorld(net, Z);
  w.whole = true;
  for (const b of buses) {
    const track = w.tracks.get(b.line)!;
    const i = track.line.stops.indexOf(b.from);
    const a = track.stops[i]!;
    const z = track.stops[i + 1] ?? track.length;
    t.observe(w, { id: b.id, lines: [b.line], at: t.pointAt(track, a + (z - a) * (b.part ?? 0.5)), heading: t.headingAt(track, a + (z - a) * (b.part ?? 0.5)), seen: now, source: 'feed', ...(b.full !== undefined ? { full: b.full } : {}) });
  }
  return w;
}
const park = (w: t.World, id: string, minutes: number): void => {
  const bus = w.buses.get(id)!;
  w.buses.set(id, { ...bus, rest: { at: bus.at, since: bus.seen - minutes * MIN } });
};
const ways = (w: t.World, from: string, to: string, now = NOON): { said: string[]; ways: readonly t.Way[]; why: string } => {
  const o = t.outlook(w, now);
  const all = t.plan(o, { from: feet(placeAt(from)), to: feet(placeAt(to)), at: now });
  return { said: all.map((x) => t.sayWay(w, x)), ways: all, why: t.sayWhy(o, all) };
};

describe('wait, switch or change', () => {
  // Standing at Lipman Hall, on Cook/Douglass, and going to Hill Center, on Busch.
  const over = { from: [{ stop: 'lipman', secs: 60 }], to: [{ stop: 'hill-n', secs: 60 }, { stop: 'hill-s', secs: 60 }], at: NOON };
  const rest = [{ id: 'f1', line: 'f', from: 'redoak', part: 0 }, { id: 'a1', line: 'a', from: 'werblin', part: 0.12 }, { id: 'h1', line: 'h', from: 'stadium', part: 0.12 }];
  it('sends Cook/Douglass to Busch on the REXB when it is moving', () => {
    const w = campus([{ id: 'rex', line: 'rexb', from: 'redoak', part: 0 }, ...rest]);
    expect(t.sayWay(w, t.plan(t.outlook(w, NOON), over)[0]!)).toBe('Take the REXB');
  });
  it('takes the F and then an A or H when the REXB is on break, and says why', () => {
    const w = campus([{ id: 'rex', line: 'rexb', from: 'redoak', part: 0 }, ...rest]);
    park(w, 'rex', 1);
    w.breaks.set('rex', { reportedAt: NOON });
    const o = t.outlook(w, NOON);
    const all = t.plan(o, over);
    expect(t.sayWay(w, all[0]!)).toMatch(/^Take the F, then the (A or H|H or A)$/);
    expect(all.map((x) => t.sayWay(w, x))).toContain('Take the REXB');
    expect(t.sayWhy(o, all)).toMatch(/^The REXB is on break\. This is \d+ min sooner\.$/);
  });
  it('takes the H that is right there over the A that is not, and the A when the H is far', () => {
    const near = { from: [{ stop: 'casc', secs: 60 }], to: [{ stop: 'hill-n', secs: 60 }, { stop: 'hill-s', secs: 60 }], at: NOON };
    const first = (w: t.World): string => t.sayWay(w, t.plan(t.outlook(w, NOON), near)[0]!);
    expect(first(campus([{ id: 'h1', line: 'h', from: 'stadium', part: 0.8 }, { id: 'a1', line: 'a', from: 'hill-n' }]))).toBe('Take the H');
    expect(first(campus([{ id: 'h1', line: 'h', from: 'yard' }, { id: 'a1', line: 'a', from: 'werblin', part: 0.8 }]))).toBe('Take the A');
  });
  it('does not send anyone for a bus they cannot reach', () => {
    const w = campus([{ id: 'h1', line: 'h', from: 'stadium', part: 0.97 }]);
    const o = t.outlook(w, NOON);
    const got = t.plan(o, { from: [{ stop: 'casc', secs: 600 }], to: [{ stop: 'hill-s', secs: 60 }], at: NOON });
    for (const way of got) if (way.legs[0]) expect(way.legs[0].leaves).toBeGreaterThan(NOON + 9 * MIN);
  });
  it('counts the chance of missing the change: a tight one is worth less than it looks', () => {
    expect(t.chance(0, 60_000)).toBeCloseTo(0.5);
    expect(t.chance(120_000, 60_000)).toBeGreaterThan(0.95);
    expect(t.chance(-120_000, 60_000)).toBeLessThan(0.05);
  });
  it('offers a walk, and puts a bus first when the walk saves little', () => {
    const got = ways(campus([{ id: 'h1', line: 'h', from: 'werblin', part: 0.2 }]), 'at-bsc', 'hill');
    expect(got.said).toContain('Walk it');
    expect(got.said[0]).toBe('Take the H');
  });
  it('says nothing is running when nothing is', () => {
    expect(ways(campus([]), 'foodsci', 'hill').ways).toEqual([]);
  });
});

describe('a break', () => {
  let w: t.World;
  beforeEach(() => {
    w = campus([{ id: 'rex', line: 'rexb', from: 'redoak', part: 0 }]);
  });
  const see = (id: string, along: number, seen: number): ReturnType<typeof t.observe> => t.observe(w, { id, lines: ['rexb'], at: t.pointAt(w.tracks.get('rexb')!, along), seen, source: 'feed' });
  it('counts only for a bus that has stood still, and after six minutes needs no report', () => {
    const bus = () => w.buses.get('rex')!;
    w.breaks.set('rex', { reportedAt: NOON });
    expect(t.restingSince(w, bus(), NOON + 30_000)).toBeNull();
    expect(t.restingSince(w, bus(), NOON + 61_000)).toBe(NOON);
    w.breaks.clear();
    expect(t.restingSince(w, bus(), NOON + 5 * MIN)).toBeNull();
    expect(t.restingSince(w, bus(), NOON + 6 * MIN)).toBe(NOON);
  });
  it('clears itself the moment the bus drives off, and how long it lasted is learned', () => {
    w.breaks.set('rex', { reportedAt: NOON });
    for (let i = 1; i <= 8; i++) see('rex', 5 * (i % 3), NOON + i * MIN);
    expect(w.breaks.has('rex')).toBe(true);
    const seen = see('rex', 180, NOON + 8 * MIN + 20_000)!;
    expect(w.breaks.has('rex')).toBe(false);
    expect(t.restingSince(w, w.buses.get('rex')!, NOON + 9 * MIN)).toBeNull();
    expect(seen.find((x) => x.kind === 'rested')).toMatchObject({ secs: 480 });
  });
  it('is not taught to the road as traffic', () => {
    w.breaks.set('rex', { reportedAt: NOON });
    see('rex', 2, NOON + 10 * MIN);
    see('rex', 200, NOON + 10 * MIN + 20_000);
    const gap = w.tracks.get('rexb')!.stops[1]!;
    const seen = see('rex', gap + 20, NOON + 13 * MIN)!;
    expect(seen.some((x) => x.kind === 'reached' && x.stop === 'lipman')).toBe(true);
    expect(seen.some((x) => x.kind === 'timed')).toBe(false);
  });
  it('can be boarded while it stands at the stop, and leaves when the rest is over', () => {
    park(w, 'rex', 7);
    const call = t.outlook(w, NOON).rides[0]!.calls[0]!;
    expect(call).toMatchObject({ stop: 'redoak', at: NOON });
    expect(call.leave - NOON).toBe(5 * MIN);
  });
});

describe('a break nobody can see but the person who says so', () => {
  // After seven the REXB comes every 18 minutes.
  const EVE = t.instant('2027-02-02', 19 * 60 + 30, Z);
  const over = { from: [{ stop: 'lipman', secs: 60 }], to: [{ stop: 'hill-n', secs: 60 }, { stop: 'hill-s', secs: 60 }], at: EVE };
  const empty = (): t.World => t.makeWorld(net, Z);
  it('sends people another way with no feed at all, and runs out by itself', () => {
    const w = empty();
    const answer = (now: number): string => t.sayWay(w, t.plan(t.outlook(w, now), { ...over, at: now })[0]!);
    expect(answer(EVE)).toBe('Take the REXB');
    expect(t.sayBreak(w, 'rexb', 'lipman', EVE)).toBe(true);
    // With no break ever timed it is about even, and both ways are there to pick from.
    expect(t.plan(t.outlook(w, EVE), over).map((x) => t.sayWay(w, x)).slice(0, 2)).toEqual(expect.arrayContaining(['Take the REXB', expect.stringMatching(/^Take the F, then the /)]));
    w.paces.set('rest', { n: 10, mean: 20 * 60, dev: 120 });
    const o = t.outlook(w, EVE);
    const all = t.plan(o, over);
    expect(t.sayWay(w, all[0]!)).toMatch(/^Take the F, then the /);
    expect(t.sayWhy(o, all)).toMatch(/^The REXB is on break/);
    expect(t.saidNow(w, EVE + t.SAID_MS)).toHaveLength(1);
    expect(t.saidNow(w, EVE + t.SAID_MS + 1)).toHaveLength(0);
    expect(answer(EVE + t.SAID_MS + MIN)).toBe('Take the REXB');
  });
  it('is kept up by people who still see it, but not for ever, and only where the line goes', () => {
    const w = empty();
    for (let m = 0; m <= 50; m += 5) t.sayBreak(w, 'rexb', 'redoak', EVE + m * MIN);
    expect(t.saidNow(w, EVE + 50 * MIN)).toHaveLength(0);
    expect(t.sayBreak(w, 'rexb', 'casc', EVE)).toBe(false);
  });
  it('ends when a rider on that bus drives off', () => {
    const w = empty();
    const track = w.tracks.get('rexb')!;
    const see = (along: number, seen: number): void => void t.observe(w, { id: 'r', lines: ['rexb'], at: t.pointAt(track, along), seen, source: 'rider' });
    t.sayBreak(w, 'rexb', 'redoak', EVE);
    see(0, EVE);
    see(5, EVE + 90_000);
    expect(w.said.size).toBe(1);
    see(200, EVE + 110_000);
    expect(w.said.size).toBe(0);
  });
});

describe('rain and snow', () => {
  const timed = (at: number, secs: number): t.Seen => ({ kind: 'timed', what: 'casc>yard', secs, base: 100, at });
  it('are learned once for every road, and not held against the road when it is dry', () => {
    const w = t.makeWorld(net, Z);
    for (let i = 0; i < 40; i++) t.absorb(w, [timed(NOON + i * MIN, 100)]);
    w.sky = 'snow';
    for (let i = 0; i < 80; i++) t.absorb(w, [timed(NOON + i * MIN, 150)]);
    expect(t.skyPace(w.paces, 'snow')).toBeGreaterThan(1.2);
    expect(t.skyPace(w.paces, 'rain')).toBe(1);
    expect(t.usual(w.paces, 'casc>yard', t.slotAt(w, NOON)).mean).toBeLessThan(1.25);
    // And a road nobody has driven in the snow is slower in it all the same.
    const lx = (sky: string): number => { const v = t.makeWorld(net, Z); v.paces = new Map([[t.skyKey('snow'), w.paces.get(t.skyKey('snow'))!]]); v.sky = sky; const r = t.about(t.outlook(v, NOON), 'casc', NOON).find((x) => x.ride.line === 'lx')!.ride; return r.calls[3]!.at - r.calls[0]!.at; };
    expect(lx('snow') / lx('')).toBeGreaterThan(1.2);
  });
});

describe('what it learns', () => {
  const slot = { term: 'class', weekday: 2, hour: 17 };
  const teach = (paces: Map<string, t.Stat>, what: string, ratio: number, n: number, s = slot): void => {
    for (let i = 0; i < n; i++) for (const k of t.keysOf(what, s)) paces.set(k, t.learn(paces.get(k), ratio));
  };
  it('starts at the timetable and moves to what it has seen', () => {
    const paces = new Map<string, t.Stat>();
    expect(t.usual(paces, 'x>y', slot).mean).toBe(1);
    teach(paces, 'x>y', 1.8, 1);
    const once = t.usual(paces, 'x>y', slot).mean;
    expect(once).toBeGreaterThan(1);
    expect(once).toBeLessThan(1.5);
    teach(paces, 'x>y', 1.8, 40);
    expect(t.usual(paces, 'x>y', slot).mean).toBeCloseTo(1.8, 1);
  });
  it('keeps Tuesday at five apart from Tuesday at noon, and class weeks from finals', () => {
    const paces = new Map<string, t.Stat>();
    teach(paces, 'x>y', 2, 40);
    teach(paces, 'x>y', 1, 40, { ...slot, hour: 12 });
    teach(paces, 'x>y', 1, 40, { ...slot, term: 'exams' });
    const at = (s: t.Slot): number => t.usual(paces, 'x>y', s).mean;
    expect(at(slot)).toBeGreaterThan(1.7);
    expect(at({ ...slot, hour: 12 })).toBeLessThan(1.2);
    expect(at({ ...slot, term: 'exams' })).toBeLessThan(1.3);
  });
  it('forgets a road that changed', () => {
    let s: t.Stat | undefined;
    for (let i = 0; i < 500; i++) s = t.learn(s, 2);
    for (let i = 0; i < 250; i++) s = t.learn(s, 1);
    expect(s!.mean).toBeLessThan(1.1);
  });
  it('takes a jam seen just now seriously, an old one not, and neither for much later', () => {
    const jam = t.felt(undefined, 2, NOON);
    expect(t.traffic(jam, NOON, NOON)).toBe(2);
    expect(t.traffic(jam, NOON + 60 * MIN, NOON + 60 * MIN)).toBeLessThan(1.1);
    expect(t.traffic(jam, NOON, NOON + 90 * MIN)).toBeLessThan(1.1);
  });
  it('tells a student to leave earlier once the road at that hour is known to be slow', () => {
    const w = campus([]);
    w.whole = false;
    const class5 = t.instant('2027-02-02', 17 * 60 + 40, Z);
    const q = { from: [{ stop: 'redoak', secs: 120 }], to: [{ stop: 'hill-n', secs: 60 }] };
    const leave = (): number => t.arriveBy(t.outlook(w, NOON), q, NOON, class5)!.way.leave;
    const before = leave();
    const slow = new Map<string, t.Stat>();
    const l = w.tracks.get('rexb')!.line;
    l.stops.forEach((s, i) => { for (const hour of [16, 17]) teach(slow, t.stretch(s, l.stops[(i + 1) % l.stops.length]!), 1.9, 30, { ...slot, hour }); });
    w.paces = slow;
    expect(before - leave()).toBeGreaterThan(5 * MIN);
  });
  it('is on time nine times in ten, and says by how much when it is too late for that', () => {
    const w = campus([]);
    w.whole = false;
    const q = { from: [{ stop: 'redoak', secs: 120 }], to: [{ stop: 'hill-n', secs: 60 }] };
    const o = t.outlook(w, NOON);
    const good = t.arriveBy(o, q, NOON, NOON + 120 * MIN)!;
    expect(good.late).toBe(0);
    expect(good.way.late).toBeLessThanOrEqual(NOON + 118 * MIN);
    expect(good.way.leave).toBeGreaterThan(NOON + 40 * MIN);
    expect(t.arriveBy(o, q, NOON, NOON + 5 * MIN)!.late).toBeGreaterThan(10 * 60);
  });
});

describe('following a bus', () => {
  it('times every stop it passes between two sightings', () => {
    const w = campus([{ id: 'a1', line: 'a', from: 'casc', part: 0.9 }]);
    const track = w.tracks.get('a')!;
    const seen = t.observe(w, { id: 'a1', lines: ['a'], at: t.pointAt(track, track.stops[2]! + 10), seen: NOON + 2 * MIN, source: 'feed' })!;
    expect(seen.filter((x) => x.kind === 'reached').map((x) => x.kind === 'reached' && x.stop)).toEqual(['yard', 'sac-n']);
    expect(seen.filter((x) => x.kind === 'timed')).toHaveLength(1);
  });
  it('shrugs off a fix that jumps back or across the river, and a repeat', () => {
    const w = campus([{ id: 'a1', line: 'a', from: 'stadium', part: 0.5 }]);
    const track = w.tracks.get('a')!;
    const was = w.buses.get('a1')!.along;
    t.observe(w, { id: 'a1', lines: ['a'], at: t.pointAt(track, was - 40), seen: NOON + 10_000, source: 'feed' });
    expect(w.buses.get('a1')!.along).toBeCloseTo(was, 0);
    expect(t.observe(w, { id: 'a1', lines: ['a'], at: t.pointAt(track, 0), seen: NOON + 20_000, source: 'feed' })!.filter((x) => x.kind === 'timed')).toEqual([]);
    expect(t.observe(w, { id: 'a1', lines: ['a'], at: t.pointAt(track, 0), seen: NOON + 20_000, source: 'feed' })).toEqual([]);
    expect(t.observe(w, { id: 'zz', lines: ['a'], at: [40.7, -74.0], seen: NOON, source: 'feed' })).toBeNull();
  });
  it('tells the two sides of a road apart, by the way it points or the way it has moved', () => {
    const track = t.makeWorld(net, Z).tracks.get('a')!;
    // Coming back from Busch, on the road it also took to get there.
    const back = track.stops[7]! + (track.length - track.stops[7]!) * 0.5;
    const see = (w: t.World, along: number, seen: number, heading?: number): void => void t.observe(w, { id: 'a1', lines: ['a'], at: t.pointAt(track, along), seen, source: 'feed', ...(heading === undefined ? {} : { heading }) });
    const told = t.makeWorld(net, Z);
    see(told, back, NOON, t.headingAt(track, back));
    expect(told.buses.get('a1')).toMatchObject({ sure: true, along: expect.closeTo(back, 0) });
    const mute = t.makeWorld(net, Z);
    see(mute, back, NOON);
    expect(mute.buses.get('a1')!.sure).toBe(false);
    expect(t.outlook(mute, NOON).rides.filter((r) => r.bus)).toEqual([]);
    see(mute, back + 90, NOON + 10_000);
    expect(mute.buses.get('a1')).toMatchObject({ sure: true, along: expect.closeTo(back + 90, 0) });
    expect(t.outlook(mute, NOON + 10_000).rides.find((r) => r.bus)!.calls[0]!.stop).toBe('casc');
  });
  it('shows a rider’s bus only after it has really driven its line', () => {
    const w = t.makeWorld(net, Z);
    const track = w.tracks.get('lx')!;
    const ride = (along: number, seen: number): void => void t.observe(w, { id: 'r1', lines: ['lx'], at: t.pointAt(track, along), seen, source: 'rider' });
    ride(1000, NOON);
    ride(1100, NOON + 10_000);
    expect(t.shown(w.buses.get('r1')!, NOON + 10_000)).toBe(false);
    ride(1300, NOON + 30_000);
    expect(t.shown(w.buses.get('r1')!, NOON + 30_000)).toBe(true);
    expect(t.outlook(w, NOON + 30_000).rides.filter((r) => r.kind === 'rider')).toHaveLength(1);
    expect(t.shown(w.buses.get('r1')!, NOON + 6 * MIN)).toBe(false);
  });
  it('drives the whole of Rutgers for an hour, learns no stretch wrong, and answers fast', () => {
    const w = t.makeWorld(net, Z);
    w.whole = true;
    let now = NOON;
    const off: number[] = [];
    for (let i = 0; i < 360; i++) {
      now += 10_000;
      for (const s of t.rehearse(w, now)) for (const e of t.observe(w, s) ?? []) if (e.kind === 'timed') off.push(e.secs / e.base);
    }
    expect(off.length).toBeGreaterThan(500);
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length * 0.05)]!).toBeGreaterThan(0.8);
    expect(off[Math.floor(off.length * 0.95)]!).toBeLessThan(1.2);
    const began = performance.now();
    const o = t.outlook(w, now);
    for (let i = 0; i < 20; i++) t.plan(o, { from: feet(placeAt('foodsci')), to: feet(placeAt('hill')), at: now });
    // 20 answers and the work behind them; about 100 ms here, and GitHub's machines are some eight times slower.
    expect(performance.now() - began).toBeLessThan(3000);
  });
  it('predicts where its own buses will be', () => {
    const w = t.makeWorld(net, Z);
    let now = NOON;
    const step = (): void => { now += 10_000; for (const s of t.rehearse(w, now)) for (const e of t.observe(w, s) ?? []) if (e.kind === 'reached') reached.push(e); };
    const reached: { line: string; stop: string; bus: string; at: number }[] = [];
    for (let i = 0; i < 30; i++) step();
    const said = t.outlook(w, now).rides.filter((r) => r.line === 'lx' && r.bus).flatMap((r) => r.calls.filter((c) => c.at > now + 2 * MIN && c.at < now + 10 * MIN).map((c) => ({ bus: r.bus!, ...c })));
    reached.length = 0;
    for (let i = 0; i < 80; i++) step();
    const gaps = said.flatMap((c) => { const hit = reached.find((r) => r.bus === c.bus && r.stop === c.stop); return hit ? [Math.abs(hit.at - c.at)] : []; }).sort((a, b) => a - b);
    expect(gaps.length).toBeGreaterThan(4);
    expect(gaps[Math.floor(gaps.length / 2)]!).toBeLessThan(MIN);
  });
});

describe('how full, without a count', () => {
  const slot = { term: 'class', weekday: 2, hour: 12 };
  it('says nothing until the line has been checked against the feed often, then says what it sees', () => {
    let paces = new Map<string, t.Stat>();
    expect(t.estimate(paces, 'lx', slot, 20)).toBeNull();
    for (let i = 0; i < t.CHECKED; i++) paces = new Map([...paces, ...t.teach(paces, 'lx', slot, 0.5, 15)]); // half the riders share
    expect(t.estimate(paces, 'lx', slot, 30)).toBe('packed');
    expect(t.estimate(paces, 'lx', slot, 4)).toBe('room');
  });
  it('stays quiet on a handful of phones, when it could go either way, and off a nearly empty bus', () => {
    let paces = new Map<string, t.Stat>();
    for (let i = 0; i < 60; i++) paces = new Map([...paces, ...t.teach(paces, 'lx', slot, 0.5, 3)]); // one in ten
    expect(t.estimate(paces, 'lx', slot, 2)).toBeNull();
    expect(t.estimate(paces, 'lx', slot, 4)).toBeNull();
    expect(t.teach(paces, 'lx', slot, 0.05, 1).size).toBe(0);
  });
});

describe('where friends may be seen', () => {
  it('names a public spot, never a place anyone lives, and nothing off campus', () => {
    expect(t.spotNear(net, placeAt('hill'))).toEqual({ spot: 'hill', zone: 'Busch' });
    for (const home of net.places.filter((p) => p.kind === 'home')) expect(t.spotNear(net, home.at)).toEqual({ spot: null, zone: home.zone });
    expect(t.spotNear(net, [40.73, -74.17])).toBeNull();
  });
});

describe('a class schedule', () => {
  const read = (text: string): t.Meeting[] => t.readSchedule(text, net.places);
  it('reads the text of a registration page', () => {
    const got = read(`01:198:111:05 INTRO COMPUTER SCI
Credits: 4
Monday 10:20 AM - 11:40 AM BUS HLL - 114
Wednesday 10:20 AM - 11:40 AM BUS HLL - 114
01:640:151 CALC I MATH/PHYS
TTH 2:00 PM - 3:20 PM ARC-103`);
    expect(got).toEqual([
      { name: 'INTRO COMPUTER SCI', days: [1, 3], start: 620, end: 700, place: 'hill', room: '114' },
      { name: 'CALC I MATH/PHYS', days: [2, 4], start: 840, end: 920, place: 'arc', room: '103' },
    ]);
  });
  it('reads a screenshot, where each thing is on its own line', () => {
    const got = read(`Expository Writing\nMon Thu\n8:30 - 9:50 AM\nScott Hall 205\nGeneral Psychology\nMW\n5:40 PM – 7:00 PM\nTillett Hall 232`);
    expect(got).toEqual([
      { name: 'Expository Writing', days: [1, 4], start: 510, end: 590, place: 'scott', room: '205' },
      { name: 'General Psychology', days: [1, 3], start: 1060, end: 1140, place: 'tillett', room: '232' },
    ]);
  });
  it('gives the half of the day a time leaves out, and leaves out what it cannot read', () => {
    expect(read('Chem T 11:30 - 12:50 PM')[0]).toMatchObject({ start: 690, end: 770, place: null });
    expect(read('Chem F 1:10 - 2:30')[0]).toMatchObject({ start: 790, end: 870 });
    expect(read('lunch with Ana 12:00 - 1:00')).toEqual([]);
    expect(read('25:99 - 30:00 M')).toEqual([]);
  });
  it('reads a calendar file, in campus time', () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Data Structures', 'DTSTART;TZID=America/New_York:20270119T140000', 'DTEND;TZID=America/New_York:20270119T152000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270503', 'LOCATION:SEC 11', ' 1\\, Busch', 'END:VEVENT', 'BEGIN:VEVENT', 'SUMMARY:Recitation', 'DTSTART:20270120T151500Z', 'DTEND:20270120T161000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    expect(t.readIcs(ics, net.places, (ms) => t.localOf(ms, Z))).toEqual([
      { name: 'Data Structures', days: [2, 4], start: 840, end: 920, place: 'serc', room: '111' },
      { name: 'Recitation', days: [3], start: 615, end: 670, place: null, room: '' },
    ]);
  });
  it('is held to its shape when it is sent', () => {
    const ok = { name: ' Data\u0000  <b> ', days: [4, 2, 2], start: 840, end: 920, place: 'serc', room: '111' };
    expect(t.cleanMeetings([ok], net.places)).toEqual([{ ...ok, name: 'Data b', days: [2, 4] }]);
    for (const bad of [{ ...ok, place: 'home-1' }, { ...ok, end: 800 }, { ...ok, days: [] }, { ...ok, days: [9] }, { ...ok, name: '' }, null]) expect(t.cleanMeetings([bad], net.places)).toBeNull();
    expect(t.cleanMeetings(Array(t.MAX_MEETINGS + 1).fill(ok), net.places)).toBeNull();
  });
  it('knows the next class, and keeps one you are late for', () => {
    const list = t.cleanMeetings([{ name: 'A', days: [2], start: 600, end: 680, place: null, room: '' }, { name: 'B', days: [2], start: 840, end: 920, place: null, room: '' }], net.places)!;
    expect(t.nextClass(list, { weekday: 2, minute: 605 })?.name).toBe('A');
    expect(t.nextClass(list, { weekday: 2, minute: 611 })?.name).toBe('B');
    expect(t.nextClass(list, { weekday: 3, minute: 600 })).toBeNull();
  });
});

describe('the campus clock', () => {
  it('finds an instant on either side of the clocks changing', () => {
    expect(new Date(t.instant('2027-02-02', 0, Z)).toISOString()).toBe('2027-02-02T05:00:00.000Z');
    expect(new Date(t.instant('2027-03-14', 12 * 60, Z)).toISOString()).toBe('2027-03-14T16:00:00.000Z');
  });
  it('runs last night’s buses past midnight', () => {
    const service = [{ days: [2], from: 360, to: 1590, every: 15 }];
    expect(t.everyAt(service, t.instant('2027-02-03', 60, Z), Z)).toBe(15);
    expect(t.everyAt(service, t.instant('2027-02-03', 160, Z), Z)).toBeNull();
  });
});

describe('a published feed', () => {
  const files = {
    stops: '\ufeffstop_id,stop_name,stop_lat,stop_lon\r\n1,"Hill, North",40.5219,-74.4633\r\n2,Quads,40.52,-74.4336\r\n3,Plaza,40.5251,-74.4387\r\n',
    routes: 'route_id,route_short_name,route_long_name,route_color,route_text_color\r\nR1,B,Busch to Livi,FFEE00,000000\r\n',
    trips: 'route_id,service_id,trip_id,shape_id\r\nR1,WK,t1,\r\nR1,WK,t2,\r\nR1,SA,t3,\r\n',
    stop_times: ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...['t1,08:00:00', 't2,08:10:00', 't3,25:10:00'].flatMap((x) => { const [id, at] = x.split(','); const [h, m] = at!.split(':').map(Number); const z = (n: number): string => `${h}:${String(m! + n).padStart(2, '0')}:00`; return [`${id},${z(0)},${z(0)},1,1`, `${id},,,2,2`, `${id},${z(8)},${z(8)},3,3`, `${id},${z(12)},${z(12)},1,4`]; })].join('\n'),
    calendar: 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWK,1,1,1,1,1,0,0,20270119,20270503\nSA,0,0,0,0,0,1,0,20270119,20270503\n',
    calendar_dates: 'service_id,date,exception_type\nWK,20270315,2\nSA,20270315,1\n',
  };
  const txt = Object.fromEntries(Object.entries(files).map(([k, v]) => [`${k}.txt`, v]));
  it('becomes lines with their official colors, loops closed and the gaps between printed times filled', () => {
    const { net: n, index } = t.readGtfs(txt, []);
    expect(n.stops[0]).toMatchObject({ id: '1', name: 'Hill, North' });
    expect(n.lines).toEqual([expect.objectContaining({ id: 'R1', name: 'B', color: '#ffee00', ink: '#0b0d1c', loop: true, stops: ['1', '2', '3'], secs: [240, 240, 240] })]);
    expect(index.trips.get('t2')).toBe('R1');
    expect(t.runningOn(n, '2027-02-02')).toEqual(new Set(['WK']));
    expect(t.runningOn(n, '2027-03-15')).toEqual(new Set(['SA']));
    const w = t.makeWorld(n, Z);
    const o = t.outlook(w, t.instant('2027-02-02', 7 * 60 + 55, Z));
    expect(o.at.get('1')!.map((c) => t.localOf(c.ride.calls[c.k]!.leave, Z).minute).slice(0, 2)).toEqual([480, 490]);
    // A Saturday bus at 1:10 AM is Sunday's on the clock and Saturday's in the book.
    expect(t.outlook(w, t.instant('2027-02-07', 60, Z)).rides).toHaveLength(1);
  });

  const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
  const bytes = (no: number, b: readonly number[]): number[] => [...varint(no * 8 + 2), ...varint(b.length), ...b];
  const str = (no: number, s: string): number[] => bytes(no, [...new TextEncoder().encode(s)]);
  const int = (no: number, n: number): number[] => [...varint(no * 8), ...varint(n)];
  const float = (no: number, n: number): number[] => [...varint(no * 8 + 5), ...new Uint8Array(new Float32Array([n]).buffer)];
  const bus = (id: string, more: readonly number[] = []): number[] => bytes(2, [...str(1, `e${id}`), ...bytes(4, [...bytes(1, [...str(1, 't2'), ...str(5, 'R1')]), ...bytes(2, [...float(1, 40.5219), ...float(2, -74.4633), ...float(3, 90)]), ...int(5, 1_801_587_600), ...bytes(8, str(1, id)), ...more])]);
  it('is read off the wire: where each bus is, when, and how full', () => {
    const now = 1_801_587_605_000;
    const words = bytes(2, [...str(1, 'al'), ...bytes(5, [...bytes(5, str(2, 'R1')), ...bytes(10, bytes(1, [...str(1, 'Détour on B'), ...str(2, 'en')]))])]);
    const got = t.readRealtime(Uint8Array.from([...bytes(1, [...str(1, '2.0'), ...int(3, 1_801_587_601)]), ...bus('7', int(9, 2)), ...bus('8', int(10, 85)), ...words]), now);
    const at = [expect.closeTo(40.5219, 4), expect.closeTo(-74.4633, 4)];
    expect(got.buses).toEqual([
      { id: '7', route: 'R1', trip: 't2', at, seen: 1_801_587_600_000, full: 0.6, heading: 90 },
      { id: '8', route: 'R1', trip: 't2', at, seen: 1_801_587_600_000, full: 0.85, heading: 90 },
    ]);
    expect(got.alerts).toEqual([{ id: 'al', text: 'Détour on B', lines: ['R1'], stops: [] }]);
  });
  it('throws on one cut short, so the last good read stays', () => {
    expect(() => t.readRealtime(Uint8Array.from(bus('7')).slice(0, -3), 0)).toThrow(RangeError);
  });
});

describe('where buses come from', () => {
  it('is off unless it is said, and a feed without its addresses is riders only', () => {
    const of = (env: Record<string, string>): unknown => busSource('ten_rutgers', env);
    expect(of({})).toBeNull();
    expect(of({ CAMPUS_BUSES: 'rehearsal' })).toEqual({ kind: 'rehearsal' });
    expect(of({ CAMPUS_BUSES: 'feed', CAMPUS_BUSES_GTFS: 'http://x/g.zip', CAMPUS_BUSES_LIVE: 'https://x/v' })).toEqual({ kind: 'riders' });
    expect(of({ CAMPUS_BUSES: 'feed', CAMPUS_BUSES_GTFS: 'https://x/g.zip', CAMPUS_BUSES_LIVE: 'https://x/v,https://x/a' })).toEqual({ kind: 'feed', schedule: 'https://x/g.zip', live: ['https://x/v', 'https://x/a'] });
    expect(busSource('ten_other', { CAMPUS_BUSES: 'riders' })).toBeNull();
  });
  it('never makes buses up on the real site', () => {
    expect(busSource('ten_rutgers', { CAMPUS_BUSES: 'rehearsal', AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' })).toBeNull();
  });
});
