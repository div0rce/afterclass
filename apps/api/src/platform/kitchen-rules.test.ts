// Order Up, the rules alone (docs/KITCHEN.md): every number a player can feel, that food is on exactly one
// phone at any moment, that an order lands where it cannot be made, and that a night can be won and lost.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { playNight } from '../__tests__/kitchen-crew.js';

const k = party.orderUp;
type State = party.orderUp.KitchenState;
type Food = party.orderUp.Food;
const cooks = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const opened = (n: number, seed = 'night'): State => k.kitchen.tick(k.kitchen.start({ players: cooks(n), seed, at: 0 }), k.READY_MS);
const T = k.READY_MS + 100;
const at = (s: State, station: party.orderUp.Station): string => s.table.seats.find((u) => s.stations[u]!.includes(station))!;
const view = (s: State, who: string | null): party.orderUp.KitchenView => k.kitchen.view(s, who, (u) => `@${u}`) as party.orderUp.KitchenView;
/** `food` on phones of our choosing. */
const laid = (s: State, ...food: Partial<Food>[]): State => ({ ...s, food: food.map((f, i) => ({ id: 900 + i, on: 'p0', part: 'patty', state: 'raw', place: 'counter', ...f }) as Food) });
const ordered = (s: State, dish: party.orderUp.Dish, from = T, patience = 60_000): State => ({ ...s, orders: [{ id: 800, dish, on: at(s, 'grill'), at: from, until: from + patience }] });
const inRound = (round: number, n = 4): State => k.kitchen.tick({ ...opened(n), round, phase: 'ready', phaseAt: 0, phaseEnds: k.READY_MS, orders: [] }, k.READY_MS);

describe('the numbers', () => {
  it('are the ones in docs/KITCHEN.md', () => {
    expect({
      cooks: [k.MIN_COOKS, k.MAX_COOKS], rounds: k.ROUNDS, round: k.ROUND_MS, ready: k.READY_MS, rest: k.REST_MS, plate: k.PLATE_POINTS, quick: k.QUICK_POINTS, share: k.QUICK_SHARE,
      walkouts: k.WALKOUTS, counter: k.COUNTER, patience: k.PATIENCE_MS, gap: k.GAP_MS, last: k.LAST_ORDER_MS, lights: k.LIGHTS_MS, team: k.TEAM, strikes: k.PROBLEM_AT, douse: [k.DOUSE_TAPS, k.DOUSE_MIN_MS],
    }).toEqual({
      cooks: [2, 8], rounds: 5, round: 120_000, ready: 4_000, rest: 7_000, plate: 100, quick: 150, share: 0.5,
      walkouts: 3, counter: 5, patience: [60_000, 56_000, 52_000, 48_000, 45_000], gap: [17_000, 15_500, 14_000, 13_000, 12_000], last: 15_000, lights: 12_000, team: 3,
      strikes: { fire: 30_000, lights: 52_000, swap: 74_000, team: 92_000 }, douse: [10, 1_000],
    });
    // The first move comes within five seconds of Go.
    expect(k.READY_MS).toBeLessThan(5_000);
  });

  it('give every dish parts of its own, so a plate is never two dishes', () => {
    const plates = k.DISHES.map((d) => [...k.MENU[d]].sort().join());
    expect(new Set(plates).size).toBe(k.DISHES.length);
    for (const d of k.DISHES) expect(k.MENU[d].length).toBeLessThanOrEqual(k.SLOTS.window);
  });

  it('make each phone one station, with the window chopping only when there are two cooks', () => {
    expect(k.line(2)).toEqual([['grill'], ['board', 'window']]);
    for (let n = 3; n <= 8; n += 1) {
      expect(k.line(n)).toHaveLength(n);
      for (const spot of k.line(n)) expect(spot).toHaveLength(1);
      expect(k.line(n).flat().filter((s) => s === 'window')).toHaveLength(1);
    }
    expect(new Set(k.line(6).flat())).toEqual(new Set(k.STATIONS));
  });

  it('add one problem each round, and every dish on offer can be made', () => {
    expect([1, 2, 3, 4, 5].map((r) => k.problemsOf(r))).toEqual([[], ['fire'], ['fire', 'lights'], ['fire', 'lights', 'swap'], ['fire', 'lights', 'swap', 'team']]);
    for (let n = 2; n <= 8; n += 1)
      for (const round of [1, 5]) {
        const stations = new Set(k.line(n).flat());
        const menu = k.menuFor(stations, round);
        expect(menu.length).toBeGreaterThanOrEqual(4);
        for (const d of menu) for (const p of k.MENU[d]) expect(stations.has(k.MADE_AT[p])).toBe(true);
      }
  });
});

