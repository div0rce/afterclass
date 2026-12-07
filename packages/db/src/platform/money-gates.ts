// @quad/db — money gates (ADR-0020, docs/ECONOMY.md "Money gates"). One row per money surface; the
// surface is open only while the row is `approved`. Every change writes its staff record in the same
// transaction (staff_actions, target_type money_gate), platform-wide (no tenant): the record is the
// history, the row only the current decision.
//
//   propose   an admin records evidence and a reason        -> proposed (closed)
//   approve   a different admin agrees                      -> approved (open)
//   revoke    any admin closes it, with a reason            -> revoked  (closed)
import type { Db } from './shared.js';
import { audit } from './staff.js';

export interface MoneyGateRow {
  readonly surface: string;
  readonly state: 'proposed' | 'approved' | 'revoked';
  readonly evidenceKind: string;
  readonly evidenceValue: number | null;
  readonly evidenceSource: string | null;
  readonly experimentId: string | null;
  readonly experimentGrade: string | null;
  readonly reason: string;
  readonly proposedByUserId: string | null;
  readonly proposedAt: Date;
  readonly approvedByUserId: string | null;
  readonly approvedAt: Date | null;
  readonly revokedByUserId: string | null;
  readonly revokedAt: Date | null;
}

export type MoneyEvidenceInput =
  | { readonly kind: 'active-users'; readonly value: number; readonly source: string }
  | { readonly kind: 'experiment'; readonly experimentId: string; readonly grade: string };

const asRow = (r: Omit<MoneyGateRow, 'state'> & { state: string }): MoneyGateRow => ({ ...r, state: r.state as MoneyGateRow['state'] });

const evidenceDetails = (r: MoneyGateRow): Record<string, unknown> =>
  r.evidenceKind === 'active-users' ? { evidence: r.evidenceKind, value: r.evidenceValue, source: r.evidenceSource }
    : r.evidenceKind === 'experiment' ? { evidence: r.evidenceKind, experimentId: r.experimentId, grade: r.experimentGrade }
      : { evidence: r.evidenceKind };

export function moneyGates(db: Db) {
  /** Open only with an approved row; the CHECKs make an approved row carry evidence. */
  async function isOpen(surface: string): Promise<boolean> {
    return (await db.moneyGate.count({ where: { surface, state: 'approved' } })) === 1;
  }

  async function list(): Promise<MoneyGateRow[]> {
    return (await db.moneyGate.findMany({ orderBy: { surface: 'asc' } })).map(asRow);
  }

  /**
   * Record evidence for a surface that is not open. 'open' when it is approved (revoke first, so an
   * open surface never closes by accident of a new proposal).
   */
  async function propose(input: { surface: string; evidence: MoneyEvidenceInput; reason: string; byUserId: string; now: Date }): Promise<'ok' | 'open'> {
    const e = input.evidence;
    const data = {
      state: 'proposed', evidenceKind: e.kind, reason: input.reason, proposedByUserId: input.byUserId, proposedAt: input.now,
      evidenceValue: e.kind === 'active-users' ? e.value : null, evidenceSource: e.kind === 'active-users' ? e.source : null,
      experimentId: e.kind === 'experiment' ? e.experimentId : null, experimentGrade: e.kind === 'experiment' ? e.grade : null,
      approvedByUserId: null, approvedAt: null, revokedByUserId: null, revokedAt: null,
    };
    return db.$transaction(async (tx) => {
      // Lock the row (when there is one) so a proposal and an approval cannot cross.
      const [current] = await tx.$queryRaw<Array<{ state: string }>>`SELECT state FROM money_gates WHERE surface = ${input.surface} FOR UPDATE`;
      if (current?.state === 'approved') return 'open';
      const row = asRow(await tx.moneyGate.upsert({ where: { surface: input.surface }, create: { surface: input.surface, ...data }, update: data }));
      await audit(tx, { actorId: input.byUserId, action: 'money_gate.propose', targetType: 'money_gate', targetId: row.surface, details: { label: row.surface, reason: row.reason, ...evidenceDetails(row) } });
      return 'ok';
    });
  }

  /**
   * A second admin opens a proposed surface: the proposal they saw (`proposedAt`), so a newer proposal made
   * meanwhile is never approved unseen ('stale'). Null when it is not proposed; 'own' when they proposed it.
   */
  async function approve(input: { surface: string; proposedAt: Date; byUserId: string; now: Date }): Promise<MoneyGateRow | 'own' | 'stale' | null> {
    return db.$transaction(async (tx) => {
      const current = await tx.moneyGate.findUnique({ where: { surface: input.surface } });
      if (current?.state === 'proposed' && current.proposedByUserId === input.byUserId) return 'own';
      if (current?.state === 'proposed' && current.proposedAt.getTime() !== input.proposedAt.getTime()) return 'stale';
      const changed = await tx.moneyGate.updateMany({
        where: { surface: input.surface, state: 'proposed', proposedAt: input.proposedAt, proposedByUserId: { not: input.byUserId } },
        data: { state: 'approved', approvedByUserId: input.byUserId, approvedAt: input.now },
      });
      if (changed.count === 0) return null;
      const row = asRow(await tx.moneyGate.findUniqueOrThrow({ where: { surface: input.surface } }));
      await audit(tx, { actorId: input.byUserId, action: 'money_gate.approve', targetType: 'money_gate', targetId: row.surface, details: { label: row.surface, reason: row.reason, ...evidenceDetails(row) } });
      return row;
    });
  }

  /** Close a proposed or approved surface. Null when there is nothing to revoke. */
  async function revoke(input: { surface: string; byUserId: string; reason: string; now: Date }): Promise<MoneyGateRow | null> {
    return db.$transaction(async (tx) => {
      const changed = await tx.moneyGate.updateMany({
        where: { surface: input.surface, state: { in: ['proposed', 'approved'] } },
        data: { state: 'revoked', revokedByUserId: input.byUserId, revokedAt: input.now },
      });
      if (changed.count === 0) return null;
      const row = asRow(await tx.moneyGate.findUniqueOrThrow({ where: { surface: input.surface } }));
      await audit(tx, { actorId: input.byUserId, action: 'money_gate.revoke', targetType: 'money_gate', targetId: row.surface, details: { label: row.surface, reason: input.reason } });
      return row;
    });
  }

  /** The gate record, newest first: every propose, approve and revoke. */
  async function history(limit: number): Promise<Array<{ id: string; actorId: string; action: string; targetId: string; details: unknown; createdAt: Date }>> {
    return db.staffAction.findMany({
      where: { targetType: 'money_gate' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { id: true, actorId: true, action: true, targetId: true, details: true, createdAt: true },
    });
  }

  return { isOpen, list, propose, approve, revoke, history };
}
