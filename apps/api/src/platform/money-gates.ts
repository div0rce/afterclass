// apps/api — money gates (ADR-0020, docs/ECONOMY.md "Money gates"). Each money surface checks
// `moneyOpen` before it sells; admins record, approve (a second admin) and revoke here.
//
//   GET  /api/v1/staff/money-gates                    every surface, its decision and the record
//   POST /api/v1/staff/money-gates/:surface/propose   { evidence, reason }
//   POST /api/v1/staff/money-gates/:surface/approve   { proposedAt }: a different admin than the one who proposed
//   POST /api/v1/staff/money-gates/:surface/revoke    { reason }
//
// A gate never touches Stripe's webhook, the subscription portal, perks already paid for, or claims of
// rewards already bought: closing a surface stops new sales only.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { MoneyEvidenceInput, MoneyGateRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, requireStaff } from './http.js';

/** May this money surface sell right now? Only with an approved gate row (which carries evidence). */
export function moneyOpen(platform: Platform, surface: contracts.MoneySurface): Promise<boolean> {
  return platform.repo.moneyGates.isOpen(surface);
}

const HISTORY = 50;

function evidenceOf(row: MoneyGateRow): contracts.MoneyGateEvidence {
  if (row.evidenceKind === 'active-users') return { kind: 'active-users', value: row.evidenceValue ?? 0, source: row.evidenceSource ?? '' };
  if (row.evidenceKind === 'experiment') return { kind: 'experiment', experimentId: row.experimentId ?? '', grade: row.experimentGrade ?? '' };
  return { kind: 'pre-gate launch' };
}

export function makeMoneyGateRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  return async (app) => {
    app.get('/api/v1/staff/money-gates', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const [rows, record] = await Promise.all([repo.moneyGates.list(), repo.moneyGates.history(HISTORY)]);
      const byId = new Map(rows.map((r) => [r.surface, r]));
      const cards = await repo.accounts.cards([
        ...rows.flatMap((r) => [r.proposedByUserId, r.approvedByUserId, r.revokedByUserId].filter((id): id is string => !!id)),
        ...record.map((r) => r.actorId),
      ]);
      const handle = (id: string | null): string | undefined => (id ? (cards.get(id)?.handle ?? 'former staff') : undefined);
      const text = (details: unknown, key: string): string | undefined => {
        const v = details && typeof details === 'object' ? (details as Record<string, unknown>)[key] : undefined;
        return typeof v === 'string' && v ? v : undefined;
      };
      const gates: contracts.StaffMoneyGate[] = contracts.MONEY_SURFACES.map((surface) => {
        const r = byId.get(surface);
        const base = { surface, label: contracts.MONEY_SURFACE_LABEL[surface] };
        if (!r) return { ...base, state: null, open: false, mine: false };
        const by = { proposedBy: handle(r.proposedByUserId), approvedBy: handle(r.approvedByUserId), revokedBy: handle(r.revokedByUserId) };
        return {
          ...base, state: r.state, open: r.state === 'approved', evidence: evidenceOf(r), reason: r.reason,
          ...Object.fromEntries(Object.entries(by).filter(([, v]) => v !== undefined)),
          ...(r.proposedByUserId ? { proposedAt: r.proposedAt.toISOString() } : {}),
          ...(r.approvedAt ? { approvedAt: r.approvedAt.toISOString() } : {}),
          ...(r.revokedAt ? { revokedAt: r.revokedAt.toISOString() } : {}),
          mine: r.proposedByUserId === account.userId,
        };
      });
      noStore(reply);
      return reply.send({
        gates,
        record: record.map((r) => {
          const by = handle(r.actorId);
          const reason = text(r.details, 'reason');
          return { id: r.id, action: r.action, surface: r.targetId, ...(by ? { by } : {}), ...(reason ? { reason } : {}), at: r.createdAt.toISOString() };
        }),
      } satisfies contracts.StaffMoneyGatesResponse);
    });

    app.post('/api/v1/staff/money-gates/:surface/:action', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const surface = param(request, 'surface');
      if (!contracts.isMoneySurface(surface)) return fail(reply, request, 404, 'NOT_FOUND', 'No such money surface.');
      const action = param(request, 'action');
      const input = body(request);
      const now = platform.now();
      if (action === 'propose') {
        const refused = contracts.moneyEvidenceRefusal(input['evidence']);
        if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
        const reason = cleanText(input['reason'], 300);
        if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
        const e = input['evidence'] as Record<string, unknown>;
        const evidence: MoneyEvidenceInput = e['kind'] === 'active-users'
          ? { kind: 'active-users', value: e['value'] as number, source: (e['source'] as string).trim() }
          : { kind: 'experiment', experimentId: (e['experimentId'] as string).trim(), grade: (e['grade'] as string).trim() };
        const result = await repo.moneyGates.propose({ surface, evidence, reason, byUserId: account.userId, now });
        if (result === 'open') return fail(reply, request, 409, 'CONFLICT', 'It is already open. Revoke it first to record new evidence.');
        return reply.send({ state: 'proposed' });
      }
      if (action === 'approve') {
        // The proposal the admin read: a newer one made meanwhile is refused, not approved unseen.
        const seen = typeof input['proposedAt'] === 'string' ? new Date(input['proposedAt']) : null;
        if (!seen || Number.isNaN(seen.getTime())) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which proposal: { proposedAt } from the list.');
        const result = await repo.moneyGates.approve({ surface, proposedAt: seen, byUserId: account.userId, now });
        if (result === 'own') return fail(reply, request, 409, 'CONFLICT', 'Someone else has to approve what you proposed.');
        if (result === 'stale') return fail(reply, request, 409, 'CONFLICT', 'The proposal changed since you looked. Reload and read it again.');
        if (!result) return fail(reply, request, 409, 'CONFLICT', 'Only a proposed gate can be approved.');
        return reply.send({ state: 'approved' });
      }
      if (action === 'revoke') {
        const reason = cleanText(input['reason'], 300);
        if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
        const result = await repo.moneyGates.revoke({ surface, byUserId: account.userId, reason, now });
        if (!result) return fail(reply, request, 409, 'CONFLICT', 'There is nothing to revoke.');
        return reply.send({ state: 'revoked' });
      }
      return fail(reply, request, 404, 'NOT_FOUND', 'Unknown action.');
    });
  };
}
