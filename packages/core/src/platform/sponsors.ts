// @quad/core — sponsor and house slots (docs/SPONSORS.md). A slot is one labelled line on the weekly
// game card or on an event: "Presented by <sponsor>" while an approved placement is in its window,
// otherwise a house line that promotes Afterclass's own things. Pure: the API hands in the clock.

/** Where a line can appear. `game`: the weekly game card on the homepage. `event`: one event's page. */
export const SPONSOR_SLOTS = ['game', 'event'] as const;
export type SponsorSlot = (typeof SPONSOR_SLOTS)[number];
export const isSponsorSlot = (v: unknown): v is SponsorSlot => typeof v === 'string' && (SPONSOR_SLOTS as readonly string[]).includes(v);

/** The categories a sponsor may be in. Every sponsor names one; anything else is refused. */
export const SPONSOR_CATEGORIES = [
  { value: 'food', label: 'Food and drink (no alcohol)' },
  { value: 'retail', label: 'Shops and retail' },
  { value: 'tech', label: 'Tech and software' },
  { value: 'education', label: 'Education and study' },
  { value: 'campus', label: 'Campus clubs and departments' },
  { value: 'local', label: 'Local services' },
  { value: 'entertainment', label: 'Entertainment and media' },
  { value: 'fitness', label: 'Fitness and wellbeing' },
  { value: 'jobs', label: 'Jobs and internships' },
  { value: 'other', label: 'Something else' },
] as const;
export type SponsorCategory = (typeof SPONSOR_CATEGORIES)[number]['value'];
export const isSponsorCategory = (v: unknown): v is SponsorCategory => SPONSOR_CATEGORIES.some((c) => c.value === v);

/**
 * Categories we never accept (ADR-0013 §2 item 5, ADR-0015 "Out"). The database refuses them too
 * (`sponsors_category_check`), so no code path can store one.
 */
export const BANNED_SPONSOR_CATEGORIES: Readonly<Record<string, string>> = {
  alcohol: 'Alcohol',
  gambling: 'Gambling, betting and real-money wagering',
  crypto: 'Crypto and NFTs',
  loot_boxes: 'Paid loot boxes and paid random rewards',
};

/** Words that put a sponsor in a banned category whatever category it was filed under. */
const BANNED_WORDS =
  /\b(alcohol|beers?|brewer(y|ies)|brewing|wines?|winery|vodka|whiske?y|tequila|rum|liquor|cocktails?|bar crawls?|hard seltzer|casinos?|gambling|sportsbooks?|betting|wagers?|poker|lottery|lotto|parlays?|crypto|cryptocurrency|bitcoin|ethereum|blockchain|nfts?|loot ?box(es)?|gacha)\b/i;

/** Why a sponsor or placement cannot be accepted, or null when it can. */
export function sponsorRefusal(category: unknown, ...texts: readonly string[]): string | null {
  if (typeof category === 'string' && category in BANNED_SPONSOR_CATEGORIES) {
    return `${BANNED_SPONSOR_CATEGORIES[category]} sponsors are not accepted.`;
  }
  if (!isSponsorCategory(category)) return 'Pick a category.';
  const hit = texts.map((t) => BANNED_WORDS.exec(t)).find((m) => m !== null);
  if (hit) return `"${hit[0]}" points at a category we do not accept (alcohol, gambling, crypto or loot boxes).`;
  return null;
}

/** What staff store; `live` and `scheduled` are read off the window (`placementState`). */
export type PlacementStatus = 'draft' | 'approved' | 'ended';
/** What a placement is at an instant. */
export type PlacementState = 'draft' | 'scheduled' | 'live' | 'ended';

export function placementState(p: { readonly status: PlacementStatus; readonly startsAt: Date; readonly endsAt: Date }, now: Date): PlacementState {
  if (p.status === 'ended' || now >= p.endsAt) return 'ended';
  if (p.status === 'draft') return 'draft';
  return now >= p.startsAt ? 'live' : 'scheduled';
}

/**
 * Afterclass's own lines, shown when no sponsor is live. They point at real pages only. Labelled
 * "From Afterclass" wherever they appear, so they never pass for game content either.
 */
export const HOUSE_LINES = [
  { id: 'ambassadors', text: 'Campus ambassadors earn tickets when friends they bring play.', cta: 'Become one', href: '/ambassadors' },
  { id: 'invite', text: 'Afterclass is better with your friends here.', cta: 'Invite them', href: '/invite' },
  { id: 'schools', text: 'Know a school that should be on Afterclass?', cta: 'Ask for it', href: '/schools' },
] as const;
export type HouseLine = (typeof HOUSE_LINES)[number];

/** The house line for a UTC day: one a day, in turn. */
export function houseLine(day: string): HouseLine {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  return HOUSE_LINES[((n % HOUSE_LINES.length) + HOUSE_LINES.length) % HOUSE_LINES.length] as HouseLine;
}

/**
 * Sponsor lines are sponsorships, not ads: an Afterclass+ subscriber still sees them unless the owner
 * changes this to 'hide' (docs/SPONSORS.md §5). A subscriber who is hidden from them sees the house line.
 */
export const SPONSOR_LINES_FOR_SUBSCRIBERS: 'show' | 'hide' = 'show';
export const showsSponsorLines = (viewer: { readonly subscriber: boolean }, policy: 'show' | 'hide' = SPONSOR_LINES_FOR_SUBSCRIBERS): boolean =>
  !(viewer.subscriber && policy === 'hide');

/** Counted per placement per day in `daily_counters` (key: placement id, or `house.<id>`). */
export const SLOT_VIEW_METRIC = 'sponsor_view';
export const SLOT_CLICK_METRIC = 'sponsor_click';
export const houseKey = (id: string): string => `house.${id}`;

