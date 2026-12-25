// @quad/core — Sentinel, the staff triage helper (ADR-0034, docs/SENTINEL.md). Pure: no I/O, clock or randomness.
//
// For each open report on the staff desk Sentinel reads the evidence that already exists (the name rules on
// the thing's current name, the automatic pre-screen's verdict, the other reports about the same thing) and
// suggests `flag` (staff will probably uphold it) or `clear` (nothing beyond the report itself). It never
// acts: staff decide every report. Every suggestion is stored with the policy version that produced it and
// the ids of its evidence, never copies of player text.
//
// S-01 (docs/EXPERIMENTS.md): half of reports show the suggestion, half hold it back, by a fixed hash of the
// report id, so staff agreement with an adjudicated label can be compared with and without it.
import { fnv1a } from './pulse.js';

export const SENTINEL_EXPERIMENT = 'sentinel-1';
/** S-01's held-back share of reports, in percent. */
export const SENTINEL_HELD_PERCENT = 50;
export type SentinelArm = 'shown' | 'held';

/** A report's S-01 arm: a fixed hash of the experiment and the report id. Nobody chooses it. */
export const sentinelArm = (reportId: string, heldPercent: number = SENTINEL_HELD_PERCENT): SentinelArm =>
  fnv1a(`${SENTINEL_EXPERIMENT}:${reportId}`) % 100 < heldPercent ? 'held' : 'shown';

/** Open reports about one thing (this one included) that make a flag on their own. */
export const SENTINEL_REPORTS = 3;

/** Pointers to what Sentinel weighed. Ids and fixed rule names only: no name, note or other player text. */
export interface SentinelEvidence {
  /** The name rule the thing's current name breaks (`reserved`, `blocked`) and the names policy version that says so; null when it breaks none. */
  readonly rule: { readonly id: string; readonly version: string } | null;
  /** The latest automatic pre-screen flag on this thing, by its suggestion id, with its category and version. */
  readonly ucompute: { readonly suggestion: string; readonly category: string; readonly version: string } | null;
  /** Open reports about the same thing, this one included. */
  readonly reports: readonly string[];
  /** Earlier reports about the same thing that staff upheld. */
  readonly upheld: readonly string[];
}

export type SentinelVerdict = 'flag' | 'clear';

/**
 * The triage policy: flag when the current name breaks a name rule, when the pre-screen flagged it, when at
 * least SENTINEL_REPORTS reports about it are open, or when staff upheld an earlier report about it.
 * Otherwise clear. `why` says which, in plain words, in that order.
 */
export function triage(e: SentinelEvidence): { verdict: SentinelVerdict; why: string[] } {
  const why: string[] = [];
  if (e.rule) why.push(`The current name breaks the ${e.rule.id} name rule.`);
  if (e.ucompute) why.push(`The automatic name check flagged it (${e.ucompute.category}).`);
  if (e.reports.length >= SENTINEL_REPORTS) why.push(`${e.reports.length} open reports about it.`);
  if (e.upheld.length > 0) why.push(`Staff upheld ${e.upheld.length === 1 ? 'an earlier report' : `${e.upheld.length} earlier reports`} about it.`);
  return { verdict: why.length > 0 ? 'flag' : 'clear', why };
}

/**
 * What the staff desk shows of Sentinel on one report. Held back (S-01), and on every closed report: the
 * version only, no verdict or evidence, so nobody who may later give it a second look has seen the verdict.
 */
export interface SentinelView {
  /** The stored suggestion. Absent only on a report decided before Sentinel, whose version is the legacy one. */
  readonly id?: string;
  /** The policy version that produced it (`sentinel@<hash>`), always present. */
  readonly policy: string;
  readonly shown: boolean;
  readonly verdict?: SentinelVerdict;
  readonly why?: readonly string[];
  readonly evidence?: SentinelEvidence;
}

/** An admin's blind second look at a decided report (S-01's adjudicated label). */
export type SecondLookLabel = 'breaks' | 'fine';
export const isSecondLookLabel = (raw: unknown): raw is SecondLookLabel => raw === 'breaks' || raw === 'fine';
