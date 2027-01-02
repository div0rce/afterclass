// apps/api — the homepage "what next" card, the first loop on the decision contract (ADR-0021).
//
//   POST /api/v1/next              observe the signed-in player, decide with the baseline policy, store
//                                  the decision and deliver it with its id. NO_ACTION comes back as
//                                  `card: null` (the page shows nothing), with an id like any other.
//                                  Body `{ quad: false }`: the page has no Quad link, so no Quad card.
//                                  Body `{ games: true }`: the page can show a card about any game (`turns.ts`).
//                                  Body `{ slot: true }`: the page already shows the slot's sponsor line, so no sponsor card.
//   POST /api/v1/next/:id/acted    the player followed the card: the decision's outcome is `acted`, once,
//                                  only their own and only within 24 hours of delivery.
//
// Quad Pulse (ADR-0022) rides on the territory card: a player in Pulse's arm of the holdout
// (`EXPERIMENTS.md` P-01) gets the changed cells as ranked regions to jump to; a player in the holdout
// gets the plain count. Either way, a territory card with a changed cell on the current canvas is an
// exposure, stored with the arm and whether the player had a Quad charge left.
//
// Offers (ADR-0023): a sponsor line, Afterclass+ or the store, each only while its money gate is open.
// Which eligible offer stands is fixed rotation, or for an enrolled player in O-01's bandit arm
// (`EXPERIMENTS.md` O-01) the bandit. Only a player who attested 18+ at checkout is enrolled; everyone
// else gets rotation. An offer card shown to an enrolled player is an exposure in their arm.
//
// The brain (ADR-0045) thinks about the same options for a player known to be 18 or older; its thought is
// stored beside the decision. While it only watches, the rules' choice is what is shown.
//
// The listener's timed pass (with the event steps) runs `sweepDecisions`: every decision still open after
// 24 hours is closed with an explicit `none`, and decisions and exposures are deleted DECISION_KEEP_DAYS
// after they were written.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type domain } from '@quad/core';
import { campusOffers } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { ChangedCellRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, fail, noStore, param, requireAccount } from './http.js';
import { moneyOpen } from './money-gates.js';
import { plusPrice } from './plus.js';
import { storeOnSale, storeView } from './store.js';
import { campusDay } from './sponsors.js';
import { policyVersions, type PolicyName } from './policies.js';
import { createBrain } from './brain.js';
import { settled } from './judge.js';
import { fromApp } from './adults.js';
import { campusZone } from './streaks.js';
import { afterRound, turnsFor, worthACard } from './turns.js';

const DAY_MS = 86_400_000;

