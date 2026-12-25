// apps/api — the creator workshop: players draw a cosmetic, staff review it, the shop sells it.
//
// There are no uploads. A submission is a small JSON drawing in the one art format the platform
// already renders (a palette and rows of palette indexes), checked by the shared art validator and
// stored as that validated copy. No file, address, SVG, HTML or script from a player is ever
// stored or served; a name and a description are plain text held to the same rules as a guild's.
//
// Selling is the ordinary purchase (economy.ts), which pays the creator's share once per sale.
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { art, type platform as contracts } from '@quad/core';
import { rejectName } from '@quad/config';
import { fileFlag, prescreen } from './prescreen.js';
import type { WorkshopItemRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, query, requireAccount, requireStaff } from './http.js';
import { checkAchievements } from './achievements.js';
import { prepareClose } from './sentinel.js';
import type { RewardsConfig } from './rewards.js';

/** The kinds a player can draw: the ones with a pixel grid, less the room's pieces, which are ours for now (docs/ROOM.md §9), and any kind that is put away. */
export const DRAWABLE = (Object.keys(art.PIXEL_LIMITS) as readonly art.ItemKind[]).filter((kind) => !art.ROOM_KINDS.includes(kind) && !art.isShelved(kind));
/**
 * The most a drawing may weigh as JSON. The largest valid one (a 32x10 banner with 16 colours) is
 * under 600 bytes, so anything bigger is not a drawing.
 */
export const MAX_ART_BYTES = 1024;
/** The same shape as a guild name: 3 to 32 letters, numbers, spaces and a few marks. */
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} '&.!-]{1,30}[\p{L}\p{N}.!]$/u;
/** Markup or a web address: neither belongs in a description. */
const NOT_PLAIN = /[<>]|https?:|www\.|:\/\//i;
const STATUSES: readonly contracts.WorkshopStatus[] = ['pending', 'active', 'rejected', 'retired', 'removed'];

export interface Submission {
  readonly kind: art.ItemKind;
  readonly name: string;
  readonly description: string | null;
  readonly price: number;
  readonly art: art.PixelArt;
}

/**
 * Read an untrusted submission. Everything a player sent is checked here and nothing else is
 * kept: the art that comes back is the validator's own copy, holding only the fields it knows.
 */
export function parseSubmission(input: Record<string, unknown>, limits: RewardsConfig['creator']): { readonly ok: Submission } | { readonly error: string } {
  const kind = input['kind'] as art.ItemKind;
  if (typeof kind !== 'string' || !DRAWABLE.includes(kind)) return { error: `kind is one of: ${DRAWABLE.join(', ')}.` };

  const name = cleanText(input['name'], 40)?.replace(/\s+/g, ' ') ?? '';
  if (!NAME.test(name)) return { error: 'A name is 3 to 32 letters, numbers and spaces.' };
  if (rejectName(name)) return { error: 'That name is not allowed.' };
  if (input['description'] !== undefined && input['description'] !== null && typeof input['description'] !== 'string') return { error: 'A description is plain text.' };
  const description = cleanText(input['description'], 140);
  if (description && (NOT_PLAIN.test(description) || rejectName(description) === 'blocked')) return { error: 'A description is plain words: no links, no markup.' };

  const price = input['price'];
  if (typeof price !== 'number' || !Number.isInteger(price) || price < limits.minPrice || price > limits.maxPrice) {
    return { error: `A price is a whole number of tickets from ${limits.minPrice} to ${limits.maxPrice}.` };
  }

  const raw = input['art'];
  const drawing = 'Art is a pixel drawing: { type: "pixels", palette, rows } and nothing else.';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: drawing };
  // Only the three fields of a drawing. A "src", a "url", an "svg" or anything else is refused, not dropped.
  if ((raw as { type?: unknown }).type !== 'pixels' || Object.keys(raw).some((key) => key !== 'type' && key !== 'palette' && key !== 'rows')) return { error: drawing };
  if (JSON.stringify(raw).length > MAX_ART_BYTES) return { error: 'That drawing is too large.' };
  const valid = art.validateArt(kind, raw);
  if (!valid || valid.type !== 'pixels') {
    const limit = art.PIXEL_LIMITS[kind];
    return { error: `That drawing does not fit: at most ${limit?.w}x${limit?.h} cells, up to ${art.MAX_PALETTE} colours, every row the same width, at least one cell painted.` };
  }
  return { ok: { kind, name, description, price, art: valid } };
}

