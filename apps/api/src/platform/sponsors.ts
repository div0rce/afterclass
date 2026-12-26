// apps/api — sponsor and house slots (docs/SPONSORS.md).
//
//   POST /api/v1/slots/:slot            the line for a slot (`game`, or `event` with { event: slug }):
//                                       a live approved sponsor placement, else a house line. Counted
//                                       as one view for that line, on the day, at the viewer's campus.
//   GET  /api/v1/slots/go/:id           a click: counted, then a 302 to the sponsor's link (or the
//                                       house line's page). Never a link a client sent.
//   /api/v1/staff/sponsors...           admins make sponsors and placements; a second admin approves.
//   POST /api/v1/slots/coupon/:id       a signed-in player takes a live placement's deal.
//   GET  /api/v1/coupons                the player's own deals.
//   POST /api/v1/coupons/:id/activate   the player uses one: live on their screen for the cashier.
//   GET  /api/v1/coupons/:id/screen     whether a screen is still the one showing it.
//   POST /api/v1/staff/sponsors/:id/deal  how often a player may use the shop's deal.
//   GET  /api/v1/staff/sponsor-report   admins: per sponsor per month, from the day counters (or CSV).
//   POST /api/v1/staff/sponsor-invoices            admins bill a shop: Stripe makes and sends the invoice.
//   POST /api/v1/staff/sponsor-invoices/:id/send   try again when Stripe did not answer the first time.
//   POST /api/v1/staff/sponsor-invoices/:id/void   call off an invoice that was never paid.
//
// A placement billed by invoice serves nothing until Stripe's signed event says the invoice is paid
// (the webhook in plus.ts hands it to `handleSponsorInvoiceEvent` here). No route here can mark one paid.
//
// Counts are aggregate day counts (daily_counters), each on the calendar day at the campus it is
// counted at (UTC when signed out). No viewer, IP or device is stored, and a signed-in load-test
// account adds nothing.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { CouponRow, DealUseRow, InvoiceRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, requireAccount, requireStaff } from './http.js';
import { moneyOpen } from './money-gates.js';
import { campusZone } from './streaks.js';
import { StripeError } from './stripe.js';
import { planSales, staffPlans } from './sponsor-plans.js';

const utcDay = (at: Date): string => at.toISOString().slice(0, 10);
/** The calendar day at a campus ('' — signed out — is UTC). Every sponsor count is filed under it. */
export const campusDay = (at: Date, tenantId: string): string => contracts.localDay(at, campusZone(tenantId));
const LIST_MAX = 200;
const DAY_MS = 86_400_000;
const REPORT_MONTHS = 12;
const REPORT_MONTHS_MAX = 36;

/** What decides a player's deals: their uses so far, Afterclass+, and whether the sponsors money gate is open. */
interface Holder {
  readonly uses: readonly DealUseRow[];
  readonly member: boolean;
  readonly open: boolean;
  readonly now: Date;
}

/** One use of a deal: its period, and where it stands. */
const standing = (r: CouponRow, { uses, member, open, now }: Holder): { day: string; period: string; every: contracts.MemberDealEvery; state: contracts.DealState; active: DealUseRow | null } => {
  const day = campusDay(now, r.tenantId);
  const every = contracts.dealEveryFor(member, r.every, r.everyPlus);
  const period = contracts.dealPeriod(every, day, r.placement.id, now);
  const live = open && contracts.placementState(r.placement, now) === 'live';
  const state = contracts.dealState({ codeId: r.id, sponsorId: r.placement.sponsor.id, period, live, useBy: contracts.couponRedeemBy(r.placement.endsAt) }, uses, now);
  return { day, period, every, state, active: uses.find((u) => u.codeId === r.id && u.activeUntil > now) ?? null };
};

