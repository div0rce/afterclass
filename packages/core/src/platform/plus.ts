// @quad/core — Afterclass+ contracts (docs/PAYMENTS.md). Pure: no clock, no money moves here.
import type { StaffCatalogueCounts } from './catalogue.js';

/** GET /api/v1/plus. The price is read from Stripe, never typed into the app. */
export interface PlusResponse {
  /** Subscriptions are open: Stripe is configured and its price could be read. */
  readonly open: boolean;
  /** The monthly price as Stripe has it. Null when not open. Tax, if any, is added at checkout. */
  readonly price: { readonly amountCents: number; readonly currency: string; readonly interval: string } | null;
  /** What each paid month brings. */
  readonly perks: { readonly tickets: number; readonly item?: { readonly name: string } };
  readonly me: {
    /** Paid up and in the current period. */
    readonly plus: boolean;
    /** Stripe's status of the latest subscription, or null if they never subscribed. */
    readonly status: string | null;
    /** When the current period ends: the renewal date, or the last day when cancelling. */
    readonly periodEnd?: string;
    readonly cancelAtPeriodEnd: boolean;
    /**
     * A subscription of theirs can still charge them (paid up, or a renewal Stripe is retrying, or
     * paused). Subscribing again is refused meanwhile; they manage that one instead.
     */
    readonly billing: boolean;
    /** What their own subscription renews at, when Stripe said; it can differ from today's `price`. */
    readonly price?: { readonly amountCents: number; readonly currency: string };
    /** They have a Stripe customer, so "Manage subscription" opens the portal. */
    readonly canManage: boolean;
    /** When they last confirmed they are 18 or older. */
    readonly adultAttestedAt?: string;
  };
  /** Ads are not shown to this player (`seesAds`). */
  readonly adFree: boolean;
}

/** POST /api/v1/plus/checkout and /api/v1/plus/portal: the Stripe-hosted page to send the player to. */
export interface PlusRedirect {
  readonly url: string;
}

/** GET /api/v1/staff/plus. Real players only; load-test accounts are never counted. */
export interface StaffPlusResponse {
  readonly active: number;
  readonly cancelling: number;
  readonly pastDue: number;
  readonly ever: number;
  /** The paid catalogue (docs/PAYMENTS.md §11), on the same terms. */
  readonly catalogue: StaffCatalogueCounts;
}

/**
 * The flag every ad surface reads (ADR-0013 §2 item 6, ADR-0015 rule 6): subscribers see no ads.
 * There are no ads yet; the first ad milestone calls this before it shows one.
 */
export const seesAds = (isPlus: boolean): boolean => !isPlus;

/** "$4.99" from 499 and "usd". */
export function formatPrice(amountCents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(amountCents / 100);
}
