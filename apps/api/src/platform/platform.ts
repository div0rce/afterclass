// apps/api — what every platform route is handed. Built once at the composition root (or in a test).
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PlacementRepository, PlatformRepository } from '@quad/db';
import type { MailTransport } from '../auth/mail.js';
import type { RewardsConfig } from './rewards.js';
import type { StripeClient } from './stripe.js';
import type { Texts } from './texts/service.js';
import type { Push } from './push/service.js';
import type { WeatherSource } from './weather.js';
import type { UCompute } from '../services/ucompute.js';
import type { Registers } from './registers.js';

export type PreHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** Afterclass+ through Stripe (docs/PAYMENTS.md). Absent: subscriptions are not open (503). */
export interface Payments {
  readonly stripe: StripeClient;
  /** The key is one of Stripe's test keys: nobody pays real money, and the money board says so. */
  readonly test?: boolean;
  /** The monthly price, `STRIPE_PRICE_PLUS_MONTHLY`. */
  readonly priceId: string;
  /** The webhook endpoint's signing secret, `STRIPE_WEBHOOK_SECRET`. */
  readonly webhookSecret: string;
  /**
   * One-time prices of the paid catalogue (docs/PAYMENTS.md §11), `STRIPE_CATALOGUE_PRICES`: keys
   * `starter`, `season` and `drop:<item id>`. A product with no price here is not on sale.
   */
  readonly prices?: Readonly<Record<string, string>>;
  /**
   * How sales tax is handled on a shop's invoice, `STRIPE_SPONSOR_INVOICE_TAX` (`none` or `stripe`).
   * It has no default: unset, no shop can be invoiced (docs/SPONSORS.md §12.4).
   */
  readonly sponsorTax?: 'none' | 'stripe';
  /**
   * The recurring prices of a shop's plan (docs/SPONSORS.md §14), `STRIPE_PRICE_SHOP_MONTHLY` and
   * `STRIPE_PRICE_SHOP_YEARLY`. The amount is Stripe's: nothing here holds a number. Unset, that plan is not sold.
   */
  readonly shopPrices?: { readonly month?: string; readonly year?: string };
}

export interface Platform {
  readonly repo: PlatformRepository;
  /** Quad's own storage, for the per-game stats the platform shows (profiles, leaderboards). */
  readonly quad: PlacementRepository;
  readonly rewards: RewardsConfig;
  readonly now: () => Date;
  /** Best-effort follow-up work failed (achievement check, notification). Never thrown to a player. */
  readonly warn: (message: string, err: unknown) => void;
  /**
   * An abuse-protection budget for one kind of action, counted per account (per IP when signed
   * out). `'ip'` counts per address even when signed in; a function names someone else to count
   * against, and returning null skips the check.
   */
  readonly limit: (bucket: string, limit: number, windowSec: number, by?: 'ip' | ((request: FastifyRequest) => string | null)) => PreHandler;
  /** Text messages: the one way any game asks for a text (`texts.request`). */
  readonly texts: Texts;
  /** Push to an installed Afterclass: the one way anything sends a push (`push.notify`). */
  readonly push: Push;
  /** Mail that is not a sign-in link. */
  readonly mail: MailTransport;
  /** Origin of the platform site, for links in mail: "https://afterclass.example". */
  readonly siteUrl: string;
  /** Keys the hashes of school-request addresses. Absent: school requests are refused. */
  readonly hashSecret?: string;
  /** A private test site (platform/test-site.ts): accounts are told they can start over. Absent everywhere else. */
  readonly testSite?: true;
  readonly payments?: Payments;
  /** Shops' own registers (docs/SPONSORS.md §19). Absent: no shop can connect one. */
  readonly registers?: Registers;
  /** The local UCompute sidecar (docs/UCOMPUTE.md). Absent: names are checked by the rules alone. */
  readonly ucompute?: UCompute;
  /** The weather over a campus, for the sky round a room (docs/ROOM.md §2b). */
  readonly weather: WeatherSource;
  /**
   * Quad charges the player has available now on the current canvas, read the way the game screen reads
   * them; null without a canvas. Absent without Quad. Read for Quad Pulse's holdout (EXPERIMENTS.md P-01).
   */
  readonly quadCharges?: (tenantId: string, userId: string) => Promise<number | null>;
}
