// @quad/core — streaks, freezes, dailies and the comeback bonus (docs/RETENTION.md). Pure: the API
// reads a player's stored streak, hands it here with the campus day, and writes back what comes out.
// Every rule a player is held to is written as text in `STREAK_RULES` and shown on screen with the
// numbers, so nothing here happens to a player that the page did not say would happen.

/** The numbers, from the reward table (apps/api/src/platform/rewards.ts). */
export interface StreakRules {
  /** Most freezes a player can hold. */
  readonly maxFreezes: number;
  /** A freeze is earned each time the streak reaches a multiple of this many days. */
  readonly freezeEvery: number;
  /** Tickets one freeze costs in the shop. */
  readonly freezePrice: number;
  /** Days between two plays that count as an absence: the first play back pays `comeback`. */
  readonly comebackAfterDays: number;
  readonly comeback: number;
  /** Fewest days between two comeback bonuses. */
  readonly comebackCooldownDays: number;
  /** How many of `dailies` are drawn each campus day. */
  readonly dailiesPerDay: number;
  /** The pool: reach `count` points today, on any game, for `tickets`. */
  readonly dailies: ReadonlyArray<{ readonly count: number; readonly tickets: number }>;
}

/** What is stored per player. Days are campus-local calendar dates, `YYYY-MM-DD`. */
export interface StreakState {
  readonly current: number;
  readonly best: number;
  /** The last campus day with a play, and the points scored on it. */
  readonly lastDay: string | null;
  readonly dayScore: number;
  readonly freezes: number;
  /** The last absence that paid a comeback bonus: the day it started from. */
  readonly comebackDay: string | null;
}

export const EMPTY_STREAK: StreakState = { current: 0, best: 0, lastDay: null, dayScore: 0, freezes: 0, comebackDay: null };

const parts = new Map<string, Intl.DateTimeFormat>();

/** The calendar date at `at` on the campus clock, `YYYY-MM-DD`. */
export function localDay(at: Date, timeZone: string): string {
  let f = parts.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    parts.set(timeZone, f);
  }
  return f.format(at); // en-CA formats as YYYY-MM-DD
}

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). DST never enters into it. */
export function daysBetween(from: string, to: string): number {
  return Math.round(dayNumber(to) - dayNumber(from));
}

/** The calendar day `n` days after `day`. */
export function addDays(day: string, n: number): string {
  return new Date((dayNumber(day) + n) * 86_400_000).toISOString().slice(0, 10);
}

/** How far the campus clock is ahead of UTC at `at`, in ms (negative west of Greenwich). */
function offsetAt(at: Date, timeZone: string): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  const wall = Date.UTC(p['year'] ?? 0, (p['month'] ?? 1) - 1, p['day'] ?? 1, p['hour'] ?? 0, p['minute'] ?? 0, p['second'] ?? 0);
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * The instant the campus day after `now` begins: when today's dailies expire and an unplayed day is
 * missed. Exact across a DST change (the offset is read at midnight itself, not at `now`).
 */
export function nextMidnight(now: Date, timeZone: string): Date {
  const wall = (dayNumber(localDay(now, timeZone)) + 1) * 86_400_000;
  let guess = wall - offsetAt(now, timeZone);
  guess = wall - offsetAt(new Date(guess), timeZone);
  return new Date(guess);
}

export interface PlayOutcome {
  readonly next: StreakState;
  /** Freezes used up to bridge missed days. */
  readonly froze: number;
  readonly earnedFreeze: boolean;
  /** The absence this play ended pays a comeback bonus; its key is the last day played before it. */
  readonly comebackFrom: string | null;
  /** Dailies this play completed (their pool entries). */
  readonly completed: ReadonlyArray<{ readonly count: number; readonly tickets: number }>;
}

/**
 * A play of `score` points on campus day `today`. Null for a play from a day before the stored one
 * (a late report): it changes nothing.
 */
export function onPlay(s: StreakState, today: string, score: number, rules: StreakRules, todays: ReturnType<typeof dailiesFor>): PlayOutcome | null {
  const gap = s.lastDay === null ? null : daysBetween(s.lastDay, today);
  if (gap !== null && gap < 0) return null;
  const before = gap === 0 ? s.dayScore : 0;
  const dayScore = before + score;
  const completed = todays.filter((d) => before < d.count && d.count <= dayScore);
  if (gap === 0) return { next: { ...s, dayScore }, froze: 0, earnedFreeze: false, comebackFrom: null, completed };

  let current = 1;
  let freezes = s.freezes;
  let froze = 0;
  if (gap === 1) current = s.current + 1;
  else if (gap !== null && s.current > 0 && gap - 1 <= freezes) {
    froze = gap - 1;
    freezes -= froze;
    current = s.current + 1;
  }
  const earnedFreeze = current % rules.freezeEvery === 0 && freezes < rules.maxFreezes;
  if (earnedFreeze) freezes += 1;
  const comeback =
    s.lastDay !== null && gap !== null && gap >= rules.comebackAfterDays && rules.comeback > 0 &&
    (s.comebackDay === null || daysBetween(s.comebackDay, today) >= rules.comebackCooldownDays);
  return {
    next: { current, best: Math.max(s.best, current), lastDay: today, dayScore, freezes, comebackDay: comeback ? today : s.comebackDay },
    froze,
    earnedFreeze,
    comebackFrom: comeback ? s.lastDay : null,
    completed,
  };
}

