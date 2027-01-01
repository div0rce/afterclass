// Space Bus, the rules alone (docs/SPACEBUS.md): every number a player can feel, that a page and the server
// work out the same flight, that nothing leaves the sky, and what the boxes do.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const g = party.space;
type State = party.space.SpacebusState;
type Bus = party.space.Bus;
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const T = g.READY_MS;
const opened = (n: number, seed = 'sky'): State => g.spacebus.tick(g.spacebus.start({ players: names(n), seed, at: 0 }), T);
const put = (s: State, i: number, to: Partial<Bus>): State => ({ ...s, sky: { ...s.sky, buses: s.sky.buses.map((b, k) => (k === i ? { ...b, ...to } : b)) } });
const boxed = (s: State, kind: party.space.Prize, x: number, y: number): State => ({ ...s, sky: { ...s.sky, boxes: [{ id: 99, kind, x, y, dx: 0 }] } });
const still = (s: State): State => ({ ...s, sky: { ...s.sky, buses: s.sky.buses.map((b) => ({ ...b, reload: Infinity })) } });
const after = (s: State, ms: number): State => g.spacebus.tick(s, s.sky.at + ms);
/** Everyone steering about at random, a few times a second. */
function flown(n: number, seed: string, ms: number, watch?: (s: State) => void): State {
  let s = opened(n, seed);
  let r = [...seed].reduce((a, c) => a + c.charCodeAt(0), n);
  const next = (): number => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let at = T; at < T + ms; at += 100) {
    s = g.spacebus.tick(s, at);
    for (const p of names(n)) if (next() < 0.25) s = g.spacebus.move(s, p, next() < 0.1 ? { t: 'stop' } : { t: 'steer', h: Math.floor(next() * 32) }, at) ?? s;
    watch?.(s);
  }
  return s;
}

describe('the numbers', () => {
  it('are the ones in docs/SPACEBUS.md', () => {
    expect({
      pilots: [g.MIN_PILOTS, g.MAX_PILOTS], ready: g.READY_MS, fly: g.FLY_MS, hits: g.HITS, wait: g.WAIT_MS, safe: g.SAFE_MS, step: g.STEP_MS, bus: g.BUS_STEP, shot: [g.SHOT_STEP, g.SHOT_MS], reload: [g.RELOAD_MS, g.COMPUTER_RELOAD_MS],
      boxes: [g.BOX_FIRST_MS, g.BOX_EVERY_MS, g.BOXES], shield: g.SHIELD, triple: g.TRIPLE_MS, tow: g.TOW_MS, window: [g.WIDE, g.TALL],
    }).toEqual({
      pilots: [2, 8], ready: 4_000, fly: 90_000, hits: 3, wait: 5_000, safe: 1_500, step: 50, bus: 30, shot: [70, 800], reload: [450, 1_000],
      boxes: [6_000, 8_000, 2], shield: 2, triple: 6_000, tow: 2_500, window: [1_000, 1_500],
    });
  });

  it('put a team on each side, and a Computer where the numbers are odd', () => {
    for (let n = 2; n <= 8; n += 1) {
      const { sky, pilots } = opened(n);
      const team = (t: number): Bus[] => sky.buses.filter((b) => b.team === t);
      expect(team(0)).toHaveLength(team(1).length);
      expect(sky.buses.filter((b) => b.cpu)).toHaveLength(n % 2);
      expect(pilots.filter((p) => p === null)).toHaveLength(n % 2);
      // Everyone starts on their own phone.
      names(n).forEach((_, i) => expect(g.windowAt(n, sky.buses[i]!)).toBe(i));
      // And the sky's rows are the table's.
      names(n).forEach((_, i) => {
        const { down } = party.neighbors('rows', n, i);
        if (down !== undefined) expect(g.corner(n, down)).toEqual({ x: g.corner(n, i).x, y: g.TALL });
      });
    }
  });
});

describe('the flight', () => {
  it('is the same on a page as on the server, from any picture, in a hundred skies', () => {
    for (let i = 0; i < 100; i += 1) {
      const s = flown(2 + (i % 7), `same-${i}`, 7_000 + i * 50);
      // A page is sent the sky as JSON and has no dice, so this stops short of the next box.
      const sent = JSON.parse(JSON.stringify(s.sky)) as party.space.Sky;
      const until = Math.min(s.sky.nextBoxAt - 50, s.sky.at + 1_000);
      let page = sent;
      for (let at = s.sky.at; at <= until; at += 16) page = g.advance(page, at);
      expect(g.advance(page, until)).toEqual(g.spacebus.tick(s, until).sky);
    }
  });

  it('crosses from one phone to the next and stays in the sky', () => {
    let s = still(opened(4));
    s = g.spacebus.move(s, 'p0', { t: 'steer', h: 0 }, T)!;
    expect(g.windowAt(4, after(s, 2_500).sky.buses[0]!)).toBe(1);
    for (const n of [2, 3, 5, 8]) flown(n, `in-${n}`, 20_000, ({ sky }) => {
      for (const b of sky.buses) if (!b.tow) expect(g.windowAt(n, b)).not.toBeNull();
      for (const b of [...sky.shots, ...sky.boxes]) expect(g.windowAt(n, b)).not.toBeNull();
    });
  });

  it('takes only a heading, from the pilot, while flying', () => {
    const s = opened(3);
    for (const bad of [null, 'x', {}, { t: 'steer' }, { t: 'steer', h: 32 }, { t: 'steer', h: 1.5 }, { t: 'steer', h: -1 }, { t: 'warp' }]) expect(g.spacebus.move(s, 'p0', bad, T)).toBeNull();
    expect(g.spacebus.move(s, 'stranger', { t: 'stop' }, T)).toBeNull();
    expect(g.spacebus.move(g.spacebus.start({ players: names(2), seed: 'a', at: 0 }), 'p0', { t: 'steer', h: 3 }, 0)).toBeNull();
  });

  it('stops a bus whose phone is locked, and gives it to a Computer when its player leaves', () => {
    const s = g.spacebus.move(opened(4), 'p1', { t: 'steer', h: 0 }, T)!;
    expect((g.spacebus.dark!(s, ['p1'], T) as State).sky.buses[1]!.go).toBe(false);
    const left = g.spacebus.drop(s, 'p1', T);
    expect([left.pilots[1], left.sky.buses[1]!.cpu, left.sky.windows]).toEqual([null, true, 4]);
  });
});

