// apps/web — the colors of Blackout's sides (docs/BLACKOUT.md §3), in the order a campus lists them: the
// room, and the cards that introduce it.
export const SIDE_COLORS = ['#ff7a1a', '#51e9f4', '#ff4d8f', '#7cf29a'] as const;
export const sideColor = (index: number): string => SIDE_COLORS[index % SIDE_COLORS.length]!;
