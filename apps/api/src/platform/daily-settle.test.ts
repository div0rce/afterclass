// The daily game's settle against an independent scorer (docs/DAILY.md §4, M26's acceptance test):
// seeded days of plays go through the shipped `daily.settleDay`, and every play's points must equal
// what a second scorer, written here from the rule's definition and sharing no code with it, gives.
//
// The oracle is deliberately a different shape: it works per prompt from sorted lists and base-2
// logarithms, where the shipped code folds once over a map with natural logs.
import { describe, expect, it } from 'vitest';
import { daily } from '@quad/core';

const DAYS = Number(process.env['DAILY_SETTLE_DAYS'] ?? 400);

/** mulberry32: the same seed gives the same day. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One seeded day: a campus of 1 to 400 players, some load-test accounts, some runs abandoned part-way. */
function makeDay(seed: number): daily.StoredPlay[] {
  const next = rng(seed);
  const players = 1 + Math.floor(next() * (seed % 7 === 0 ? 400 : 40));
  const plays: daily.StoredPlay[] = [];
  for (let p = 0; p < players; p++) {
    const counted = next() > 0.08;
    const reached = next() < 0.9 ? 5 : Math.floor(next() * 5);
    for (let q = 1; q <= reached; q++) {
      // Each prompt has its own spread: a few popular answers, a long tail, and some unlisted or timed out.
      const roll = next();
      const answers = 3 + ((seed + q) % 20);
      const answerId = roll < 0.12 ? null : `p${q}:a${Math.floor(Math.pow(next(), 1 + (q % 3)) * answers)}`;
      plays.push({ runId: `run${p}`, promptId: `p${q}`, answerId, counted });
    }
  }
  return plays;
}

/** The independent scorer: straight from the definition in docs/DAILY.md §3, one prompt at a time. */
function oracle(plays: readonly daily.StoredPlay[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const promptId of [...new Set(plays.map((p) => p.promptId))].sort()) {
    const sent = plays.filter((p) => p.promptId === promptId);
    const field = sent.filter((p) => p.counted).length;
    for (const play of sent) {
      let points = 0;
      if (play.answerId !== null) {
        const same = sent.filter((p) => p.counted && p.answerId === play.answerId).length;
        const count = play.counted ? same : same + 1;
        const players = play.counted ? field : field + 1;
        if (players === 1) points = 100;
        else {
          const surprise = (Math.log2(players) - Math.log2(count)) / Math.log2(players);
          points = Math.round(10 + 90 * surprise);
        }
      }
      out.set(`${play.runId}|${promptId}`, points);
    }
  }
  return out;
}

describe('settleDay against the independent scorer', () => {
  it('gives every play the points an independent scorer gives, over every seeded day', () => {
    let checked = 0;
    for (let seed = 1; seed <= DAYS; seed++) {
      const plays = makeDay(seed);
      const expected = oracle(plays);
      const settled = daily.settleDay(plays);
      expect(settled.plays).toHaveLength(plays.length);
      for (const play of settled.plays) {
        const want = expected.get(`${play.runId}|${play.promptId}`);
        if (play.points !== want) throw new Error(`seed ${seed}: ${play.runId} on ${play.promptId} settled ${play.points}, the oracle says ${want}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(DAYS * 5);
  });

  it('is the same whatever order the plays are stored in', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const plays = makeDay(seed);
      const next = rng(seed * 977);
      const shuffled = [...plays].sort(() => next() - 0.5);
      const key = (p: daily.SettledPlay): string => `${p.runId}|${p.promptId}|${p.points}`;
      expect(daily.settleDay(shuffled).plays.map(key).sort()).toEqual(daily.settleDay(plays).plays.map(key).sort());
    }
  });

  it('never counts a load-test account among the players, and scores it as one more', () => {
    const real = (runId: string, answerId: string | null): daily.StoredPlay => ({ runId, promptId: 'p', answerId, counted: true });
    const plays = [real('a', 'x'), real('b', 'x'), real('c', 'y'), real('d', null), { runId: 'bot', promptId: 'p', answerId: 'y', counted: false }];
    const settled = daily.settleDay(plays);
    const points = Object.fromEntries(settled.plays.map((p) => [p.runId, p.points]));
    expect(settled.prompts[0]?.players).toBe(4);
    expect(settled.prompts[0]?.counts).toEqual({ x: 2, y: 1 });
    expect(points['c']).toBe(daily.rarityPoints(1, 4));
    expect(points['a']).toBe(daily.rarityPoints(2, 4));
    expect(points['d']).toBe(0);
    expect(points['bot']).toBe(daily.rarityPoints(2, 5));
  });

  it("measures each prompt's spread from the listed answers counted players gave", () => {
    const plays: daily.StoredPlay[] = [];
    for (let a = 0; a < 8; a++) for (let k = 0; k < 3; k++) plays.push({ runId: `r${a}-${k}`, promptId: 'p', answerId: `a${a}`, counted: true });
    plays.push({ runId: 'none', promptId: 'p', answerId: null, counted: true });
    const [stats] = daily.settleDay(plays).prompts;
    expect(stats?.players).toBe(25);
    expect(stats?.entropyBits).toBeCloseTo(3, 10);
    expect(stats?.topShare).toBeCloseTo(1 / 8, 10);
  });
});
