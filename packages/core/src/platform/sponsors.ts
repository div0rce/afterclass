// @quad/core — sponsor and house slots (docs/SPONSORS.md). A slot is one labelled line on the weekly
// game card or on an event: "Presented by <sponsor>" while an approved placement is in its window,
// otherwise a house line that promotes Afterclass's own things. Pure: the API hands in the clock.
import type { RegisterSales, ShopMonth, ShopRegister } from './registers.js';
import { weekOf } from '../room/index.js';
import { addDays } from './streaks.js';
import type { ShopProof } from './proof.js';

/** Where a line can appear. `game`: the weekly game card on the homepage. `event`: one event's page. */
export const SPONSOR_SLOTS = ['game', 'event'] as const;
export type SponsorSlot = (typeof SPONSOR_SLOTS)[number];
export const isSponsorSlot = (v: unknown): v is SponsorSlot => typeof v === 'string' && (SPONSOR_SLOTS as readonly string[]).includes(v);

/**
 * Where a placement can be booked: a line slot, or `feed`, a whole card in the feed's fixed sponsor
 * slots (docs/FEED.md §11). A feed card is never a line, so `/slots/:slot` does not serve it.
 */
export const PLACEMENT_SLOTS = [...SPONSOR_SLOTS, 'feed'] as const;
export type PlacementSlot = (typeof PLACEMENT_SLOTS)[number];
export const isPlacementSlot = (v: unknown): v is PlacementSlot => typeof v === 'string' && (PLACEMENT_SLOTS as readonly string[]).includes(v);

/** A feed placement's shares: the rotation shows each sponsor in proportion to the shares it bought. */
export const FEED_WEIGHT_MAX = 10;

/**
 * How a placement is paid for: `free` (a spot we give), `invoice` (live only once Stripe says its
 * invoice is paid), or `plan` (live while the shop's monthly or yearly plan is paid, §14).
 */
export const PLACEMENT_BILLING = ['free', 'invoice', 'plan'] as const;
export type PlacementBilling = (typeof PLACEMENT_BILLING)[number];
export const isPlacementBilling = (v: unknown): v is PlacementBilling => typeof v === 'string' && (PLACEMENT_BILLING as readonly string[]).includes(v);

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
/** What a placement is at an instant. `unpaid`: approved, and Stripe has not said its invoice or its shop's plan is paid. */
export type PlacementState = 'draft' | 'unpaid' | 'scheduled' | 'live' | 'ended';

/**
 * A placement that is billed by invoice is nothing a player can see until its invoice is paid
 * (`paidAt`, written only from Stripe's signed event): approved and unpaid is `unpaid`, in or out of
 * its window. A free placement, and one read without its billing, follows its window alone.
 */
