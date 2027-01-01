// On Trial's rules (docs/ON_TRIAL.md): who does what in each case, the count, the points and the charges.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { trial: t } = party;
const g = t.ontrial;
type S = party.trial.TrialState;
type V = party.trial.TrialView;
const name = (id: string): string => `@${id}`;
const people = (k: number): string[] => Array.from({ length: k }, (_, i) => `p${i}`);
const begin = (k = 6, seed = 's'): S => g.start({ players: people(k), seed, at: 0 });
const until = (s: S, phase: S['phase']): S => {
  let now = s;
  while (now.phase !== phase) now = g.tick(now, g.deadline(now)!);
  return now;
};
const jury = (s: S): string[] => s.players.filter((p) => ![s.now.accused, s.now.roast, s.now.defend].includes(p));
const vote = (s: S, votes: readonly boolean[]): S => jury(s).reduce((x, p, i) => (votes[i] === undefined ? x : g.move(x, p, { t: 'vote', guilty: votes[i] }, s.endsAt - 1)!), s);

describe('On Trial', () => {
  it('accuses everybody once, with three different people in every case, up to eight cases', () => {
    for (let k = t.MIN_COURT; k <= t.MAX_COURT; k += 1) {
      let s = begin(k);
      const accused: string[] = [];
      const charges: number[] = [];
      while (g.results(s) === null) {
        if (s.phase === 'charge') {
          accused.push(s.now.accused);
          charges.push(s.now.charge);
          expect(new Set([s.now.accused, s.now.roast, s.now.defend]).size).toBe(3);
        }
        s = g.tick(s, g.deadline(s)!);
      }
      expect(accused.length).toBe(Math.min(k, t.CASES));
      expect(new Set(accused).size).toBe(accused.length);
      expect(new Set(charges).size).toBe(charges.length);
    }
  });

  it('pays the lawyer who won, and the accused for walking', () => {
    const s = until(begin(), 'vote');
    const { accused, roast, defend } = s.now;
    expect(vote(s, [true, true, false])).toMatchObject({ phase: 'verdict', scores: { [roast]: t.LAWYER_POINTS }, walked: { [accused]: false } });
    expect(vote(s, [true, false, false]).scores).toEqual({ [defend]: t.LAWYER_POINTS, [accused]: t.WALK_POINTS });
    // A tie lets them walk; a jury that says nothing pays nobody.
    const tie = g.tick(vote(s, [true, false]), s.endsAt);
    expect(tie.scores).toEqual({ [defend]: t.LAWYER_POINTS, [accused]: t.WALK_POINTS });
    expect(g.tick(s, s.endsAt)).toMatchObject({ phase: 'verdict', scores: {}, walked: { [accused]: true } });
  });

  it('keeps a verdict that is in, whoever leaves while it is on the screen', () => {
    const s = vote(until(begin(), 'vote'), [true, true, false]);
    const said = g.view(s, null, name) as V;
    expect(said.verdict).toEqual({ guilty: true, yes: 2, no: 1 });
    for (const p of s.players) expect((g.view(g.drop(s, p, s.endsAt - 1), null, name) as V).verdict).toEqual(said.verdict);
    // Before it is in, a vote still goes with whoever cast it.
    const open = until(begin(), 'vote');
    const voter = jury(open)[0]!;
    expect(g.drop(g.move(open, voter, { t: 'vote', guilty: true }, open.endsAt - 1)!, voter, open.endsAt - 1).votes).toEqual({});
  });

  it('only lets the jury vote, once, and keeps the count to itself until it is in', () => {
    let s = until(begin(), 'vote');
    for (const p of [s.now.accused, s.now.roast, s.now.defend, 'x']) expect(g.move(s, p, { t: 'vote', guilty: true }, 1)).toBeNull();
    const [a, b] = jury(s) as [string, string];
    for (const guilty of [1, 'yes', null, undefined]) expect(g.move(s, a, { t: 'vote', guilty }, 1)).toBeNull();
    s = g.move(s, a, { t: 'vote', guilty: true }, 1)!;
    expect(g.move(s, a, { t: 'vote', guilty: false }, 1)).toBeNull();
    const v = g.view(s, b, name) as V;
    expect([v.voted, v.jury, v.verdict, v.you!.vote]).toEqual([1, 3, null, null]);
    expect((g.view(s, a, name) as V).you!.vote).toBe(true);
    expect((g.view(vote(until(begin(), 'vote'), [true, true, false]), b, name) as V).verdict).toEqual({ guilty: true, yes: 2, no: 1 });
  });

  it('lets the accused ask for another charge once, and a lawyer sit down early', () => {
    let s = begin();
    const { accused, roast, defend, charge } = s.now;
    expect(g.move(s, roast, { t: 'swap' }, 1)).toBeNull();
    s = g.move(s, accused, { t: 'swap' }, 1)!;
    expect(s.now.charge).not.toBe(charge);
    expect(g.move(s, accused, { t: 'swap' }, 2)).toBeNull();
    s = until(s, 'roast');
    expect(g.move(s, defend, { t: 'rest' }, 1)).toBeNull();
    s = g.move(s, roast, { t: 'rest' }, 10_000)!;
    expect([s.phase, s.endsAt]).toEqual(['defend', 10_000 + t.SPEAK_MS]);
  });

  it('goes on when anybody leaves at any moment, and never accuses one person twice', () => {
    for (let k = 5; k <= 12; k += 1)
      for (let gone = 0; gone < k; gone += 1)
        for (const steps of [0, 1, 3, 4, 7, 9, 13]) {
          let s = begin(k);
          const accused: string[] = [];
          for (let i = 0; g.results(s) === null; i += 1) {
            if (i === steps) s = g.drop(s, `p${gone}`, g.deadline(s)! - 1);
            if (g.results(s) !== null) break;
            if (s.phase === 'verdict') accused.push(s.now.accused);
            if (i >= steps) expect(s.players).not.toContain(`p${gone}`);
            if (i > steps && s.phase !== 'verdict') for (const p of [s.now.accused, s.now.roast, s.now.defend]) expect(s.players).toContain(p);
            s = g.tick(s, g.deadline(s)!);
          }
          expect(new Set(accused).size, `${k} ${gone} ${steps}`).toBe(accused.length);
          expect(accused.length).toBeGreaterThanOrEqual(Math.min(k, t.CASES) - 1);
        }
  });

  it('has charges that finish the sentence, are about nothing that matters, and fit', () => {
    expect(new Set(t.CHARGES).size).toBe(t.CHARGES.length);
    expect(t.CHARGES.length).toBeGreaterThanOrEqual(t.CASES * 2 + t.MAX_COURT);
    for (const c of t.CHARGES) {
      expect(c.split(' ')[0], c).toMatch(/(ing|ping)$/);
      expect(c.length, c).toBeLessThanOrEqual(76);
    }
    expect(t.CHARGES.filter((c) => /drunk|beer|cheat|stole|ugly|fat|ex\b|virgin|smell/i.test(c))).toEqual([]);
  });
});
