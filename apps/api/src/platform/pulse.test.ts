import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

// Quad Pulse's pure parts live in @quad/core (ADR-0022); their tests stay here, beside the route that uses them.
const { PULSE_HOLDOUT_PERCENT, PULSE_JOIN, PULSE_SHOWN, cardFor, decide, pulseArm, pulseCard, pulseRegions } = platform;
type ChangedCell = platform.ChangedCell;

const cell = (x: number, y: number, painter = 'p1', at = 1000, canvasId = 'c1'): ChangedCell => ({ canvasId, x, y, painter, at });

describe('grouping changed cells into regions', () => {
  it('joins cells up to PULSE_JOIN apart across and down, chained, and no further', () => {
    const regions = pulseRegions([cell(0, 0), cell(PULSE_JOIN, PULSE_JOIN), cell(2 * PULSE_JOIN, 0), cell(3 * PULSE_JOIN + PULSE_JOIN + 1, 0)]);
    expect(regions).toHaveLength(2);
    expect(regions[0]).toMatchObject({ x: 0, y: 0, w: 2 * PULSE_JOIN + 1, h: PULSE_JOIN + 1, cells: 3 });
    expect(regions[1]).toMatchObject({ x: 4 * PULSE_JOIN + 1, y: 0, w: 1, h: 1, cells: 1 });
  });

  it('keeps a whole Burst together, and never joins cells on different canvases', () => {
    const burst = [0, 1, 2].flatMap((dy) => [0, 1, 2].map((dx) => cell(10 + dx, 10 + dy)));
    expect(pulseRegions(burst)).toEqual([{ canvasId: 'c1', x: 10, y: 10, w: 3, h: 3, cells: 9, painters: 1, latestAt: 1000 }]);
    expect(pulseRegions([cell(5, 5, 'p1', 1, 'a'), cell(5, 6, 'p1', 1, 'b')])).toHaveLength(2);
  });

  it('counts different painters and takes the latest change', () => {
    const [r] = pulseRegions([cell(0, 0, 'ana', 5), cell(1, 0, 'bo', 9), cell(2, 0, 'ana', 7)]);
    expect(r).toMatchObject({ cells: 3, painters: 2, latestAt: 9 });
  });

  it('has nothing to show for no changed cells', () => {
    expect(pulseRegions([])).toEqual([]);
  });
});

describe('ranking regions', () => {
  const far = (i: number): number => i * 100;

  it('puts more of your cells first, then more painters, then the newest, then position', () => {
    const regions = pulseRegions([
      cell(far(0), 0, 'a', 1), // 1 cell
      cell(far(1), 0, 'a', 1), cell(far(1) + 1, 0, 'a', 1), // 2 cells, 1 painter
      cell(far(2), 0, 'a', 1), cell(far(2) + 1, 0, 'b', 1), // 2 cells, 2 painters, older
      cell(far(3), 0, 'a', 5), cell(far(3) + 1, 0, 'b', 5), // 2 cells, 2 painters, newer
      cell(far(4), 50, 'a', 1), // 1 cell, lower down: after the one at the top
      cell(far(5), 0, 'a', 1), cell(far(5) + 1, 0, 'a', 1), cell(far(5) + 2, 0, 'a', 1), // 3 cells, 1 painter: cells beat painters
    ]);
    expect(regions.map((r) => r.x)).toEqual([far(5), far(3), far(2), far(1), far(0), far(4)]);
  });

  it('is the same whatever order the cells arrive in', () => {
    const cells = Array.from({ length: 60 }, (_, i) => cell((i * 37) % 120, (i * 11) % 40, `p${i % 4}`, i));
    const once = pulseRegions(cells);
    expect(pulseRegions([...cells].reverse())).toEqual(once);
    expect(pulseRegions([...cells].sort((a, b) => a.y - b.y || b.x - a.x))).toEqual(once);
  });
});

describe('the card', () => {
  const regions = Array.from({ length: PULSE_SHOWN + 2 }, (_, i) => ({ canvasId: 'c1', x: i * 100, y: 0, w: 1, h: 1, cells: 10 - i, painters: 1, latestAt: 1 }));

  it('lists the first PULSE_SHOWN regions, counts the cells in the rest, and names no canvas or painter', () => {
    const card = pulseCard(regions);
    expect(card.regions).toHaveLength(PULSE_SHOWN);
    expect(card.more).toBe(regions.slice(PULSE_SHOWN).reduce((n, r) => n + r.cells, 0));
    expect(Object.keys(card.regions[0] ?? {}).sort()).toEqual(['cells', 'h', 'latestAt', 'painters', 'w', 'x', 'y']);
  });

  it('carries Pulse on the territory card only when the context has it, and never changes the choice', () => {
    const ctx = { quadPlayable: true, playedToday: true, territoryChanged: 7, sponsor: null };
    expect(decide({ ...ctx, pulse: regions })).toEqual(decide(ctx));
    expect(cardFor('territory', ctx)).toEqual({ kind: 'territory', cells: 7 });
    expect(cardFor('territory', { ...ctx, pulse: regions })).toEqual({ kind: 'territory', cells: 7, pulse: pulseCard(regions) });
  });
});

describe('the holdout', () => {
  it('assigns a player the same arm every time, from their id and the experiment id alone', () => {
    expect(pulseArm('user-1')).toBe(pulseArm('user-1'));
    const ids = Array.from({ length: 4000 }, (_, i) => `cl${i.toString(36)}x${(i * 7919).toString(36)}`);
    const moved = ids.filter((id) => pulseArm(id) !== pulseArm(id, 'pulse-2')).length;
    // Another experiment id reshuffles the arms: not the same split under a new name.
    expect(moved).toBeGreaterThan(1500);
    expect(moved).toBeLessThan(2500);
  });

  it(`holds out about ${PULSE_HOLDOUT_PERCENT}% of players`, () => {
    const ids = Array.from({ length: 10_000 }, (_, i) => `c${(i * 2654435761) % 1e9}u${i}`);
    const held = ids.filter((id) => pulseArm(id) === 'holdout').length / ids.length;
    expect(Math.abs(held - PULSE_HOLDOUT_PERCENT / 100)).toBeLessThan(0.02);
  });
});