/** FNV-1a: a small, stable hash, so the same day always draws the same dailies. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** The day's dailies on a campus: the same for every player there, smallest goal first. */
export function dailiesFor(rules: StreakRules, tenantId: string, day: string): ReadonlyArray<{ readonly count: number; readonly tickets: number }> {
  const n = Math.max(0, Math.min(rules.dailiesPerDay, 3, rules.dailies.length));
  return [...rules.dailies]
    .map((d, i) => ({ d, k: hash(`${tenantId}:${day}:${i}`) }))
    .sort((a, b) => a.k - b.k)
    .slice(0, n)
    .map((x) => x.d)
    .sort((a, b) => a.count - b.count || a.tickets - b.tickets);
}

/** How the streak reads right now, before today's play (if there is none yet). */
export interface StreakView {
  /** The streak as it stands: 0 when it has broken. */
  readonly current: number;
  readonly best: number;
  readonly freezes: number;
  readonly playedToday: boolean;
  /** Missed days a play today would bridge with freezes (0 when none were missed). */
  readonly freezesNeeded: number;
  /** A play back today would pay the comeback bonus. */
  readonly comebackDue: boolean;
  readonly todayScore: number;
}

export function viewStreak(s: StreakState, today: string, rules: StreakRules): StreakView {
  const gap = s.lastDay === null ? null : daysBetween(s.lastDay, today);
  const missed = gap === null ? 0 : Math.max(0, gap - 1);
  const alive = gap !== null && gap >= 0 && missed <= s.freezes;
  return {
    current: alive ? s.current : 0,
    best: s.best,
    freezes: s.freezes,
    playedToday: gap === 0,
    freezesNeeded: alive ? missed : 0,
    comebackDue:
      gap !== null && gap >= rules.comebackAfterDays && rules.comeback > 0 &&
      (s.comebackDay === null || daysBetween(s.comebackDay, today) >= rules.comebackCooldownDays),
    todayScore: gap === 0 ? s.dayScore : 0,
  };
}

/** One line on where the streak stands, said plainly. */
export function streakStanding(s: Pick<StreakView, 'current' | 'best' | 'playedToday' | 'freezesNeeded'>): string {
  if (s.playedToday) return `Today counts. Come back tomorrow to make it ${s.current + 1}.`;
  if (s.freezesNeeded > 0) {
    return `You missed ${s.freezesNeeded === 1 ? 'a day' : `${s.freezesNeeded} days`}. Play today and ${s.freezesNeeded === 1 ? 'a freeze covers it' : `${s.freezesNeeded} freezes cover them`}.`;
  }
  if (s.current > 0) return `Play any game before campus midnight to make it ${s.current + 1}.`;
  return s.best > 0 ? `Your streak ended. Play today to start a new one.` : 'Play any game today to start a streak.';
}

/** The rule that spends a freeze without asking: shown next to the freezes, never folded away. */
export const FREEZE_RULE =
  'A missed day uses one freeze automatically if you hold one, and your streak carries on. Miss more days than you hold freezes and the streak restarts at your next play; your freezes are kept.';

/** The rules, in the words the page shows beside the numbers. */
export function streakRules(rules: StreakRules): readonly string[] {
  return [
    'Your streak grows by one for each campus day (midnight to midnight, campus time) you play any Afterclass game.',
    FREEZE_RULE,
    `You can hold ${rules.maxFreezes} freezes. You earn one every ${rules.freezeEvery} days of streak, or buy one in the shop for ${rules.freezePrice} tickets. Tickets only: no money.`,
    `Dailies change at campus midnight. Each pays once, automatically, when you reach it.`,
    `Playing ${rules.comebackAfterDays} or more days after your last play? That first play back pays ${rules.comeback} tickets, once per absence and at most once every ${rules.comebackCooldownDays} days.`,
  ];
}

// ---- GET /api/v1/streak ---------------------------------------------------------------------------

export interface DailyTask {
  readonly id: string;
  readonly label: string;
  readonly goal: number;
  readonly progress: number;
  readonly tickets: number;
  readonly done: boolean;
}

export interface StreakResponse {
  readonly current: number;
  readonly best: number;
  readonly freezes: number;
  readonly maxFreezes: number;
  readonly freezePrice: number;
  /** A freeze is earned each time the streak reaches a multiple of this many days. */
  readonly freezeEvery: number;
  readonly playedToday: boolean;
  readonly freezesNeeded: number;
  readonly comebackDue: boolean;
  readonly comebackTickets: number;
  /** A first play this many days or more after the last one is a comeback, paid at most once in `comebackCooldownDays`. */
  readonly comebackAfterDays: number;
  readonly comebackCooldownDays: number;
  /** Today's campus date and the instant it ends: dailies expire then, and an unplayed day is missed. */
  readonly day: string;
  readonly endsAt: string;
  readonly timeZone: string;
  readonly dailies: readonly DailyTask[];
  readonly rules: readonly string[];
  /** The automatic-freeze rule on its own, for the line beside the freezes. */
  readonly freezeRule: string;
  /** Where the streak stands, in one line: what a screen reader hears on the card, on the site and in the app. */
  readonly standing: string;
}

/** POST /api/v1/streak/freezes (Idempotency-Key). */
export interface BuyFreezeResponse {
  readonly freezes: number;
  readonly balance: number;
  readonly price: number;
}