describe('a thing is on exactly one phone', () => {
  /** Every thing once, on a phone that is still playing, where that phone can have it. */
  const sound = (s: State): void => {
    expect(new Set(s.food.map((f) => f.id)).size).toBe(s.food.length);
    for (const f of s.food) {
      expect(s.table.seats, `thing ${f.id}`).toContain(f.on);
      if (f.place !== 'counter') expect(s.stations[f.on]).toContain(f.place === 'plate' ? 'window' : k.MADE_AT[f.part]);
    }
    for (const u of s.table.seats) expect(s.food.filter((f) => f.on === u && f.place === 'counter').length).toBeLessThanOrEqual(k.COUNTER);
    // What the phones are sent adds up to the same things, each on one of them.
    const sent = s.table.seats.flatMap((u) => { const { you } = view(s, u); return [...you!.counter, ...you!.tool, ...you!.plate].map((f) => f.id); });
    expect([...sent].sort((a, b) => a - b)).toEqual(s.food.map((f) => f.id).sort((a, b) => a - b));
  };

  it('through whole nights, with two to eight cooks', () => {
    for (let n = 2; n <= 8; n += 1) playNight(n, `sound-${n}`, { beat: 2_600, shout: 7_000, watch: (s) => { if (s.nextId % 7 === 0) sound(s); } });
  }, 30_000);

  it('when phones go dark and drop out one after another with food in the air', () => {
    for (let round = 0; round < 40; round += 1) {
      let s = opened(8, `drop-${round}`);
      const ids = Array.from({ length: 24 }, (_, i) => ({ id: 500 + i, on: `p${i % 8}`, part: k.PARTS[i % 8]!, state: i % 3 ? 'raw' : 'ready' } as const));
      s = laid(s, ...ids);
      s = k.kitchen.move(s, at(s, 'grill'), { t: 'put', id: s.food.find((f) => f.on === at(s, 'grill') && f.part === 'patty')?.id ?? 0 }, T) ?? s;
      for (let gone = 0; gone < 6; gone += 1) {
        const who = s.table.seats[(round + gone * 3) % s.table.seats.length]!;
        const near = party.WAYS.map((way) => ({ way, to: party.past(s.table, who, way) })).find((e) => e.to)!;
        // A throw at the phone that just went dark comes back to whoever threw it.
        s = k.kitchen.dark!(s, [who], T);
        const back = party.edgeTo(s.table, near.to!, who)!;
        const mine = s.food.find((f) => f.on === near.to && f.place === 'counter');
        if (mine) {
          s = k.kitchen.move(s, near.to!, { t: 'throw', id: mine.id, way: back }, T)!;
          expect(s.food.find((f) => f.id === mine.id)).toMatchObject({ on: near.to, flew: { back: 'dark' } });
        }
        sound(s);
        // A throw out of the phone just before it is gone stays with the phone it landed on.
        s = k.kitchen.drop(s, who, T);
        expect(s.table.seats).not.toContain(who);
        sound(s);
      }
    }
  });

  it('keeps what a lost phone held while any counter has room', () => {
    const s = laid(opened(4), { id: 1, on: 'p2' }, { id: 2, on: 'p2' }, { id: 3, on: 'p0' });
    const after = k.kitchen.drop(s, 'p2', T);
    expect(after.food.map((f) => f.id).sort()).toEqual([1, 2, 3]);
  });

  it('bounces off a full counter', () => {
    const s = opened(4);
    const full = laid(s, { id: 1, on: 'p0' }, ...Array.from({ length: k.COUNTER }, (_, i) => ({ id: 10 + i, on: 'p1' })));
    expect(k.kitchen.move(full, 'p0', { t: 'throw', id: 1, way: 'left' }, T)!.food[0]).toMatchObject({ on: 'p0', flew: { back: 'full', by: 'left' } });
  });
});