export function placementState(
  p: { readonly status: PlacementStatus; readonly startsAt: Date; readonly endsAt: Date; readonly billing?: string; readonly paidAt?: Date | null; readonly plan?: PlanClock | null },
  now: Date,
): PlacementState {
  if (p.status === 'ended' || now >= p.endsAt) return 'ended';
  if (p.status === 'draft') return 'draft';
  if (p.billing === 'invoice' && !p.paidAt) return 'unpaid';
  if (p.billing === 'plan' && !planLive(p.plan ?? null, now)) return 'unpaid';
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

/** Deals (docs/SPONSORS.md §9): taken and activated, per placement per day, at the player's campus. */
export const COUPON_CLAIM_METRIC = 'coupon_claim';
export const COUPON_REDEEM_METRIC = 'coupon_redeem';
/**
 * Visits to a shop's drop (docs/SPONSORS.md §13): one per account per drop, when the drop is claimed,
 * and of those the ones by an account that had already claimed another drop of the same shop.
 * Per drop per day, at the player's campus (key: the drop id).
 */
export const DROP_VISIT_METRIC = 'drop_visit';
export const DROP_REPEAT_METRIC = 'drop_repeat';
/** Every metric the monthly sponsor report adds up. */
export const SPONSOR_REPORT_METRICS = [SLOT_VIEW_METRIC, SLOT_CLICK_METRIC, COUPON_CLAIM_METRIC, COUPON_REDEEM_METRIC, DROP_VISIT_METRIC, DROP_REPEAT_METRIC] as const;

/** A claimed code stays redeemable this long after its placement's window closes. */
export const COUPON_REDEEM_DAYS = 14;
/** A claimed code is deleted this long after its placement's window closes (PRIVACY.md §5). */
export const COUPON_KEEP_DAYS = 90;
export const couponRedeemBy = (endsAt: Date): Date => new Date(endsAt.getTime() + COUPON_REDEEM_DAYS * 86_400_000);

/**
 * The letters of our own record of a deal a player took: no 0/O, 1/I/L or U. Ten of them are about 49
 * random bits, as XXXXX-XXXXX. The database holds the same shape (a CHECK). No page shows it.
 */
export const COUPON_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/** A fresh code from a uniform random index source (the API passes node:crypto's randomInt). */
export function couponCode(randomIndex: (n: number) => number): string {
  let out = '';
  for (let i = 0; i < 10; i += 1) out += (i === 5 ? '-' : '') + COUPON_ALPHABET.charAt(randomIndex(COUPON_ALPHABET.length));
  return out;
}

/** The offer a placement carries, shown to players: 3 to 80 characters, or none. */
export const COUPON_OFFER_MAX = 80;

/** A creative image is a path on Afterclass itself, so no third party ever sees who looked. */
export const isCreativePath = (v: string): boolean => /^\/sponsors\/[a-z0-9][a-z0-9_-]{0,63}\.(png|jpe?g|webp|svg)$/.test(v);

/** A sponsor's link: an https address on a named host, no credentials or spaces in it. */
export const isSponsorLink = (v: string): boolean => v.length <= 500 && /^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}(:\d{1,5})?([/?#][^\s]*)?$/i.test(v);

// ---- Contracts ----

/** POST /api/v1/slots/:slot { event? } — the line to show, already counted as one view. */
export type SlotLine =
  | { readonly kind: 'sponsor'; readonly id: string; readonly sponsor: string; readonly text: string; readonly image?: string; readonly href: string; readonly coupon?: string }
  | { readonly kind: 'house'; readonly id: string; readonly text: string; readonly cta: string; readonly href: string };

export interface SlotResponse {
  readonly line: SlotLine;
}

/**
 * A shop's own look, wherever the shop is drawn (docs/SPONSORS.md §15): what its keeper holds up,
 * the color of its awning and apron, and its logo once the shop has given us one.
 */
export const SHOP_ART_KINDS = ['shop', 'pancakes', 'pizza', 'sandwich', 'burger', 'tacos', 'bagel', 'coffee', 'boba', 'icecream'] as const;
export type ShopArtKind = (typeof SHOP_ART_KINDS)[number];
export const SHOP_ART_LABEL: Readonly<Record<ShopArtKind, string>> = {
  shop: 'A shopping bag (any shop)', pancakes: 'Pancakes', pizza: 'Pizza', sandwich: 'A fat sandwich', burger: 'A burger', tacos: 'Tacos', bagel: 'A bagel',
  coffee: 'Coffee', boba: 'Bubble tea', icecream: 'Ice cream',
};
/** Awning colors a shop gets until its own is set: one is picked by its name, so two shops rarely match. */
export const SHOP_COLORS = ['#ff7a1a', '#e5484d', '#ffd84d', '#3fb68b', '#4d8dff', '#b072ff', '#ff8fb8', '#27c4c4'] as const;

export interface ShopLook {
  readonly kind: ShopArtKind;
  /** `#rrggbb`. */
  readonly color: string;
  /** A file of ours under /sponsors/, or null: nothing is loaded from the shop's own site. */
  readonly logo: string | null;
}

export const isShopArtKind = (v: unknown): v is ShopArtKind => typeof v === 'string' && (SHOP_ART_KINDS as readonly string[]).includes(v);
export const isShopColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** The look a shop is drawn with: what staff set for it, and a default from its name for whatever they did not. */
export function shopLook(name: string, stored?: { readonly artKind?: string | null; readonly artColor?: string | null; readonly logoUrl?: string | null } | null): ShopLook {
  let h = 2166136261;
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return {
    kind: isShopArtKind(stored?.artKind) ? stored.artKind : 'shop',
    color: isShopColor(stored?.artColor) ? stored.artColor.toLowerCase() : (SHOP_COLORS[(h >>> 0) % SHOP_COLORS.length] as string),
    logo: stored?.logoUrl && isCreativePath(stored.logoUrl) ? stored.logoUrl : null,
  };
}

export interface StaffSponsor {
  readonly id: string;
  readonly name: string;
  readonly category: SponsorCategory;
  readonly notes: string;
  readonly look: ShopLook;
  readonly every: DealEvery;
  /** The owner's cap for Afterclass+ members; `any` when there is none. */
  readonly everyPlus: MemberDealEvery;
  /** False while the look is the default from the shop's name: nobody has set it yet. */
  readonly lookSet: boolean;
}

export interface StaffPlacement {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string; readonly category: string };
  /** null: every campus. */
  readonly campus: string | null;
  readonly slot: PlacementSlot;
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
  /** The coupon offer players can claim a code for, or null. */
  readonly coupon: string | null;
  readonly couponMinCents: number | null;
  /** A feed placement's shares in the rotation (1 for a line). */
  readonly weight: number;
  readonly billing: PlacementBilling;
  /** The invoice it is on, when it has been billed. */
  readonly invoice: { readonly id: string; readonly status: InvoiceStatus; readonly amountCents: number; readonly paidAt: string | null } | null;
  /** Counted from `daily_counters`: every campus, whole days. */
  readonly views: number;
  readonly clicks: number;
  readonly claimed: number;
  readonly redeemed: number;
}

/** GET /api/v1/staff/sponsors */
export interface StaffSponsorsResponse {
  readonly sponsors: readonly StaffSponsor[];
  readonly placements: readonly StaffPlacement[];
  /** House lines, with their counts, so staff can compare. */
  readonly house: ReadonlyArray<{ readonly id: string; readonly text: string; readonly views: number; readonly clicks: number }>;
  readonly operator: boolean;
  /** Invoices, newest first. */
  readonly invoices: readonly StaffInvoice[];
  /** Whether a shop can be invoiced from here now, and if not, the one thing missing. */
  readonly billing: { readonly open: boolean; readonly why: string | null };
  /** Shops' plans (§14), and whether one can be started from here now. */
  readonly plans: readonly StaffPlan[];
  readonly planSales: { readonly open: boolean; readonly why: string | null; readonly prices: PlanPricesResponse };
}

// ---- A shop's plan (docs/SPONSORS.md §14) ----

/** A shop pays by the month, and stops when it likes, or by the year. */
export const PLAN_INTERVALS = ['month', 'year'] as const;
export type PlanInterval = (typeof PLAN_INTERVALS)[number];
export const isPlanInterval = (v: unknown): v is PlanInterval => typeof v === 'string' && (PLAN_INTERVALS as readonly string[]).includes(v);

/** `pending`: a payment link exists and nothing is paid. The rest follows Stripe's subscription. */
export type PlanStatus = 'pending' | 'active' | 'past_due' | 'ended';

/** Stripe's subscription status as ours. Null: a status that changes nothing here (`incomplete`: checkout not finished). */
export function planStatusOf(stripe: string): PlanStatus | null {
  if (stripe === 'active' || stripe === 'trialing') return 'active';
  if (stripe === 'past_due' || stripe === 'unpaid') return 'past_due';
  if (stripe === 'canceled' || stripe === 'incomplete_expired') return 'ended';
  return null;
}

/**
 * How long a shop's code stays on past the paid period while a renewal is being collected: Stripe
 * takes about an hour to charge a renewal, and retries a failed card over the next days.
 */
export const PLAN_GRACE_DAYS = 3;
/** Staff can pause a monthly plan for one to four months, for a shop that asks. The shop's page does not offer it. */
export const PLAN_PAUSE_MONTHS_MAX = 4;

/** The part of a plan that decides whether the shop's code is on. */
export interface PlanClock {
  readonly status: PlanStatus;
  /** The end of the last period Stripe said was paid. */
  readonly liveUntil: Date | null;
  readonly pausedUntil: Date | null;
}

/**
 * Stripe keeps a renewed subscription `active` for about an hour while the new invoice is a draft.
 * For these hours after a paid period a running plan's code stays on, so a renewal never blinks it off.
 */
export const PLAN_SETTLE_HOURS = 6;

/** How long after the paid period a plan's code stays on, in ms: days for a failed renewal, hours for one settling, none otherwise. */
export function planGraceMs(plan: Pick<PlanClock, 'status' | 'pausedUntil'>): number {
  if (plan.pausedUntil) return 0;
  if (plan.status === 'past_due') return PLAN_GRACE_DAYS * 86_400_000;
  return plan.status === 'active' ? PLAN_SETTLE_HOURS * 3_600_000 : 0;
}

/**
 * Whether a shop's plan keeps its code on at `now`: inside a paid period, or within the grace after
 * one. The days of grace belong to a renewal whose charge failed and is being retried (`past_due`).
 * A paused or ended plan stops at the paid period's end, and a plan that comes back from a pause
 * gets no days it did not pay for.
 */
export function planLive(plan: PlanClock | null, now: Date): boolean {
  if (!plan?.liveUntil) return false;
  return now.getTime() < plan.liveUntil.getTime() + planGraceMs(plan);
}

/** When a pause of `months` whole months from `now` ends, or null when it is not 1 to PLAN_PAUSE_MONTHS_MAX. */
export function pauseEnds(now: Date, months: unknown): Date | null {
  if (typeof months !== 'number' || !Number.isInteger(months) || months < 1 || months > PLAN_PAUSE_MONTHS_MAX) return null;
  const at = new Date(now.getTime());
  at.setUTCMonth(at.getUTCMonth() + months);
  return at;
}

/**
 * The renewal terms, shown before a shop pays and on the page it manages its plan from (ADR-0015:
 * clear renewal, easy cancel). Changing them changes the doc.
 */
export const PLAN_TERMS: Readonly<Record<PlanInterval, readonly string[]>> = {
  month: [
    'Renews every month at the price shown until you cancel.',
    'Cancel on this page at any time. Your deal stays on until the month you paid for ends.',
  ],
  year: [
    'Renews every year at the price shown until you cancel.',
    'Cancel on this page at any time. Your deal stays on until the year you paid for ends.',
    'Cancelling does not refund the part of the year that is left.',
  ],
};

/** A plan's price as Stripe has it, or null when the owner has not set one. */
export interface PlanPrice {
  readonly amountCents: number;
  readonly currency: string;
}

/** GET /api/v1/partners/plans: what a shop's plan costs now. Public and cached; a real price or none. */
export interface PlanPricesResponse {
  readonly month: PlanPrice | null;
  readonly year: PlanPrice | null;
}

/** A shop's plan as staff see it. */
export interface StaffPlan {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string };
  readonly interval: PlanInterval;
  readonly status: PlanStatus;
  /** The shop's code is on now. */
  readonly live: boolean;
  readonly amountCents: number | null;
  readonly currency: string | null;
  /** When the current period ends: the next charge, or the end when it is cancelled. */
  readonly periodEnd: string | null;
  readonly liveUntil: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly pausedUntil: string | null;
  readonly createdBy: string;
}

