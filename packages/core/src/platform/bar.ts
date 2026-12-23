// @quad/core — the hit bar (docs/HIT_BAR.md): eleven numbers that say whether the launch worked, each
// with a level that counts as a hit and a level that counts as a worry. Pure: stored rows and day
// counts in, numbers out. Nothing here names a player, and nothing is estimated: a measure with no
// data yet says so instead of showing a zero.
import type { ActiveDayRow, ReleaseReturn } from './activity.js';
import type { Rate } from './growth.js';
import { invited, wilson, type SignupRow } from './growth-report.js';
import { addDays, daysBetween, localDay } from './streaks.js';

export type BarStatus = 'hit' | 'worry' | 'watch' | 'wait';

export const BAR_IDS = ['next_day', 'week4', 'sticky', 'weekly', 'caught_up', 'room_setup', 'room_visits', 'share', 'invite', 'drops', 'players'] as const;
export type BarId = (typeof BAR_IDS)[number];

/** How a measure's value reads: a share of a group, a number per something, or a plain count. */
export type BarUnit = 'share' | 'per' | 'count';

export interface BarLevel {
  readonly name: string;
  /** Exactly what is counted, as the staff page says it. */
  readonly counted: string;
  readonly unit: BarUnit;
  /** At or above: a hit. */
  readonly hit: number;
  /** Below: a worry. Between the two is "keep watching", not a result. */
  readonly worry: number;
}

/**
 * The bar, set before launch (the spring plan, "What counts as a hit"). The player target is not
 * here: it is a number by a date, and lives with the campus's launch dates.
 */
export const BAR: Readonly<Record<Exclude<BarId, 'players'>, BarLevel>> = {
  next_day: { name: 'Next-day return', counted: 'Of players whose first play was on one day, the share who play the next day', unit: 'share', hit: 0.5, worry: 0.3 },
  week4: { name: 'Week-4 retention', counted: 'Of launch-week players, the share who play in the fourth week', unit: 'share', hit: 0.4, worry: 0.2 },
  sticky: { name: 'Daily stickiness', counted: 'Daily players divided by weekly players, averaged over the fourth week', unit: 'share', hit: 0.35, worry: 0.2 },
  weekly: { name: 'Weekly-game return', counted: 'Of one week’s weekly-game players, the share who play the next week’s', unit: 'share', hit: 0.4, worry: 0.2 },
  caught_up: { name: 'Caught-up rate', counted: 'Feed visits that reach “You’re caught up”', unit: 'share', hit: 0.5, worry: 0.25 },
  room_setup: { name: 'Room setup', counted: 'New players who place 3 or more items in their first week', unit: 'share', hit: 0.6, worry: 0.3 },
  room_visits: { name: 'Room visits', counted: 'Visits received per active player per week', unit: 'per', hit: 1, worry: 0.3 },
  share: { name: 'Share rate', counted: 'Finished daily games whose result is shared', unit: 'share', hit: 0.08, worry: 0.02 },
  invite: { name: 'Invite factor', counted: 'New players brought in by an invite, per other player, in the first four weeks', unit: 'per', hit: 0.3, worry: 0.1 },
  drops: { name: 'Drop visits', counted: 'Claims per shop in the four-week season, averaged over shops', unit: 'count', hit: 50, worry: 15 },
};

/**
 * The day counters the bar reads (`daily_counters`: metric, key). Each is one more on a campus day;
 * none says who. The room and install counters are written by the room and the web app when they ship.
 */
export const BAR_COUNTERS = {
  feedOpened: ['feed', 'opened'],
  caughtUp: ['feed', 'caught_up'],
  dailyStarted: ['daily', 'started'],
  dailyFinished: ['daily', 'finished'],
  shared: ['daily', 'shared'],
  dropClaimed: ['drops', 'claimed'],
  /** An item placed in a room. */
  itemPlaced: ['room', 'placed'],
  /** A room visited by someone other than its owner. */
  roomVisited: ['room', 'visited'],
  /**
   * A player placed their third item within seven days of joining: once per player, and counted on
   * the campus day the player **joined**, not the day it happened, so the bar can read it against
   * the players who joined by a day.
   */
  roomSetup: ['room', 'setup'],
  /** The web app was added to a home screen. */
  installed: ['app', 'installed'],
  /** Push notifications were turned on. */
  pushOn: ['app', 'push_on'],
} as const satisfies Record<string, readonly [metric: string, key: string]>;

