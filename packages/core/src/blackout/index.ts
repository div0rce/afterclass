// @quad/core — Blackout (docs/BLACKOUT.md): the launch week's event. Every hall starts dark, and the
// people who show up light it. Pure rules and the contracts of its API.
//
// Nobody owns a window. A night's lights are a count: on the first night, everyone with an account;
// on every other night, everyone who played something that day. Whoever is active takes the windows,
// so a hall with 30 windows and 30 active players is full, whoever they are.
import { addDays, daysBetween } from '../platform/streaks.js';

/** The registry key an operator turns the event on with. It is an event, not a game: it has no board and pays nothing. */
export const BLACKOUT = 'blackout';
/** Tuesday to Friday of the first week. */
export const NIGHTS = 4;

/** One hall as a campus's config names it: which part of campus it stands on, its drawing, and how many windows light. */
export interface HallConfig {
  /** The chalk address of the part of campus it stands on (`tenant.ChalkZone.path`). */
  readonly zone: string;
  /** The drawing: `/blackout/<art>` in the web app. */
  readonly art: string;
  readonly windows: number;
}

export interface Hall {
  readonly art: string;
  readonly windows: number;
  readonly lit: number;
}

/** One part of campus on one night. */
export interface Side {
  readonly zone: string;
  readonly name: string;
  /** Players lighting it tonight. More than its windows once every hall is full. */
  readonly players: number;
  /** The halls that have appeared, the first one first. The last is the one still filling. */
  readonly halls: readonly Hall[];
}

/** The window a player's being here lit tonight: which hall of their side, and which of its lit windows. */
export interface Spot {
  readonly hall: number;
  /** 0 is the first window lit that night. */
  readonly window: number;
}

export interface Mine {
  /** The side they light: the one they picked, or the one they were given. */
  readonly zone: string;
  readonly picked: boolean;
  /** Whether they count tonight. */
  readonly lit: boolean;
  /** Null when they do not count tonight, or every window was already lit. */
  readonly spot: Spot | null;
}

export type Phase = 'soon' | 'on' | 'over';

export interface BlackoutView {
  readonly state: Phase;
  readonly campus: string;
  /** Campus day of the night shown: today while it is on, else the first or the last. */
  readonly day: string;
  /** 1 to `nights`. */
  readonly night: number;
  readonly nights: number;
  /** When the next night starts, or the event does. Once it is over: when the result is kept for good, and absent after that. */
  readonly at?: string;
  readonly sides: readonly Side[];
  /** The brightest side or sides, once it is over. Empty when nobody showed up on the last night. */
  readonly winners: readonly string[];
  /** Absent for a visitor. */
  readonly mine?: Mine;
}

/** What is kept once the last night has ended. */
export interface BlackoutResult {
  readonly players: Readonly<Record<string, number>>;
  readonly winners: readonly string[];
}

export const lastDay = (firstDay: string): string => addDays(firstDay, NIGHTS - 1);

/** Where the event stands on a campus day, and the night to show. */
export function phaseOn(firstDay: string, today: string): { readonly state: Phase; readonly day: string; readonly night: number } {
  const night = daysBetween(firstDay, today) + 1;
  if (night < 1) return { state: 'soon', day: firstDay, night: 1 };
  if (night > NIGHTS) return { state: 'over', day: lastDay(firstDay), night: NIGHTS };
  return { state: 'on', day: today, night };
}

/** Light a side's halls in order: a hall appears once every one before it is full. */
export function fill(halls: readonly Pick<HallConfig, 'art' | 'windows'>[], players: number): Hall[] {
  const out: Hall[] = [];
  let left = Math.max(0, players);
  for (const { art, windows } of halls) {
    const lit = Math.min(left, windows);
    out.push({ art, windows, lit });
    left -= lit;
    if (lit < windows) break;
  }
  return out;
}

/** Where the `rank`th player of a side (0 is the first that night) lands; null when every window was already lit. */
export function spotOf(halls: readonly Pick<HallConfig, 'windows'>[], rank: number): Spot | null {
  let left = rank;
  for (const [hall, { windows }] of halls.entries()) {
    if (left < windows) return { hall, window: left };
    left -= windows;
  }
  return null;
}

/** The brightest side on the last night, by players. A tie is shared; a night nobody came is won by nobody. */
export function winnersOf(players: Readonly<Record<string, number>>): string[] {
  const most = Math.max(0, ...Object.values(players));
  return most === 0 ? [] : Object.keys(players).filter((zone) => players[zone] === most);
}

/**
 * The order a hall's windows light in, as window numbers: scattered, not left to right, and different
 * each night. The same for everyone, and it never changes within a night, so a window that is lit
 * stays lit as more people come.
 */
export function lightOrder(windows: number, seed: string): number[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const next = (): number => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: windows }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