describe('orders', () => {
  it('never land on the window, and land on a phone that makes none of it whenever there is one', () => {
    for (let n = 2; n <= 8; n += 1)
      for (let i = 0; i < 60; i += 1) {
        const s = opened(n, `land-${i}`);
        const o = s.orders[0]!;
        expect(s.stations[o.on]).not.toContain('window');
        const makes = (u: string): number => k.MENU[o.dish].filter((p) => s.stations[u]!.includes(k.MADE_AT[p])).length;
        const others = s.table.seats.filter((u) => !s.stations[u]!.includes('window'));
        expect(makes(o.on)).toBe(Math.min(...others.map(makes)));
      }
  });

  it('are sent to the one phone they landed on, and to nobody else', () => {
    const s = ordered(opened(4), 'burger');
    for (const u of [...s.table.seats, null]) {
      const sent = JSON.stringify(view(s, u));
      expect(sent.includes('"burger"'), String(u)).toBe(u === s.orders[0]!.on);
    }
  });

  it('skip a phone that has gone dark', () => {
    for (let i = 0; i < 30; i += 1) {
      const start = k.kitchen.start({ players: cooks(5), seed: `dark-${i}`, at: 0 });
      const dark = start.table.seats.find((u) => !start.stations[u]!.includes('window'))!;
      expect(k.kitchen.tick(k.kitchen.dark!(start, [dark], 0), T).orders[0]!.on).not.toBe(dark);
    }
  });

  it('come from crates that are never on the phone that could use them', () => {
    for (let n = 2; n <= 8; n += 1) {
      const s = opened(n, `crate-${n}`);
      for (const [part, u] of Object.entries(s.crates)) expect(s.stations[u!]).not.toContain(k.MADE_AT[part as party.orderUp.Part]);
      expect(Object.keys(s.crates).length).toBe(k.PARTS.filter((p) => k.line(n).flat().includes(k.MADE_AT[p])).length);
    }
  });

  it('pay 150 when quick and 100 when not, and clear the plate', () => {
    const s = opened(4);
    const w = at(s, 'window');
    const plated = ordered(laid(s, { on: w, part: 'lettuce', state: 'ready', place: 'plate' }, { on: w, part: 'patty', state: 'ready', place: 'plate' }), 'burger');
    const quick = k.kitchen.move(plated, w, { t: 'ring' }, T + 30_000)!;
    expect(quick).toMatchObject({ score: 150, served: 1, food: [], orders: [], said: { kind: 'served', dish: 'burger', points: 150 } });
    expect(k.kitchen.move(plated, w, { t: 'ring' }, T + 30_001)!.score).toBe(100);
  });

  it('are not served by the wrong plate, a short plate or an empty one', () => {
    const s = opened(4);
    const w = at(s, 'window');
    const wants = ordered(s, 'burger');
    expect(k.kitchen.move(wants, w, { t: 'ring' }, T)).toBeNull();
    expect(k.kitchen.move({ ...laid(wants, { on: w, part: 'patty', state: 'ready', place: 'plate' }), orders: wants.orders }, w, { t: 'ring' }, T)).toBeNull();
    // Only what is ready goes on a plate.
    for (const state of ['raw', 'burnt'] as const) expect(k.kitchen.move(laid(s, { id: 1, on: w, state }), w, { t: 'plate', id: 1 }, T)).toBeNull();
  });

  it('walk out when their time is up, and the third one closes the kitchen and is named', () => {
    const s = opened(4);
    const three: State = { ...s, orders: (['burger', 'salad', 'wrap'] as const).map((dish, i) => ({ id: i, dish, on: 'p0', at: T, until: T + 1_000 * (i + 1) })) };
    const two = k.kitchen.tick(three, T + 2_000);
    expect(two).toMatchObject({ phase: 'cook', walked: ['burger', 'salad'], said: { kind: 'walkout', dish: 'salad' } });
    expect(k.kitchen.results(two)).toBeNull();
    const shut = k.kitchen.tick(two, T + 3_000);
    expect(shut.phase).toBe('over');
    expect(k.kitchen.results(shut)).toHaveLength(4);
    expect(k.kitchen.ending!(shut, (u) => u)).toEqual({ round: 1, served: 0, walked: ['burger', 'salad', 'wrap'], closed: true });
  });
});

