// @quad/core — who stacks against you in Fat Sandwich. On its own, so that what only names them loads no physics.

/**
 * The computer's cooks, first to last. Each drops sooner, and closer to the middle, than the one before. Beating one opens
 * the next, and a new month starts again at the first (ADR-0063).
 */
export const COOKS = ['First Shift', 'Weekend Shift', 'Night Shift', 'Short Order', 'Line Cook', 'Head Cook', 'The Owner'] as const;
/**
 * Nobody runs out of cooks before the month does: past the last one the same cook comes back a little better each
 * time, for more rounds than a month has room for.
 */
export const ROUNDS = 60;
export const RUNGS = COOKS.length + ROUNDS;
export const cookName = (rung: number): string => {
  const extra = Math.floor(rung) - COOKS.length + 1;
  return extra > 0 ? `${COOKS[COOKS.length - 1] as string} ${extra + 1}` : (COOKS[Math.max(0, Math.floor(rung))] ?? COOKS[0]);
};