/**
 * POST /api/v1/staff/sponsor-plans { sponsorId, interval, email? } and …/:id/link. `payUrl`: Stripe's
 * page where the shop pays. `manageUrl`: the shop's own page for its plan. Both are shown once.
 */
export interface PlanLinkResponse {
  readonly plan: StaffPlan;
  readonly payUrl: string | null;
  readonly manageUrl: string;
}

/** GET /api/v1/partners/plan/:token: a shop's own view of its plan. Nothing about any player. */
export interface ShopPlanResponse {
  readonly shop: string;
  readonly look: ShopLook;
  readonly interval: PlanInterval;
  readonly status: PlanStatus;
  readonly live: boolean;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly periodEnd: string | null;
  readonly liveUntil: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly pausedUntil: string | null;
  readonly terms: readonly string[];
  /** What the shop's last settled month came to (§16). Null until one is written. */
  readonly proof: ShopProof | null;
  /** This campus month first, then last month when anything was counted in it. */
  readonly months: readonly ShopMonth[];
  /** Null: there is no register to connect here. */
  readonly register: ShopRegister | null;
}

/** POST /api/v1/partners/plan/:token/pay and …/portal: a Stripe page to go to. */
export interface PlanGoResponse {
  readonly url: string;
}

/** The secret in a shop's manage address: 32 random bytes as base64url. */
export const isPlanToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);

