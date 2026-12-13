// apps/api — the homepage "what next" card, the first loop on the decision contract (ADR-0021).
//
//   POST /api/v1/next              observe the signed-in player, decide with the baseline policy, store
//                                  the decision and deliver it with its id. NO_ACTION comes back as
//                                  `card: null` (the page shows nothing), with an id like any other.
//                                  Body `{ quad: false }`: the page has no Quad link, so no Quad card.
//                                  Body `{ slot: true }`: the page already shows the slot's sponsor line, so no sponsor card.
//   POST /api/v1/next/:id/acted    the player followed the card: the decision's outcome is `acted`, once,
//                                  only their own and only within 24 hours of delivery.
//
// The listener's timed pass (with the event steps) runs `sweepDecisions`: every decision still open after
// 24 hours is closed with an explicit `none`, and decisions are deleted DECISION_KEEP_DAYS after delivery.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type domain } from '@quad/core';
import { campusOffers } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { Platform } from './platform.js';
import { body, fail, noStore, param, requireAccount } from './http.js';
import { moneyOpen } from './money-gates.js';
import { campusDay } from './sponsors.js';

const DAY_MS = 86_400_000;

/** A live sponsor line for the game slot at the player's campus, only while the sponsors gate is open. */
async function sponsorOffer(platform: Platform, tenantId: string, now: Date): Promise<contracts.SponsorOffer | null> {
  // ponytail: nobody subscribes to Afterclass+ yet (see the slot route); read the entitlement here when they do.
  if (!contracts.showsSponsorLines({ subscriber: false }) || !(await moneyOpen(platform, 'sponsors'))) return null;
  // Lines booked into the slot together share it one view at a time, as the slot route does.
  const live = await platform.repo.sponsors.live({ slot: 'game', eventSlug: null, tenantId, now });
  const pick = live[Math.floor(Math.random() * live.length)];
  return pick ? { id: pick.id, sponsor: pick.sponsor.name, text: pick.text, href: `/api/v1/slots/go/${encodeURIComponent(pick.id)}` } : null;
}

/**
 * observe(request): the facts the policy decides from, for one player at their own campus. `canLinkQuad`
 * is the page saying it has a Quad link to show; without one no Quad card is chosen, so nothing is stored
 * as delivered that the page cannot show.
 */
export async function observe(platform: Platform, account: domain.Account, canLinkQuad = true, slotShown = false): Promise<contracts.DecisionContext> {
  const now = platform.now();
  const quad = withStatus(loadGames(), now.getTime()).find((g) => g.id === 'quad');
  const [home, sponsor] = await Promise.all([
    platform.repo.decisions.observeHome({ tenantId: account.tenantId, userId: account.userId }),
    // The page already shows the game slot's sponsor line: a sponsor card would show it twice.
    slotShown ? null : sponsorOffer(platform, account.tenantId, now),
  ]);
  // "Today" is the campus's day, the one the card's words mean to the player.
  const playedToday = home.lastPlacedAt !== null && campusDay(home.lastPlacedAt, account.tenantId) === campusDay(now, account.tenantId);
  const quadPlayable = canLinkQuad && (quad?.playable ?? false) && campusOffers(account.tenantId, 'quad');
  return { quadPlayable, playedToday, territoryChanged: home.territoryChanged, sponsor };
}

/** The sweep: explicit no-outcome after the window, and deletion after the keep. Safe to run anywhere, any number of times. */
export async function sweepDecisions(platform: Platform): Promise<void> {
  const now = platform.now();
  await platform.repo.decisions.sweep({ now, windowMs: contracts.ATTRIBUTION_WINDOW_MS, keepBefore: new Date(now.getTime() - contracts.DECISION_KEEP_DAYS * DAY_MS) });
}

export function makeNextRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  // Per player: a homepage asks once per load; past this it is a script.
  const ask = { preHandler: platform.limit('next', 240, 3600) };
  const acted = { preHandler: platform.limit('next-acted', 240, 3600) };

  return async (app) => {
    app.post('/api/v1/next', ask, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      // The page says whether it has a Quad link to show (`{ quad: false }` when it has none), and
      // whether it already shows the game slot's sponsor line (`{ slot: true }`).
      const ctx = await observe(platform, account, body(request)['quad'] !== false, body(request)['slot'] === true);
      const decision = contracts.decide(ctx);
      const now = platform.now();
      // present(decision): stored before it is delivered, so nothing reaches a player without an id.
      const decisionId = await repo.decisions.record({
        tenantId: account.tenantId, userId: account.userId, surface: 'home', policy: decision.policy, action: decision.action, candidates: decision.candidates, now,
      });
      const card = contracts.cardFor(decision.action, ctx);
      if (card?.kind === 'sponsor_offer') {
        try {
          // A sponsor line shown here is a view like any other (docs/SPONSORS.md): counted, naming nobody.
          await repo.sponsors.count({ day: campusDay(now, account.tenantId), tenantId: account.tenantId, metric: contracts.SLOT_VIEW_METRIC, key: card.id, userId: account.userId });
        } catch (err) {
          platform.warn('a slot count failed', err);
        }
      }
      noStore(reply);
      return reply.send({ decisionId, card } satisfies contracts.NextResponse);
    });

    app.post('/api/v1/next/:id/acted', acted, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const recorded = await repo.decisions.act({ id: param(request, 'id'), tenantId: account.tenantId, userId: account.userId, now: platform.now(), windowMs: contracts.ATTRIBUTION_WINDOW_MS });
      if (!recorded) return fail(reply, request, 404, 'NOT_FOUND', 'No open recommendation by that id.');
      return reply.status(204).send();
    });
  };
}
