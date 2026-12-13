// @quad/core — Quad Pulse (ADR-0022): what changed on your territory since you last looked, as regions you
// can jump to. Pure: the cells come from the one territory read (`@quad/db` decisions.changedCells, the
// same read the "what next" card counts), and this file groups and ranks them. No I/O, clock or randomness.
//
// The heuristic, in full (it is shown to players in these words on the rules page, docs/GAMEPLAY.md §15):
//   1. Group: two changed cells on the same canvas are in the same region when they are at most
//      PULSE_JOIN cells apart across and at most PULSE_JOIN cells apart down (chained: a region is every
//      cell you can reach that way).
//   2. Rank: more of your cells changed first; then more different painters; then the most recent change;
//      then position (canvas, top, left), so the order never depends on anything else.
//   3. Show the first PULSE_SHOWN regions; the rest are counted, not listed.

/** Cells this many steps apart (or fewer), across and down, join one region. A Burst is 3x3, so it is always one. */
export const PULSE_JOIN = 3;
/** Regions listed on the card. */
export const PULSE_SHOWN = 3;

/** One of your cells someone else painted over since you last looked (`@quad/db` decisions.changedCells). */
export interface ChangedCell {
  readonly canvasId: string;
  readonly x: number;
  readonly y: number;
  /** Who painted it over. Used only to count painters; never sent to a client. */
  readonly painter: string;
  /** When, in ms. */
  readonly at: number;
}

/** A region of changed cells: its bounding box, how many of your cells, how many painters, the latest change. */
export interface PulseRegion {
  readonly canvasId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cells: number;
  readonly painters: number;
  readonly latestAt: number;
}

/** Every region, ranked by the heuristic above. */
export function pulseRegions(changed: readonly ChangedCell[]): PulseRegion[] {
  // Union-find over the cells; neighbours are found through a map keyed by canvas and position.
  const parent = changed.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  const at = new Map<string, number>();
  changed.forEach((c, i) => at.set(`${c.canvasId}:${c.x},${c.y}`, i));
  // ponytail: 49 lookups per cell; a grid bucket per PULSE_JOIN square if a player ever has 100k changed cells.
  changed.forEach((c, i) => {
    for (let dy = -PULSE_JOIN; dy <= PULSE_JOIN; dy++) {
      for (let dx = -PULSE_JOIN; dx <= PULSE_JOIN; dx++) {
        const j = at.get(`${c.canvasId}:${c.x + dx},${c.y + dy}`);
        if (j !== undefined) parent[find(j)] = find(i);
      }
    }
  });
  const groups = new Map<number, ChangedCell[]>();
  changed.forEach((c, i) => {
    const root = find(i);
    const g = groups.get(root);
    if (g) g.push(c);
    else groups.set(root, [c]);
  });
  const regions = [...groups.values()].map((g): PulseRegion => {
    const xs = g.map((c) => c.x);
    const ys = g.map((c) => c.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return {
      canvasId: (g[0] as ChangedCell).canvasId, x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1,
      cells: g.length, painters: new Set(g.map((c) => c.painter)).size, latestAt: Math.max(...g.map((c) => c.at)),
    };
  });
  return regions.sort(
    (a, b) => b.cells - a.cells || b.painters - a.painters || b.latestAt - a.latestAt
      || (a.canvasId < b.canvasId ? -1 : a.canvasId > b.canvasId ? 1 : 0) || a.y - b.y || a.x - b.x,
  );
}

// ---- The holdout (docs/EXPERIMENTS.md P-01) ----------------------------------------------------------

/** The experiment's id: part of the assignment hash, stored on each exposure. */
export const PULSE_EXPERIMENT = 'pulse-1';
/** Share of players, in percent, who do not get Pulse. */
export const PULSE_HOLDOUT_PERCENT = 50;
export type PulseArm = 'pulse' | 'holdout';

/** A return counts from this long after the exposure: sooner is the same visit, not a return. */
export const PULSE_RETURN_GAP_MS = 30 * 60 * 1000;
/** ...and up to this long after it: the registered 24-hour return. */
export const PULSE_RETURN_WINDOW_MS = 24 * 60 * 60 * 1000;

/** One arm of P-01 on the staff Growth report: real players exposed and how many came back within 24 hours. */
export interface PulseArmStat {
  readonly arm: PulseArm;
  readonly players: number;
  readonly returned: number;
  /** The registered population: players exposed while they had no Quad charge. */
  readonly zeroPlayers: number;
  readonly zeroReturned: number;
}

/** FNV-1a, 32 bits: a fixed, portable hash, so a player's arm is the same on every server and every day. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** A player's arm: the hash of the experiment id and their user id, so it never changes and nobody chooses it. */
export function pulseArm(userId: string, experiment: string = PULSE_EXPERIMENT): PulseArm {
  return fnv1a(`${experiment}:${userId}`) % 100 < PULSE_HOLDOUT_PERCENT ? 'holdout' : 'pulse';
}