describe('a station', () => {
  it('cooks between too soon and too late', () => {
    const s = opened(4);
    const g = at(s, 'grill');
    const on = k.kitchen.move(laid(s, { id: 1, on: g, part: 'patty' }), g, { t: 'put', id: 1 }, T)!;
    const take = (after: number): State | null => k.kitchen.move(on, g, { t: 'take', id: 1 }, T + after);
    expect(take(2_999)).toBeNull();
    expect(take(3_000)!.food[0]).toMatchObject({ state: 'ready', place: 'counter' });
    expect(take(6_000)!.food[0]).toMatchObject({ state: 'ready' });
    expect(take(6_001)!.food[0]).toMatchObject({ state: 'burnt' });
  });

  it('chops no faster than hands can', () => {
    const s = opened(4);
    const b = at(s, 'board');
    const on = k.kitchen.move(laid(s, { id: 1, on: b, part: 'tomato' }), b, { t: 'put', id: 1 }, T)!;
    expect(k.kitchen.move(on, b, { t: 'take', id: 1 }, T + 399)).toBeNull();
    expect(k.kitchen.move(on, b, { t: 'take', id: 1 }, T + 400)!.food[0]).toMatchObject({ state: 'ready' });
  });

  it('only takes its own parts, only as many as it has room for, and only from its own cook', () => {
    const s = opened(4);
    const g = at(s, 'grill');
    const f = at(s, 'fryer');
    expect(k.kitchen.move(laid(s, { id: 1, on: f, part: 'patty' }), f, { t: 'put', id: 1 }, T)).toBeNull();
    expect(k.kitchen.move(laid(s, { id: 1, on: g, part: 'patty' }), f, { t: 'put', id: 1 }, T)).toBeNull();
    const busy = laid(s, { id: 1, on: g }, { on: g, place: 'tool', since: T }, { on: g, place: 'tool', since: T });
    expect(k.kitchen.move(busy, g, { t: 'put', id: 1 }, T)).toBeNull();
  });

  it('keeps its food while the counter is full, and lets it burn', () => {
    const s = opened(4);
    const g = at(s, 'grill');
    const stuck = laid(s, { id: 1, on: g, place: 'tool', since: T }, ...Array.from({ length: k.COUNTER }, () => ({ on: g })));
    expect(k.kitchen.move(stuck, g, { t: 'take', id: 1 }, T + 4_000)).toBeNull();
  });

  it('refuses anything that is not a move, and every move outside a round', () => {
    const s = opened(4);
    for (const bad of [null, 1, 'ring', {}, { t: 'x' }, { t: 'grab' }, { t: 'grab', part: 'gold' }, { t: 'throw', id: 1, way: 'over' }, { t: 'take', id: '1' }, { t: 'douse' }]) expect(k.kitchen.move(s, 'p0', bad, T), JSON.stringify(bad)).toBeNull();
    const waiting = k.kitchen.start({ players: cooks(4), seed: 'x', at: 0 });
    const [part, u] = Object.entries(waiting.crates)[0]!;
    expect(k.kitchen.move(waiting, u!, { t: 'grab', part }, 10)).toBeNull();
  });
});

describe('what goes wrong', () => {
  it('fire: takes the fryer and what is in it, until its cook puts it out', () => {
    const s = inRound(2);
    const f = at(s, 'fryer');
    const lit = k.kitchen.tick(laid({ ...s, orders: [] }, { id: 1, on: f, part: 'fries', place: 'tool', since: T }, { id: 2, on: f, part: 'fries' }), k.READY_MS + k.PROBLEM_AT.fire);
    const t = k.READY_MS + k.PROBLEM_AT.fire;
    expect(lit).toMatchObject({ fire: { station: 'fryer', on: f }, said: { kind: 'fire' } });
    expect(lit.food[0]).toMatchObject({ state: 'burnt' });
    expect(k.kitchen.move(lit, f, { t: 'put', id: 2 }, t + 2_000)).toBeNull();
    expect(k.kitchen.move(lit, at(s, 'grill'), { t: 'douse' }, t + 2_000)).toBeNull();
    expect(k.kitchen.move(lit, f, { t: 'douse' }, t + 999)).toBeNull();
    const out = k.kitchen.move(lit, f, { t: 'douse' }, t + 1_000)!;
    expect(out.fire).toBeNull();
    expect(k.kitchen.move(out, f, { t: 'put', id: 2 }, t + 2_000)).not.toBeNull();
    // A kitchen with no fryer burns at the grill.
    expect(k.kitchen.tick({ ...inRound(2, 3), orders: [] }, t).fire?.station).toBe('grill');
  });

  it('lights: out for twelve seconds on every phone', () => {
    const s = k.kitchen.tick({ ...inRound(3), orders: [] }, k.READY_MS + k.PROBLEM_AT.lights);
    for (const u of s.table.seats) expect(view(s, u).lightsUntil).toBe(k.READY_MS + 52_000 + 12_000);
  });

  it('swap: two phones trade stations with what is cooking there, and crates and orders stay fair', () => {
    for (let i = 0; i < 40; i += 1) {
      const s: State = { ...inRound(4), seed: `swap-${i}`, struck: 2, orders: [], nextOrderAt: 1e9 };
      const cooking = s.table.seats.flatMap((u, n) => (s.stations[u]![0] === 'window' ? [] : [{ id: n, on: u, part: k.PARTS.find((p) => k.MADE_AT[p] === s.stations[u]![0])!, place: 'tool' as const, since: T }]));
      const on = { ...laid(s, ...cooking), orders: [{ id: 1, dish: 'burger' as const, on: at(s, 'grill'), at: T, until: 1e9 }] };
      const after = k.kitchen.tick(on, k.READY_MS + k.PROBLEM_AT.swap);
      const moved = s.table.seats.filter((u) => after.stations[u] !== s.stations[u]);
      expect(moved).toHaveLength(2);
      for (const f of after.food) expect(after.stations[f.on]).toContain(k.MADE_AT[f.part]);
      for (const [part, u] of Object.entries(after.crates)) expect(after.stations[u!]).not.toContain(k.MADE_AT[part as party.orderUp.Part]);
      expect(after.stations[after.orders[0]!.on]).not.toContain('window');
    }
  });

  it('team: three orders at once', () => {
    const s: State = { ...inRound(5), struck: 3, orders: [], nextOrderAt: 1e9 };
    expect(k.kitchen.tick(s, k.READY_MS + k.PROBLEM_AT.team).orders).toHaveLength(3);
  });
});