export interface BarCounterRow {
  /** Campus day, YYYY-MM-DD. */
  readonly day: string;
  readonly metric: string;
  readonly key: string | null;
  readonly n: number;
}

export interface BarLaunch {
  readonly day: string;
  readonly readDay: string;
  readonly players: ReadonlyArray<{ readonly by: string; readonly hit: number; readonly worry?: number }>;
}

export interface BarInput {
  readonly now: Date;
  /** The campus clock, an IANA zone. */
  readonly zone: string;
  readonly launch: BarLaunch;
  /** Campus days with a play, from before the launch on. Real players only. */
  readonly active: readonly ActiveDayRow[];
  /** Return from one release week to the next, oldest first. */
  readonly releases: readonly ReleaseReturn[];
  /** Day counters for this campus since the launch. */
  readonly counters: readonly BarCounterRow[];
  /** Accounts created since the launch. */
  readonly signups: readonly SignupRow[];
  /** When each real player of this campus first played, in any game. */
  readonly firstPlays: readonly Date[];
  /** Each drop with a sponsor behind it, and its claims in the current four-week season. */
  readonly shops: ReadonlyArray<{ readonly name: string; readonly claims: number }>;
}

export interface BarMeasure {
  readonly id: BarId;
  readonly name: string;
  readonly counted: string;
  readonly unit: BarUnit;
  readonly hit: number;
  /** Null: this measure has no worry level right now. */
  readonly worry: number | null;
  /** Null: nothing to read yet (`note` says why). */
  readonly value: number | null;
  /** The count behind a share, with its 95% interval. */
  readonly rate?: Rate;
  readonly status: BarStatus;
  /** One short line: what window the value covers, or why there is none. */
  readonly note: string;
}

export interface BarSeason {
  /** First and last campus day of the current four-week drop season. */
  readonly from: string;
  readonly to: string;
}

const judge = (value: number | null, hit: number, worry: number | null): BarStatus =>
  value === null ? 'wait' : value >= hit ? 'hit' : worry !== null && value < worry ? 'worry' : 'watch';

/** The four-week drop season `today` falls in, counted from the launch day. Before launch: the first. */
export function barSeason(launchDay: string, today: string): BarSeason {
  const n = Math.max(0, Math.floor(daysBetween(launchDay, today) / 28));
  const from = addDays(launchDay, n * 28);
  return { from, to: addDays(from, 27) };
}

