// @quad/core — growth measurement: the campaign tags a visitor arrives with, and the staff Growth
// report's shape (docs/ANALYTICS.md §13). Aggregate only: no field here names a visitor or a player.
import type { ActiveCounts, Mrr, ReleaseReturn } from './activity.js';
import type { NextCardStat } from './decisions.js';
import type { PulseArmStat } from './pulse.js';
import type { OfferArmRead } from './offers.js';

/**
 * Where a player can share from: their invite link from the invite room, the last onboarding step
 * and the game screen once their battery is spent, and a Semester Wrapped card (docs/WRAPPED.md).
 * A share is counted per day and surface, never per person.
 */
export const SHARE_SURFACES = ['invite', 'start', 'session', 'wrapped'] as const;
export type ShareSurface = (typeof SHARE_SURFACES)[number];
export const isShareSurface = (raw: unknown): raw is ShareSurface => (SHARE_SURFACES as readonly unknown[]).includes(raw);

/** One campaign tag as stored: lowercase letters, digits, `.`, `_` and `-`, at most 40 characters. */
const TAG = /^[a-z0-9][a-z0-9._-]{0,39}$/;

export interface CampaignTags {
  readonly source: string;
  readonly medium?: string;
  readonly campaign?: string;
}

const tag = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim().toLowerCase();
  return TAG.test(value) ? value : undefined;
};

/**
 * utm_source, utm_medium and utm_campaign as they may be stored. Anything outside the tag pattern
 * (an email address, free text, a long id) is dropped, so a tag can never carry personal data.
 * No usable source means no tags at all.
 */
export function cleanTags(source: unknown, medium: unknown, campaign: unknown): CampaignTags | null {
  const s = tag(source);
  if (!s) return null;
  const m = tag(medium);
  const c = tag(campaign);
  return { source: s, ...(m ? { medium: m } : {}), ...(c ? { campaign: c } : {}) };
}

/** The `ac_src` cookie's value: `source/medium/campaign`; an empty middle part keeps positions, trailing ones go. */
export function encodeTags(tags: CampaignTags): string {
  return [tags.source, tags.medium ?? '', tags.campaign ?? ''].join('/').replace(/\/+$/, '');
}

export function decodeTags(raw: unknown): CampaignTags | null {
  if (typeof raw !== 'string') return null;
  const [source, medium, campaign] = raw.split('/');
  return cleanTags(source, medium, campaign);
}

// ---- GET /api/v1/staff/growth ---------------------------------------------------------------------

/**
 * A share of a group: `k` of `n`, with its 95% Wilson interval. `rate`, `low` and `high` are null
 * when `n` is 0. `small` is true below 30: too few to read anything into.
 */
export interface Rate {
  readonly k: number;
  readonly n: number;
  readonly rate: number | null;
  readonly low: number | null;
  readonly high: number | null;
  readonly small: boolean;
}

/** Played on the UTC day N days after sign-up, of those whose day N has ended. */
export interface Returns {
  readonly d1: Rate;
  readonly d7: Rate;
  readonly d30: Rate;
}

export interface GrowthCohort extends Returns {
  /** Monday (UTC) of the sign-up week, YYYY-MM-DD. */
  readonly week: string;
  readonly signups: number;
  readonly played: Rate;
}

export interface GrowthSource extends Returns {
  /** `invite`, `direct`, or a utm_source, with ` / campaign` when there is one. */
  readonly source: string;
  readonly signups: number;
  readonly played: Rate;
}

export interface GrowthCampus {
  readonly id: string;
  readonly title: string;
}

export interface StaffGrowthResponse {
  /** The campus shown, or null for every campus (the operator only). */
  readonly campus: GrowthCampus | null;
  /** Campuses the viewer may pick from. Empty for a campus admin, who sees only their own. */
  readonly campuses: readonly GrowthCampus[];
  readonly weeks: number;
  /** First UTC day counted, YYYY-MM-DD. */
  readonly since: string;
  readonly funnel: {
    /** Arrivals of signed-out visitors. Not split by campus: null when one campus is shown. */
    readonly visits: number | null;
    /** Sign-ups as a share of visits; null when visits are not counted or fewer than sign-ups. */
    readonly signedUp: Rate | null;
    readonly signups: number;
    readonly played: Rate;
  } & Returns;
  readonly cohorts: readonly GrowthCohort[];
  readonly sources: readonly GrowthSource[];
  readonly invites: {
    readonly opens: number;
    /** Times a player shared their invite link, by the surface they shared it from. */
    readonly shares: Readonly<Partial<Record<ShareSurface, number>>>;
    readonly signups: number;
    readonly played: Rate;
    readonly referred: Returns;
    readonly organic: Returns;
  };
  /** Active players on the campus clock (§13.5). */
  readonly activity: ActiveCounts;
  /** Return from one release week to the next, newest first (§13.6). */
  readonly releaseReturns: readonly ReleaseReturn[];
  /** Contracted monthly recurring revenue from Afterclass+ (§13.7). Staff only, like the whole report. */
  readonly revenue: Mrr;
  /** The homepage "what next" card (ADR-0021): per action, delivered and how each closed. Real players only. */
  readonly nextCard: readonly NextCardStat[];
  /** Quad Pulse's holdout (ADR-0022, EXPERIMENTS.md P-01): per arm, 24-hour return. Real players only. */
  readonly pulse: readonly PulseArmStat[];
  /** Offers, bandit against rotation (ADR-0023, EXPERIMENTS.md O-01): per arm, offer follow rate and D7. Real players only. */
  readonly offers: readonly OfferArmRead[];
}