describe('a night', () => {
  it('plays out the same however late it is looked at', () => {
    for (let n = 2; n <= 8; n += 1) {
      const start = k.kitchen.start({ players: cooks(n), seed: `late-${n}`, at: 0 });
      let often = start;
      for (let t = 0; t <= 200_000; t += 250) often = k.kitchen.tick(often, t);
      expect(k.kitchen.tick(start, 200_000)).toEqual(often);
    }
  });

  it('survives being stored as JSON between moves', () => {
    playNight(4, 'json', { beat: 3_000, shout: 6_000, watch: (s) => { if (s.nextId % 11 === 0) expect(JSON.parse(JSON.stringify(s))).toEqual(s); } });
  });

  it('wipes the kitchen down between rounds and keeps the score and the walkouts', () => {
    const s: State = { ...laid(opened(4), { on: 'p0' }), score: 400, walked: ['burger'], orders: [] };
    const rest = k.kitchen.tick({ ...s, nextOrderAt: 1e9 }, k.READY_MS + k.ROUND_MS);
    expect(rest).toMatchObject({ phase: 'rest', food: [], orders: [], score: 400, walked: ['burger'] });
    expect(k.kitchen.tick(rest, k.READY_MS + k.ROUND_MS + k.REST_MS)).toMatchObject({ phase: 'ready', round: 2 });
  });

  it('goes on a cook short, with every station the smaller kitchen needs', () => {
    for (let n = 3; n <= 8; n += 1)
      for (const gone of cooks(n)) {
        const s = k.kitchen.drop(opened(n, `short-${n}`), gone, T);
        const spots = (x: readonly (readonly string[])[]): string[] => x.map(String).sort();
        expect(spots(Object.values(s.stations))).toEqual(spots(k.line(n - 1)));
        const menu = k.menuFor(new Set(Object.values(s.stations).flat()), 5);
        for (const o of s.orders) expect(menu).toContain(o.dish);
      }
  });

  it('is easy to begin and hard to finish: how the numbers were set', () => {
    for (const n of [2, 4, 6, 8]) {
      const nights = (beat: number): number[] => ['a', 'b', 'c', 'd'].map((seed) => { const { state } = playNight(n, seed, { beat, shout: beat * 3 }); return state.walked.length < k.WALKOUTS ? 6 : state.round; });
      // A crew that talks over each other still sees the second round, a loose one gets further, a tight one closes up with the lights on.
      expect(Math.min(...nights(3_200)), `${n} cooks, slow`).toBeGreaterThanOrEqual(2);
      expect(Math.min(...nights(2_600)), `${n} cooks, middling`).toBeGreaterThanOrEqual(3);
      expect(Math.min(...nights(1_000)), `${n} cooks, tight`).toBe(6);
    }
    // Nobody cooking: three tables walk in the first round.
    const idle = k.kitchen.tick(k.kitchen.start({ players: cooks(4), seed: 'idle', at: 0 }), 200_000);
    expect(idle).toMatchObject({ phase: 'over', round: 1, score: 0 });
  }, 60_000);
});