/** A creative image is a path on Afterclass itself, so no third party ever sees who looked. */
export const isCreativePath = (v: string): boolean => /^\/sponsors\/[a-z0-9][a-z0-9_-]{0,63}\.(png|jpe?g|webp|svg)$/.test(v);

/** A sponsor's link: an https address on a named host, no credentials or spaces in it. */
export const isSponsorLink = (v: string): boolean => v.length <= 500 && /^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}(:\d{1,5})?([/?#][^\s]*)?$/i.test(v);

// ---- Contracts ----

/** POST /api/v1/slots/:slot { event? } — the line to show, already counted as one view. */
export type SlotLine =
  | { readonly kind: 'sponsor'; readonly id: string; readonly sponsor: string; readonly text: string; readonly image?: string; readonly href: string }
  | { readonly kind: 'house'; readonly id: string; readonly text: string; readonly cta: string; readonly href: string };

export interface SlotResponse {
  readonly line: SlotLine;
}

export interface StaffSponsor {
  readonly id: string;
  readonly name: string;
  readonly category: SponsorCategory;
  readonly notes: string;
}

export interface StaffPlacement {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string; readonly category: string };
  /** null: every campus. */
  readonly campus: string | null;
  readonly slot: SponsorSlot;
  readonly event: string | null;
  readonly text: string;
  readonly image: string | null;
  readonly link: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly state: PlacementState;
  readonly createdBy: string;
  readonly reviewedBy: string | null;
  /** The viewer made it, so someone else must approve it. */
  readonly mine: boolean;
  /** Counted from `daily_counters`: every campus, whole days. */
  readonly views: number;
  readonly clicks: number;
}

/** GET /api/v1/staff/sponsors */
export interface StaffSponsorsResponse {
  readonly sponsors: readonly StaffSponsor[];
  readonly placements: readonly StaffPlacement[];
  /** House lines, with their counts, so staff can compare. */
  readonly house: ReadonlyArray<{ readonly id: string; readonly text: string; readonly views: number; readonly clicks: number }>;
  readonly operator: boolean;
}

// ---- Partners page and media kit (docs/SPONSORS.md §8) ----

/**
 * What a sponsor can buy, built only from what the slots above can do. Prices are per month, billed
 * by invoice: nothing here goes through Stripe. A tier promises placements, never a number of views.
 */
export const SPONSOR_TIERS = [
  {
    id: 'event',
    name: 'Event',
    monthlyUsd: 99,
    includes: [
      'A "Presented by" line on one campus event page for the event\'s run, seen by signed-in players at that campus',
      'Your name, a line of up to 140 characters and a link to your site',
      'Your true view and click totals for the line when it ends',
    ],
  },
  {
    id: 'campus',
    name: 'Campus',
    monthlyUsd: 249,
    includes: [
      'A "Presented by" line on the weekly game card, the first thing on the homepage, for signed-in players at your campus, all month',
      'The same line on up to two campus event pages that month',
      'Your logo on the line, as a file we host',
      'Your true view and click totals every month',
    ],
  },
  {
    id: 'founding',
    name: 'Founding',
    monthlyUsd: 499,
    includes: [
      'A "Presented by" line on the weekly game card for every visitor, signed in or not, all month',
      'The same line on every event page at your campus that month',
      'Your logo on the line, as a file we host',
      'Your true view and click totals every month',
    ],
  },
] as const;

/** Below this, the media kit says "under N" instead of a number. Small counts are noisy and can point at people. */
export const MEDIA_KIT_FLOOR = 50;

/** One number in the media kit: exact, or only that it is under the floor. */
export type KitFigure = { readonly exact: number } | { readonly under: number };

/** The small-number policy, applied on the server so a precise small count never leaves it. */
export const kitFigure = (n: number, floor: number = MEDIA_KIT_FLOOR): KitFigure => (n < floor ? { under: floor } : { exact: n });

/** GET /api/v1/partners/kit: public and cached. Every figure is a real count (SPONSORS.md §8). */
export interface MediaKitResponse {
  /** When the counts were read. */
  readonly asOf: string;
  readonly floor: number;
  /** The window, in UTC days, that play days and slot counts cover. */
  readonly windowDays: number;
  /** Real (not load-test) accounts that have played at least once. */
  readonly players: KitFigure;
  /** Real accounts that played on at least one of the last 7 UTC days. */
  readonly weeklyActives: KitFigure;
  /** Player-days of play in the window: one player playing one game on one day is one. */
  readonly playDays: KitFigure;
  /** Slot lines shown and followed in the window, sponsor and house lines together. */
  readonly slotViews: KitFigure;
  readonly slotClicks: KitFigure;
}

export const MEDIA_KIT_WINDOW_DAYS = 30;

export type MediaKitCounts = { readonly [K in 'players' | 'weeklyActives' | 'playDays' | 'slotViews' | 'slotClicks']: number };

/** The first UTC day of the last `days` days, today included. */
export const daysBack = (now: Date, days: number): string => new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10);

/** The public media kit from raw counts, with every figure under the floor. */
export function mediaKitFrom(counts: MediaKitCounts, asOf: Date, floor: number = MEDIA_KIT_FLOOR): MediaKitResponse {
  return {
    asOf: asOf.toISOString(),
    floor,
    windowDays: MEDIA_KIT_WINDOW_DAYS,
    players: kitFigure(counts.players, floor),
    weeklyActives: kitFigure(counts.weeklyActives, floor),
    playDays: kitFigure(counts.playDays, floor),
    slotViews: kitFigure(counts.slotViews, floor),
    slotClicks: kitFigure(counts.slotClicks, floor),
  };
}
