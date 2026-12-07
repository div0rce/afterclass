// The two halves of quant-systems-lab's differential-oracle pattern (its ADRs 0002, 0004) that every
// oracle check here shares: a seeded generator's random source, and the deterministic shrinker. Used
// by the canvas replay check (services/replay-check.test.ts) and the market order book check
// (platform/market-book.test.ts).

/** mulberry32: a seed is a reproduction. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Greedy and deterministic, to a fixed point: drop chunks (halves down to single commands), then
 * pull each field toward its simplest value (`simpler`, one field each). Every step keeps the failure,
 * so the result still fails and no single command can be removed from it.
 */
export function shrink<T extends object>(cmds: readonly T[], fails: (c: readonly T[]) => boolean, simpler: ReadonlyArray<Readonly<Record<string, unknown>>>): T[] {
  let best = [...cmds];
  let changed = true;
  while (changed) {
    changed = false;
    for (let size = Math.max(1, Math.floor(best.length / 2)); size >= 1; size = size === 1 ? 0 : Math.max(1, Math.floor(size / 2))) {
      for (let i = 0; i + size <= best.length; ) {
        const next = [...best.slice(0, i), ...best.slice(i + size)];
        if (fails(next)) {
          best = next;
          changed = true;
        } else i += 1;
      }
    }
    for (let i = 0; i < best.length; i += 1) {
      for (const patch of simpler) {
        const cur = best[i] as Record<string, unknown>;
        const [field, value] = Object.entries(patch)[0] as [string, unknown];
        if (!(field in cur) || cur[field] === value) continue;
        const next = [...best];
        next[i] = { ...cur, [field]: value } as T;
        if (fails(next)) {
          best = next;
          changed = true;
        }
      }
    }
  }
  return best;
}
