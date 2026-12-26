import { describe, expect, it } from 'vitest';
import { DROP_MS, LANDING_MS, REACH, landingAt } from './landing';

const frames = Array.from({ length: LANDING_MS }, (_, ms) => landingAt(ms)!);

describe('landingAt', () => {
  it('drops onto the cell, gathering speed, and is exactly its size as it hits', () => {
    const grow = frames.slice(0, DROP_MS).map((frame) => frame.drop!.grow);
    expect(grow[0]).toBeCloseTo(0.9);
    expect(grow.at(-1)).toBeLessThan(0.02);
    expect(grow[10]! - grow[20]!).toBeLessThan(grow[100]! - grow[110]!);
    expect(frames[DROP_MS]!.drop).toBeNull();
  });

  it('hits before anything flies: the flash, the ring and the chips all wait for it', () => {
    expect(frames.slice(0, DROP_MS).every((frame) => !frame.flash && !frame.ring && frame.chips.length === 0)).toBe(true);
    expect(frames[DROP_MS]).toMatchObject({ flash: true, chips: { length: 10 } });
    expect(frames[DROP_MS]!.ring).not.toBeNull();
  });

  it('tosses the chips up and lets them fall past where they started', () => {
    const highest = Math.min(...frames.flatMap((frame) => frame.chips.map((chip) => chip.y)));
    const last = frames.filter((frame) => frame.chips.length > 0).at(-1)!;
    expect(highest).toBeLessThan(-2);
    expect(last.chips.every((chip) => chip.y > 0)).toBe(true);
  });

  it('stays inside the canvas it is painted on, chips and ring', () => {
    for (const { chips, ring } of frames) {
      for (const chip of chips) expect(Math.max(Math.abs(chip.x), Math.abs(chip.y)) + chip.size / 2).toBeLessThan(REACH + 0.5);
      if (ring) expect(ring.out).toBeLessThan(REACH);
    }
  });

  it('moves in steps of an eighth of a cell, as pixels do', () => {
    for (const chip of frames.flatMap((frame) => frame.chips)) expect([chip.x * 8, chip.y * 8, chip.size * 8].every(Number.isInteger)).toBe(true);
  });

  it('is over when it says it is, and sends only the ring for a cell that is pointed out', () => {
    expect(landingAt(LANDING_MS)).toBeNull();
    expect(landingAt(-1)).toBeNull();
    expect(landingAt(0, false)).toMatchObject({ drop: null, flash: false, chips: [] });
    expect(landingAt(0, false)!.ring).not.toBeNull();
  });
});
