// apps/api — the slot book (ADR-0043, docs/SPONSORS.md §18): next week's extra feed shares, sold to the
// shops that bid the most. Shut until a campus has SLOT_BOOK_SHOPS paying shops.
//
//   GET  /api/v1/staff/slot-book         next week's book as it stands, and the week running now
//   POST /api/v1/staff/slot-book         { shares, least } put next week on sale (once)
//   PUT  /api/v1/staff/slot-book/bids    { sponsorId, shares, cents } a shop's bid; 0 shares takes it back
//
// It names who won and what they owe. The placement and its invoice are made as any other, with a second
// admin's approval: nothing here shows a card or charges anyone.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { feed, platform as contracts } from '@quad/core';
import type { SlotLog } from '@quad/db';
import type { Platform } from './platform.js';
import { body, campusMidnight, fail, noStore, requireStaff, weekStart } from './http.js';
import { campusZone } from './streaks.js';

const WEEK_MS = 7 * 86_400_000;

function weekView(day: Date, tenantId: string, log: SlotLog | null): feed.SlotWeek | null {
  if (!log) return null;
  const book = feed.slotBook(log.bids);
  const got = new Map(feed.fillSlots(book, log.shares, log.least).map((f) => [f.sponsorId, f.shares]));
  const names = new Map(log.bids.map((b) => [b.sponsorId, b.name]));
  return {
    week: day.toISOString().slice(0, 10), closesAt: campusMidnight(day, campusZone(tenantId)).toISOString(), shares: log.shares, least: log.least,
    lines: book.map((b) => {
      const gets = got.get(b.sponsorId) ?? 0;
      return { sponsor: { id: b.sponsorId, name: names.get(b.sponsorId) ?? '' }, shares: b.shares, cents: b.cents, gets, pays: gets * b.cents };
    }),
  };
}

const whole = (raw: unknown, min: number, max: number): number | null => (typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max ? raw : null);

export function makeSlotRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  const view = async (tenantId: string, now: Date): Promise<feed.SlotBookResponse> => {
    const monday = weekStart(now, campusZone(tenantId));
    const next = new Date(monday.getTime() + WEEK_MS);
    const day = (d: Date): string => d.toISOString().slice(0, 10);
    const [paying, coming, running] = await Promise.all([repo.costs.paying(now, tenantId), repo.slots.week(tenantId, day(next)), repo.slots.week(tenantId, day(monday))]);
    return { open: paying >= feed.SLOT_BOOK_SHOPS, paying, nextWeek: day(next), next: weekView(next, tenantId, coming), running: weekView(monday, tenantId, running) };
  };

  /** The admin and the book as it stands, or an answer already sent: shut, or not theirs. */
  const seller = async (request: FastifyRequest, reply: FastifyReply): Promise<{ account: NonNullable<ReturnType<typeof requireStaff>>; now: Date; book: feed.SlotBookResponse } | null> => {
    const account = requireStaff(request, reply, 'admin');
    if (!account) return null;
    const now = platform.now();
    const book = await view(account.tenantId, now);
    if (book.open) return { account, now, book };
    fail(reply, request, 409, 'CONFLICT', `The slot book opens at ${feed.SLOT_BOOK_SHOPS} paying shops. This campus has ${book.paying}.`);
    return null;
  };

  return async (app) => {
    app.get('/api/v1/staff/slot-book', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      noStore(reply);
      return reply.send(await view(account.tenantId, platform.now()));
    });

    app.post('/api/v1/staff/slot-book', act, async (request, reply) => {
      const s = await seller(request, reply);
      if (!s) return reply;
      const input = body(request);
      const shares = whole(input['shares'], 1, feed.SLOT_SHARES_MAX);
      const least = whole(input['least'], 1, feed.SLOT_CENTS_MAX);
      if (shares === null || least === null) return fail(reply, request, 422, 'VALIDATION_ERROR', `Give 1 to ${feed.SLOT_SHARES_MAX} shares and the least one can go for.`);
      const made = await repo.slots.sell({ tenantId: s.account.tenantId, week: s.book.nextWeek, shares, cents: least, byUserId: s.account.userId, at: s.now });
      if (!made) return fail(reply, request, 409, 'CONFLICT', 'That week is already on sale.');
      noStore(reply);
      return reply.status(201).send(await view(s.account.tenantId, s.now));
    });

    app.put('/api/v1/staff/slot-book/bids', act, async (request, reply) => {
      const s = await seller(request, reply);
      if (!s) return reply;
      if (!s.book.next) return fail(reply, request, 409, 'CONFLICT', 'Next week is not on sale yet.');
      const input = body(request);
      const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
      if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a shop.');
      const shares = whole(input['shares'], 0, contracts.FEED_WEIGHT_MAX);
      const cents = whole(input['cents'], s.book.next.least, feed.SLOT_CENTS_MAX);
      if (shares === null) return fail(reply, request, 422, 'VALIDATION_ERROR', `A shop can ask for 1 to ${contracts.FEED_WEIGHT_MAX} shares.`);
      if (cents === null) return fail(reply, request, 422, 'VALIDATION_ERROR', `The least a share goes for is ${contracts.invoiceMoney(s.book.next.least)}.`);
      await repo.slots.bid({ tenantId: s.account.tenantId, week: s.book.nextWeek, sponsorId: sponsor.id, label: sponsor.name, shares, cents, byUserId: s.account.userId, at: s.now });
      noStore(reply);
      return reply.send(await view(s.account.tenantId, s.now));
    });
  };
}