const couponView = (r: CouponRow, holder: Holder): contracts.PlayerCoupon => {
  const { day, every, state, active } = standing(r, holder);
  const { now } = holder;
  return {
    id: r.id, sponsor: r.placement.sponsor.name, offer: r.placement.coupon ?? '', minCents: r.placement.couponMinCents, look: contracts.shopLook(r.placement.sponsor.name, r.placement.sponsor), every, state,
    claimedAt: r.claimedAt.toISOString(), redeemBy: contracts.couponRedeemBy(r.placement.endsAt).toISOString(),
    activeMs: active ? active.activeUntil.getTime() - now.getTime() : 0, againOn: state === 'used' || state === 'active' ? contracts.dealAgain(every, day) : null,
  };
};

const invoiceBrief = (b: InvoiceRow): NonNullable<contracts.StaffPlacement['invoice']> => ({ id: b.id, status: b.status, amountCents: b.amountCents, paidAt: b.paidAt?.toISOString() ?? null });

const invoiceView = (b: InvoiceRow, createdBy: string): contracts.StaffInvoice => ({
  id: b.id, sponsor: { id: b.sponsor.id, name: b.sponsor.name }, amountCents: b.amountCents, memo: b.memo, dueDays: b.dueDays, status: b.status, url: b.hostedUrl,
  placements: b.placements.map((p) => p.id), createdBy, createdAt: b.createdAt.toISOString(), sentAt: b.sentAt?.toISOString() ?? null, paidAt: b.paidAt?.toISOString() ?? null,
});

/** The first day of the month `months - 1` months before `now`'s UTC month: a report's first day. */
export function reportSince(now: Date, months: number): string {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  return first.toISOString().slice(0, 10);
}

/**
 * The listener's timed pass (with the event steps): delete the codes of placements whose booked window
 * closed more than COUPON_REDEEM_DAYS + COUPON_KEEP_DAYS ago (PRIVACY.md §5). The counts stay.
 */
export async function purgeCoupons(platform: Platform): Promise<void> {
  await platform.repo.sponsors.purgeCodes(new Date(platform.now().getTime() - (contracts.COUPON_REDEEM_DAYS + contracts.COUPON_KEEP_DAYS) * DAY_MS));
}

/**
 * Whether a shop can be invoiced now, and if not, the one thing missing. Stripe must be configured,
 * and the owner must have set how sales tax is handled: with neither written down no invoice is made.
 */
