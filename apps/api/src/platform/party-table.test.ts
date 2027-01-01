// The table a room's phones make (docs/PARTY.md §6a): who is next to whom, and that a thrown thing is on
// exactly one phone at any moment, whatever happens to the phone it was thrown to.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const ring = (n: number): party.Table => ({ shape: 'ring', seats: names(n) });
const rows = (n: number): party.Table => ({ shape: 'rows', seats: names(n) });
const clear: party.Landing = { dark: () => false, room: () => true };
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' } as const;

describe('who is next to whom', () => {
  it('goes clockwise around a ring, with someone across only where both sides agree', () => {
    expect(party.neighbors('ring', 2, 0)).toEqual({ up: 1 });
    expect(party.neighbors('ring', 3, 0)).toEqual({ left: 1, right: 2 });
    expect(party.neighbors('ring', 4, 0)).toEqual({ up: 2, left: 1, right: 3 });
    expect(party.neighbors('ring', 5, 4)).toEqual({ left: 0, right: 3 });
  });

  it('puts the front row in front of the back row, everyone facing the same way', () => {
    // p0 p1 p2
    // p3 p4
    expect(party.neighbors('rows', 5, 0)).toEqual({ right: 1, down: 3 });
    expect(party.neighbors('rows', 5, 2)).toEqual({ left: 1 });
    expect(party.neighbors('rows', 5, 4)).toEqual({ up: 1, left: 3 });
  });

  it('is the same from both sides, and everyone can be reached, at every size', () => {
    for (const table of [ring, rows])
      for (let n = 2; n <= party.MAX_MEMBERS; n += 1) {
        const t = table(n);
        const reached = new Set(['p0']);
        for (let i = 0; i < n; i += 1)
          for (const u of t.seats)
            for (const way of party.WAYS) {
              const to = party.past(t, u, way);
              if (!to) continue;
              const back = party.edgeTo(t, to, u);
              expect(back, `${t.shape} of ${n}: ${to} has ${u} on an edge`).not.toBeNull();
              if (t.shape === 'rows') expect(back).toBe(OPPOSITE[way]);
              if (reached.has(u)) reached.add(to);
            }
        expect(reached.size, `${t.shape} of ${n}`).toBe(n);
      }
  });

  it('closes up when somebody is gone, and nobody is next to a stranger', () => {
    expect(party.past({ shape: 'ring', seats: ['p0', 'p2', 'p3'] }, 'p0', 'left')).toBe('p2');
    expect(party.past(ring(4), 'zed', 'left')).toBeNull();
    expect(party.neighbors('ring', 1, 0)).toEqual({});
  });
});

describe('a throw', () => {
  const thing: party.Thing = { id: 1, on: 'p0' };

  it('lands on the phone past that edge, coming in by the edge that faces the thrower', () => {
    expect(party.toss(ring(4), thing, 'p0', 'left', 50, clear)).toEqual({ id: 1, on: 'p1', flew: { from: 'p0', by: 'right', at: 50 } });
    expect(party.toss(ring(4), thing, 'p0', 'up', 50, clear)).toEqual({ id: 1, on: 'p2', flew: { from: 'p0', by: 'up', at: 50 } });
  });

  it('comes back from a phone that has gone dark, and from one with no room', () => {
    expect(party.toss(ring(4), thing, 'p0', 'left', 50, { ...clear, dark: (u) => u === 'p1' })).toEqual({ id: 1, on: 'p0', flew: { from: 'p0', by: 'left', at: 50, back: 'dark' } });
    expect(party.toss(ring(4), thing, 'p0', 'left', 50, { ...clear, room: () => false })).toMatchObject({ on: 'p0', flew: { back: 'full' } });
  });

  it('is refused off an edge with nobody past it, and for a thing on another phone', () => {
    expect(party.toss(ring(4), thing, 'p0', 'down', 50, clear)).toBeNull();
    expect(party.toss(ring(4), thing, 'p1', 'left', 50, clear)).toBeNull();
  });

  it('takes no longer to draw than a third of a second', () => {
    expect(party.FLIGHT_MS).toBeLessThanOrEqual(333);
  });
});
