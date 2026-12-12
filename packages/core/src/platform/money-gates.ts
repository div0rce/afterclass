// @quad/core — money gates (ADR-0020, docs/ECONOMY.md "Money gates"). Every surface that takes money
// or sells for it is off until a recorded approval with evidence says it may be on. Pure: no clock.

/** The money surfaces. `ads` is reserved: there is no ad surface yet, and none may open without this gate. */
export const MONEY_SURFACES = ['plus', 'store', 'market', 'sponsors', 'ads'] as const;
export type MoneySurface = (typeof MONEY_SURFACES)[number];
export const isMoneySurface = (v: unknown): v is MoneySurface => typeof v === 'string' && (MONEY_SURFACES as readonly string[]).includes(v);

export const MONEY_SURFACE_LABEL: Readonly<Record<MoneySurface, string>> = {
  plus: 'Afterclass+ checkout',
  store: 'Store checkout (starter pack, season pass, drops)',
  market: 'Workshop market',
  sponsors: 'Sponsor placements going live',
  ads: 'Ads (reserved; none exist)',
};

/**
 * What an approval rests on. `pre-gate launch` is written only by the M6 migration, for surfaces that
 * were live before gates existed; staff record one of the other two.
 */
export type MoneyGateEvidence =
  | { readonly kind: 'active-users'; readonly value: number; readonly source: string }
  | { readonly kind: 'experiment'; readonly experimentId: string; readonly grade: string }
  | { readonly kind: 'pre-gate launch' };

/** proposed: one admin recorded evidence; approved: a second admin agreed (surface open); revoked: closed. */
export type MoneyGateState = 'proposed' | 'approved' | 'revoked';

export interface StaffMoneyGate {
  readonly surface: MoneySurface;
  readonly label: string;
  /** Null: nothing was ever recorded, so the surface is closed. */
  readonly state: MoneyGateState | null;
  readonly open: boolean;
  readonly evidence?: MoneyGateEvidence;
  readonly reason?: string;
  readonly proposedBy?: string;
  /** When the current proposal was made: an approval names it, so it approves only what its admin saw. */
  readonly proposedAt?: string;
  readonly approvedBy?: string;
  readonly approvedAt?: string;
  readonly revokedBy?: string;
  readonly revokedAt?: string;
  /** The signed-in admin proposed it, so someone else approves. */
  readonly mine: boolean;
}

/** GET /api/v1/staff/money-gates */
export interface StaffMoneyGatesResponse {
  readonly gates: readonly StaffMoneyGate[];
  /** The staff record of every propose, approve and revoke, newest first (the latest 50). */
  readonly record: ReadonlyArray<{ readonly id: string; readonly action: string; readonly surface: string; readonly by?: string; readonly reason?: string; readonly at: string }>;
}

/** Why a staff-entered evidence body is refused, or null when it reads as evidence. */
export function moneyEvidenceRefusal(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return 'Give evidence: { kind: "active-users", value, source } or { kind: "experiment", experimentId, grade }.';
  const e = raw as Record<string, unknown>;
  const text = (v: unknown): boolean => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
  if (e['kind'] === 'active-users') {
    // The column is a Postgres INTEGER: a larger count would be a 500, not a refusal.
    if (typeof e['value'] !== 'number' || !Number.isInteger(e['value']) || e['value'] < 1 || e['value'] > 2_147_483_647) return 'The active-user count is a whole number above zero.';
    if (!text(e['source'])) return 'Say where the count comes from (up to 200 characters).';
    return null;
  }
  if (e['kind'] === 'experiment') {
    if (!text(e['experimentId'])) return 'Name the experiment.';
    if (!text(e['grade'])) return 'Give the experiment’s grade.';
    return null;
  }
  return 'Evidence is an active-user count or an experiment result.';
}
