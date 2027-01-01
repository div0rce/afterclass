// Read the Room's rules (docs/READ_THE_ROOM.md): who scores what, what each phone is told and when, and
// that a room of people who never touch their phones still gets to the end.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { read } = party;
const g = read.readroom;
const name = (id: string): string => `@${id}`;
const people = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const begin = (n = 4, seed = 's'): party.read.ReadroomState => g.start({ players: people(n), seed, at: 0 });
const say = (s: party.read.ReadroomState, who: string, move: unknown, at = 1_000): party.read.ReadroomState => {
  const out = g.move(s, who, move, at);
  if (!out) throw new Error(`refused: ${who} ${JSON.stringify(move)}`);
  return out;
};

describe('Read the Room', () => {
  it('gives 3 to the closest, 1 to the near and nothing to the rest', () => {
    let s = begin(5);
    const [on, ...rest] = [s.queue[0]!, ...s.players.filter((p) => p !== s.queue[0])];
    s = say(s, on, { t: 'place', x: 50 });
    const at = [47, 50 + read.NEAR, 50 + read.NEAR + 1, 53];
    rest.forEach((p, i) => (s = say(s, p, { t: 'guess', x: at[i] })));
    expect(s.phase).toBe('show');
    expect(rest.map((p) => s.scores[p])).toEqual([3, 1, 0, 3]);
    expect(s.scores[on]).toBe(0);
  });

  it('shows the points that were paid, whoever leaves during the reveal', () => {
    let s = begin(4);
    const [on, ...rest] = [s.queue[0]!, ...s.players.filter((p) => p !== s.queue[0])];
    s = say(s, on, { t: 'place', x: 50 });
    [50, 50 + read.NEAR, 90].forEach((x, i) => (s = say(s, rest[i]!, { t: 'guess', x })));
    expect(s.phase).toBe('show');
    for (const gone of rest) {
      const left = g.drop(s, gone, 2_000);
      const { drops } = g.view(left, null, name) as party.read.ReadroomView;
      expect(drops.length).toBe(2);
      for (const d of drops) expect(d.points, d.handle).toBe(s.scores[d.handle.slice(1)]);
    }
  });

  it('tells nobody where they put themselves, or what anyone guessed, until every guess is in', () => {
    let s = begin();
    const on = s.queue[0]!;
    const [a, b, c] = s.players.filter((p) => p !== on) as [string, string, string];
    s = say(s, on, { t: 'place', x: 83 });
    s = say(s, a, { t: 'guess', x: 71 });
    for (const viewer of [b, c, null]) {
      const seen = g.view(s, viewer, name) as party.read.ReadroomView;
      expect(seen).toMatchObject({ spot: null, mine: null, drops: [], locked: [`@${a}`] });
      expect(JSON.stringify(seen)).not.toMatch(/83|71/);
    }
    expect(g.view(s, on, name)).toMatchObject({ mine: 83, yours: true });
    s = say(say(s, b, { t: 'guess', x: 1 }), c, { t: 'guess', x: 2 });
    expect(g.view(s, c, name)).toMatchObject({ spot: 83, drops: [{ handle: `@${a}`, x: 71, points: 3 }, { x: 1, points: 0 }, { x: 2, points: 0 }] });
  });

  it('refuses a move from the wrong person, in the wrong phase, twice, or off the line', () => {
    let s = begin();
    const on = s.queue[0]!;
    const other = s.players.find((p) => p !== on)!;
    expect(g.move(s, other, { t: 'place', x: 5 }, 1)).toBeNull();
    expect(g.move(s, other, { t: 'skip' }, 1)).toBeNull();
    for (const x of [-1, 101, 4.5, '5', null, Number.NaN]) expect(g.move(s, on, { t: 'place', x }, 1)).toBeNull();
    s = say(s, on, { t: 'place', x: 5 });
    expect(g.move(s, on, { t: 'guess', x: 5 }, 1)).toBeNull();
    s = say(s, other, { t: 'guess', x: 5 });
    expect(g.move(s, other, { t: 'guess', x: 6 }, 1)).toBeNull();
    for (const junk of [null, 3, 'x', [], {}]) expect(g.move(s, other, junk, 1)).toBeNull();
  });

  it('lets the person on the spot turn down two questions, each for a different one', () => {
    let s = begin();
    const on = s.queue[0]!;
    const seen = [s.deck[0]];
    for (let i = 0; i < read.SKIPS; i += 1) seen.push((s = say(s, on, { t: 'skip' })).deck[0]);
    expect(new Set(seen).size).toBe(read.SKIPS + 1);
    expect(g.move(s, on, { t: 'skip' }, 1)).toBeNull();
  });

  it('puts everybody on the spot once, and ends by itself when nobody touches a phone', () => {
    for (const n of [3, 12]) {
      let s = begin(n);
      const on = new Set<string>();
      let at = 0;
      while (g.results(s) === null) {
        on.add(s.queue[0]!);
        at = g.deadline(s)!;
        s = g.tick(s, at);
      }
      expect(on.size).toBe(n);
      expect(at).toBe(n * read.PLACE_MS);
      expect(g.results(s)!.every((r) => r.score === 0 && r.place === 1)).toBe(true);
    }
  });

  it('ends with who read each other best and worst, which takes a guess each way', () => {
    expect(read.pairs([{ by: 'a', of: 'b', off: 4 }, { by: 'b', of: 'a', off: 8 }, { by: 'a', of: 'c', off: 1 }, { by: 'c', of: 'b', off: 60 }, { by: 'b', of: 'c', off: 80 }])).toEqual([{ a: 'a', b: 'b', off: 6 }, { a: 'b', b: 'c', off: 70 }]);
  });

  it('goes on when somebody leaves, whatever they were doing', () => {
    let s = begin(5);
    const on = s.queue[0]!;
    const rest = s.players.filter((p) => p !== on);
    s = say(s, on, { t: 'place', x: 50 });
    for (const p of rest.slice(1)) s = say(s, p, { t: 'guess', x: 40 });
    expect(g.drop(s, rest[0]!, 2_000).phase).toBe('show');
    const gone = g.drop(s, on, 2_000);
    expect([gone.phase, gone.queue[0], gone.players.length]).toEqual(['place', s.queue[1], 4]);
    expect(Object.keys(gone.scores)).not.toContain(on);
  });

  it('has lines with two different ends, each short enough for its half of a small phone', () => {
    expect(new Set(read.LINES.flat()).size).toBe(read.LINES.length * 2);
    for (const end of read.LINES.flat()) expect(end.length, end).toBeLessThanOrEqual(44);
    expect(read.LINES.length).toBeGreaterThanOrEqual(party.MAX_MEMBERS * (1 + read.SKIPS));
    expect(read.LINES.flat().filter((l) => /drunk|drink|beer|shot|sex|hot\b|ugly|fat|weight|kiss/i.test(l))).toEqual([]);
  });
});
