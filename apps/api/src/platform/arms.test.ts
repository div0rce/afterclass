// Every running experiment halves the same players, so each half has to be drawn apart from the others
// (docs/EXPERIMENTS.md). A plain hash modulo an even number shares its lowest bit with the next one that does
// the same: two experiments would then move the same people, and neither read would mean anything.
import { describe, expect, it } from 'vitest';
import { feed, platform } from '@quad/core';

const ARMS: Readonly<Record<string, (userId: string) => string>> = {
  'M-01': (u) => feed.learnArm(u, '2027-03-01', '2027-02-01'),
  'P-01': (u) => platform.pulseArm(u),
  'O-01': (u) => platform.offerArm(u),
  'C-01': (u) => platform.brainArm(u),
  'W-01': (u) => platform.winbackArm(u),
};
const PLAYERS = Array.from({ length: 20_000 }, (_, i) => `cm${platform.fnv1a(`player ${i}`).toString(36)}${i}`);

describe('the halves the experiments cut players into', () => {
  const first = Object.fromEntries(Object.entries(ARMS).map(([id, arm]) => {
    const one = arm(PLAYERS[0] as string);
    return [id, PLAYERS.map((u) => arm(u) === one)];
  }));
  const ids = Object.keys(ARMS);

  it('are halves', () => {
    for (const id of ids) expect(Math.abs((first[id] as boolean[]).filter(Boolean).length / PLAYERS.length - 0.5), id).toBeLessThan(0.02);
  });

  it('do not coincide: being in one half says nothing about any other', () => {
    for (const a of ids) {
      for (const b of ids) {
        if (a >= b) continue;
        const same = (first[a] as boolean[]).filter((x, i) => x === (first[b] as boolean[])[i]).length / PLAYERS.length;
        expect(Math.abs(same - 0.5), `${a} and ${b}`).toBeLessThan(0.02);
      }
    }
  });
});