// ---- Billing a shop (docs/SPONSORS.md §12) ----

/** `creating`: written here, not yet at Stripe. The rest is Stripe's own status, read from Stripe. */
export type InvoiceStatus = 'creating' | 'open' | 'paid' | 'void' | 'uncollectible';

/** An invoice is $1 to $100,000, in whole cents. */
export const INVOICE_MIN_CENTS = 100;
export const INVOICE_MAX_CENTS = 10_000_000;
/** Days a shop has to pay, counted by Stripe from the day it is sent. */
export const INVOICE_DUE_DAYS = 14;
export const INVOICE_DUE_DAYS_MAX = 90;
export const INVOICE_MEMO_MAX = 200;
/** Placements one invoice may cover. */
export const INVOICE_PLACEMENTS_MAX = 20;

/**
 * How sales tax is handled on a shop's invoice. It has no default: until the owner sets one, no
 * invoice can be made (docs/SPONSORS.md §12.4). `none`: the invoice carries no tax line. `stripe`:
 * Stripe Tax works it out from the shop's address (it must be registered where it is owed).
 */
export const INVOICE_TAX_MODES = ['none', 'stripe'] as const;
export type InvoiceTaxMode = (typeof INVOICE_TAX_MODES)[number];
export const isInvoiceTaxMode = (v: unknown): v is InvoiceTaxMode => typeof v === 'string' && (INVOICE_TAX_MODES as readonly string[]).includes(v);

