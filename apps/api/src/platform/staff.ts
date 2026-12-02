// apps/api — reporting, and what staff do about it. Any player can report a guild, a player or a
// shop item; moderators see the queue for their own university and act on it. Every staff action
// needs a reason and is written to the append-only record of the thing it touched.
import type { FastifyPluginAsync } from 'fastify';
import type { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, query, requireAccount, requireStaff } from './http.js';

const TARGETS: readonly contracts.ReportTarget[] = ['item', 'guild', 'player'];
const REASONS: readonly contracts.ReportReason[] = ['abuse', 'impersonation', 'copyright', 'spam', 'other'];

export function makeStaffRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const report = { preHandler: platform.limit('report-content', 20, 3600) };

  return async (app) => {
    app.post('/api/v1/reports/content', report, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const targetType = input['targetType'] as contracts.ReportTarget;
      const reason = input['reason'] as contracts.ReportReason;
      const target = typeof input['target'] === 'string' ? input['target'] : '';
      if (!TARGETS.includes(targetType) || !REASONS.includes(reason) || !target) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'A report needs { targetType, target, reason }.');
      }
      let targetId: string | undefined;
      if (targetType === 'guild') targetId = (await repo.guilds.bySlug(account.tenantId, target))?.id;
      else if (targetType === 'player') targetId = (await repo.accounts.findByHandle(account.tenantId, target))?.userId;
      else {
        const item = await repo.economy.getItem(target);
        // Another university's community item is not this player's to see or report.
        if (item && (item.tenantId === null || item.tenantId === account.tenantId)) targetId = item.id;
      }
      if (!targetId) return fail(reply, request, 404, 'NOT_FOUND', 'Nothing to report there.');
      if (targetType === 'player' && targetId === account.userId) return fail(reply, request, 422, 'VALIDATION_ERROR', 'You cannot report yourself.');
      // Filing the same report twice is not an error: the player hears "received" either way.
      await repo.staff.report({ tenantId: account.tenantId, reporterUserId: account.userId, targetType, targetId, reason, note: cleanText(input['note'], 500) });
      return reply.status(202).send({ received: true });
    });

    app.get('/api/v1/staff/reports', async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const status = query(request)['status'] === 'resolved' ? 'resolved' : query(request)['status'] === 'dismissed' ? 'dismissed' : 'open';
      const rows = await repo.staff.reports(account.tenantId, status, 100);
      const [cards, guilds] = await Promise.all([
        repo.accounts.cards([...rows.map((r) => r.reporterUserId), ...rows.filter((r) => r.targetType === 'player').map((r) => r.targetId)]),
        repo.guilds.byIds(rows.filter((r) => r.targetType === 'guild').map((r) => r.targetId)),
      ]);
      const reports: contracts.StaffReport[] = [];
      for (const r of rows) {
        let target = r.targetId;
        let label = r.targetId;
        if (r.targetType === 'guild') {
          const g = guilds.find((x) => x.id === r.targetId);
          if (g) [target, label] = [g.slug, g.name];
        } else if (r.targetType === 'player') {
          const handle = cards.get(r.targetId)?.handle;
          if (handle) [target, label] = [handle, `@${handle}`];
        } else {
          label = (await repo.economy.getItem(r.targetId))?.name ?? r.targetId;
        }
        const reporter = cards.get(r.reporterUserId)?.handle;
        reports.push({
          id: r.id, targetType: r.targetType as contracts.ReportTarget, target, label, reason: r.reason as contracts.ReportReason,
          ...(r.note ? { note: r.note } : {}), ...(reporter ? { reporter } : {}), at: r.createdAt.toISOString(),
        });
      }
      noStore(reply);
      return reply.send({ reports } satisfies contracts.StaffReportsResponse);
    });

    app.post('/api/v1/staff/reports/:id', async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const status = body(request)['status'];
      if (status !== 'resolved' && status !== 'dismissed') return fail(reply, request, 422, 'VALIDATION_ERROR', 'A report is closed as "resolved" or "dismissed".');
      const closed = await repo.staff.resolveReport({ tenantId: account.tenantId, id: param(request, 'id'), status, byUserId: account.userId, now: platform.now() });
      return closed ? reply.send({ status }) : fail(reply, request, 404, 'NOT_FOUND', 'That report is not open.');
    });

    // Suspend takes a guild out of sight until its owner fixes it; restore brings it back; disband ends it.
    app.post('/api/v1/staff/guilds/:slug/:action', async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const action = param(request, 'action');
      const reason = cleanText(body(request)['reason'], 300);
      if (!['suspend', 'restore', 'disband'].includes(action)) return fail(reply, request, 404, 'NOT_FOUND', 'Unknown action.');
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      const slug = param(request, 'slug');
      const guild = await repo.guilds.bySlug(account.tenantId, slug);
      const now = platform.now();
      const result = !guild
        ? 'not_found'
        : action === 'disband'
          ? await repo.guilds.disband({ tenantId: account.tenantId, actorId: account.userId, slug, allow: () => true, reason, now })
          : await repo.guilds.setStatus({ tenantId: account.tenantId, actorId: account.userId, slug, status: action === 'suspend' ? 'suspended' : 'active', reason });
      if (result !== 'ok' || !guild) return fail(reply, request, 404, 'NOT_FOUND', 'No such guild.');
      // Acting on a guild answers the reports about it.
      if (action !== 'restore') {
        await repo.staff.resolveReportsAbout({ tenantId: account.tenantId, targetType: 'guild', targetId: guild.id, status: 'resolved', byUserId: account.userId, now });
      }
      return reply.send({ ok: true });
    });
  };
}
