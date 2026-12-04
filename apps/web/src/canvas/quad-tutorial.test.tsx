import { describe, expect, it } from 'vitest';
import { advance, shouldOffer, type TutorialStep } from '@/tutorial/tutorial';
import { QUAD_TUTORIAL_STEPS, practicePlace, prepare } from './quad-tutorial';

const NOW = 5_000_000;
const ROLLS = [0.99, 0.99] as const;
const START = { cells: Array.from({ length: 100 }, () => null), state: null, events: [] };

describe('the tutorial frame', () => {
  const steps: readonly TutorialStep[] = [
    { id: 'a', title: 'A', body: '', done: '' },
    { id: 'b', title: 'B', body: '', done: '' },
  ];

  it('moves on only once the step has been done, and finishes after the last', () => {
    expect(advance(steps, 0, false)).toEqual({ index: 0, finished: false });
    expect(advance(steps, 0, true)).toEqual({ index: 1, finished: false });
    expect(advance(steps, 1, true)).toEqual({ index: 1, finished: true });
  });

  it('is offered unprompted only to a signed-in player who has neither finished nor closed it', () => {
    expect(shouldOffer({ gameId: 'quad', version: 1, completed: false }, false)).toBe(true);
    expect(shouldOffer({ gameId: 'quad', version: 1, completed: true }, false)).toBe(false);
    expect(shouldOffer({ gameId: 'quad', version: 1, completed: false }, true)).toBe(false);
    expect(shouldOffer(null, false)).toBe(false); // a visitor, or the answer never came
  });
});

describe("Quad's practice round runs the real rules on a board of its own", () => {
  it('teaches the four things in order', () => {
    expect(QUAD_TUTORIAL_STEPS.map((s) => s.id)).toEqual(['place', 'battery', 'powerup', 'event']);
  });

  it('places a pixel, spends a charge, bursts a block and takes a free pixel in a Frenzy', () => {
    // Place: a new player starts full; one pixel spends one charge.
    let { next: p, result } = practicePlace(START, { x: 2, y: 2 }, '#111111', false, NOW, ROLLS);
    expect(result).toMatchObject({ ok: true, free: false, burst: false });
    expect(p.cells[2 * 10 + 2]).toBe('#111111');
    expect(p.state?.refills).toHaveLength(1); // one charge on its way back

    // Battery: the second one empties another pip.
    ({ next: p, result } = practicePlace(p, { x: 3, y: 2 }, '#111111', false, NOW + 1000, ROLLS));
    expect(p.state?.refills).toHaveLength(2);

    // Power-up: the step hands over a Burst; it paints the whole block for one charge and is spent.
    p = prepare(p, 'powerup', NOW + 2000);
    expect(p.state?.powerups).toEqual(['burst']);
    ({ next: p, result } = practicePlace(p, { x: 5, y: 5 }, '#222222', true, NOW + 3000, ROLLS));
    expect(result.ok && result.cells).toHaveLength(9);
    expect(p.cells.filter((c) => c === '#222222')).toHaveLength(9);
    expect(p.state?.powerups).toEqual([]);
    expect(p.state?.refills).toHaveLength(3);

    // Out of charges: the rules refuse, exactly as the server would.
    ({ next: p, result } = practicePlace(p, { x: 0, y: 0 }, '#333333', false, NOW + 4000, ROLLS));
    expect(result).toMatchObject({ ok: false, reason: 'cooldown' });

    // Event: a Frenzy is announced, then runs; the pixel placed in it is free.
    const before = p.state?.refills;
    p = prepare(p, 'event', NOW + 5000);
    expect(p.events).toHaveLength(1);
    ({ next: p, result } = practicePlace(p, { x: 0, y: 0 }, '#333333', false, NOW + 5000 + 7000, ROLLS));
    expect(result).toMatchObject({ ok: true, free: true });
    expect(p.state?.refills).toEqual(before); // the battery did not move
  });

  it('never grants a power-up it does not teach', () => {
    let p: Parameters<typeof practicePlace>[0] = START;
    const earned: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      const step = practicePlace(p, { x: i % 10, y: 0 }, '#444444', false, NOW + i * 60_000, [(i % 10) / 10, 0.5]);
      p = step.next;
      if (step.result.ok) earned.push(...step.result.earned);
    }
    expect(earned.length).toBeGreaterThan(0);
    expect(new Set(earned)).toEqual(new Set(['burst']));
  });
});