/** The refund terms printed at the foot of every invoice (docs/SPONSORS.md §12.5). Changing them changes the doc. */
export const INVOICE_TERMS =
  'Placements run only after this invoice is paid. Cancel before the first placement starts for a full refund. ' +
  'If Afterclass ends a placement early, the days not run are refunded in proportion. ' +
  'A placement ended because it broke our sponsor rules is not refunded. Questions: hello@afterclass.lol';

/** A shop's billing address for an invoice: one mailbox, lower case. Sent to Stripe and never stored here. */
export function readBillingEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/.test(email) ? email : null;
}

/** Whole dollars and cents as typed ("249", "249.00", "$1,249.50") to cents, or null when it is not an amount in range. */
export function readInvoiceCents(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= INVOICE_MIN_CENTS && raw <= INVOICE_MAX_CENTS ? raw : null;
  if (typeof raw !== 'string') return null;
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?$/.exec(raw.trim());
  if (!m) return null;
  const cents = Number((m[1] as string).replace(/,/g, '')) * 100 + Number(m[2] ?? 0);
  return Number.isSafeInteger(cents) && cents >= INVOICE_MIN_CENTS && cents <= INVOICE_MAX_CENTS ? cents : null;
}

/** "$249" or "$249.50": cents as money, with no cents shown when there are none. */
export function invoiceMoney(cents: number): string {
  const whole = Math.trunc(cents / 100).toLocaleString('en-US');
  return cents % 100 === 0 ? `$${whole}` : `$${whole}.${String(cents % 100).padStart(2, '0')}`;
}

