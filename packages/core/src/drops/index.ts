// @quad/core — drops (docs/DROPS.md): a code or a tag at a real place that gives each account one dated item.
// Pure: the code's shape, a drop's state at a moment, what a tap must carry, a season's set, and the
// types the API sends.
import type { ItemArt, ItemKind } from '../art/index.js';
import type { ShopLook } from '../platform/sponsors.js';

/** Letters and digits that survive being read off a sticker: no i, l, o or u. */
export const CODE_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
export const CODE_LENGTH = 12;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** The code as stored, from what a link or a person typed: lowercased, look-alikes folded, separators dropped. Null when it is not a code. */
export function cleanCode(raw: string): string | null {
  const code = raw.trim().toLowerCase().replace(/[\s-]/g, '').replace(/[il]/g, '1').replace(/o/g, '0').replace(/u/g, 'v');
  return CODE_RE.test(code) ? code : null;
}

/** A new code from `bytes` (at least CODE_LENGTH random bytes): 5 bits each, 60 bits in all. */
export function codeFrom(bytes: Uint8Array): string {
  if (bytes.length < CODE_LENGTH) throw new RangeError(`a drop code needs ${CODE_LENGTH} random bytes`);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[(bytes[i] as number) & 31];
  return code;
}

export type DropState = 'upcoming' | 'live' | 'ended';

/** Where a drop stands at `now`: before its window, inside it, or over (its window passed, or staff ended it). */
export function dropState(drop: { readonly startsAt: Date; readonly endsAt: Date; readonly endedAt: Date | null }, now: Date): DropState {
  if (drop.endedAt !== null || now.getTime() >= drop.endsAt.getTime()) return 'ended';
  return now.getTime() < drop.startsAt.getTime() ? 'upcoming' : 'live';
}

export const NAME_MAX = 60;
export const PLACE_MAX = 80;
/** A hint for the feed: what to look for, never where. */
export const HINT_MAX = 80;
/** The longest a drop may stay open. A dated item is from a time, not for ever. */
export const MAX_DAYS = 120;

/** Why a new drop's window cannot be used, or null. */
export function windowProblem(startsAt: Date, endsAt: Date, now: Date): string | null {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return 'startsAt and endsAt are times.';
  if (endsAt.getTime() <= startsAt.getTime()) return 'A drop ends after it starts.';
  if (endsAt.getTime() <= now.getTime()) return 'A drop cannot end in the past.';
  if (endsAt.getTime() - startsAt.getTime() > MAX_DAYS * 86_400_000) return `A drop stays open ${MAX_DAYS} days at most.`;
  return null;
}

/**
 * How a drop is reached (docs/DROPS.md §8):
 * - `code`: a printed QR. Seeing the code is enough, so a photo of it works.
 * - `tag`: an NFC tag (NTAG 424 DNA) that signs every tap. A link works once.
 * - `rotating`: a code on a staff phone at an event, new every ROTATE_SECONDS.
 */
export const DROP_KINDS = ['code', 'tag', 'rotating'] as const;
export type DropKind = (typeof DROP_KINDS)[number];
export const isDropKind = (value: unknown): value is DropKind => (DROP_KINDS as readonly unknown[]).includes(value);

/** A verified tap or rotating code is held this long, so there is time to sign in before claiming. */
export const HOLD_MS = 15 * 60 * 1000;

/** What a tag's link carries: its encrypted id and tap counter (32 hex), and the tag's signature over them (16 hex). */
const TAP_E = /^[0-9a-f]{32}$/i;
const TAP_C = /^[0-9a-f]{16}$/i;
export function tapParams(e: unknown, c: unknown): { readonly e: string; readonly c: string } | null {
  return typeof e === 'string' && typeof c === 'string' && TAP_E.test(e) && TAP_C.test(c) ? { e: e.toLowerCase(), c: c.toLowerCase() } : null;
}

/** A rotating code lasts this long, and the one before it is still taken, so a scan at the turn works. */
export const ROTATE_SECONDS = 30;
export const ROTATE_LENGTH = 6;
const ROTATE_RE = new RegExp(`^[${CODE_ALPHABET}]{${ROTATE_LENGTH}}$`);
export const rotatingStep = (now: Date): number => Math.floor(now.getTime() / (ROTATE_SECONDS * 1000));
/** The rotating code as stored, from a link. Null when it is not one. */
export function cleanRotating(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toLowerCase();
  return ROTATE_RE.test(code) ? code : null;
}
/** A rotating code from `bytes` (at least ROTATE_LENGTH of them): 5 bits each. */
export function rotatingFrom(bytes: Uint8Array): string {
  if (bytes.length < ROTATE_LENGTH) throw new RangeError(`a rotating code needs ${ROTATE_LENGTH} bytes`);
  let code = '';
  for (let i = 0; i < ROTATE_LENGTH; i++) code += CODE_ALPHABET[(bytes[i] as number) & 31];
  return code;
}