describe('the fight', () => {
  /** p0 over p2, nose to nose on two phones. */
  const duel = (): State => put(put(opened(4), 0, { x: 500, y: 1_300, h: 8, want: 8 }), 2, { x: 500, y: 1_900, reload: Infinity });

  it('takes three hits for a point, from a shot that came off another phone, then five seconds out', () => {
    let s = duel();
    let hits = 0;
    while (!s.sky.buses[2]!.out) {
      s = after(s, 50);
      hits = Math.max(hits, s.sky.buses[2]!.hits);
    }
    expect([hits, s.sky.points, s.sky.buses[0]!.knockouts, s.sky.last]).toEqual([2, [1, 0], 1, { n: 1, by: 0, of: 2 }]);
    const back = s.sky.buses[2]!.out;
    expect(back - s.sky.at).toBe(g.WAIT_MS);
    expect(g.spacebus.tick(s, back - 50).sky.buses[2]!.out).toBe(back);
    const home = g.spacebus.tick(s, back).sky.buses[2]!;
    expect([home.out, home.x, home.y, home.safe - back]).toEqual([0, home.home.x, home.home.y, g.SAFE_MS]);
  });

  it('nobody can be hit from where the other side starts', () => {
    expect(after(opened(4), 20_000).sky.buses.map((b) => b.hits)).toEqual([0, 0, 0, 0]);
  });

  it('never hits your own team, or someone who is just back', () => {
    const mates = put(put(put(opened(4), 0, { x: 500, y: 750, h: 0, want: 0 }), 1, { x: 900, y: 750, reload: Infinity }), 2, { y: 2_900 });
    expect(after(mates, 3_000).sky.buses[1]!.hits).toBe(0);
    const safe = put(duel(), 2, { safe: T + 60_000 });
    expect(after(safe, 3_000).sky.buses[2]!.hits).toBe(0);
  });

  it('boxes: a shield takes two hits, three shots at once for six seconds, a cable brings them to your phone', () => {
    const base = duel();
    const shield = after(still(boxed(base, 'shield', 500, 1_300)), 50);
    expect([shield.sky.buses[0]!.shield, shield.sky.boxes]).toEqual([2, []]);
    let s = put(base, 2, { shield: 2 });
    while (s.sky.buses[2]!.shield) s = after(s, 50);
    expect(s.sky.buses[2]!.hits).toBe(0);

    const triple = after(boxed(opened(2), 'triple', 500, 750), 50);
    expect(triple.sky.shots.filter((x) => x.by === 0)).toHaveLength(3);
    expect(triple.sky.buses[0]!.triple - triple.sky.at).toBe(g.TRIPLE_MS);

    for (const n of [2, 4, 7, 8]) {
      const towed = after(boxed(still(opened(n)), 'tow', 500, 750), 50);
      const i = towed.sky.buses.findIndex((b) => b.tow);
      expect(towed.sky.buses[i]!.team).toBe(1);
      expect(g.windowAt(n, after(towed, g.TOW_MS).sky.buses[i]!)).toBe(0);
    }
  });

  it('sends boxes across the phones', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i += 1) flown(8, `box-${i}`, 30_000, ({ sky }) => { expect(sky.boxes.length).toBeLessThanOrEqual(g.BOXES); sky.boxes.forEach((b) => seen.add(b.kind)); });
    expect([...seen].sort()).toEqual([...g.PRIZES].sort());
  });
});

describe('the end', () => {
  it('comes at ninety seconds, with the better team first and a tie shared', () => {
    const s = { ...opened(4), sky: { ...opened(4).sky, points: [3, 5] as [number, number] } };
    expect(g.spacebus.results(g.spacebus.tick(still(s), T + g.FLY_MS - 50))).toBeNull();
    const over = g.spacebus.tick(still(s), T + g.FLY_MS);
    expect(g.spacebus.results(over)).toEqual([{ userId: 'p2', score: 5, place: 1 }, { userId: 'p3', score: 5, place: 1 }, { userId: 'p0', score: 3, place: 2 }, { userId: 'p1', score: 3, place: 2 }]);
    expect(g.spacebus.deadline(over)).toBeNull();
    const tie = { ...over, sky: { ...over.sky, points: [2, 2] as [number, number] } };
    expect(g.spacebus.results(tie)!.map((r) => r.place)).toEqual([1, 1, 1, 1]);
  });

  it('a Computer goes for whoever is nearest, and shoots less than half as often as a person', () => {
    expect(after(opened(3), 20_000).sky.buses[3]!.knockouts).toBeGreaterThan(0);
    expect(g.COMPUTER_RELOAD_MS).toBeGreaterThan(2 * g.RELOAD_MS);
  });
});