export function makeWorkshopRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const read = { preHandler: platform.limit('workshop', 120, 60) };
  const submit = { preHandler: platform.limit('workshop-submit', 30, 3600) };
  const staff = { preHandler: platform.limit('staff-workshop', 120, 60) };

  function toSubmission(row: WorkshopItemRow, sales: ReadonlyMap<string, { sold: number; earned: number }>): contracts.WorkshopSubmission {
    return {
      id: row.id,
      kind: row.kind as art.ItemKind,
      name: row.name,
      ...(row.description ? { description: row.description } : {}),
      price: row.price ?? 0,
      art: row.art as art.ItemArt,
      status: row.status as contracts.WorkshopStatus,
      ...(row.reviewNote ? { note: row.reviewNote } : {}),
      submittedAt: row.createdAt.toISOString(),
      ...(row.reviewedAt ? { reviewedAt: row.reviewedAt.toISOString() } : {}),
      sold: sales.get(row.id)?.sold ?? 0,
      earned: sales.get(row.id)?.earned ?? 0,
    };
  }

  return async (app) => {
    // The creator's own dashboard: what they submitted, what staff said, what it sold and earned.
    app.get('/api/v1/workshop', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const [rows, sales] = await Promise.all([repo.workshop.mine(account.userId), repo.workshop.sales({ userId: account.userId })]);
      const { minPrice, maxPrice, maxPending, shareBps } = rewards.creator;
      noStore(reply);
      return reply.send({
        limits: { minPrice, maxPrice, maxPending, shareBps },
        pending: rows.filter((r) => r.status === 'pending').length,
        items: rows.map((r) => toSubmission(r, sales)),
      } satisfies contracts.WorkshopResponse);
    });

    app.post('/api/v1/workshop', submit, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const parsed = parseSubmission(body(request), rewards.creator);
      if ('error' in parsed) return fail(reply, request, 422, 'VALIDATION_ERROR', parsed.error);
      const screen = await prescreen(platform, 'workshop_title', parsed.ok.name, account);
      if (screen.verdict === 'refuse') return fail(reply, request, 422, 'VALIDATION_ERROR', screen.reason);
      const id = `ws_${randomBytes(10).toString('hex')}`;
      const result = await repo.workshop.submit({ id, tenantId: account.tenantId, userId: account.userId, ...parsed.ok, maxPending: rewards.creator.maxPending });
      if (result === 'too_many') {
        return fail(reply, request, 409, 'CONFLICT', `You already have ${rewards.creator.maxPending} waiting for review. Wait for a decision before sending more.`, { reason: 'too_many_pending' });
      }
      await fileFlag(platform, screen, { tenantId: account.tenantId, userId: account.userId, targetType: 'item', targetId: id });
      return reply.status(201).send({ id, status: 'pending' });
    });

    // ---- Staff: the review queue, and taking a live item down. ----

    app.get('/api/v1/staff/workshop', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const asked = query(request)['status'] as contracts.WorkshopStatus;
      const status = STATUSES.includes(asked) ? asked : 'pending';
      const rows = await repo.workshop.queue(account.tenantId, status, 100);
      const ids = rows.map((r) => r.id);
      const [sales, reports] = await Promise.all([repo.workshop.sales({ itemIds: ids }), repo.staff.openReportCounts(account.tenantId, 'item', ids)]);
      noStore(reply);
      return reply.send({
        items: rows.map((r) => ({
          ...toSubmission(r, sales),
          ...(r.creatorHandle ? { creator: r.creatorHandle } : {}),
          reports: reports.get(r.id) ?? 0,
          owners: r.owners,
        })),
      } satisfies contracts.StaffWorkshopResponse);
    });

    // approve: pending -> on the Community shelf. reject: pending -> rejected, with a note the creator reads.
    // remove: a live item leaves the shop. Owners keep it unless staff hide it everywhere or refund it.
    app.post('/api/v1/staff/workshop/:id/:action', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const action = param(request, 'action');
      if (action !== 'approve' && action !== 'reject' && action !== 'remove') return fail(reply, request, 404, 'NOT_FOUND', 'Unknown action.');
      const input = body(request);
      const note = cleanText(input['note'] ?? input['reason'], 300);
      if (action !== 'approve' && !note) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { note }. The creator reads it.');
      const hide = action === 'remove' && input['hide'] === true;
      const refund = action === 'remove' && input['refund'] === true;
      // Refunds mint tickets back to buyers: an admin's call, like every other refund.
      if (refund && account.role !== 'admin' && account.role !== 'operator') return fail(reply, request, 403, 'FORBIDDEN', 'Only an admin can refund buyers.');

      const itemId = param(request, 'id');
      const now = platform.now();
      // Taking it down answers the reports about it: each is recorded as this decision, the item as it was before.
      const answers = action === 'remove' ? await prepareClose(platform, account.tenantId, account.userId, await repo.staff.openReportsAbout(account.tenantId, 'item', itemId), 'workshop.remove') : null;
      const result = await repo.workshop.decide({
        tenantId: account.tenantId, itemId, actorId: account.userId, now, note, action: `workshop.${action}`, refund,
        from: action === 'remove' ? (hide ? ['active', 'retired'] : ['active']) : ['pending'],
        to: action === 'approve' ? 'active' : action === 'reject' ? 'rejected' : hide ? 'removed' : 'retired',
      });
      if (result.kind !== 'ok') {
        if (result.kind === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such submission.');
        if (result.kind === 'own_item') return fail(reply, request, 403, 'FORBIDDEN', 'Someone else reviews your own submission.');
        return fail(reply, request, 409, 'CONFLICT', action === 'remove' ? 'That item is not in the shop.' : 'That submission has already been decided.');
      }
      await answers?.close('resolved');
      if (action === 'approve' && result.creatorUserId) await checkAchievements(platform, account.tenantId, result.creatorUserId);
      return reply.send({ status: action === 'approve' ? 'active' : action === 'reject' ? 'rejected' : hide ? 'removed' : 'retired', ...(refund ? { refunded: result.refunded } : {}) });
    });
  };
}