/** The odds a rare colour may have: 1 in 2 up to 1 in 1000. The page shows the same number the roll uses. */
export const RARE_MIN = 2;
export const RARE_MAX = 1000;
export const validOdds = (oneIn: unknown): oneIn is number => typeof oneIn === 'number' && Number.isInteger(oneIn) && oneIn >= RARE_MIN && oneIn <= RARE_MAX;
/** Whether a claim gets the rare colour: `roll` is a whole number drawn evenly from 0 to oneIn - 1. */
export const rolledRare = (roll: number, oneIn: number): boolean => roll === 0 && validOdds(oneIn);

/** The most spots one season holds. The set is shown as its items in one row. */
export const SEASON_SPOTS_MAX = 12;
export const SEASON_NAME_MAX = 40;
/** The longest a season runs. */
export const SEASON_MAX_DAYS = 60;

/** Why a new season's window cannot be used, or null. */
export function seasonProblem(startsAt: Date, endsAt: Date, now: Date): string | null {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return 'startsAt and endsAt are times.';
  if (endsAt.getTime() <= startsAt.getTime()) return 'A season ends after it starts.';
  if (endsAt.getTime() <= now.getTime()) return 'A season cannot end in the past.';
  if (endsAt.getTime() - startsAt.getTime() > SEASON_MAX_DAYS * 86_400_000) return `A season runs ${SEASON_MAX_DAYS} days at most.`;
  return null;
}

/** Why a drop's window does not sit inside its season's, or null. A spot is never open when its season is not. */
export function inSeasonProblem(drop: { readonly startsAt: Date; readonly endsAt: Date }, season: { readonly startsAt: Date; readonly endsAt: Date }): string | null {
  return drop.startsAt.getTime() >= season.startsAt.getTime() && drop.endsAt.getTime() <= season.endsAt.getTime() ? null : "A spot's window sits inside its season's.";
}

/**
 * The Hunt (docs/DROPS.md §11) runs Monday to Friday on the campus clock. `local` is the season's
 * start and end as campus wall-clock days of the week (0 = Sunday) and the days between them.
 */
export function huntWeekProblem(startDay: number, endDay: number, days: number): string | null {
  return startDay === 1 && endDay === 5 && days <= 5 ? null : 'The Hunt opens on a Monday and ends that Friday, campus time.';
}

/** The item a drop gives. */
export interface DropItem {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly rarity: string;
  readonly art: ItemArt;
}

/** A drop as the page at its link shows it. Every number is read from the stored claims. */
export interface DropView {
  readonly name: string;
  /** Where it is, in the words staff gave it. */
  readonly place: string;
  readonly campus: string;
  readonly state: DropState;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly item: DropItem;
  /** Accounts that have claimed it. Load-test accounts are not among them. */
  readonly claimed: number;
  /** The viewer's own claim, when signed in and claimed. `rare` when the claim rolled the rare colour; `item` is then that colour. */
  readonly mine: { readonly claimedAt: string; readonly rare: boolean } | null;
  readonly kind: DropKind;
  /**
   * The tap or rotating code the viewer arrived with: `ok` while it is held for them, `gone` when it
   * ran out or was used. Null for a printed code, which needs none, and when they arrived with none.
   */
  readonly hold: 'ok' | 'gone' | null;
  /** The rare colour a claim may roll, and its odds: the number the server's roll uses. */
  readonly rare: { readonly oneIn: number; readonly item: DropItem } | null;
  /** The season this spot belongs to, as the viewer's set. */
  readonly set: SeasonSet | null;
  /** A sponsor's offer the viewer can take a code for, while that placement is live. */
  /** `look`: how the shop is drawn beside its offer (docs/SPONSORS.md §15). */
  readonly coupon: { readonly placementId: string; readonly offer: string; readonly sponsor: string; readonly look: ShopLook } | null;
  /** Why the viewer cannot claim: not signed in, or signed in at another campus. Absent when they can (or already have). */
  readonly blocked?: 'signed_out' | 'other_campus';
}

/** One spot of a season, as one player sees it. */
export interface SeasonSpot {
  /** The spot's printed code is never here: a set shows what there is to find, not how to claim it. */
  readonly name: string;
  readonly place: string;
  readonly state: DropState;
  readonly item: DropItem;
  /** The viewer has claimed this spot. False signed out. */
  readonly found: boolean;
}

/** A season's set for one viewer: its spots in the order staff made them, and the bonus for all of them. */
export interface SeasonSet {
  readonly id: string;
  /** The campus's slug, so a link to the set's page still names the campus for a visitor with no account. */
  readonly campus: string;
  readonly name: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly hunt: boolean;
  readonly spots: readonly SeasonSpot[];
  readonly bonus: { readonly item: DropItem; readonly earned: boolean };
}

/** The Hunt's week, settled: every number is a count of stored claims by real accounts. */
export interface HuntResult {
  readonly settledAt: string;
  /** Accounts that found at least one spot. */
  readonly finders: number;
  /** Claims in all. */
  readonly finds: number;
  /** Accounts that found every spot. */
  readonly fullSets: number;
  /** The crew whose members found the most, when any crew found one. Ties go to the crew that got there first. */
  readonly topCrew: { readonly id: string; readonly name: string; readonly tag: string | null; readonly finds: number } | null;
}

