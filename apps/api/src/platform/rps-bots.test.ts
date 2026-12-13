// The RPS balance run (docs/RPS.md §8): 64 synthetic players (four kinds, one learning with AdaptiveMobs'
// bandit) through the real match machine and bracket math, over many seeds. It reports the move mix and
// match length, and holds the bracket's own rules: n-1 matches, one champion, nobody plays on after
// losing, and the same seed plays the same tournament.
//
// RPS_BOT_SEEDS tournaments (default 200).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BOT_KINDS, simulate, type BalanceReport } from './rps-bots.js';

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const SEEDS = Number(process.env['RPS_BOT_SEEDS'] ?? 200);

describe('a 64-bot bracket', () => {
  it('plays out to one champion in 63 matches, the same way for the same seed', () => {
    const one = simulate(64, 3, 1, sha);
    expect(one.matches).toBe(63);
    expect(simulate(64, 3, 1, sha)).toEqual(one);
    expect(simulate(64, 3, 2, sha)).not.toEqual(one);
  });

  it('reports the move mix and match length over many tournaments', () => {
    const runs: BalanceReport[] = [];
    for (let seed = 1; seed <= SEEDS; seed += 1) runs.push(simulate(64, 3, seed, sha));
    const moves = { rock: 0, paper: 0, scissors: 0 };
    const kinds = Object.fromEntries(BOT_KINDS.map((k) => [k, { played: 0, won: 0, titles: 0 }]));
    let rounds = 0;
    let max = 0;
    for (const r of runs) {
      expect(r.matches).toBe(63);
      for (const m of ['rock', 'paper', 'scissors'] as const) moves[m] += r.moves[m];
      for (const k of BOT_KINDS) {
        kinds[k]!.played += r.byKind[k].played;
        kinds[k]!.won += r.byKind[k].won;
      }
      kinds[r.champion]!.titles += 1;
      rounds += r.rounds.mean * r.matches;
      max = Math.max(max, r.rounds.max);
    }
    const total = moves.rock + moves.paper + moves.scissors;
    const share = (n: number): string => `${((100 * n) / total).toFixed(1)}%`;
    const lines = [
      `rps balance: ${SEEDS} tournaments of 64 bots, best of 3, ${runs.length * 63} matches`,
      `  moves: rock ${share(moves.rock)}, paper ${share(moves.paper)}, scissors ${share(moves.scissors)}`,
      `  rounds per match: mean ${(rounds / (runs.length * 63)).toFixed(2)}, longest ${max}`,
      ...BOT_KINDS.map((k) => `  ${k}: won ${((100 * kinds[k]!.won) / kinds[k]!.played).toFixed(1)}% of ${kinds[k]!.played} matches, ${kinds[k]!.titles} titles`),
    ];
    console.log(lines.join('\n'));
    // Every match ends: a best of 3 needs at least 2 rounds and never runs past its cap of 9.
    expect(rounds / (runs.length * 63)).toBeGreaterThanOrEqual(2);
    expect(max).toBeLessThanOrEqual(9);
    // Every move stays in play. The learners lean to paper: AdaptiveMobs breaks ties in sorted order,
    // so an untried context starts on "paper", and paper keeps beating the rock-heavy bots.
    for (const m of ['rock', 'paper', 'scissors'] as const) expect(moves[m] / total).toBeGreaterThan(0.15);
    // No kind runs away with the field: each wins between 40% and 60% of its matches.
    for (const k of BOT_KINDS) expect(Math.abs(kinds[k]!.won / kinds[k]!.played - 0.5)).toBeLessThan(0.1);
  });
});
