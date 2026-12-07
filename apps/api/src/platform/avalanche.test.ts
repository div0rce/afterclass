// Avalanche's engine (@quad/core `avalanche`) against the program it was ported from. The cases in
// avalanche.source-cases.json are the owner's Mancala-Solver (Java) run unchanged: `sows` are its
// Mancala.move on 12 boards for both sides, `turns` its MancalaGenerate solver (best score and the
// picks it prints) on the opening board and 40 seeded random boards. Regenerate them by running the
// Java against the same boards; never edit them by hand.
import { describe, expect, it } from 'vitest';
import { avalanche as a } from '@quad/core';
import cases from './avalanche.source-cases.json' with { type: 'json' };

describe('sowing matches the source', () => {
  it.each(cases.sows.map((c, i) => [i, c] as const))('case %i', (_, c) => {
    const pit = c.side === 0 ? c.index : c.index - 7;
    const s = a.sow(c.board, c.side as a.Side, pit);
    expect(s.board).toEqual(c.after);
    expect(s.again).toBe(c.again);
  });
});

/**
 * The source's solver, kept as it is: a line whose free turn leaves side 0 nothing to pick is dropped
 * (its `tester` recurses into a board with no pits and adds nothing). Ours scores that line.
 */
function sourceTurn(board: readonly number[]): a.Turn | null {
  let best: a.Turn | null = null;
  for (const pit of a.legalPits(board, 0)) {
    const s = a.sow(board, 0, pit);
    const rest = s.again ? sourceTurn(s.board) : { score: s.board[7] ?? 0, picks: [] };
    if (rest && (!best || rest.score > best.score)) best = { score: rest.score, picks: [pit, ...rest.picks] };
  }
  return best;
}

describe('the one-turn solver matches the source', () => {
  it.each(cases.turns.map((c, i) => [i, c] as const))('case %i', (_, c) => {
    // Our sowing under the source's own search gives exactly what the Java printed: score, picks, board.
    expect(sourceTurn(c.board)).toEqual({ score: c.score, picks: c.picks });
    expect(a.replayChain(c.board, c.picks)).toEqual({ board: c.end, score: c.score, done: true });
    const t = a.solveTurn(c.board);
    const end = a.replayChain(c.board, t.picks);
    expect(end).toMatchObject({ score: t.score, done: true });
    if (t.score === c.score) return;
    // Ours finds more only through a line the source drops: the last pick banks and empties the side.
    expect(t.score).toBeGreaterThan(c.score);
    expect(a.sideStones(end!.board, 0)).toBe(0);
  });
});

/** Every line of picks a turn can take, by brute force with no memo: the ground truth on small boards. */
function everyTurn(board: readonly number[]): number[] {
  const out: number[] = [];
  for (const pit of a.legalPits(board, 0)) {
    const s = a.sow(board, 0, pit);
    if (s.again && a.legalPits(s.board, 0).length > 0) out.push(...everyTurn(s.board));
    else out.push(s.board[7] ?? 0);
  }
  return out.length ? out : [board[7] ?? 0];
}

describe('the solver is optimal', () => {
  it('equals the brute-force best and worst on small boards', () => {
    // A small LCG, so the 200 boards are 200 different boards (0 to 4 stones a pit).
    let seed = 12345;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 16) % 5;
    };
    const seen = new Set<string>();
    for (let n = 0; n < 200; n += 1) {
      const board = Array.from({ length: 14 }, (_, cup) => (cup === 0 || cup === 7 ? 0 : next()));
      seen.add(board.join(','));
      if (a.legalPits(board, 0).length === 0) continue;
      const all = everyTurn(board);
      expect(a.solveTurn(board).score).toBe(Math.max(...all));
      expect(a.worstTurn(board)).toBe(Math.min(...all));
    }
    expect(seen.size).toBeGreaterThan(190);
  });

  it('scores a line that empties its own side, where the source drops it', () => {
    // Pit 6 holds one stone: it falls in the store, and side 0 has nothing left to pick.
    const board = [0, 0, 0, 0, 0, 0, 1, 0, 3, 3, 3, 3, 3, 3];
    expect(a.solveTurn(board)).toEqual({ score: 1, picks: [6] });
    expect(a.replayChain(board, [6])).toMatchObject({ score: 1, done: true });
  });
});

describe('replayChain', () => {
  const board = [0, 1, 2, 3, 4, 5, 6, 0, 1, 1, 1, 1, 1, 1];

  it('refuses a pick that is not a pit, an empty pit, or a pick after the turn ended', () => {
    for (const bad of [0, 7, 1.5, '3', null]) expect(a.replayChain(board, [bad])).toBeNull();
    expect(a.replayChain([0, 0, 2, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], [1])).toBeNull();
    const ended = a.solveTurn(board).picks;
    expect(a.replayChain(board, [...ended, 1])).toBeNull();
  });

  it('reports a turn in progress as not done', () => {
    const line = a.solveTurn(board).picks;
    if (line.length > 1) expect(a.replayChain(board, line.slice(0, 1))?.done).toBe(false);
  });
});