export function billingOpen(platform: Platform): { open: boolean; why: string | null } {
  if (!platform.payments) return { open: false, why: 'Stripe is not set up on this server.' };
  if (!platform.payments.sponsorTax) return { open: false, why: 'Sales tax on sponsor invoices has not been decided (STRIPE_SPONSOR_INVOICE_TAX).' };
  return { open: true, why: null };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Is this Stripe event about a shop's invoice? Ours carry our invoice id in their metadata. */
export function isSponsorInvoiceEvent(type: string, object: Record<string, unknown>): boolean {
  return type.startsWith('invoice.') && isRecord(object['metadata']) && typeof object['metadata']['sponsor_invoice_id'] === 'string';
}

/**
 * A signed event about a shop's invoice (docs/SPONSORS.md §12.3). The invoice is read fresh from
 * Stripe and stored as Stripe has it; paid there is the only thing that sets a placement's paid_at.
 * A StripeError leaves nothing recorded, so the webhook answers 503 and Stripe sends it again.
 */
export async function handleSponsorInvoiceEvent(platform: Platform, event: { id: string; type: string; object: Record<string, unknown> }, now: Date): Promise<void> {
  const stripe = platform.payments?.stripe;
  const stripeId = typeof event.object['id'] === 'string' ? event.object['id'] : null;
  if (!stripe || !stripeId) return;
  const outcome = await platform.repo.sponsors.syncInvoice(stripeId, () => stripe.getInvoice(stripeId), { id: event.id, type: event.type }, now);
  if (outcome === 'unknown') platform.warn(`sponsors: ${event.type} names an invoice that is not on record here`, null);
}

/** May this staff account act on this placement? Admins on their campus's own; the operator on any. */
const mayAct = (account: { role: string; tenantId: string }, row: { tenantId: string | null }): boolean => account.role === 'operator' || row.tenantId === account.tenantId;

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
  const claims = { preHandler: platform.limit('coupon-claims', 30, 3600) };
  const activations = { preHandler: platform.limit('coupon-activations', 60, 3600) };
  // An open screen asks every ten seconds whether it is still the one: 180 in its half hour, and room for a few.
  const screens = { preHandler: platform.limit('coupon-screens', 900, 3600) };

  const holderOf = async (userId: string, now: Date): Promise<Holder> => {
    const [uses, member, open] = await Promise.all([repo.sponsors.usesOf(userId), repo.plus.isPlus(userId, now), moneyOpen(platform, 'sponsors')]);
    return { uses, member, open, now };
  };

  const count = async (metric: string, key: string, account: { userId: string; tenantId: string } | null): Promise<void> => {
    try {
      const tenantId = account?.tenantId ?? '';
      await repo.sponsors.count({ day: campusDay(platform.now(), tenantId), tenantId, metric, key, userId: account?.userId ?? null });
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
      // Whether an Afterclass+ member sees a sponsor line is SPONSOR_LINES_FOR_SUBSCRIBERS in @quad/core.
      // A closed money gate (ADR-0020) shows house lines only.
      const subscriber = contracts.SPONSOR_LINES_FOR_SUBSCRIBERS === 'hide' && account !== null && (await repo.plus.isPlus(account.userId, now));
      const sponsored = contracts.showsSponsorLines({ subscriber }) && (await moneyOpen(platform, 'sponsors'))
        ? await repo.sponsors.live({ slot, eventSlug, tenantId: account?.tenantId ?? null, now })
        : [];
      // Two sponsors booked into one slot at once share it, one view at a time.
      const pick = sponsored[Math.floor(Math.random() * sponsored.length)];
      let line: contracts.SlotLine;
      if (pick) {
        line = {
          kind: 'sponsor', id: pick.id, sponsor: pick.sponsor.name, text: pick.text,
          ...(pick.imageUrl ? { image: pick.imageUrl } : {}), href: `/api/v1/slots/go/${encodeURIComponent(pick.id)}`,
          ...(pick.coupon ? { coupon: contracts.dealText(pick.coupon, pick.couponMinCents) } : {}),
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
      const [list, rows, bills] = await Promise.all([
        repo.sponsors.listSponsors(), repo.sponsors.listPlacements(operator ? null : account.tenantId, LIST_MAX), repo.sponsors.listInvoices(operator ? null : account.tenantId, LIST_MAX),
      ]);
      const billOf = new Map(bills.map((b) => [b.id, b]));
      const houseKeys = contracts.HOUSE_LINES.map((h) => contracts.houseKey(h.id));
      const [cards, totals] = await Promise.all([
        repo.accounts.cards([...rows.flatMap((r) => [r.createdByUserId, ...(r.reviewedByUserId ? [r.reviewedByUserId] : [])]), ...bills.map((b) => b.createdByUserId)]),
        repo.sponsors.totals([...rows.map((r) => r.id), ...houseKeys]),
      ]);
      const handle = (id: string): string => cards.get(id)?.handle ?? 'former staff';
      noStore(reply);
      return reply.send({
        sponsors: list.map((s) => ({ id: s.id, name: s.name, notes: s.notes, category: s.category as contracts.SponsorCategory, look: contracts.shopLook(s.name, s), every: s.dealEvery as contracts.DealEvery, everyPlus: s.dealEveryPlus as contracts.MemberDealEvery, lookSet: Boolean(s.artKind || s.artColor || s.logoUrl) })),
        placements: rows.map((r) => ({
          id: r.id, sponsor: { id: r.sponsor.id, name: r.sponsor.name, category: r.sponsor.category }, campus: r.tenantId, slot: r.slot as contracts.PlacementSlot, event: r.eventSlug, text: r.text, image: r.imageUrl, link: r.link,
          startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), state: contracts.placementState(r, now),
          createdBy: handle(r.createdByUserId), reviewedBy: r.reviewedByUserId ? handle(r.reviewedByUserId) : null, mine: r.createdByUserId === account.userId,
          coupon: r.coupon, couponMinCents: r.couponMinCents, weight: r.weight, billing: r.billing,
          invoice: r.invoiceId && billOf.has(r.invoiceId) ? invoiceBrief(billOf.get(r.invoiceId) as InvoiceRow) : null,
          ...(totals.get(r.id) ?? { views: 0, clicks: 0, claimed: 0, redeemed: 0 }),
        })),
        house: contracts.HOUSE_LINES.map((h) => {
          const t = totals.get(contracts.houseKey(h.id));
          return { id: h.id, text: h.text, views: t?.views ?? 0, clicks: t?.clicks ?? 0 };
        }),
        operator,
        invoices: bills.map((b) => invoiceView(b, handle(b.createdByUserId))),
        billing: billingOpen(platform),
        plans: await staffPlans(platform, operator ? null : account.tenantId, now),
        planSales: await planSales(platform),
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

    // How a shop is drawn wherever it shows: what its keeper holds, its color, its logo (a file of ours).
    app.post('/api/v1/staff/sponsors/:id/look', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const kind = input['kind'] ?? null;
      const color = input['color'] ?? null;
      const logo = cleanText(input['logo'], 100) ?? null;
      if (kind !== null && !contracts.isShopArtKind(kind)) return fail(reply, request, 422, 'VALIDATION_ERROR', `Pick what the shop sells: ${contracts.SHOP_ART_KINDS.join(', ')}.`);
      if (color !== null && !contracts.isShopColor(color)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A color is six hex digits, like #ff7a1a.');
      if (logo && !contracts.isCreativePath(logo)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A logo must be a file under /sponsors/ on Afterclass, like /sponsors/name.png.');
      const row = await repo.sponsors.setLook({ id: param(request, 'id'), artKind: kind, artColor: color === null ? null : color.toLowerCase(), logoUrl: logo, byUserId: account.userId, tenantId: account.tenantId });
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', 'No sponsor by that id.');
      return reply.send({ look: contracts.shopLook(row.name, row) } satisfies { look: contracts.ShopLook });
    });

    // How often one player may use the shop's deal: its owner decides, staff write it down.
    app.post('/api/v1/staff/sponsors/:id/deal', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const every = body(request)['every'];
      if (!contracts.isDealEvery(every)) return fail(reply, request, 422, 'VALIDATION_ERROR', `Say how often: ${contracts.DEAL_EVERY.join(', ')}.`);
      const everyPlus = body(request)['everyPlus'] ?? 'any';
      if (!contracts.isMemberDealEvery(everyPlus)) return fail(reply, request, 422, 'VALIDATION_ERROR', `Say how often for a member: ${contracts.MEMBER_DEAL_EVERY.join(', ')}.`);
      const row = await repo.sponsors.setDealEvery({ id: param(request, 'id'), every, everyPlus, byUserId: account.userId, tenantId: account.tenantId });
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', 'No sponsor by that id.');
      return reply.send({ every, everyPlus } satisfies Pick<contracts.StaffSponsor, 'every' | 'everyPlus'>);
    });

    app.post('/api/v1/staff/sponsor-placements', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
      if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a sponsor.');
      const slot = input['slot'];
      if (!contracts.isPlacementSlot(slot)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a slot: the game card, an event or the feed.');
      // A feed card's shares: what the shop bought of the rotation. A line has no rotation to share.
      const weight = input['weight'] === undefined || input['weight'] === null ? 1 : input['weight'];
      if (typeof weight !== 'number' || !Number.isInteger(weight) || weight < 1 || weight > contracts.FEED_WEIGHT_MAX || (slot !== 'feed' && weight !== 1)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `Shares are a whole number from 1 to ${contracts.FEED_WEIGHT_MAX}, for a feed card only.`);
      }
      const billing = input['billing'] === undefined ? 'free' : input['billing'];
      if (!contracts.isPlacementBilling(billing)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Billing is "free", "invoice" or "plan".');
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
      // Collapse spaces before the length check, so a long offer is refused, never cut short.
      const coupon = cleanText(input['coupon'], 1000)?.replace(/\s+/g, ' ') ?? null;
      if (coupon !== null && (coupon.length < 3 || coupon.length > contracts.COUPON_OFFER_MAX)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `Write the coupon offer in 3 to ${contracts.COUPON_OFFER_MAX} characters, or leave it empty.`);
      }
      // Every new deal has one: the owner picks the amount.
      const couponMinCents = input['couponMinCents'] ?? null;
      if (coupon === null ? couponMinCents !== null : !contracts.isDealMinimum(couponMinCents)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'A deal needs its minimum order, from $1 to $500.');
      }
      const refused = contracts.sponsorRefusal(sponsor.category, sponsor.name, text, link, ...(coupon ? [coupon] : []));
      if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
      const row = await repo.sponsors.createPlacement({ sponsorId: sponsor.id, tenantId, slot, eventSlug, text, imageUrl, link, startsAt, endsAt, coupon, couponMinCents: contracts.isDealMinimum(couponMinCents) ? couponMinCents : null, weight, billing, byUserId: account.userId, actorTenantId: account.tenantId });
      return reply.status(201).send({ id: row.id, state: contracts.placementState(row, platform.now()) });
    });

    app.post('/api/v1/staff/sponsor-placements/:id/approve', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const row = await repo.sponsors.getPlacement(param(request, 'id'));
      if (!row || !mayAct(account, row)) return fail(reply, request, 404, 'NOT_FOUND', 'No placement by that id here.');
      if (row.createdByUserId === account.userId) return fail(reply, request, 409, 'CONFLICT', 'Someone else has to approve what you made.');
      // The banned list may have grown since it was written.
      const refused = contracts.sponsorRefusal(row.sponsor.category, row.sponsor.name, row.text, row.link, ...(row.coupon ? [row.coupon] : []));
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

    // ---- Coupons (docs/SPONSORS.md §9) ----

    app.post('/api/v1/slots/coupon/:id', claims, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const row = await repo.sponsors.getPlacement(param(request, 'id'));
      // Only a live placement this player could be shown, with an offer.
      const seen = row !== null && (row.tenantId === null || row.tenantId === account.tenantId);
      if (!row || !seen || !row.coupon || contracts.placementState(row, now) !== 'live' || !(await moneyOpen(platform, 'sponsors'))) return fail(reply, request, 404, 'NOT_FOUND', 'No offer to claim here right now.');
      const claimed = await repo.sponsors.claim({ placementId: row.id, userId: account.userId, tenantId: account.tenantId, day: campusDay(now, account.tenantId), now });
      noStore(reply);
      return reply.status(claimed.created ? 201 : 200).send(couponView(claimed.row, await holderOf(account.userId, now)));
    });

    app.get('/api/v1/coupons', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const [rows, holder] = await Promise.all([repo.sponsors.codesOf(account.userId), holderOf(account.userId, platform.now())]);
      noStore(reply);
      return reply.send({ coupons: rows.map((r) => couponView(r, holder)) } satisfies contracts.CouponsResponse);
    });

    // The player uses their own deal: from now it is live on one screen, for the cashier, until its end.
    // A second call while it is live is the same use, moved to the screen that asks.
    app.post('/api/v1/coupons/:id/activate', activations, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const screen = body(request)['screen'];
      if (!contracts.isScreenId(screen)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which screen: { screen }.');
      const row = await repo.sponsors.codeOf(param(request, 'id'), account.userId);
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', 'No such deal of yours.');
      const now = platform.now();
      const { day, period, state } = standing(row, await holderOf(account.userId, now));
      noStore(reply);
      if (state === 'over') return fail(reply, request, 409, 'CONFLICT', 'This deal is over.');
      const outcome = state === 'used' ? 'used' : await repo.sponsors.activate({
        id: row.id, userId: account.userId, tenantId: row.tenantId, sponsorId: row.placement.sponsor.id, placementId: row.placement.id, period, screen, now,
        until: new Date(now.getTime() + contracts.DEAL_ACTIVE_MINUTES * 60_000), day,
      });
      if (outcome === 'busy') return fail(reply, request, 409, 'CONFLICT', 'Another deal of yours is on. Start this one when it ends.');
      if (outcome === 'used') return fail(reply, request, 409, 'CONFLICT', 'You have used this deal.');
      const coupon = couponView(row, await holderOf(account.userId, now));
      return reply.status(outcome === 'started' ? 201 : 200).send({ started: outcome === 'started', coupon } satisfies contracts.ActivateResponse);
    });

    app.get('/api/v1/coupons/:id/screen', screens, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const row = await repo.sponsors.codeOf(param(request, 'id'), account.userId);
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', 'No such deal of yours.');
      const now = platform.now();
      const active = (await repo.sponsors.usesOf(account.userId)).find((u) => u.codeId === row.id && u.activeUntil > now);
      noStore(reply);
      return reply.send({ here: active !== undefined && active.screen === ((request.query ?? {}) as Record<string, unknown>)['screen'], activeMs: active ? active.activeUntil.getTime() - now.getTime() : 0 } satisfies contracts.ScreenResponse);
    });

    // ---- Billing a shop (docs/SPONSORS.md §12) ----

    /** Make the invoice at Stripe and send it. Every step carries a key built from our invoice id, so a retry never makes a second one. */
    const sendInvoice = async (row: InvoiceRow, customerId: string): Promise<InvoiceRow> => {
      const payments = platform.payments;
      if (!payments?.sponsorTax) throw new StripeError(503);
      const made = await payments.stripe.createInvoice({
        customerId, ref: row.id, amountCents: row.amountCents, currency: row.currency, description: row.memo, dueDays: row.dueDays,
        footer: contracts.INVOICE_TERMS, tax: payments.sponsorTax, ...(row.stripeInvoiceId ? { stripeInvoiceId: row.stripeInvoiceId } : {}), onCreated: async (stripeInvoiceId) => {
          // Discarded while Stripe made the draft: the draft is deleted and nothing is finalized or sent.
          if (await repo.sponsors.invoiceAtStripe(row.id, stripeInvoiceId)) return;
          await payments.stripe.cancelInvoice(stripeInvoiceId);
          throw new StripeError(409);
        },
      });
      await repo.sponsors.invoiceSent({ id: row.id, stripeInvoiceId: made.id, hostedUrl: made.hostedUrl, now: platform.now() });
      return (await repo.sponsors.getInvoice(row.id)) ?? row;
    };

    app.post('/api/v1/staff/sponsor-invoices', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const open = billingOpen(platform);
      const payments = platform.payments;
      if (!open.open || !payments) return fail(reply, request, 503, 'INTERNAL', open.why ?? 'Billing is not open.');
      const input = body(request);
      const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
      if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a sponsor.');
      const ids = Array.isArray(input['placementIds']) ? [...new Set(input['placementIds'].filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64))] : [];
      if (ids.length === 0 || ids.length > contracts.INVOICE_PLACEMENTS_MAX || ids.length !== (Array.isArray(input['placementIds']) ? input['placementIds'].length : 0)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `Name the placements this invoice pays for (1 to ${contracts.INVOICE_PLACEMENTS_MAX}).`);
      }
      const rows = await Promise.all(ids.map((id) => repo.sponsors.getPlacement(id)));
      // Every placement is this sponsor's, one this admin may act on, and all on one campus (or all on every campus).
      const first = rows[0];
      if (!first || rows.some((r) => !r || r.sponsor.id !== sponsor.id || !mayAct(account, r) || r.tenantId !== first.tenantId)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'Every placement must be this sponsor\'s, at one campus you run.');
      }
      const amountCents = contracts.readInvoiceCents(input['amount']);
      if (amountCents === null) return fail(reply, request, 422, 'VALIDATION_ERROR', 'The amount is dollars from $1 to $100,000, like 249 or 249.50.');
      const dueDays = input['dueDays'] === undefined ? contracts.INVOICE_DUE_DAYS : input['dueDays'];
      if (typeof dueDays !== 'number' || !Number.isInteger(dueDays) || dueDays < 1 || dueDays > contracts.INVOICE_DUE_DAYS_MAX) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `Days to pay is a whole number from 1 to ${contracts.INVOICE_DUE_DAYS_MAX}.`);
      }
      const memo = cleanText(input['memo'], contracts.INVOICE_MEMO_MAX)?.replace(/\s+/g, ' ') ?? `Afterclass sponsorship: ${sponsor.name}`;
      const refused = contracts.sponsorRefusal(sponsor.category, sponsor.name, memo);
      if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
      // The shop's billing address goes to Stripe and is not stored here. It is needed once, for the first invoice.
      const email = input['email'] === undefined || input['email'] === '' ? null : contracts.readBillingEmail(input['email']);
      if (input['email'] !== undefined && input['email'] !== '' && !email) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That is not an email address.');
      let customerId = await repo.sponsors.customerOf(sponsor.id);
      if (!customerId && !email) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Give the email the shop wants its invoice sent to.');
      // A shop has one billing address, shared by every campus that bills it. Once set, only the operator changes it.
      if (customerId && email && account.role !== 'operator') return fail(reply, request, 403, 'FORBIDDEN', 'This shop already has a billing address. The operator changes it.');
      try {
        if (!customerId && email) {
          customerId = (await payments.stripe.createCustomer({ ref: sponsor.id, name: sponsor.name, email })).id;
          await repo.sponsors.setCustomer(sponsor.id, customerId);
        } else if (customerId && email) {
          await payments.stripe.updateCustomer(customerId, { name: sponsor.name, email });
        }
      } catch (err) {
        if (err instanceof StripeError) return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing was sent; try again.');
        throw err;
      }
      const row = await repo.sponsors.createInvoice({
        sponsorId: sponsor.id, tenantId: first.tenantId, placementIds: ids, amountCents, memo, dueDays, byUserId: account.userId, actorTenantId: account.tenantId, now: platform.now(),
      });
      if (!row) return fail(reply, request, 409, 'CONFLICT', 'A placement here is not billed by invoice, is over, or is already on an invoice.');
      const handle = (await repo.accounts.cards([account.userId])).get(account.userId)?.handle ?? 'staff';
      try {
        const sent = await sendInvoice(row, customerId as string);
        return reply.status(201).send({ invoice: invoiceView(sent, handle) } satisfies contracts.InvoiceResponse);
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        const kept = await repo.sponsors.getInvoice(row.id);
        if (!kept) return fail(reply, request, 409, 'CONFLICT', 'It was discarded before it was sent. Nothing went to the shop.');
        // The invoice is on record as not sent. Staff send it again, or discard it.
        platform.warn('sponsors: Stripe did not take an invoice; it is kept as not sent', err);
        return reply.status(202).send({ invoice: invoiceView(kept, handle) } satisfies contracts.InvoiceResponse);
      }
    });

    app.post('/api/v1/staff/sponsor-invoices/:id/send', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      if (!billingOpen(platform).open) return fail(reply, request, 503, 'INTERNAL', billingOpen(platform).why ?? 'Billing is not open.');
      const row = await repo.sponsors.getInvoice(param(request, 'id'));
      if (!row || !mayAct(account, row)) return fail(reply, request, 404, 'NOT_FOUND', 'No invoice by that id here.');
      if (row.status !== 'creating') return fail(reply, request, 409, 'CONFLICT', 'It has already been sent.');
      if (!row.sponsor.stripeCustomerId) return fail(reply, request, 409, 'CONFLICT', 'This shop has no billing address at Stripe. Discard the invoice and make it again with one.');
      const handle = (await repo.accounts.cards([row.createdByUserId])).get(row.createdByUserId)?.handle ?? 'former staff';
      try {
        return reply.send({ invoice: invoiceView(await sendInvoice(row, row.sponsor.stripeCustomerId), handle) } satisfies contracts.InvoiceResponse);
      } catch (err) {
        if (err instanceof StripeError && !(await repo.sponsors.getInvoice(row.id))) return fail(reply, request, 409, 'CONFLICT', 'It was discarded before it was sent. Nothing went to the shop.');
        if (err instanceof StripeError) return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing more was sent; try again.');
        throw err;
      }
    });

    app.post('/api/v1/staff/sponsor-invoices/:id/void', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      const row = await repo.sponsors.getInvoice(param(request, 'id'));
      if (!row || !mayAct(account, row)) return fail(reply, request, 404, 'NOT_FOUND', 'No invoice by that id here.');
      if (row.status !== 'creating' && row.status !== 'open' && row.status !== 'uncollectible') return fail(reply, request, 409, 'CONFLICT', row.status === 'paid' ? 'It is paid. A refund is made in Stripe.' : 'It is already void.');
      // Stripe first: an invoice the shop can still pay is never left behind a row that says void.
      if (row.stripeInvoiceId) {
        const stripe = platform.payments?.stripe;
        if (!stripe) return fail(reply, request, 503, 'INTERNAL', 'Stripe is not set up on this server.');
        try {
          const at = await stripe.cancelInvoice(row.stripeInvoiceId);
          if (at?.status === 'paid') return fail(reply, request, 409, 'CONFLICT', 'Stripe says it was just paid. A refund is made in Stripe.');
        } catch (err) {
          if (err instanceof StripeError) return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing changed; try again.');
          throw err;
        }
      }
      const done = await repo.sponsors.voidInvoice({ id: row.id, stripeInvoiceId: row.stripeInvoiceId, byUserId: account.userId, actorTenantId: account.tenantId, reason });
      if (!done) return fail(reply, request, 409, 'CONFLICT', 'It changed while you were looking. Load the page again.');
      return reply.send({ state: done });
    });

    app.get('/api/v1/staff/sponsor-report', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const query = (request.query ?? {}) as Record<string, unknown>;
      const asked = Number(query['months'] ?? REPORT_MONTHS);
      const months = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), REPORT_MONTHS_MAX) : REPORT_MONTHS;
      const since = reportSince(platform.now(), months);
      const campus = account.role === 'operator' ? null : account.tenantId;
      const [rows, sold] = await Promise.all([repo.sponsors.monthly(since, campus), repo.registers.sales({ since, tenantId: campus, sponsorId: null })]);
      const out = contracts.withSales(
        rows.map((r) => ({
          month: r.month, sponsor: { id: r.sponsorId, name: r.sponsorName }, views: r.views, clicks: r.clicks, claimed: r.claimed, redeemed: r.redeemed, visits: r.visits, repeats: r.repeats, sales: null,
        })),
        sold,
      );
      noStore(reply);
      if (query['format'] === 'csv') {
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="sponsor-report-${since.slice(0, 7)}.csv"`)
          .send(contracts.sponsorReportCsv(out));
      }
      return reply.send({ since, rows: out } satisfies contracts.SponsorReportResponse);
    });
  };
}
