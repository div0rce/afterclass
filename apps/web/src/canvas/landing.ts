// apps/web — what a pixel does as it lands: it drops onto its cell, hits, and throws chips of its own
// color. Pure and unit-tested; landing-art.tsx paints it. Everything is measured in steps (a `unit` is
// one cell), so it moves the way the board looks: in pixels.

/** The drop, then the hit and what flies off it. */
export const DROP_MS = 130;
export const LANDING_MS = 620;
/** How far past the cell anything ever flies, in units. */
export const REACH = 3.5;

export interface Chip {
  /** From the middle of the cell, in units. */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly tone: 'color' | 'light' | 'dark';
}

export interface Landing {
  /** The pixel itself while it is in the air: how much bigger than its cell on each side, and how high. */
  readonly drop: { readonly grow: number; readonly lift: number } | null;
  /** The instant it hits, the cell lights up. */
  readonly flash: boolean;
  /** The square ring the hit sends out: how far out, and how thick. Quick, and gone before the chips land. */
  readonly ring: { readonly out: number; readonly thick: number } | null;
  readonly chips: readonly Chip[];
}

/** Where each chip is thrown: how far it goes, and how high it is tossed before it falls, in units. */
const CHIPS = [
  [-2.6, 1.6],
  [-1.9, 2.6],
  [-1.3, 1.1],
  [-0.8, 3.1],
  [-0.3, 1.9],
  [0.4, 2.8],
  [0.9, 1.3],
  [1.4, 2.9],
  [2, 1.7],
  [2.7, 2.2],
] as const;
const TONES = ['color', 'light', 'color', 'color', 'dark'] as const;
/** Down to an eighth of a cell: chips step from place to place, they never slide. */
const step = (value: number): number => Math.round(value * 8) / 8;

/** The landing `ms` after it began, or null once it is over. `dropped` is false for a cell that is only
 *  being pointed out: it gets the ring and nothing else. */
export function landingAt(ms: number, dropped = true): Landing | null {
  const since = dropped ? ms - DROP_MS : ms;
  const last = LANDING_MS - DROP_MS;
  if (ms < 0 || since >= last) return null;
  if (since < 0) {
    const fall = (ms / DROP_MS) ** 2; // it gathers speed
    return { drop: { grow: 0.9 * (1 - fall), lift: 1 - fall }, flash: false, ring: null, chips: [] };
  }
  const t = since / last;
  const wave = t / 0.45;
  return {
    drop: null,
    flash: dropped && since < 60,
    ring: wave < 1 ? { out: step(0.125 + 1.25 * (1 - (1 - wave) ** 2)), thick: Math.max(0.125, step(0.375 * (1 - wave))) } : null,
    chips: dropped
      ? CHIPS.map(([far, toss], i) => ({
          x: step(far * (1 - (1 - t) ** 2)),
          y: step(4 * t * (t - 1) * toss + 1.75 * t * t), // up, over, and down past where it started
          size: step((i % 2 ? 0.375 : 0.5) * (1 - t ** 4)),
          tone: TONES[i % TONES.length]!,
        })).filter((chip) => chip.size > 0)
      : [],
  };
}
