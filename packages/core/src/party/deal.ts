// @quad/core — chance for a room game (docs/PARTY.md §6): one seed deals the same game every time. A game
// keeps its seed and a count of what it has rolled, both plain data, so a stored game goes on where it was.

/** A number in [0, 1) from a seed and anything that tells one roll from the next. */
export function roll(seed: string, n: number | string): number {
  let h = 2166136261;
  for (const c of `${seed}:${n}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

/** A whole number from 0 to `below` less one. */
export const pickAt = (seed: string, n: number | string, below: number): number => Math.floor(roll(seed, n) * below);

/** The list in an order of the seed's choosing. */
export function shuffled<T>(list: readonly T[], seed: string): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = pickAt(seed, i, i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** A move as it came in: an object with a `t`, or null. */
export function asMove(raw: unknown): { readonly t: unknown; readonly [key: string]: unknown } | null {
  return typeof raw === 'object' && raw !== null && 't' in raw ? (raw as { readonly t: unknown }) : null;
}

/** A whole number in a move, inside its limits; or null. */
export const whole = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