/** A live sponsor line for the game slot at the player's campus, only while the sponsors gate is open. */
async function sponsorOffer(platform: Platform, tenantId: string, now: Date, subscriber: boolean): Promise<contracts.SponsorOffer | null> {
  if (!contracts.showsSponsorLines({ subscriber }) || !(await moneyOpen(platform, 'sponsors'))) return null;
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
export async function observe(
  platform: Platform, account: domain.Account, canLinkQuad = true, slotShown = false,
  /** The page can show a card about any game. Null: it was made before there was one. */
  games: { readonly inApp: boolean } | null = null,
): Promise<contracts.DecisionContext & { readonly pulseEligible: boolean; readonly offerArm: contracts.OfferArm | null; readonly over: { readonly pulse: boolean; readonly offers: boolean } }> {
  const now = platform.now();
  const { repo, payments } = platform;
  const quad = withStatus(loadGames(), now.getTime()).find((g) => g.id === 'quad');
  const [home, member, billing, age, plusOpen, storeOpen, steps] = await Promise.all([
    repo.decisions.observeHome({ tenantId: account.tenantId, userId: account.userId }),
    repo.plus.isPlus(account.userId, now),
    repo.plus.billing(account.userId),
    repo.plus.age(account.userId),
    // Open means what the linked page will say: /plus with a price read from Stripe, /store with
    // something this player can buy right now. Otherwise the card would link to a page saying it is not.
    payments ? moneyOpen(platform, 'plus').then(async (open) => open && (await plusPrice(platform)) !== null) : false,
    payments ? moneyOpen(platform, 'store').then(async (open) => open && storeOnSale(await storeView(platform, account.userId))) : false,
    games ? turnsFor(platform, { tenantId: account.tenantId, userId: account.userId, now, inApp: games.inApp }) : [],
  ]);
  // The page already shows the game slot's sponsor line: a sponsor card would show it twice.
  const sponsor = slotShown ? null : await sponsorOffer(platform, account.tenantId, now, member);
  const test = await settled(platform);
  const offers = await offerPolicy(platform, account, age === 'adult', now, test.winner('O-01'));
  // "Today" is the campus's day, the one the card's words mean to the player.
  const playedToday = home.lastPlacedAt !== null && campusDay(home.lastPlacedAt, account.tenantId) === campusDay(now, account.tenantId);
  const quadPlayable = canLinkQuad && (quad?.playable ?? false) && campusOffers(account.tenantId, 'quad');
  const territoryChanged = home.changed.length;
  // Pulse jumps to the current canvas, so only its cells become regions; the count is every changed cell.
  // A count with none on it (only an archived canvas changed) is no exposure in either arm: the Pulse arm
  // would see no region, so counting it would put players who saw no Pulse in Pulse's arm.
  const here = territoryChanged > 0 ? await onCurrentCanvas(platform, account.tenantId, home.changed) : [];
  const pulse = here.length > 0 && (test.winner('P-01') ?? contracts.pulseArm(account.userId)) === 'pulse' ? contracts.pulseRegions(here) : undefined;
  return {
    // A member's subscription is billing too, so `!billing` also leaves members out. Nothing for sale is put in
    // front of a player who said they are under 18: they could not buy it.
    quadPlayable, playedToday, territoryChanged, sponsor, plus: plusOpen && !billing && age !== 'minor', store: storeOpen && age !== 'minor', offers, game: afterRound(steps.filter(worthACard), null),
    pulseEligible: here.length > 0, offerArm: offers.arm, over: { pulse: test.winner('P-01') !== null, offers: test.winner('O-01') !== null }, ...(pulse ? { pulse } : {}),
  };
}

/**
 * How this player's offer is picked (ADR-0023). Not known to be 18 or older: fixed rotation, never the
 * bandit. Enrolled: their O-01 arm; the bandit's counts are its own closed decisions at this campus.
 */
async function offerPolicy(platform: Platform, account: domain.Account, adult: boolean, now: Date, winner: string | null): Promise<contracts.OfferPolicy> {
  const own = contracts.enrolledArm(account.userId, adult);
  // Over: every enrolled player gets the winner. Nobody else is ever moved to the bandit.
  const arm = own !== null && (winner === 'bandit' || winner === 'rotation') ? winner : own;
  if (arm !== 'bandit') return { arm, turn: contracts.rotationTurn(campusDay(now, account.tenantId), account.userId) };
  const rows = await platform.repo.decisions.offerStats({ tenantId: account.tenantId, policy: `${contracts.BASELINE_POLICY}+${contracts.offerPolicyName('bandit')}` });
  const stats = rows.flatMap((r) => (contracts.isOfferAction(r.action) ? [{ action: r.action, closed: r.closed, acted: r.acted }] : []));
  // The seed is the player and the instant: the same clock gives the same pick, with no Math.random.
  return { arm, seed: contracts.fnv1a(`${account.userId}:${now.getTime()}`), stats };
}

async function onCurrentCanvas(platform: Platform, tenantId: string, changed: readonly ChangedCellRow[]): Promise<contracts.ChangedCell[]> {
  const canvas = await platform.quad.findCurrentCanvas(tenantId);
  return changed.filter((c) => c.canvasId === canvas?.id).map((c) => ({ ...c, at: c.at.getTime() }));
}

/** The exposure for O-01: an offer card was shown to an enrolled player. A failure is logged, never the player's problem. */
async function exposeOffer(platform: Platform, account: domain.Account, arm: contracts.OfferArm, now: Date): Promise<void> {
  try {
    await platform.repo.experiments.expose({ experiment: contracts.OFFERS_EXPERIMENT, tenantId: account.tenantId, userId: account.userId, arm, zeroCharges: false, now });
  } catch (err) {
    platform.warn('an offers exposure was not stored', err);
  }
}

/** The exposure for P-01: the territory card was chosen, in whichever arm. A failure is logged, never the player's problem. */
async function expose(platform: Platform, account: domain.Account, now: Date): Promise<void> {
  try {
    const charges = platform.quadCharges ? await platform.quadCharges(account.tenantId, account.userId) : null;
    await platform.repo.experiments.expose({
      experiment: contracts.PULSE_EXPERIMENT, tenantId: account.tenantId, userId: account.userId, arm: contracts.pulseArm(account.userId), zeroCharges: charges === 0, now,
    });
  } catch (err) {
    platform.warn('a Pulse exposure was not stored', err);
  }
}

/** The sweep: explicit no-outcome after the window, and deletion after the keep. Safe to run anywhere, any number of times. */
export async function sweepDecisions(platform: Platform): Promise<void> {
  const now = platform.now();
  const keepBefore = new Date(now.getTime() - contracts.DECISION_KEEP_DAYS * DAY_MS);
  await platform.repo.decisions.sweep({ now, windowMs: contracts.ATTRIBUTION_WINDOW_MS, keepBefore });
  await platform.repo.experiments.purge(keepBefore);
}

export function makeNextRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const brain = createBrain(platform);
  // Per player: a homepage asks once per load; past this it is a script.
  const ask = { preHandler: platform.limit('next', 240, 3600) };
  const acted = { preHandler: platform.limit('next-acted', 240, 3600) };

  return async (app) => {
    app.post('/api/v1/next', ask, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      // The page says whether it has a Quad link to show (`{ quad: false }` when it has none), and
      // whether it already shows the game slot's sponsor line (`{ slot: true }`).
      const ctx = await observe(platform, account, body(request)['quad'] !== false, body(request)['slot'] === true, body(request)['games'] === true ? { inApp: fromApp(request) } : null);
      const ruled = contracts.decide(ctx);
      // An O-01 arm means the player confirmed 18 or older: nobody else is ever put to the brain (ADR-0023 §2.4).
      const thought = ctx.offerArm ? await brain.consider(account, ruled.candidates) : null;
      const chosen = thought !== null && thought.live && thought.arm === 'brain' ? thought : null;
      const decision = chosen ? { ...ruled, policy: chosen.policy, action: chosen.action } : ruled;
      const now = platform.now();
      // present(decision): stored before it is delivered, so nothing reaches a player without an id, and
      // with the policy versions that produced it (docs/SENTINEL.md §2): the baseline always, the offers
      // policy when it had an offer in the running, Pulse when the card carries its regions, the brain when
      // it thought about this card.
      const versions = await policyVersions(platform);
      const offered = decision.candidates.some((c) => c.eligible && contracts.isOfferAction(c.action));
      const used: PolicyName[] = ['next-baseline', ...(offered && !chosen ? (['offers'] as const) : []), ...(ctx.pulse ? (['pulse'] as const) : []), ...(thought ? (['brain'] as const) : [])];
      const decisionId = await repo.decisions.record({
        tenantId: account.tenantId, userId: account.userId, surface: 'home', policy: decision.policy, action: decision.action, candidates: decision.candidates,
        thought, policyVersions: used.map((name) => versions[name] as string), now,
      });
      const card = contracts.cardFor(decision.action, ctx, campusZone(account.tenantId));
      // An experiment that is over has no more exposures: it is not being measured.
      if (card?.kind === 'territory' && ctx.pulseEligible && !ctx.over.pulse) await expose(platform, account, now);
      if (card && contracts.isOfferAction(card.kind) && ctx.offerArm && !chosen && !ctx.over.offers) await exposeOffer(platform, account, ctx.offerArm, now);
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
