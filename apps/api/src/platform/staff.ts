// apps/api — reporting, and what staff do about it. Any player can report a guild, a player or a
// shop item; moderators see the queue for their own university and act on it. Every staff action
// needs a reason and is written to the append-only record of the thing it touched.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type art } from '@quad/core';
import type { ContentReportRow } from '@quad/db';
import type { Platform } from './platform.js';
import { readCursor, nextCursor } from './economy.js';
import { body, cleanText, fail, intParam, noStore, param, query, requireAccount, requireStaff, toCard } from './http.js';
import { sentinelViews, type Shown } from './sentinel.js';

const TARGETS: readonly contracts.ReportTarget[] = ['item', 'guild', 'player'];
const REASONS: readonly contracts.ReportReason[] = ['name', 'abuse', 'impersonation', 'copyright', 'spam', 'other'];

export function makeStaffRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const report = { preHandler: platform.limit('report-content', 20, 3600) };
  // Per staff account: the desk reads a page at a time, and acts one thing at a time.
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  /** Reports as the desk shows them: the reported thing itself goes along, so staff judge what they can see and not a name. */
  async function present(rows: readonly ContentReportRow[]): Promise<Shown[]> {
    const [cards, guilds] = await Promise.all([
      repo.accounts.cards([...rows.map((r) => r.reporterUserId), ...rows.filter((r) => r.targetType === 'player').map((r) => r.targetId)]),
      repo.guilds.byIds(rows.filter((r) => r.targetType === 'guild').map((r) => r.targetId)),
    ]);
    const out: Shown[] = [];
    for (const r of rows) {
      let target = r.targetId;
      let label = r.targetId;
      let name: string | null = null;
      let shown: Pick<contracts.StaffReport, 'card' | 'guild' | 'item'> = {};
      if (r.targetType === 'guild') {
        const g = guilds.find((x) => x.id === r.targetId);
        if (g) {
          [target, label, name] = [g.slug, g.name, g.name];
          shown = { guild: { name: g.name, ...(g.tag ? { tag: g.tag } : {}), ...(g.description ? { description: g.description } : {}), status: g.status } };
        }
      } else if (r.targetType === 'player') {
        const card = cards.get(r.targetId);
        if (card) {
          [target, label, name] = [card.handle, `@${card.handle}`, card.handle];
          shown = { card: toCard(card) };
        }
      } else {
        const item = await repo.economy.getItem(r.targetId);
        if (item) {
          [label, name] = [item.name, item.name];
          shown = {
            item: {
              kind: item.kind as art.ItemKind, name: item.name, ...(item.description ? { description: item.description } : {}), art: item.art as art.ItemArt,
              status: item.status, source: item.source, ...(item.creatorHandle ? { creator: item.creatorHandle } : {}),
            },
          };
        }
      }
      const reporter = cards.get(r.reporterUserId)?.handle;
      out.push({
        row: r, name,
        report: {
          id: r.id, targetType: r.targetType as contracts.ReportTarget, target, label, reason: r.reason as contracts.ReportReason,
          ...(r.note ? { note: r.note } : {}), ...(reporter ? { reporter } : {}), at: r.createdAt.toISOString(), ...shown,
        },
      });
    }
    return out;
  }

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

    app.get('/api/v1/staff/reports', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const status = query(request)['status'] === 'resolved' ? 'resolved' : query(request)['status'] === 'dismissed' ? 'dismissed' : 'open';
      const shown = await present(await repo.staff.reports(account.tenantId, status, 100));
      // Every report comes with Sentinel's suggestion and its policy version (docs/SENTINEL.md §4); an open
      // one is triaged now if its evidence changed since the last suggestion.
      const views = await sentinelViews(platform, account.tenantId, shown, status === 'open');
      noStore(reply);
      return reply.send({
        reports: shown.map(({ report }) => {
          const sentinel = views.get(report.id);
          return sentinel ? { ...report, sentinel } : report;
        }),
      } satisfies contracts.StaffReportsResponse);
    });

    // S-01's adjudication (docs/EXPERIMENTS.md): an admin's blind second look at decided reports. Each is
    // shown as staff saw it, without how it was decided, by whom, or what Sentinel said.
    app.get('/api/v1/staff/second-look', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const shown = await present(await repo.sentinel.secondLookQueue(account.tenantId, account.userId, 20));
      noStore(reply);
      return reply.send({ reports: shown.map(({ report }) => report) } satisfies contracts.StaffReportsResponse);
    });

    app.post('/api/v1/staff/second-look/:id', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const look = body(request)['look'];
      if (!contracts.isSecondLookLabel(look)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A second look is "breaks" or "fine".');
      const result = await repo.sentinel.secondLook({ tenantId: account.tenantId, reportId: param(request, 'id'), adminId: account.userId, label: look });
      if (result === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No decided report by that id.');
      if (result === 'own') return fail(reply, request, 409, 'CONFLICT', 'You decided this report. Another admin gives it a second look.');
      if (result === 'done') return fail(reply, request, 409, 'CONFLICT', 'This report already had its second look.');
      return reply.send({ look });
    });

    app.post('/api/v1/staff/reports/:id', act, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const status = body(request)['status'];
      if (status !== 'resolved' && status !== 'dismissed') return fail(reply, request, 422, 'VALIDATION_ERROR', 'A report is closed as "resolved" or "dismissed".');
      const id = param(request, 'id');
      // What Sentinel had suggested, and whether this decider could see it (S-01), goes on the record with the decision.
      const latest = (await repo.sentinel.latestOnReports(account.tenantId, [id])).get(id);
      const sentinel = latest ? { suggestion: latest.id, policy: latest.policyVersion, verdict: latest.verdict, shown: latest.shown } : undefined;
      const closed = await repo.staff.resolveReport({ tenantId: account.tenantId, id, status, byUserId: account.userId, now: platform.now(), ...(sentinel ? { sentinel } : {}) });
      if (!closed) return fail(reply, request, 404, 'NOT_FOUND', 'That report is not open.');
      return reply.send({ status });
    });

    // What this university's staff did lately, on anything: the desk's activity list.
    app.get('/api/v1/staff/activity', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const q = query(request);
      const limit = intParam(q['limit'], 50, 1, 100);
      const before = q['before'] ? readCursor(q['before']) : undefined;
      if (before === null) return fail(reply, request, 422, 'VALIDATION_ERROR', '`before` must be a cursor from an earlier page.');
      // One more than asked for says whether there is a next page.
      const found = await repo.staff.activity(account.tenantId, limit + 1, before);
      const rows = found.slice(0, limit);
      const cards = await repo.accounts.cards(rows.map((r) => r.actorId));
      const text = (details: unknown, key: string): string | undefined => {
        const value = details && typeof details === 'object' ? (details as Record<string, unknown>)[key] : undefined;
        return typeof value === 'string' && value ? value : undefined;
      };
      noStore(reply);
      return reply.send({
        entries: rows.map((r) => {
          const by = cards.get(r.actorId)?.handle;
          const reason = text(r.details, 'reason');
          return {
            id: r.id, action: r.action, targetType: r.targetType, target: text(r.details, 'label') ?? r.targetId,
            ...(by ? { by } : {}), ...(reason ? { reason } : {}), at: r.createdAt.toISOString(),
          };
        }),
        nextCursor: nextCursor(found, limit),
      } satisfies contracts.StaffActivityResponse);
    });

    // Suspend takes a guild out of sight until its owner fixes it; restore brings it back; disband ends it.
    app.post('/api/v1/staff/guilds/:slug/:action', act, async (request, reply) => {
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
          ? await repo.guilds.disband({ tenantId: account.tenantId, actorId: account.userId, slug, allow: () => true, reason, now, staffAction: 'guild.disband' })
          : await repo.guilds.setStatus({ tenantId: account.tenantId, actorId: account.userId, slug, status: action === 'suspend' ? 'suspended' : 'active', reason, staffAction: `guild.${action}` });
      if (result !== 'ok' || !guild) return fail(reply, request, 404, 'NOT_FOUND', 'No such guild.');
      // Acting on a guild answers the reports about it.
      if (action !== 'restore') {
        await repo.staff.resolveReportsAbout({ tenantId: account.tenantId, targetType: 'guild', targetId: guild.id, status: 'resolved', byUserId: account.userId, now });
      }
      return reply.send({ ok: true });
    });
  };
}
