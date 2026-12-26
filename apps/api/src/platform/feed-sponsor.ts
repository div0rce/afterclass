// apps/api — sponsored cards in the feed (docs/FEED.md §11, docs/SPONSORS.md §11).
//
//   sponsoredFor(platform, account, spot, now)   the card for one sponsor spot of the reader's campus
//                                                day, or null. Spot 0 is slot 4 of the catch-up; 1, 2,
//                                                ... follow every seventh card of the mix.
//   POST /api/v1/feed/sponsor/:id/seen           the card was on screen: counted as one view, once.
//
// A spot is filled once and stored (`sponsor_shows`), so a reload shows the same card. Which placement
// fills it is `pickSponsor` in @quad/core: a draw in proportion to the shares each shop bought, with
// any sponsor already served twice today left out. Nobody on Afterclass+ is served one, and none is
// served while the sponsors money gate is closed. A tap goes through /api/v1/slots/go/:id and a coupon
// through /api/v1/slots/coupon/:id, the same counted routes a sponsor line uses.
import type { FastifyPluginAsync } from 'fastify';
import { feed as rules, platform as contracts, type art } from '@quad/core';
import type { PlacementRow, SponsorShowRow } from '@quad/db';
import type { Platform } from './platform.js';
import { fail, param, requireAccount } from './http.js';
import { moneyOpen } from './money-gates.js';
import { campusZone } from './streaks.js';

const DAY_MS = 86_400_000;

/** The timed pass: which sponsored card a player was served more than SPONSOR_SHOW_KEEP_DAYS ago is deleted. */
export async function sweepSponsorShows(platform: Platform): Promise<void> {
  await platform.repo.sponsors.purgeShows(new Date(platform.now().getTime() - rules.SPONSOR_SHOW_KEEP_DAYS * DAY_MS));
}

/** Everything about a reader's campus day that decides their sponsored cards, read once per request. */
export interface SponsorDay {
  readonly day: string;
  /** False: this reader is served no sponsored card (Afterclass+, or the gate is closed). */
  readonly open: boolean;
  readonly served: SponsorShowRow[];
  readonly live: readonly PlacementRow[];
}

export async function sponsorDay(platform: Platform, account: { userId: string; tenantId: string }, now: Date): Promise<SponsorDay> {
  const { repo } = platform;
  const day = contracts.localDay(now, campusZone(account.tenantId));
  // Afterclass+ members see none (ADR-0015 rule 6), and a closed money gate serves none (ADR-0020).
  const [plus, gate] = await Promise.all([repo.plus.isPlus(account.userId, now), moneyOpen(platform, 'sponsors')]);
  if (plus || !gate) return { day, open: false, served: [], live: [] };
  const [served, live] = await Promise.all([repo.sponsors.served(account.userId, day), repo.sponsors.live({ slot: 'feed', eventSlug: null, tenantId: account.tenantId, now })]);
  return { day, open: true, served, live };
}

/**
 * The sponsored card for one spot, or null. The spot keeps the placement it was first given; when that
 * placement is no longer live the spot shows nothing, and no other sponsor is moved into it.
 */
export async function sponsoredFor(platform: Platform, account: { userId: string; tenantId: string }, spot: number, state: SponsorDay, now: Date): Promise<rules.SponsoredCard | null> {
  const { repo } = platform;
  if (!state.open) return null;
  let row = state.served.find((s) => s.spot === spot);
  if (!row) {
    const servedToday = new Map<string, number>();
    for (const s of state.served) servedToday.set(s.sponsorId, (servedToday.get(s.sponsorId) ?? 0) + 1);
    const pick = rules.pickSponsor(
      state.live.map((p) => ({ placementId: p.id, sponsorId: p.sponsor.id, weight: p.weight })),
      servedToday,
      rules.spotSeed(account.userId, state.day, spot),
    );
    if (!pick) return null;
    const filled = await repo.sponsors.serve({ userId: account.userId, tenantId: account.tenantId, day: state.day, spot, placementId: pick.placementId, sponsorId: pick.sponsorId, cap: rules.SPONSOR_DAILY_CAP, now });
    if (!filled) return null;
    row = filled;
    // Later spots in this request count it against the day's cap.
    if (!state.served.some((s) => s.id === (row as SponsorShowRow).id)) state.served.push(row);
  }
  const placement = state.live.find((p) => p.id === (row as SponsorShowRow).placementId);
  if (!placement) return null;
  const drop = await repo.drops.liveOf(placement.id, placement.sponsor.id, account.tenantId, now);
  const item = drop && drop.tenantId === account.tenantId ? await repo.economy.getItem(drop.itemId) : null;
  return {
    id: row.id, kind: 'sponsor', spot, sponsor: placement.sponsor.name, look: contracts.shopLook(placement.sponsor.name, placement.sponsor), text: placement.text, image: placement.imageUrl,
    href: `/api/v1/slots/go/${encodeURIComponent(placement.id)}`,
    coupon: placement.coupon ? { placementId: placement.id, offer: contracts.dealText(placement.coupon, placement.couponMinCents) } : null,
    drop: drop && drop.tenantId === account.tenantId ? { name: drop.name, place: drop.place, item: item ? { name: item.name, art: item.art as art.ItemArt } : null } : null,
  };
}

export function makeFeedSponsorRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const write = { preHandler: platform.limit('feed-sponsor-seen', 120, 60) };

  return async (app) => {
    // Half the card was on screen for a second. The view is counted here, not when the card was sent,
    // so a card loaded ahead and never reached is not a view. Only the reader it was served to can mark it.
    app.post('/api/v1/feed/sponsor/:id/seen', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const done = await repo.sponsors.seen({ id: param(request, 'id'), userId: account.userId, day: contracts.localDay(now, campusZone(account.tenantId)), now });
      if (!done) return fail(reply, request, 404, 'NOT_FOUND', 'No such card.');
      return reply.status(204).send();
    });
  };
}
