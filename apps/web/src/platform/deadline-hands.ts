// apps/web — Drunk Deadline's hands, when the page itself takes them off the desk (docs/DEADLINE.md §2).
// A finger that lifts tells the round so. When the page forgets its fingers for a reason of its own (the
// quit question opens), the round is told the same way. Otherwise a hand goes on holding a corner, the
// lid or the file with no finger down, and nothing lets it go until that side is touched again.
import type { deadline as dl } from '@quad/core';
import type { Solo } from './run-client';

/** Both hands come off the desk, in the round itself. Said before the clock is held: a held round takes no touch. */
export function handsOff(round: Pick<Solo<dl.State>, 'act'> | null | undefined): void {
  for (const hand of [0, 1] as const) round?.act([1, hand]);
}
