// apps/api — policy versions (docs/SENTINEL.md §2, ADR-0034). Every M11 decision and every moderation
// suggestion names the exact rules that produced it, as an immutable, content-hashed record.
//
// The model is a minimal port of Sentinel's provenance (github.com/div0rce/sentinel, MIT): its rule-set
// version folded into a deterministic SHA-256 key (`ROUTING_VERSION` and `compute_idempotency_key` in
// backend/app/workflow.py), content-hash identity (`documents.hash` in backend/app/models.py), the model id
// and per-field citations on each suggestion (`Extraction.model_name`, `field_citations`), and an
// append-only log with no update or delete path (backend/app/repositories/audit_events.py). Ported, not
// depended on: Sentinel is a Python service, and these few rules are all Afterclass needs from it.
//
// A version's id is `<name>@<first 12 hex of hash>`; the hash is SHA-256 of `{ name, content }` as
// canonical JSON (keys sorted). Rules that live in a @quad package are hashed with their compiled code
// (`code`), so changing the logic, not only the numbers, is a new version without anyone remembering to
// bump one. A server writes each version the first time it runs with it; that moment is its effective-from.
import { createHash } from 'node:crypto';
import { feed, platform as contracts } from '@quad/core';
import { HANDLE_PATTERN, NAME_RULES, foldName, isValidHandle, rejectName } from '@quad/config';
import { brainStore, sentinelStore } from '@quad/db';
import type { Platform } from './platform.js';
import { prepareClose, sentinelViews, triageNow } from './sentinel.js';
import { SCREEN_POLICY, UCompute, parseScreen } from '../services/ucompute.js';

export const POLICY_NAMES = ['names', 'prescreen', 'next-baseline', 'offers', 'pulse', 'brain', 'sentinel'] as const;
export type PolicyName = (typeof POLICY_NAMES)[number];

export interface PolicyVersionRow {
  readonly id: string;
  readonly name: PolicyName;
  readonly hash: string;
  readonly content: unknown;
}

/** JSON with every object's keys sorted, so the same content always gives the same text. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
// ponytail: the listed functions' own source text, not what they call. Each policy lists every function
// of its own logic, private helpers exported for the purpose; a change in something they import from
// elsewhere (a stdlib, Prisma) is not a new version. Hash the compiled modules if that ever matters.
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- hashed by their source text only
const code = (...fns: Function[]): string => sha256(fns.map(String).join('\n'));

export function versionOf(name: PolicyName, content: unknown): PolicyVersionRow {
  const hash = sha256(canonical({ name, content }));
  return { id: `${name}@${hash.slice(0, 12)}`, name, hash, content };
}

/**
 * Decisions stored before M18 named their rule only by the `policy` column. The migration that added
 * versions gave each of them this one, so every stored decision resolves to a version. Its hash is
 * pinned in that migration and checked by `policies.test.ts`.
 */
export const LEGACY_DECISIONS = versionOf('next-baseline', {
  legacy: true,
  policies: ['baseline-1', 'baseline-1+rotation', 'baseline-1+o01-bandit', 'baseline-1+o01-rotation'],
  source: 'packages/core/src/platform/decisions.ts and offers.ts at 772c8d5 (ADR-0021, ADR-0023)',
});

/**
 * Reports staff decided with no Sentinel suggestion: before M18, or by an app rolled back past it. The staff
 * desk shows this version on them, so every decision it lists resolves to one. Pinned in the Sentinel
 * migration and checked by `policies.test.ts`.
 */
export const LEGACY_REPORTS = versionOf('sentinel', {
  legacy: true,
  suggestion: null,
  source: 'Decided on the staff desk by staff alone, without a Sentinel suggestion (before ADR-0034)',
});

