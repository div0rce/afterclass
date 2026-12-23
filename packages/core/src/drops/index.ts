// @quad/core — drops (docs/DROPS.md): a code at a real place that gives each account one dated item.
// Pure: the code's shape, a drop's state at a moment, and the types the API sends.
import type { ItemArt, ItemKind } from '../art/index.js';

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
  /** The viewer's own claim, when signed in and claimed. */
  readonly mine: { readonly claimedAt: string } | null;
  /** A sponsor's offer the viewer can take a code for, while that placement is live. */
  readonly coupon: { readonly placementId: string; readonly offer: string; readonly sponsor: string } | null;
  /** Why the viewer cannot claim: not signed in, or signed in at another campus. Absent when they can (or already have). */
  readonly blocked?: 'signed_out' | 'other_campus';
}

export interface DropClaimResponse {
  /** True when this request made the claim; false when the account had already claimed. */
  readonly created: boolean;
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
}

/** The staff desk: this campus's drops, and the items a new one may give. */
export interface StaffDropsResponse {
  readonly drops: readonly StaffDropRow[];
  readonly items: readonly DropItem[];
  /** The sponsors on record, so a drop at a shop can be counted for that shop. */
  readonly shops: readonly { readonly id: string; readonly name: string }[];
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
  readonly sponsorId?: string;
}
