// apps/web — what the streak card works out from the server's numbers before it draws them. The iPhone
// app's `Streak.swift` is held to these answers (native-you.test.ts).
import type { platform } from '@quad/core';

/** Where a freeze stands: held, held and about to be spent on a missed day, or an empty place. */
export type Ice = 'held' | 'due' | 'empty';
export const iceOf = (i: number, held: number, due: number): Ice => (i >= held ? 'empty' : i < due ? 'due' : 'held');

/** Freezes the next play will spend. */
export const dueOf = (s: Pick<platform.StreakResponse, 'playedToday' | 'freezesNeeded'>): number => (s.playedToday ? 0 : s.freezesNeeded);

/** What a screen reader hears on the stack of ice, which is one key to the shop. */
export function iceLine(s: Pick<platform.StreakResponse, 'playedToday' | 'freezesNeeded' | 'freezes' | 'maxFreezes'>): string {
  const due = dueOf(s);
  return `${s.freezes} of ${s.maxFreezes} freezes held${due > 0 ? `, ${due} used on your next play` : ''}. ${s.freezes < s.maxFreezes ? 'Get a freeze' : 'Open the shop'}`;
}

export interface Stop {
  readonly daily: platform.DailyTask;
  /** How full this cut of the bar is, 0 to 1. */
  readonly fill: number;
}

/** Today's dailies as one bar cut where each one pays: the same score fills them left to right. */
export function stopsOf(dailies: readonly platform.DailyTask[]): readonly Stop[] {
  const sorted = [...dailies].sort((a, b) => a.goal - b.goal);
  const score = Math.max(0, ...sorted.map((d) => d.progress));
  return sorted.map((daily, i) => {
    const from = sorted[i - 1]?.goal ?? 0;
    return { daily, fill: Math.min(1, Math.max(0, (score - from) / Math.max(1, daily.goal - from))) };
  });
}
