// apps/api — drops (docs/DROPS.md): a printed code at a real place. Scanning it opens /d/<code>; a
// signed-in account of the drop's campus claims it once while its window is open and gets its item.
//
// The code is public by design (it is on a sticker), so it proves nothing but that someone has seen it:
// one claim per account is the limit, and a photo of the code works as well as the sticker. The page
// and the staff desk show counts, never names; the feed names who found a drop an hour after the claim.
// There is no release flag. A campus has drops only once an admin makes one.
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { drops as rules, platform as contracts, type art } from '@quad/core';
import { getTenantById, universityName } from '@quad/config';
import type { DropRow } from '@quad/db';
import { noteFeed } from './feed-events.js';
import type { Platform } from './platform.js';
import { body, cleanText, fail, intParam, noStore, param, query, requireAccount, requireStaff } from './http.js';
import { moneyOpen } from './money-gates.js';
import { campusZone } from './streaks.js';

/** The counter a claim adds to (docs/ANALYTICS.md §13.1): per campus day. Where and what, never who. */
export const DROPS_METRIC = 'drops';

function campusName(tenantId: string): string {
  const campus = getTenantById(tenantId as Parameters<typeof getTenantById>[0]);
  return campus ? universityName(campus) : '';
}

export function makeDropsRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('drops', 120, 60) };
  const claims = { preHandler: platform.limit('drops-claim', 20, 60) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  /** The sponsor's offer beside a drop: only while that placement is live, shown at this campus, and sponsors are open. */
  async function couponOf(drop: DropRow, now: Date): Promise<rules.DropView['coupon']> {
    if (!drop.placementId || !(await moneyOpen(platform, 'sponsors'))) return null;
    const row = await repo.sponsors.getPlacement(drop.placementId);
    if (!row || !row.coupon || (row.tenantId !== null && row.tenantId !== drop.tenantId) || contracts.placementState(row, now) !== 'live') return null;
    return { placementId: row.id, offer: row.coupon, sponsor: row.sponsor.name };
  }

  async function view(drop: DropRow, viewer: { userId: string; tenantId: string } | null, now: Date): Promise<rules.DropView | null> {
    const item = await repo.economy.getItem(drop.itemId);
    if (!item) return null;
    const mine = viewer && viewer.tenantId === drop.tenantId ? await repo.drops.claimOf(drop.id, viewer.userId) : null;
    const blocked = !viewer ? 'signed_out' : viewer.tenantId !== drop.tenantId ? 'other_campus' : undefined;
    return {
      name: drop.name,
      place: drop.place,
      campus: campusName(drop.tenantId),
      state: rules.dropState(drop, now),
      startsAt: drop.startsAt.toISOString(),
      endsAt: drop.endsAt.toISOString(),
      item: { id: item.id, kind: item.kind as art.ItemKind, name: item.name, rarity: item.rarity, art: item.art as art.ItemArt },
      claimed: (await repo.drops.claimCounts([drop.id])).get(drop.id) ?? 0,
      mine: mine ? { claimedAt: mine.toISOString() } : null,
      // An offer is for someone who can claim: a signed-in account of this campus.
      coupon: blocked ? null : await couponOf(drop, now),
      ...(blocked ? { blocked } : {}),
    };
  }

  /** The drop a link names. A code that is not a code, or names nothing, is the same 404. */
  async function find(raw: string): Promise<DropRow | null> {
    const code = rules.cleanCode(raw);
    return code ? repo.drops.byCode(code) : null;
  }

  return async (app) => {
    // The page a scan opens. Readable signed out, so it can say what the drop is and ask for a sign-in.
    app.get('/api/v1/drops/:code', read, async (request, reply) => {
      const drop = await find(param(request, 'code'));
      const shown = drop ? await view(drop, request.account ?? null, platform.now()) : null;
      if (!shown) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop.");
      noStore(reply);
      return reply.send(shown satisfies rules.DropView);
    });

    app.post('/api/v1/drops/:code/claim', claims, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const drop = await find(param(request, 'code'));
      // Another campus's drop is not this player's to claim, and is not confirmed to exist.
      if (!drop || drop.tenantId !== account.tenantId) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop on your campus.");
      const now = platform.now();
      const state = rules.dropState(drop, now);
      const had = await repo.drops.claimOf(drop.id, account.userId);
      // A claim already made stands after the drop ends; a new one needs the window open.
      if (!had && state !== 'live') return fail(reply, request, 409, 'CONFLICT', state === 'upcoming' ? "This drop hasn't started yet." : 'This drop has ended.', { state });
      const claimed = had ? { created: false } : await repo.drops.claim({ dropId: drop.id, userId: account.userId, tenantId: account.tenantId, itemId: drop.itemId, now });
      if (claimed.created && !(await repo.accounts.isSynthetic(account.userId))) {
        await repo.growth.count(contracts.localDay(now, campusZone(account.tenantId)), account.tenantId, DROPS_METRIC, 'claimed');
      }
      // A drop at a shop: the claim is one verified visit there, and a repeat when this account had
      // already claimed another of that shop's drops (docs/SPONSORS.md §13). Counts, never who.
      if (claimed.created && drop.sponsorId) {
        const day = contracts.localDay(now, campusZone(account.tenantId));
        const visit = (metric: string): Promise<void> => repo.sponsors.count({ day, tenantId: account.tenantId, metric, key: drop.id, userId: account.userId }).catch((err: unknown) => platform.warn('a visit count failed', err));
        await visit(contracts.DROP_VISIT_METRIC);
        if (await repo.drops.visitedBefore(drop.sponsorId, account.userId, drop.id, now)) await visit(contracts.DROP_REPEAT_METRIC);
      }
      // The campus reads about it an hour on (docs/FEED.md): that someone found it, never that they are there.
      if (claimed.created) await noteFeed(platform, { tenantId: account.tenantId, kind: 'drop.claimed', actorUserId: account.userId, ref: drop.id, at: now });
      const shown = await view(drop, account, now);
      if (!shown) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop.");
      noStore(reply);
      return reply.status(claimed.created ? 201 : 200).send({ created: claimed.created, drop: shown } satisfies rules.DropClaimResponse);
    });

    // ---- Staff (docs/DROPS.md §4). Making and ending a drop is an admin's call. ----

    app.get('/api/v1/staff/drops', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const rows = await repo.drops.list(account.tenantId, intParam(query(request)['limit'], 100, 1, 200));
      const counts = await repo.drops.claimCounts(rows.map((r) => r.id));
      const shops = await repo.sponsors.listSponsors();
      const shopName = new Map(shops.map((s) => [s.id, s.name]));
      const out: rules.StaffDropRow[] = [];
      for (const r of rows) {
        const item = await repo.economy.getItem(r.itemId);
        out.push({
          id: r.id, code: r.code, name: r.name, place: r.place, state: rules.dropState(r, now),
          startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(),
          item: { id: r.itemId, name: item?.name ?? r.itemId }, placementId: r.placementId,
          shop: r.sponsorId ? { id: r.sponsorId, name: shopName.get(r.sponsorId) ?? '' } : null, claimed: counts.get(r.id) ?? 0,
        });
      }
      const items = (await repo.drops.givable(account.tenantId)).map((i) => ({ id: i.id, kind: i.kind as art.ItemKind, name: i.name, rarity: i.rarity, art: i.art as art.ItemArt }));
      noStore(reply);
      return reply.send({ drops: out, items, shops: shops.map((s) => ({ id: s.id, name: s.name })) } satisfies rules.StaffDropsResponse);
    });

    app.post('/api/v1/staff/drops', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const name = cleanText(input['name'], rules.NAME_MAX);
      const place = cleanText(input['place'], rules.PLACE_MAX);
      if (!name || !place) return fail(reply, request, 422, 'VALIDATION_ERROR', `A drop has a name (up to ${rules.NAME_MAX} characters) and a place (up to ${rules.PLACE_MAX}).`);
      const startsAt = new Date(typeof input['startsAt'] === 'string' ? input['startsAt'] : NaN);
      const endsAt = new Date(typeof input['endsAt'] === 'string' ? input['endsAt'] : NaN);
      const now = platform.now();
      const problem = rules.windowProblem(startsAt, endsAt, now);
      if (problem) return fail(reply, request, 422, 'VALIDATION_ERROR', problem);
      // The item is one that is only ever earned: a drop's item can never be bought, so its date means something.
      const item = typeof input['itemId'] === 'string' ? await repo.economy.getItem(input['itemId']) : null;
      if (!item || item.status !== 'active' || (item.tenantId !== null && item.tenantId !== account.tenantId)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'itemId names an active item of this campus.');
      if (item.price !== null) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A drop gives an item that cannot be bought. This one has a price.');
      let placementId: string | null = null;
      // The shop whose counter the sticker sits on: named by itself, or through its placement.
      let sponsorId: string | null = null;
      if (input['sponsorId'] !== undefined && input['sponsorId'] !== null) {
        const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
        if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'sponsorId names a sponsor on record.');
        sponsorId = sponsor.id;
      }
      if (input['placementId'] !== undefined && input['placementId'] !== null) {
        const placement = typeof input['placementId'] === 'string' ? await repo.sponsors.getPlacement(input['placementId']) : null;
        // A placement with a coupon (its offer shows under the drop) or a feed card (the drop is its hint).
        if (!placement || (!placement.coupon && placement.slot !== 'feed') || (placement.tenantId !== null && placement.tenantId !== account.tenantId)) {
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'placementId names a sponsor placement of this campus that has a coupon or is a feed card.');
        }
        if (sponsorId !== null && sponsorId !== placement.sponsor.id) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That placement belongs to another sponsor.');
        placementId = placement.id;
        sponsorId = placement.sponsor.id;
      }
      // A code is 60 random bits; a clash with a stored one is drawn again.
      for (let tries = 0; tries < 5; tries++) {
        const row = await repo.drops.create({ tenantId: account.tenantId, code: rules.codeFrom(randomBytes(rules.CODE_LENGTH)), name, place, itemId: item.id, placementId, sponsorId, startsAt, endsAt, byUserId: account.userId });
        if (row) return reply.status(201).send({ id: row.id, code: row.code, path: `/d/${row.code}`, state: rules.dropState(row, now) });
      }
      return fail(reply, request, 409, 'CONFLICT', "Couldn't make a code. Try again.");
    });

    app.post('/api/v1/staff/drops/:id/end', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const id = param(request, 'id');
      if (!(await repo.drops.byId(account.tenantId, id))) return fail(reply, request, 404, 'NOT_FOUND', 'No such drop.');
      const done = await repo.drops.end({ tenantId: account.tenantId, id, byUserId: account.userId, now: platform.now() });
      if (!done) return fail(reply, request, 409, 'CONFLICT', 'It has already ended.');
      return reply.send({ state: 'ended' });
    });
  };
}