export interface StaffInvoice {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string };
  readonly amountCents: number;
  readonly memo: string;
  readonly dueDays: number;
  readonly status: InvoiceStatus;
  /** Stripe's page for the invoice: what the shop was sent. Null until Stripe holds it. */
  readonly url: string | null;
  readonly placements: readonly string[];
  readonly createdBy: string;
  readonly createdAt: string;
  readonly sentAt: string | null;
  readonly paidAt: string | null;
}

/** POST /api/v1/staff/sponsor-invoices { sponsorId, placementIds, amount, email?, dueDays?, memo? } and …/:id/send, …/:id/void. */
export interface InvoiceResponse {
  readonly invoice: StaffInvoice;
}

/**
 * The least a student spends to use an offer, agreed with the owner: whole cents from $1 to $500. Every new
 * deal has one; null is a deal from before there were minimums. It is shown, before the deal is taken and on the cashier's screen. We never see the order.
 */
export const DEAL_MIN_CENTS = { least: 100, most: 50_000 } as const;
export const isDealMinimum = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= DEAL_MIN_CENTS.least && v <= DEAL_MIN_CENTS.most;

/** "$18 or more", or "$12.50 or more". */
export const dealMinimum = (cents: number): string => `$${cents % 100 === 0 ? cents / 100 : (cents / 100).toFixed(2)} or more`;

/** An offer with its minimum, in one line: "20% off, $18 or more". */
export const dealText = (offer: string, minCents: number | null): string => (minCents === null ? offer : `${offer}, ${dealMinimum(minCents)}`);

// ---- A shop's deal, activated by the player (docs/SPONSORS.md §9.1) ----

/**
 * How long an activated deal stays on the cashier's screen. The one setting for it: the end is written
 * when the deal is activated, so a change here never moves a screen already running.
 */
export const DEAL_ACTIVE_MINUTES = 30;

/** How often one player may use a shop's deal. The owner decides; once a week until they do. */
export const DEAL_EVERY = ['day', 'week', 'month', 'once'] as const;
export type DealEvery = (typeof DEAL_EVERY)[number];
export const DEAL_EVERY_LABEL: Readonly<Record<MemberDealEvery, string>> = { any: 'As often as you like', day: 'Once a day', week: 'Once a week', month: 'Once a month', once: 'Once' };
export const isDealEvery = (v: unknown): v is DealEvery => typeof v === 'string' && (DEAL_EVERY as readonly string[]).includes(v);

/** An Afterclass+ member has no limit, one use at a time, unless the owner asked for a cap on members. */
export const MEMBER_DEAL_EVERY = ['any', ...DEAL_EVERY] as const;
export type MemberDealEvery = (typeof MEMBER_DEAL_EVERY)[number];
export const isMemberDealEvery = (v: unknown): v is MemberDealEvery => typeof v === 'string' && (MEMBER_DEAL_EVERY as readonly string[]).includes(v);

/** How often this player may use the shop's deal: a member gets the better of the two, never less than everyone. */
export function dealEveryFor(member: boolean, every: DealEvery, everyPlus: MemberDealEvery): MemberDealEvery {
  return member && MEMBER_DEAL_EVERY.indexOf(everyPlus) < MEMBER_DEAL_EVERY.indexOf(every) ? everyPlus : every;
}

/**
 * The period one use of a shop's deal fills, as the database keeps it: one row per player, per shop, per
 * period. `day` is the calendar day at the player's campus; a week is Monday to Sunday, like every other
 * week here. `once` is once for that offer, so next month's offer is a new one.
 * With no limit each use is its own period, named by when it started.
 */
export function dealPeriod(every: MemberDealEvery, day: string, placementId: string, now: Date): string {
  if (every === 'any') return `any:${now.toISOString()}`;
  if (every === 'once') return `once:${placementId}`;
  return every === 'day' ? `day:${day}` : every === 'week' ? `week:${weekOf(day)}` : `month:${day.slice(0, 7)}`;
}