/** Every policy this server runs, as versions. The pre-screen only when UCompute is on: its model is part of it. */
export function currentPolicies(ucompute?: UCompute): PolicyVersionRow[] {
  const c = contracts;
  return [
    versionOf('names', { reserved: NAME_RULES.reserved, blocked: NAME_RULES.blocked, handle: HANDLE_PATTERN.source, code: code(rejectName, foldName, isValidHandle) }),
    ...(ucompute
      ? [versionOf('prescreen', { ...SCREEN_POLICY, timeoutMs: ucompute.timeoutMs, model: ucompute.chatModel, holdoutPercent: ucompute.holdoutPercent, code: code(UCompute, parseScreen) })]
      : []),
    versionOf('next-baseline', {
      policy: c.BASELINE_POLICY, actions: c.NEXT_ACTIONS, windowMs: c.ATTRIBUTION_WINDOW_MS, noAction: c.NO_ACTION_CANDIDATE,
      code: code(c.generateCandidates, c.evaluate, c.decide, c.nextActionRank, c.offerPolicyName),
    }),
    versionOf('offers', {
      experiment: c.OFFERS_EXPERIMENT, rotationPercent: c.OFFERS_ROTATION_PERCENT, exploration: c.BANDIT_EXPLORATION, actions: c.OFFER_ACTIONS,
      code: code(c.offerArm, c.enrolledArm, c.rotate, c.rotationTurn, c.banditPick, c.chooseOffer, c.seeded, c.offerPolicyName, c.fnv1a),
    }),
    versionOf('pulse', { experiment: c.PULSE_EXPERIMENT, holdoutPercent: c.PULSE_HOLDOUT_PERCENT, join: c.PULSE_JOIN, shown: c.PULSE_SHOWN, code: code(c.pulseRegions, c.pulseArm, c.fnv1a) }),
    versionOf('brain', {
      policy: c.BRAIN_POLICY, explorePolicy: c.BRAIN_EXPLORE_POLICY, dials: c.BRAIN_DIALS, guess: c.BRAIN_GUESS, days: c.BRAIN_DAYS, worlds: c.BRAIN_WORLDS, risk: c.BRAIN_RISK, carry: c.BRAIN_CARRY,
      exploration: c.BRAIN_EXPLORATION, restAfter: c.BRAIN_REST_AFTER, restDays: c.BRAIN_REST_DAYS, learnDays: c.BRAIN_LEARN_DAYS,
      code: code(c.think, c.brainRule, c.bannedBy, c.oddsOf, c.visitsAhead, c.brainSeed, c.brainArm, c.isPlay, c.logit, c.squash, c.roundCents, c.isOfferAction, feed.drawBeta, feed.gamma, feed.normal, c.seeded, c.fnv1a, brainStore),
    }),
    versionOf('sentinel', {
      experiment: c.SENTINEL_EXPERIMENT, heldPercent: c.SENTINEL_HELD_PERCENT, reports: c.SENTINEL_REPORTS,
      code: code(c.triage, c.sentinelArm, c.fnv1a, triageNow, sentinelViews, prepareClose, sentinelStore),
    }),
  ];
}

const written = new WeakMap<Platform, Promise<Partial<Record<PolicyName, string>>>>();

/**
 * The version id of each policy this server runs, written to `policy_versions` first (once per process;
 * an existing version is left exactly as it was). A failed write is retried on the next call.
 */
export function policyVersions(platform: Platform): Promise<Partial<Record<PolicyName, string>>> {
  const cached = written.get(platform);
  if (cached) return cached;
  const rows = currentPolicies(platform.ucompute);
  const pending = platform.repo.sentinel.ensure(rows, platform.now()).then(() => Object.fromEntries(rows.map((r) => [r.name, r.id])));
  pending.catch(() => written.delete(platform));
  written.set(platform, pending);
  return pending;
}

/** One policy's version id. Throws if this server does not run it (the pre-screen with UCompute off). */
export async function policyVersion(platform: Platform, name: PolicyName): Promise<string> {
  const id = (await policyVersions(platform))[name];
  if (!id) throw new Error(`No ${name} policy runs here.`);
  return id;
}
