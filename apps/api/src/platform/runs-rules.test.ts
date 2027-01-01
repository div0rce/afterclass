// Solo runs (docs/RUNS.md): the same seed and the same touches are always the same run, and a run that
// could not have been played is refused. The game here is a toy, so only the machine is under test.
import { describe, expect, it } from 'vitest';
import { runs } from '@quad/core';

interface Toy extends runs.Dice {
  at: number;
  score: number;
}
/** Tap when the coin is heads for a point. It lasts two seconds. */
const TOY: runs.RunRules<Toy> = {
  id: 'toy', version: 3, maxTicks: 100, maxTouches: 5,
  start: (seed) => ({ dice: seed, at: 0, score: 0 }),
  isTouch: (nums) => nums.length === 1 && (nums[0] as number) >= 0 && (nums[0] as number) <= 9,
  touch: (s, nums) => {
    s.score += nums[0] as number;
    return true;
  },
  step: (s) => {
    runs.roll(s, 2);
    s.at += 1;
  },
  over: (s) => s.at >= 60,
  score: (s) => s.score,
};
const dealt = { seed: 7, version: 3, beganMs: 1_000_000 };
const LATER = dealt.beganMs + 60_000;

describe('a solo run', () => {
  it('rolls the same numbers from the same seed, everywhere', () => {
    const s = { dice: 1 };
    // Pinned: another stream would make every stored run a different game.
    expect(Array.from({ length: 6 }, () => runs.roll(s, 1000))).toMatchInlineSnapshot(`
      [
        67,
        833,
        787,
        821,
        403,
        352,
      ]
    `);
    expect([0, -1, 1.5, runs.SEED_MAX + 1, '5', null].map(runs.isSeed)).toEqual([false, false, false, false, false, false]);
    expect(runs.isSeed(runs.SEED_MAX)).toBe(true);
  });

  it('is played from its log: each touch lands on its own tick', () => {
    expect(runs.replay(TOY, 7, [[0, 2], [10, 3], [10, 1]])).toMatchObject({ score: 6, ticks: 60, finished: true });
    // A touch after the end never lands.
    expect(runs.replay(TOY, 7, [[59, 2], [60, 9]]).score).toBe(2);
    expect(runs.replay(TOY, 7, [[0, 2]], 30)).toMatchObject({ ticks: 30, finished: false });
  });

  it('is judged by what was done, never by what was claimed', () => {
    expect(runs.judge(TOY, dealt, [[0, 2], [10, 3]], LATER)).toMatchObject({ score: 5, ticks: 60 });
    for (const bad of [null, {}, 'x', [1], [[]], [[0]], [[0, 10]], [[0, 1, 1]], [[1.5, 1]], [[-1, 1]], [[100, 1]], [[5, 1], [4, 1]], [[0, '1']], Array.from({ length: 6 }, () => [0, 1])]) {
      expect(runs.judge(TOY, dealt, bad, LATER), JSON.stringify(bad)).toEqual({ refused: 'log' });
    }
  });

  it('takes as long as it takes: a run back too soon or left too long is refused', () => {
    const over = dealt.beganMs + 2_000;
    expect(runs.judge(TOY, dealt, [], over - runs.EARLY_MS - 1)).toEqual({ refused: 'early' });
    expect(runs.judge(TOY, dealt, [], over - runs.EARLY_MS)).toMatchObject({ score: 0 });
    expect(runs.judge(TOY, dealt, [], dealt.beganMs + runs.DEAL_MS)).toMatchObject({ score: 0 });
    expect(runs.judge(TOY, dealt, [], dealt.beganMs + runs.DEAL_MS + 1)).toEqual({ refused: 'late' });
    expect(runs.judge(TOY, { ...dealt, version: 2 }, [], LATER)).toEqual({ refused: 'version' });
    expect(runs.judge({ ...TOY, over: () => false }, dealt, [], LATER)).toEqual({ refused: 'unfinished' });
  });

  it('runs at the pace its game asks for, and is called too quick by that pace', () => {
    const fine = { ...TOY, tps: 60 };
    expect([runs.tpsOf(TOY), runs.tpsOf(fine)]).toEqual([30, 60]);
    // Sixty ticks are two seconds in one and one second in the other.
    const after = (ms: number) => dealt.beganMs + ms;
    expect(runs.judge(TOY, dealt, [], after(2000 - runs.EARLY_MS - 10))).toEqual({ refused: 'early' });
    expect(runs.judge(fine, { ...dealt }, [], after(0))).toMatchObject({ score: 0 });
    expect(runs.judge({ ...fine, over: (s: Toy) => s.at >= 100 }, dealt, [], after(100))).toEqual({ refused: 'early' });
  });

  it('is played on the rung it was dealt on', () => {
    const ladder = { ...TOY, rungs: 3, start: (seed: number, rung = 0) => ({ dice: seed, at: 0, score: rung * 100 }) };
    expect(runs.judge(ladder, { ...dealt, rung: 2 }, [[0, 2]], LATER)).toMatchObject({ score: 202 });
    expect(runs.judge(ladder, { ...dealt, rung: null }, [[0, 2]], LATER)).toMatchObject({ score: 2 });
  });

  it('can be judged a slice at a time, with the same answer and a breath between', async () => {
    const long = { ...TOY, maxTicks: 1000, over: (s: Toy) => s.at >= 900 };
    let breaths = 0;
    const gentle = await runs.judgeGently(long, dealt, [[0, 2], [880, 3]], LATER, async () => void (breaths += 1));
    expect(gentle).toEqual(runs.judge(long, dealt, [[0, 2], [880, 3]], LATER));
    expect(gentle).toMatchObject({ score: 5 });
    expect(breaths).toBe(6);
  });
});
