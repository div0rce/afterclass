// apps/api — sponsor and house slots (docs/SPONSORS.md).
//
//   POST /api/v1/slots/:slot            the line for a slot (`game`, or `event` with { event: slug }):
//                                       a live approved sponsor placement, else a house line. Counted
//                                       as one view for that line, on the day, at the viewer's campus.
//   GET  /api/v1/slots/go/:id           a click: counted, then a 302 to the sponsor's link (or the
//                                       house line's page). Never a link a client sent.
//   /api/v1/staff/sponsors...           admins make sponsors and placements; a second admin approves.
//
// Counts are aggregate day counts (daily_counters). No viewer, IP or device is stored, and a signed-in
// load-test account adds nothing.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { PlacementRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, requireStaff } from './http.js';
import { moneyOpen } from './money-gates.js';

const utcDay = (at: Date): string => at.toISOString().slice(0, 10);
const LIST_MAX = 200;

/** May this staff account act on this placement? Admins on their campus's own; the operator on any. */
const mayAct = (account: { role: string; tenantId: string }, row: PlacementRow): boolean => account.role === 'operator' || row.tenantId === account.tenantId;

function parseWhen(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null;
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? null : at;
}

export function makeSponsorRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  // Per address: a page asks once per slot it shows, so past this it is a script inflating counts.
  const views = { preHandler: platform.limit('slot-views', 300, 3600, 'ip') };
  const clicks = { preHandler: platform.limit('slot-clicks', 60, 3600, 'ip') };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  const count = async (metric: string, key: string, account: { userId: string; tenantId: string } | null): Promise<void> => {
    try {
      await repo.sponsors.count({ day: utcDay(platform.now()), tenantId: account?.tenantId ?? '', metric, key, userId: account?.userId ?? null });
    } catch (err) {
      platform.warn('a slot count failed', err); // a count is never the viewer's problem
    }
  };

  return async (app) => {
    app.post('/api/v1/slots/:slot', views, async (request, reply) => {
      const slot = param(request, 'slot');
      if (!contracts.isSponsorSlot(slot)) return fail(reply, request, 404, 'NOT_FOUND', 'No such slot.');
      const eventSlug = slot === 'event' ? cleanText(body(request)['event'], 80) : null;
      if (slot === 'event' && !eventSlug) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which event: { event }.');
      const account = request.account ?? null;
      const now = platform.now();
      // ponytail: Afterclass+ does not exist yet, so nobody is a subscriber. When it ships, read the
      // viewer's entitlement here; the policy itself is SPONSOR_LINES_FOR_SUBSCRIBERS in @quad/core.
      // A closed money gate (ADR-0020) shows house lines only.
      const sponsored = contracts.showsSponsorLines({ subscriber: false }) && (await moneyOpen(platform, 'sponsors'))
        ? await repo.sponsors.live({ slot, eventSlug, tenantId: account?.tenantId ?? null, now })
        : [];
      // Two sponsors booked into one slot at once share it, one view at a time.
      const pick = sponsored[Math.floor(Math.random() * sponsored.length)];
      let line: contracts.SlotLine;
      if (pick) {
        line = {
          kind: 'sponsor', id: pick.id, sponsor: pick.sponsor.name, text: pick.text,
          ...(pick.imageUrl ? { image: pick.imageUrl } : {}), href: `/api/v1/slots/go/${encodeURIComponent(pick.id)}`,
        };
        await count(contracts.SLOT_VIEW_METRIC, pick.id, account);
      } else {
        const house = contracts.houseLine(utcDay(now));
        line = { kind: 'house', id: house.id, text: house.text, cta: house.cta, href: `/api/v1/slots/go/${contracts.houseKey(house.id)}` };
        await count(contracts.SLOT_VIEW_METRIC, contracts.houseKey(house.id), account);
      }
      noStore(reply);
      return reply.send({ line } satisfies contracts.SlotResponse);
    });

    app.get('/api/v1/slots/go/:id', clicks, async (request, reply) => {
      const id = param(request, 'id');
      const account = request.account ?? null;
      noStore(reply);
      // The sponsor never learns which Afterclass page the click came from.
      void reply.header('Referrer-Policy', 'no-referrer');
      const house = contracts.HOUSE_LINES.find((h) => contracts.houseKey(h.id) === id);
      if (house) {
        await count(contracts.SLOT_CLICK_METRIC, id, account);
        return reply.redirect(house.href, 302);
      }
      const row = await repo.sponsors.getPlacement(id);
      // A closed money gate (ADR-0020) serves no sponsor link: 404, as for a draft.
      if (!row || row.status === 'draft' || !(await moneyOpen(platform, 'sponsors'))) return fail(reply, request, 404, 'NOT_FOUND', 'No such link.');
      // Outside its window (or pulled) a stale page's link goes home, uncounted.
      if (contracts.placementState(row, platform.now()) !== 'live') return reply.redirect('/', 302);
      await count(contracts.SLOT_CLICK_METRIC, row.id, account);
      return reply.redirect(row.link, 302);
    });

    // ---- The staff desk: admins only. Moderators cannot. ----

    app.get('/api/v1/staff/sponsors', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const operator = account.role === 'operator';
      const now = platform.now();
      const [list, rows] = await Promise.all([repo.sponsors.listSponsors(), repo.sponsors.listPlacements(operator ? null : account.tenantId, LIST_MAX)]);
      const houseKeys = contracts.HOUSE_LINES.map((h) => contracts.houseKey(h.id));
      const [cards, totals] = await Promise.all([
        repo.accounts.cards(rows.flatMap((r) => [r.createdByUserId, ...(r.reviewedByUserId ? [r.reviewedByUserId] : [])])),
        repo.sponsors.totals([...rows.map((r) => r.id), ...houseKeys]),
      ]);
      const handle = (id: string): string => cards.get(id)?.handle ?? 'former staff';
      noStore(reply);
      return reply.send({
        sponsors: list.map((s) => ({ ...s, category: s.category as contracts.SponsorCategory })),
        placements: rows.map((r) => ({
          id: r.id, sponsor: r.sponsor, campus: r.tenantId, slot: r.slot as contracts.SponsorSlot, event: r.eventSlug, text: r.text, image: r.imageUrl, link: r.link,
          startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), state: contracts.placementState(r, now),
          createdBy: handle(r.createdByUserId), reviewedBy: r.reviewedByUserId ? handle(r.reviewedByUserId) : null, mine: r.createdByUserId === account.userId,
          ...(totals.get(r.id) ?? { views: 0, clicks: 0 }),
        })),
        house: contracts.HOUSE_LINES.map((h) => ({ id: h.id, text: h.text, ...(totals.get(contracts.houseKey(h.id)) ?? { views: 0, clicks: 0 }) })),
        operator,
      } satisfies contracts.StaffSponsorsResponse);
    });

    app.post('/api/v1/staff/sponsors', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const name = cleanText(input['name'], 60)?.replace(/\s+/g, ' ');
      if (!name) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Name the sponsor.');
      const notes = cleanText(input['notes'], 300) ?? '';
      const refused = contracts.sponsorRefusal(input['category'], name, notes);
      if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
      const row = await repo.sponsors.createSponsor({ name, category: input['category'] as string, notes, byUserId: account.userId, tenantId: account.tenantId });
      return reply.status(201).send(row);
    });

    app.post('/api/v1/staff/sponsor-placements', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
      if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a sponsor.');
      const slot = input['slot'];
      if (!contracts.isSponsorSlot(slot)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a slot: the game card or an event.');
      // An admin places on their own campus; only the operator places on another or on every campus.
      let tenantId: string | null = account.tenantId;
      if (account.role === 'operator') {
        const asked = input['campus'];
        tenantId = typeof asked === 'string' && asked ? asked : null;
        if (tenantId && !(await repo.growth.campuses()).some((c) => c.id === tenantId)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'No such campus.');
      }
      let eventSlug: string | null = null;
      if (slot === 'event') {
        eventSlug = cleanText(input['event'], 80);
        if (!tenantId) return fail(reply, request, 422, 'VALIDATION_ERROR', 'An event belongs to one campus: pick the campus.');
        if (!eventSlug || !(await repo.events.bySlug(tenantId, eventSlug))) return fail(reply, request, 422, 'VALIDATION_ERROR', 'No event by that address at this campus.');
      }
      const text = cleanText(input['text'], 140)?.replace(/\s+/g, ' ');
      if (!text || text.length < 3) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Write the line (3 to 140 characters).');
      const link = cleanText(input['link'], 500);
      if (!link || !contracts.isSponsorLink(link)) return fail(reply, request, 422, 'VALIDATION_ERROR', "The link must be the sponsor's https address.");
      const imageUrl = cleanText(input['image'], 100);
      if (imageUrl && !contracts.isCreativePath(imageUrl)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'An image must be a file under /sponsors/ on Afterclass, like /sponsors/name.png.');
      const startsAt = parseWhen(input['startsAt']);
      const endsAt = parseWhen(input['endsAt']);
      if (!startsAt || !endsAt || endsAt <= startsAt) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Give a start and an end after it.');
      if (endsAt <= platform.now()) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That window is already over.');
      const refused = contracts.sponsorRefusal(sponsor.category, sponsor.name, text, link);
      if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
      const row = await repo.sponsors.createPlacement({ sponsorId: sponsor.id, tenantId, slot, eventSlug, text, imageUrl, link, startsAt, endsAt, byUserId: account.userId, actorTenantId: account.tenantId });
      return reply.status(201).send({ id: row.id, state: contracts.placementState(row, platform.now()) });
    });

    app.post('/api/v1/staff/sponsor-placements/:id/approve', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const row = await repo.sponsors.getPlacement(param(request, 'id'));
      if (!row || !mayAct(account, row)) return fail(reply, request, 404, 'NOT_FOUND', 'No placement by that id here.');
      if (row.createdByUserId === account.userId) return fail(reply, request, 409, 'CONFLICT', 'Someone else has to approve what you made.');
      // The banned list may have grown since it was written.
      const refused = contracts.sponsorRefusal(row.sponsor.category, row.sponsor.name, row.text, row.link);
      if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
      const now = platform.now();
      const done = await repo.sponsors.approve({ id: row.id, byUserId: account.userId, actorTenantId: account.tenantId, now });
      if (!done) return fail(reply, request, 409, 'CONFLICT', 'Only a draft whose window is not over can be approved.');
      return reply.send({ state: contracts.placementState(done, now) });
    });

    app.post('/api/v1/staff/sponsor-placements/:id/end', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      const row = await repo.sponsors.getPlacement(param(request, 'id'));
      if (!row || !mayAct(account, row)) return fail(reply, request, 404, 'NOT_FOUND', 'No placement by that id here.');
      const done = await repo.sponsors.end({ id: row.id, byUserId: account.userId, actorTenantId: account.tenantId, reason, now: platform.now() });
      if (!done) return fail(reply, request, 409, 'CONFLICT', 'It has already ended.');
      return reply.send({ state: 'ended' });
    });
  };
}