/** The first campus day a deal used on `day` can be used again; null when it cannot. */
export function dealAgain(every: MemberDealEvery, day: string): string | null {
  if (every === 'once' || every === 'any') return null;
  if (every === 'day') return addDays(day, 1);
  if (every === 'week') return addDays(weekOf(day), 7);
  return `${addDays(`${day.slice(0, 7)}-01`, 31).slice(0, 7)}-01`;
}

/** `ready` to activate, `active` on the cashier's screen, `used` for this period, or `over`. */
export type DealState = 'ready' | 'active' | 'used' | 'over';

/** One time a player used a shop's deal. */
export interface DealUse {
  readonly codeId: string;
  readonly sponsorId: string;
  readonly period: string;
  readonly activeUntil: Date;
}

/**
 * Where a player's deal stands. While the offer is live it can be used once per period. Once the offer is
 * over, a player who took the deal and never used it still can, until `useBy`: that was promised.
 */
export function dealState(
  deal: { readonly codeId: string; readonly sponsorId: string; readonly period: string; readonly live: boolean; readonly useBy: Date },
  uses: readonly DealUse[],
  now: Date,
): DealState {
  const mine = uses.filter((u) => u.codeId === deal.codeId);
  if (mine.some((u) => u.activeUntil > now)) return 'active';
  if (uses.some((u) => u.sponsorId === deal.sponsorId && u.period === deal.period)) return deal.live ? 'used' : 'over';
  return deal.live || (mine.length === 0 && now <= deal.useBy) ? 'ready' : 'over';
}

/** A player's deal: POST /api/v1/slots/coupon/:id (take it, or the one already taken) and GET /api/v1/coupons. */
export interface PlayerCoupon {
  readonly id: string;
  readonly sponsor: string;
  readonly offer: string;
  /** The least to spend, in cents; null for a deal from before there were minimums. */
  readonly minCents: number | null;
  /** How the shop is drawn on the cashier's screen (§15). */
  readonly look: ShopLook;
  /** For this player: a member's own limit when they have Afterclass+. */
  readonly every: MemberDealEvery;
  readonly state: DealState;
  readonly claimedAt: string;
  /** The first use is good until this: the placement's booked end plus COUPON_REDEEM_DAYS. */
  readonly redeemBy: string;
  /** Milliseconds the cashier's screen has left by the server's clock; 0 when it is not active. */
  readonly activeMs: number;
  /** While `active` or `used`: the campus day (YYYY-MM-DD) it can be used again. Null when it cannot. */
  readonly againOn: string | null;
}

export interface CouponsResponse {
  readonly coupons: readonly PlayerCoupon[];
}

/** One open cashier's screen, named by the page that shows it: 16 to 64 letters and digits, drawn at random. */
export const isScreenId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9]{16,64}$/.test(v);

/** POST /api/v1/coupons/{id}/activate { screen }: uses the deal, or moves its running screen here. */
export interface ActivateResponse {
  /** True when this request used the deal; false when it was already running. */
  readonly started: boolean;
  readonly coupon: PlayerCoupon;
}

/** GET /api/v1/coupons/{id}/screen?screen=: whether that screen is still the one showing the deal. */
export interface ScreenResponse {
  readonly here: boolean;
  readonly activeMs: number;
}

/** One sponsor's month, summed from `daily_counters`. */
export interface SponsorMonth {
  /** YYYY-MM: each count's day is the calendar day at the campus it was counted at (UTC with no campus). */
  readonly month: string;
  readonly sponsor: { readonly id: string; readonly name: string };
  readonly views: number;
  readonly clicks: number;
  readonly claimed: number;
  /** Times a player activated the shop's deal. Not proof that anyone paid. */
  readonly redeemed: number;
  /** Accounts that claimed one of the shop's drops that month (one per account per drop). */
  readonly visits: number;
  /** Of those, the ones by an account that had already claimed another drop of the same shop. */
  readonly repeats: number;
  /** What the shop's register sold with the discount (§19), or null when nobody has told us. Never added to `redeemed`. */
  readonly sales: RegisterSales | null;
}