describe('the Daily Chain', () => {
  it('is the same board for the same day, and a different one the next', () => {
    expect(a.chainPuzzle('2026-12-06')).toEqual(a.chainPuzzle('2026-12-06'));
    expect(a.chainPuzzle('2026-12-06').board).not.toEqual(a.chainPuzzle('2026-12-07').board);
  });

  it('is a chain every day for three months: the best line is reachable, needs 3+ picks, and every turn banks a stone', () => {
    const start = Date.parse('2026-12-01T00:00:00Z');
    const DAYS = 92;
    let built = 0;
    for (let d = 0; d < DAYS; d += 1) {
      const day = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
      const t0 = performance.now();
      const p = a.chainPuzzle(day);
      built += performance.now() - t0;
      expect(p.solution.length).toBeGreaterThanOrEqual(a.CHAIN_MIN_PICKS);
      // Within the budget, so the kept board's searches are cheap and exhaustive: the target is the optimum.
      expect(a.worstTurn(p.board, a.CHAIN_BUDGET)).toBeGreaterThanOrEqual(1);
      expect(a.solveTurn(p.board, a.CHAIN_BUDGET).score).toBe(p.best);
      expect(a.replayChain(p.board, p.solution)).toMatchObject({ score: p.best, done: true });
      expect(p.board[0]).toBe(0);
      expect(p.board[7]).toBe(0);
    }
    // Cheap enough to build on a request (the API keeps the day's puzzle). Timed apart from the checks.
    expect(built / DAYS).toBeLessThan(500);
  }, 30_000); // ponytail: room for a busy CI runner; the per-day bound above is the real check.

  it('skips a draw whose search would run long, so building a day stays quick on the request path', () => {
    // 2027-03-26's first draws need over a million states each; the budget passes over them.
    const t0 = performance.now();
    const p = a.chainPuzzle('2027-03-26');
    expect(performance.now() - t0).toBeLessThan(2_000); // about 50 ms here; unbudgeted it takes seconds
    expect(a.solveTurn(p.board).score).toBe(p.best);
    expect(() => a.solveTurn(p.board, 1)).toThrow(RangeError);
  });

  it('shares a result without giving the board away', () => {
    expect(a.chainShareText('2026-12-06', 14, 20, 4)).toBe('Avalanche Daily Chain 2026-12-06\n14/20 stones in 4 picks\n🟦🟦🟦⬜\n🟩🟩🟩🟩🟩🟩🟩⬛⬛⬛');
  });
});

describe('the two-player game', () => {
  it('passes the turn unless the last stone lands in the store', () => {
    let g = a.newGame();
    g = a.move(g, 3); // 4 stones from pit 3: the last lands in the store
    expect(g.toMove).toBe(0);
    g = a.move(g, 1);
    expect(g.board.reduce((x, y) => x + y, 0)).toBe(48);
  });

  it('ends when a side is empty, each side banking what is left on it', () => {
    const g = a.move({ board: [5, 0, 0, 0, 0, 0, 1, 10, 2, 2, 2, 2, 2, 2], toMove: 0, over: false }, 6);
    expect(g.over).toBe(true);
    expect(g.board).toEqual([17, 0, 0, 0, 0, 0, 0, 11, 0, 0, 0, 0, 0, 0]);
  });

  it('refuses an empty pit and a finished game', () => {
    expect(() => a.move({ board: [0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], toMove: 0, over: false }, 1)).toThrow(RangeError);
    expect(() => a.move({ board: a.openingBoard(), toMove: 0, over: true }, 1)).toThrow(RangeError);
  });

  it('the bot is deterministic and legal at every level, and harder levels beat easier ones', () => {
    const play = (bottom: a.Level, top: a.Level): a.Game => {
      let g = a.newGame();
      while (!g.over) {
        const pit = a.botPick(g, g.toMove === 0 ? bottom : top);
        expect(a.legalPits(g.board, g.toMove)).toContain(pit);
        g = a.move(g, pit);
      }
      return g;
    };
    expect(play('medium', 'easy')).toEqual(play('medium', 'easy'));
    const lead = (g: a.Game, side: 0 | 1) => (g.board[a.STORE[side]] ?? 0) - (g.board[a.STORE[side === 0 ? 1 : 0]] ?? 0);
    expect(lead(play('hard', 'easy'), 0)).toBeGreaterThan(0);
    expect(lead(play('easy', 'hard'), 1)).toBeGreaterThan(0);
  });

  it('takes a winning free turn over a quiet move', () => {
    // Pit 6 with one stone lands in the store: the bot sees the extra pick at any level.
    expect(a.botPick({ board: [0, 1, 0, 0, 0, 0, 1, 0, 4, 4, 4, 4, 4, 4], toMove: 0, over: false }, 'easy')).toBe(6);
  });
});
