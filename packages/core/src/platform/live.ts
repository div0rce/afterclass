// @quad/core — live counts and live windows (docs/GAMEPLAY.md "Live counts and live windows").
// Pure: counts and an IANA zone in, what to show out. Every number shown comes from a real count;
// below a game's minimum the count is hidden, never rounded up.
import { localParts, zonedInstant } from '../gameplay/time.js';

/** A weekly hour range in campus time: `days` are 0 (Sunday) to 6, hours 0 to 24, end after start. */
export interface LiveWindowRule {
  readonly days: readonly number[];
  readonly startHour: number;
  readonly endHour: number;
}

/** One concrete window: the one running now, or the next one. */
export interface LiveWindow {
  readonly startsAt: string;
  readonly endsAt: string;
  /** True while the answer's `now` is inside it. */
  readonly live: boolean;
  /** Why this window exists, when the LiveOps calendar made it ("Finals week study break"). */
  readonly reason?: string;
  /** The reason in a word or two, for the game's LIVE light ("study break"). */
  readonly reasonShort?: string;
}

export interface GameLive {
  readonly id: string;
  /**
   * Distinct signed-in, non-synthetic accounts with the game open right now. Null when that is
   * below `minPlayers`: the page then shows the next window instead of a small number.
   */
  readonly here: number | null;
  readonly minPlayers: number;
  readonly window: LiveWindow | null;
}

/** GET /api/v1/games/live */
export interface LiveGamesResponse {
  readonly now: number;
  readonly games: readonly GameLive[];
}

/** The count to show: the true one at or above the minimum, else nothing. */
export function shownCount(count: number, minPlayers: number): number | null {
  return count >= Math.max(1, minPlayers) ? count : null;
}

/** The window running at `now`, else the next to start within a week; null when there are no rules. */
export function liveWindow(rules: readonly LiveWindowRule[], timeZone: string, now: number): LiveWindow | null {
  const today = localParts(now, timeZone);
  let best: { start: number; end: number } | null = null;
  // Today plus a full week covers every weekly rule, including today's after it has passed.
  for (let d = 0; d <= 7; d += 1) {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day + d)).getUTCDay();
    for (const r of rules) {
      if (!r.days.includes(weekday) || !(r.endHour > r.startHour)) continue;
      const start = zonedInstant(today.year, today.month, today.day + d, r.startHour, timeZone);
      const end = zonedInstant(today.year, today.month, today.day + d, r.endHour, timeZone);
      if (end > now && (!best || start < best.start)) best = { start, end };
    }
  }
  return best ? { startsAt: new Date(best.start).toISOString(), endsAt: new Date(best.end).toISOString(), live: best.start <= now } : null;
}