const short = (day: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function hitBar(input: BarInput): BarMeasure[] {
  const { now, zone, launch } = input;
  const today = localDay(now, zone);
  /** The last campus day that is over. */
  const ended = addDays(today, -1);
  const week4 = { from: addDays(launch.readDay, -7), to: addDays(launch.readDay, -1) };

  const count = ([metric, key]: readonly [string, string], from?: string, to?: string): number =>
    input.counters.filter((c) => c.metric === metric && c.key === key && (!from || c.day >= from) && (!to || c.day <= to)).reduce((sum, c) => sum + c.n, 0);

  const days = new Map<string, Set<string>>();
  for (const row of input.active) {
    const set = days.get(row.day);
    if (set) set.add(row.player);
    else days.set(row.day, new Set([row.player]));
  }
  const within = (from: string, to: string): Set<string> => {
    const out = new Set<string>();
    for (const [day, players] of days) if (day >= from && day <= to) for (const p of players) out.add(p);
    return out;
  };

  const share = (id: Exclude<BarId, 'players'>, k: number, n: number, note: string, wait: string): BarMeasure => {
    const level = BAR[id];
    const rate = wilson(k, n);
    const value = n > 0 ? rate.rate : null;
    return { id, ...level, value, ...(n > 0 ? { rate } : {}), status: judge(value, level.hit, level.worry), note: n > 0 ? note : wait };
  };
  const plain = (id: Exclude<BarId, 'players'>, value: number | null, note: string): BarMeasure => {
    const level = BAR[id];
    return { id, ...level, value, status: judge(value, level.hit, level.worry), note };
  };

  // 1. Next-day return: each player's first campus day on or after launch, and the day after it.
  const first = new Map<string, string>();
  for (const row of [...input.active].sort((a, b) => (a.day < b.day ? -1 : 1))) if (!first.has(row.player)) first.set(row.player, row.day);
  let due = 0;
  let back = 0;
  for (const [player, day] of first) {
    const next = addDays(day, 1);
    if (day < launch.day || next > ended) continue;
    due += 1;
    if (days.get(next)?.has(player)) back += 1;
  }

  // 2. Week-4 retention: launch-week players who play in the seven days before the read.
  const launchWeek = within(launch.day, addDays(launch.day, 6));
  const fourth = within(week4.from, week4.to);
  const week4Over = ended >= week4.to;
  const kept = [...launchWeek].filter((p) => fourth.has(p)).length;

  // 3. Stickiness: daily players over weekly players, day by day, averaged. Over the fourth week
  // once it has ended; until then over the last seven days that have, so the number can be watched.
  const stickyTo = week4Over ? week4.to : ended;
  const ratios: number[] = [];
  for (let i = 0; i < 7; i += 1) {
    const day = addDays(stickyTo, -i);
    if (day < launch.day) break;
    const wau = within(addDays(day, -6), day).size;
    if (wau > 0) ratios.push((days.get(day)?.size ?? 0) / wau);
  }
  const sticky = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : null;

  // 4. Weekly-game return: the newest pair of release weeks that has closed.
  const closed = [...input.releases].reverse().find((r) => r.back !== null);

  // 6 and 7. The room: nothing is read until the room writes its first counter.
  const roomCounts = input.counters.some((c) => c.metric === BAR_COUNTERS.itemPlaced[0]);
  // Both sides are the same players: everyone who joined on or before `setupBy`, whose seven days
  // are over. A setup is counted on its player's join day, so one done yesterday by a player who
  // joined yesterday is not in this number yet.
  const setupBy = addDays(ended, -7);
  const firstWeekOver = input.signups.filter((s) => localDay(s.createdAt, zone) <= setupBy).length;
  const weekFrom = addDays(ended, -6);
  const wau = within(weekFrom, ended).size;
  const visits = count(BAR_COUNTERS.roomVisited, weekFrom, ended);

  // 9. Invite factor: players who came by an invite in the first four weeks, per other player.
  const windowEnd = addDays(launch.day, 27);
  const inWindow = (at: Date): boolean => {
    const day = localDay(at, zone);
    return day >= launch.day && day <= windowEnd;
  };
  const brought = input.signups.filter((s) => invited(s) && s.firstPlayAt !== null && inWindow(s.firstPlayAt)).length;
  // "Other players" are the ones who played in those weeks: an account from before launch that never
  // came back could not have invited anyone, and would only make the number look worse.
  const others = Math.max(0, within(launch.day, windowEnd).size - brought);

  // 10. Drops: claims per shop this season.
  const season = barSeason(launch.day, today);
  const perShop = input.shops.length ? input.shops.reduce((sum, s) => sum + s.claims, 0) / input.shops.length : null;

  // 11. Players: the next target that has not passed, or the last one.
  const target = launch.players.find((t) => t.by >= today) ?? launch.players.at(-1);
  const passed = target ? today > target.by : false;
  const players = target ? input.firstPlays.filter((at) => !passed || localDay(at, zone) <= target.by).length : input.firstPlays.length;

  const started = today >= launch.day;
  const before = `Starts ${short(launch.day)}`;
  return [
    share('next_day', back, due, 'Every first day since launch whose next day is over', started ? 'Nobody’s next day is over yet' : before),
    week4Over
      ? share('week4', kept, launchWeek.size, `Launch week against ${short(week4.from)} to ${short(week4.to)}`, 'Nobody played in launch week')
      : { id: 'week4', ...BAR.week4, value: null, status: 'wait', note: `Read after ${short(week4.to)}` },
    plain('sticky', sticky, sticky === null ? (started ? 'No full day yet' : before) : week4Over ? `${short(week4.from)} to ${short(week4.to)}` : `So far: the last ${ratios.length} ${ratios.length === 1 ? 'day' : 'days'}`),
    closed?.back
      ? { id: 'weekly', ...BAR.weekly, value: closed.back.rate, rate: closed.back, status: judge(closed.back.rate, BAR.weekly.hit, BAR.weekly.worry), note: `Week ${closed.week} into the next` }
      : { id: 'weekly', ...BAR.weekly, value: null, status: 'wait', note: 'Needs two weekly games that have ended' },
    share('caught_up', count(BAR_COUNTERS.caughtUp), count(BAR_COUNTERS.feedOpened), 'Every feed visit since launch', 'No feed visits yet'),
    roomCounts
      ? share('room_setup', Math.min(count(BAR_COUNTERS.roomSetup, undefined, setupBy), firstWeekOver), firstWeekOver, 'Players whose first week is over', 'Nobody’s first week is over yet')
      : { id: 'room_setup', ...BAR.room_setup, value: null, status: 'wait', note: 'The room is not counting yet' },
    plain('room_visits', roomCounts && wau > 0 ? visits / wau : null, roomCounts ? (wau > 0 ? `${short(weekFrom)} to ${short(ended)}. Judged from week 6` : 'No players this week') : 'The room is not counting yet'),
    share('share', count(BAR_COUNTERS.shared), count(BAR_COUNTERS.dailyFinished), 'Every finished daily game since launch', 'No finished daily games yet'),
    plain('invite', started && others > 0 ? brought / others : null, !started ? before : others > 0 ? `${brought} brought in, ${others} others, ${short(launch.day)} to ${short(windowEnd)}` : 'No players yet'),
    plain('drops', perShop, perShop === null ? 'No shop has a drop this season' : `${input.shops.length} ${input.shops.length === 1 ? 'shop' : 'shops'}, ${short(season.from)} to ${short(season.to)}`),
    {
      id: 'players', name: 'Players', counted: 'Verified players who have played', unit: 'count',
      hit: target?.hit ?? 0, worry: target?.worry ?? null, value: players,
      // A target that has not come due is a hit once reached and is otherwise still open.
      status: !target ? 'wait' : players >= target.hit ? 'hit' : passed && target.worry !== undefined && players < target.worry ? 'worry' : 'watch',
      note: target ? `${target.hit} by ${short(target.by)}` : 'No target is set',
    },
  ];
}

// ---- GET /api/v1/staff/bar -------------------------------------------------------------------------

/** One chalk address: how many arrived by it, and how many of them signed up and played. */
export interface BarZone {
  readonly path: string;
  readonly name: string;
  /** Signed-out arrivals carrying the zone's tag. Counted for every campus together, like all visits. */
  readonly visits: number;
  readonly signups: number;
  readonly played: number;
}

export interface StaffBarResponse {
  readonly campus: { readonly id: string; readonly title: string } | null;
  /** Campuses the viewer may pick from. Empty for a campus admin. */
  readonly campuses: ReadonlyArray<{ readonly id: string; readonly title: string }>;
  /** Null: this campus has no launch set, so there is nothing to read. */
  readonly launch: { readonly day: string; readonly readDay: string } | null;
  /** The campus day the numbers were read on. */
  readonly today: string;
  readonly measures: readonly BarMeasure[];
  /** Other things counted each day that no bar judges: label and total since launch. */
  readonly counts: ReadonlyArray<{ readonly label: string; readonly n: number }>;
  readonly zones: readonly BarZone[];
  readonly season: BarSeason | null;
  readonly shops: ReadonlyArray<{ readonly name: string; readonly claims: number }>;
}

/** The campaign tags a chalk address puts on a visit: source and medium are fixed, the campaign is the zone. */
export const CHALK_SOURCE = 'chalk';
export const CHALK_MEDIUM = 'street';