/** The day counters' months with the register's sales put beside them. A month only the register knows gets a row of its own. */
export function withSales(rows: readonly SponsorMonth[], sold: ReadonlyArray<{ readonly month: string; readonly sponsorId: string; readonly sponsorName: string } & RegisterSales>): SponsorMonth[] {
  const key = (month: string, id: string): string => `${month} ${id}`;
  const by = new Map(rows.map((r) => [key(r.month, r.sponsor.id), r]));
  for (const { month, sponsorId, sponsorName, orders, cents, source } of sold) {
    const row = by.get(key(month, sponsorId)) ?? { month, sponsor: { id: sponsorId, name: sponsorName }, views: 0, clicks: 0, claimed: 0, redeemed: 0, visits: 0, repeats: 0, sales: null };
    by.set(key(month, sponsorId), { ...row, sales: { orders, cents, source } });
  }
  const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...by.values()].sort((a, b) => order(b.month, a.month) || order(a.sponsor.name, b.sponsor.name) || order(a.sponsor.id, b.sponsor.id));
}

/** GET /api/v1/staff/sponsor-report?months=N (`&format=csv` for the CSV). Newest month first, then sponsor name. */
export interface SponsorReportResponse {
  readonly since: string;
  readonly rows: readonly SponsorMonth[];
}

/** The report as CSV, one row per sponsor per month. A name is quoted, and a leading = + - @ is defused. */
export function sponsorReportCsv(rows: readonly SponsorMonth[]): string {
  const cell = (v: string): string => {
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[",\n\r]/.test(safe) || safe !== v ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = ['month,sponsor_id,sponsor,views,clicks,deals_taken,deals_activated,drop_visits,drop_repeat_visits,register_orders,register_dollars,register_counted_by'];
  for (const r of rows) lines.push([r.month, cell(r.sponsor.id), cell(r.sponsor.name), r.views, r.clicks, r.claimed, r.redeemed, r.visits, r.repeats, ...(r.sales ? [r.sales.orders, (r.sales.cents / 100).toFixed(2), r.sales.source] : ['', '', ''])].join(','));
  return `${lines.join('\r\n')}\r\n`;
}

// ---- Partners page and media kit (docs/SPONSORS.md §8) ----

/**
 * What a shop is offered (SPONSORS.md §8.1). Being in the game is free: a sticker or tag at the
 * counter that students scan to collect the shop's item. The paid part is the shop's discount
 * in the game, kept on by a plan (§14). No price is written here: the page reads it from Stripe, and
 * shows none when none is set. Nothing here promises a number of views or visits.
 */
export const SHOP_OFFERS = {
  item: {
    name: 'In the game',
    price: 'Free',
    includes: [
      'A sticker or tap tag for your counter. Students scan it and collect your item in the game.',
      'Your shop\'s name on the item, on the page they land on and in their collection.',
      'A true count of how many students scanned it.',
    ],
  },
  code: {
    name: 'Your deal in the game',
    includes: [
      'Your discount, shown to students in the feed and on your item\'s page, labelled Sponsored.',
      `You choose the minimum order and how often a student can use it. Each use lasts ${DEAL_ACTIVE_MINUTES} minutes on their phone.`,
      'Your true views, visits and deals activated, every month.',
      'By the month, or by the year at a lower price for the twelve.',
      'Cancel from your own link at any time. Your deal stays on through what you paid for.',
    ],
  },
} as const;

/** A price as a shop reads it: "$49", or "$49.50" when it has cents. Null for a currency we do not sell in. */
export function planPriceText(price: PlanPrice | null): string | null {
  if (!price || price.currency !== 'usd') return null;
  const dollars = price.amountCents / 100;
  return `$${Number.isInteger(dollars) ? dollars.toLocaleString('en-US') : dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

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
