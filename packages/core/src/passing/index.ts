// @quad/core — passing (docs/PASSING.md): two players who were near each other get one pass for the day.
// Pure: the shape of a beacon code, when one is good, what a phone may report, who may pass whom, and
// when a pass is shown. Nothing here knows a place.
import type { PlayerCard } from '../platform/index.js';

/**
 * The Bluetooth service every Afterclass phone offers and scans for. A phone in the background is only
 * found by a phone that scans for exactly this (docs/PASSING.md §2), so it never changes.
 */
export const SERVICE_UUID = 'a7c1a550-9e0d-4c3b-8f5e-0a17e2c1a550';
/** The characteristic a found phone is read at: it holds that phone's current beacon code. */
export const CODE_UUID = 'a7c1a551-9e0d-4c3b-8f5e-0a17e2c1a550';

/** A beacon code is 16 random bytes in hex. It says nothing about the player; only the server can tie it to one. */
export const CODE_BYTES = 16;
const CODE_RE = /^[0-9a-f]{32}$/;
export const isCode = (value: unknown): value is string => typeof value === 'string' && CODE_RE.test(value);

/** A new code from `bytes` (at least CODE_BYTES random bytes). */
export function codeFrom(bytes: Uint8Array): string {
  if (bytes.length < CODE_BYTES) throw new RangeError(`a beacon code needs ${CODE_BYTES} random bytes`);
  let code = '';
  for (let i = 0; i < CODE_BYTES; i++) code += ((bytes[i] as number) & 255).toString(16).padStart(2, '0');
  return code;
}

/** A phone broadcasts one code this long, then the next, so a code cannot be followed across campus. */
export const ROTATE_MS = 15 * 60 * 1000;
/** A phone is handed a day of codes at once, so it keeps broadcasting while the app is shut or has no signal. */
export const CODES_PER_ISSUE = 96;
/** A code heard just after it rotated still counts: clocks differ and a read takes a moment. */
export const GRACE_MS = 2 * 60 * 1000;

/** The start of the slot `at` falls in. Slots are the same for everyone, so a batch is a run of slots. */
export const slotStart = (at: Date): Date => new Date(Math.floor(at.getTime() / ROTATE_MS) * ROTATE_MS);

/** The slots a phone asking at `now` is given codes for: this one and the next CODES_PER_ISSUE - 1. */
export function issueSlots(now: Date): Date[] {
  const first = slotStart(now).getTime();
  return Array.from({ length: CODES_PER_ISSUE }, (_, i) => new Date(first + i * ROTATE_MS));
}

/** Whether a code whose slot began at `slot` could honestly have been heard at `heardAt`. */
export function codeGoodAt(slot: Date, heardAt: Date): boolean {
  const t = heardAt.getTime();
  return t >= slot.getTime() - GRACE_MS && t < slot.getTime() + ROTATE_MS + GRACE_MS;
}

/** A code is kept until every report that could name it is too old to count, then deleted. */
export const CODE_KEEP_MS = 2 * 24 * 60 * 60 * 1000;

/** One thing a phone heard: a code and when. */
export interface Heard {
  readonly code: string;
  readonly at: Date;
}

/** A phone reports at most this many codes in one call; a lecture hall fits. */
export const MAX_HEARD = 200;
/** A report older than this is dropped: a phone with no signal catches up the same day, not next week. */
export const HEARD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * What the server keeps of a phone's report: well-formed entries, none stale or more than GRACE_MS ahead
 * of the server's clock, one per code (the earliest), MAX_HEARD at most. Null when the body is not a list.
 */
export function cleanHeard(raw: unknown, now: Date): Heard[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Map<string, Date>();
  for (const entry of raw.slice(0, MAX_HEARD * 2)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { code, at } = entry as { code?: unknown; at?: unknown };
    if (!isCode(code) || (typeof at !== 'string' && typeof at !== 'number')) continue;
    const when = new Date(at);
    const t = when.getTime();
    if (Number.isNaN(t) || t > now.getTime() + GRACE_MS || t < now.getTime() - HEARD_MAX_AGE_MS) continue;
    const had = seen.get(code);
    // Past the cap a new code is left out, but an earlier time for one already kept still counts.
    if (had === undefined ? seen.size < MAX_HEARD : t < had.getTime()) seen.set(code, when);
  }
  return [...seen].map(([code, at]) => ({ code, at }));
}

/** What the rules need to know about a player. */
export interface Passer {
  readonly id: string;
  readonly tenantId: string;
  /** Passing is on for this player: they said yes on the ask screen and have not hidden themselves. */
  readonly on: boolean;
  /** Under 18, or age not known. Such a player neither passes nor is passed. */
  readonly minor: boolean;
}

export type PassRefusal = 'self' | 'campus' | 'off' | 'minor' | 'blocked';

/** Why these two do not pass each other, or null when they do. The answer is the same whoever heard whom. */
export function passProblem(a: Passer, b: Passer, blocked: boolean): PassRefusal | null {
  if (a.id === b.id) return 'self';
  if (a.tenantId !== b.tenantId) return 'campus';
  if (a.minor || b.minor) return 'minor';
  if (!a.on || !b.on) return 'off';
  return blocked ? 'blocked' : null;
}

/** A pass is stored once for the pair, lower id first, so either phone's report lands on the same row. */
export function pair(a: string, b: string): readonly [string, string] {
  return a < b ? [a, b] : [b, a];
}

/** One player gains at most this many passes in a campus day, so sitting by a door all day wins nothing more. */
export const DAILY_CAP = 40;

/** Passes are shown in batches at these gaps, never as they happen, so nobody can tell who is beside them. */
export const BELL_MS = 3 * 60 * 60 * 1000;
/** And never sooner than this after the two were near each other. */
export const QUIET_MS = 60 * 60 * 1000;

/** When a pass heard at `heardAt` is first shown to either player: the first bell at least QUIET_MS later. */
export function shownAt(heardAt: Date): Date {
  return new Date(Math.ceil((heardAt.getTime() + QUIET_MS) / BELL_MS) * BELL_MS);
}

/** A pass is kept about a semester, then deleted. */
export const PASS_KEEP_DAYS = 120;
/** How far back the list of who passed you reaches: today and yesterday, in campus days. */
export const PASSED_DAYS = 2;

/** Other ways two players are known to have been together; each makes the same pass as hearing a beacon. */
export const PASS_SOURCES = ['beacon', 'tag', 'party'] as const;
export type PassSource = (typeof PASS_SOURCES)[number];
export const isPassSource = (value: unknown): value is PassSource => (PASS_SOURCES as readonly unknown[]).includes(value);

/** Whether passing is on for the player, and what stands in the way of turning it on. */
export interface PassingState {
  readonly on: boolean;
  /** `age`: the player has not said they are 18 or older. Null: nothing. */
  readonly needs: 'age' | null;
}

/** One code a phone broadcasts, from `from` until `until` (ISO times). */
export interface BeaconCode {
  readonly code: string;
  readonly from: string;
  readonly until: string;
}

export interface CodesResponse {
  readonly service: string;
  readonly characteristic: string;
  readonly codes: readonly BeaconCode[];
}

/** Someone the player passed: who, the campus day (YYYY-MM-DD), and on how many days in all. Never where or when. */
export interface PassedPlayer {
  readonly player: PlayerCard;
  readonly day: string;
  readonly days: number;
}

export interface PassedResponse {
  readonly passed: readonly PassedPlayer[];
}
