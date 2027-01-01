// Noise Complaint's rules (docs/NOISE_COMPLAINT.md): one faker a round, told apart from nobody until the vote,
// beats that are beats, the steal and the points.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { beat: b } = party;
const g = b.noise;
type S = party.beat.NoiseState;
type V = party.beat.NoiseView;
const name = (id: string): string => `@${id}`;
const people = (k: number): string[] => Array.from({ length: k }, (_, i) => `p${i}`);
const begin = (k = 5, seed = 's'): S => g.start({ players: people(k), seed, at: 0 });
const until = (s: S, phase: S['phase']): S => {
  let now = s;
  while (now.phase !== phase) now = g.tick(now, g.deadline(now)!);
  return now;
};
/** Everyone votes: `right` of them for the faker, the rest for somebody it is not. */
function vote(s: S, right: number): S {
  const faker = s.fakers[0]!;
  const others = s.players.filter((p) => p !== faker);
  let now = s;
  others.forEach((p, i) => (now = g.move(now, p, { t: 'vote', who: s.players.indexOf(i < right ? faker : others.find((x) => x !== p)!) }, 1)!));
  return g.move(now, faker, { t: 'vote', who: s.players.indexOf(others[0]!) }, 1)!;
}

describe('Noise Complaint', () => {
  it('keeps a vote as it was counted, whoever leaves between the count and the end of the round', () => {
    // Three of five named the faker: one fewer would not have been enough.
    const s = vote(until(begin(5), 'vote'), 3);
    expect(s.phase).toBe('steal');
    const faker = s.fakers[0]!;
    const told = g.tick(s, g.deadline(s)!);
    for (const gone of s.players.filter((p) => p !== faker)) {
      const left = g.tick(g.drop(s, gone, 2), g.deadline(s)!);
      expect(left.phase).toBe('show');
      for (const p of left.players) expect(left.scores[p] ?? 0, `${gone} left, ${p}`).toBe(told.scores[p] ?? 0);
      const votes = (x: S): number => (g.view(x, null, name) as V).reveal!.votes.find((v) => v.handle === name(faker))!.votes;
      expect(votes(left)).toBe(votes(told));
      expect(votes(g.drop(told, gone, 3))).toBe(votes(told));
    }
  });

  it('has everybody fake it once, and each beat is a real one that starts on the one', () => {
    for (let k = b.MIN_BAND; k <= b.MAX_BAND; k += 1) {
      let s = begin(k, `k${k}`);
      const fakers: string[] = [];
      while (g.results(s) === null) {
        if (s.phase === 'ready') {
          fakers.push(s.fakers[0]!);
          expect(s.choices.length).toBe(b.CHOICES);
          expect(new Set(s.choices.map((c) => c.join())).size).toBe(b.CHOICES);
          for (const c of s.choices) {
            expect(c[0]).toBe(0);
            expect(c.length).toBe(b.tapsIn(s.round));
            expect(c.every((x, i) => x < b.STEPS && (i === 0 || x > c[i - 1]!))).toBe(true);
          }
        }
        s = g.tick(s, g.deadline(s)!);
      }
      expect([...fakers].sort()).toEqual(people(k).sort());
    }
    expect(b.stepMs(5)).toBeLessThan(b.stepMs(0));
    expect(b.stepMs(99)).toBe(220);
  });

  it('tells only the faker they are faking, and tells them no beat', () => {
    const s = until(begin(), 'beat');
    const faker = s.fakers[0]!;
    const beat = s.choices[s.real]!;
    for (const p of s.players) {
      const v = g.view(s, p, name) as V;
      expect(v.you).toMatchObject({ fake: p === faker, beat: p === faker ? null : beat });
      expect([v.faker, v.reveal, v.choices]).toEqual([null, null, null]);
    }
    expect((g.view(s, null, name) as V).you).toBeNull();
    const mine = g.view(s, faker, name) as V;
    expect(JSON.stringify(mine)).not.toContain(beat.join());
    // Nobody else's picture differs from anybody else's except in whose seat it is: nothing to read across.
    const [x, y] = s.players.filter((p) => p !== faker).map((p) => ({ ...(g.view(s, p, name) as V), you: null }));
    expect(x).toEqual(y);
  });

  it('pays the faker who gets away, the ones who knew, and a faker who steals it back', () => {
    const s = until(begin(5), 'vote');
    const faker = s.fakers[0]!;
    const others = s.players.filter((p) => p !== faker);
    const away = vote(s, 1);
    expect(away).toMatchObject({ phase: 'show', stole: null, scores: { [faker]: b.AWAY_POINTS, [others[0]!]: b.SPOT_POINTS } });
    const caught = vote(s, 3);
    expect(caught.phase).toBe('steal');
    expect((g.view(caught, faker, name) as V).choices).toHaveLength(b.CHOICES);
    expect((g.view(caught, others[0]!, name) as V).choices).toBeNull();
    expect(g.move(caught, others[0]!, { t: 'pick', i: caught.real }, 1)).toBeNull();
    expect(g.move(caught, faker, { t: 'pick', i: caught.real }, 1)!.scores).toEqual({ [faker]: b.STEAL_POINTS, [others[0]!]: 1, [others[1]!]: 1, [others[2]!]: 1 });
    const kept = { [others[0]!]: 2, [others[1]!]: 2, [others[2]!]: 2, [others[3]!]: 1 };
    expect(g.move(caught, faker, { t: 'pick', i: (caught.real + 1) % b.CHOICES }, 1)!.scores).toEqual(kept);
    expect(g.tick(caught, caught.endsAt).scores).toEqual(kept);
  });

  it('lets the faker go on a tie, and refuses a vote for yourself, twice or for nobody', () => {
    const s = until(begin(5), 'vote');
    expect(vote(s, 2).phase).toBe('show');
    const seat = s.players.indexOf('p1');
    expect(g.move(s, 'p1', { t: 'vote', who: seat }, 1)).toBeNull();
    for (const who of [-1, 5, 'p2', null]) expect(g.move(s, 'p1', { t: 'vote', who }, 1)).toBeNull();
    const voted = g.move(s, 'p1', { t: 'vote', who: (seat + 1) % 5 }, 1)!;
    expect(g.move(voted, 'p1', { t: 'vote', who: (seat + 2) % 5 }, 1)).toBeNull();
    expect((g.view(voted, 'p2', name) as V)).toMatchObject({ voted: 1, faker: null });
  });

  it('goes on to the next round when the faker leaves, and counts without anybody else who does', () => {
    const s = until(begin(5), 'vote');
    const faker = s.fakers[0]!;
    expect(g.drop(s, faker, 1)).toMatchObject({ phase: 'ready', round: 1, scores: {} });
    const other = s.players.find((p) => p !== faker)!;
    const now = g.drop(s, other, 1);
    expect([now.phase, now.rounds, now.fakers.includes(other)]).toEqual(['vote', 4, false]);
  });
});