/** A crew's place in a hunt: finds by its members. */
export interface HuntCrewRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string | null;
  readonly finds: number;
  readonly mine: boolean;
}

/** The page at /hunt and /drops: the campus's season now (or the last one, settled), for this viewer. */
export interface SeasonResponse {
  readonly campus: string;
  /** The campus's time zone: a season's days are the campus's, whatever clock the phone is on. */
  readonly zone: string;
  readonly season: (SeasonSet & { readonly state: DropState }) | null;
  /** Crews by finds, most first, while a hunt is on or settled. At most ten. */
  readonly crews: readonly HuntCrewRow[];
  readonly result: HuntResult | null;
  readonly signedIn: boolean;
}

export interface DropClaimResponse {
  /** True when this request made the claim; false when the account had already claimed. */
  readonly created: boolean;
  /** True when this claim finished the season's set and the bonus item was given. */
  readonly setDone: boolean;
  readonly drop: DropView;
}

/** A drop on the staff desk: the link's code, who made it, and its real counts. */
export interface StaffDropRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly place: string;
  readonly state: DropState;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly item: { readonly id: string; readonly name: string };
  readonly placementId: string | null;
  /** The shop whose counter it sits on, when it is a sponsor's drop (docs/SPONSORS.md §13). */
  readonly shop: { readonly id: string; readonly name: string } | null;
  readonly claimed: number;
  readonly kind: DropKind;
  readonly seasonId: string | null;
  readonly rare: { readonly oneIn: number; readonly itemId: string; readonly name: string; readonly found: number } | null;
  /** A tag's link as it is written to the tag, with the two placeholders the tag fills in on each tap. Null for other kinds. */
  readonly tagTemplate: string | null;
  /** Taps a tag has signed so far, from its own counter. */
  readonly taps: number | null;
  readonly hint: string | null;
}

export interface StaffSeasonRow {
  readonly id: string;
  readonly name: string;
  readonly state: DropState;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly hunt: boolean;
  readonly bonus: { readonly id: string; readonly name: string };
  readonly spots: number;
  /** Accounts that found every spot. */
  readonly fullSets: number;
}

/** The code a staff phone shows now for a rotating drop, and when the next one starts. */
export interface RotatingCode {
  /** The six characters for this half minute. The screen builds its link from the site it is open on. */
  readonly code: string;
  readonly nextAt: string;
  /** How long until it turns, by the server's clock: what the screen counts down from, so a phone whose clock is off still turns on time. */
  readonly leftMs: number;
}

/** The staff desk: this campus's drops, and the items a new one may give. */
export interface StaffDropsResponse {
  readonly drops: readonly StaffDropRow[];
  readonly items: readonly DropItem[];
  readonly seasons: readonly StaffSeasonRow[];
  /** False when the server has no key to check taps with: tag and rotating drops cannot be made. */
  readonly signed: boolean;
  /** The sponsors on record, so a drop at a shop can be counted for that shop. */
  readonly shops: readonly { readonly id: string; readonly name: string }[];
}

/** The two placeholders a tag replaces on every tap. Their lengths are what the tag writes: 32 and 16 hex characters. */
export const TAG_E_HOLE = '0'.repeat(32);
export const TAG_C_HOLE = '0'.repeat(16);
/** The link written to a tag. The tag overwrites `e` and `c` on each tap (docs/DROPS.md §8). */
export function tagTemplate(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/d/${code}?e=${TAG_E_HOLE}&c=${TAG_C_HOLE}`;
}
/**
 * Where each placeholder starts in a tag's link, counted from 0: what a tag writer is told. The 16
 * zeros of `c` are found after `&c=`, because the 32 zeros of `e` hold 16 zeros too.
 */
export function tagHoles(link: string): { readonly e: number; readonly c: number } {
  return { e: link.indexOf('?e=') + 3, c: link.indexOf('&c=') + 3 };
}
/** The link a rotating code's QR opens. */
export function rotatingUrl(origin: string, code: string, rotating: string): string {
  return `${origin.replace(/\/+$/, '')}/d/${code}?r=${rotating}`;
}

/**
 * The address a printed code opens. The tags say the visit came from a sticker and which one, so the
 * visit counter (docs/ANALYTICS.md) counts scans per drop; the page strips them from the address bar.
 */
export function stickerUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/d/${code}?utm_source=qr&utm_medium=sticker&utm_campaign=${code}`;
}

/** A code as a person reads it off a sticker: three groups of four, upper case. */
export function printedCode(code: string): string {
  return (code.toUpperCase().match(/.{1,4}/g) ?? []).join(' ');
}

export interface NewDropCommand {
  readonly name: string;
  readonly place: string;
  readonly itemId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly placementId?: string;
  readonly kind?: DropKind;
  readonly seasonId?: string;
  readonly rareItemId?: string;
  readonly rareOneIn?: number;
  readonly hint?: string;
  readonly sponsorId?: string;
}

export interface NewSeasonCommand {
  readonly name: string;
  readonly bonusItemId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly hunt?: boolean;
}
