// Offers on the homepage card (ADR-0023), end to end: each offer only while its money gate is open; a
// player not known to be 18 or older gets fixed rotation and is never enrolled; an enrolled player gets
// their O-01 arm and an exposure; the bandit learns only from real players' attributed outcomes of its
// own decisions; and the staff Growth report reads O-01 per arm with load-test accounts left out.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LEGACY_DECISIONS } from '../platform/policies.js';
import { platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import type { StripeClient, StripePrice } from '../platform/stripe.js';
import { CATALOG } from '../platform/catalog.js';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2026-12-10T15:00:00.000Z';
const HOUR = 3600_000;
const DAY = 24 * HOUR;

let world: World;
let named = 0;

// An offer is eligible only when the page it links to says it is open: /plus with a price read from
// Stripe, /store with something for sale. Prices are set before a test's first read (they are cached).
let prices: Record<string, StripePrice | null>;
const stripe = { getPrice: async (id: string) => prices[id] ?? null } as unknown as StripeClient;
const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: 'whsec_test', prices: { starter: 'price_starter' } };
// `{ quad: false }`: the page has no Quad link, so only offers (or nothing) can stand.
const next = (p: Player, body: Record<string, unknown> = { quad: false }) => call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', body);
const act = (p: Player, id: string) => call(world, p, 'POST', `/api/v1/next/${encodeURIComponent(id)}/acted`, {});
const later = (ms: number): void => {
  world.clock.now += ms;
};
const BANDIT = 'baseline-1+o01-bandit';
const ROTATION = 'baseline-1+o01-rotation';

/** A player who attested 18+ at checkout (or not), in the O-01 arm asked for. */
async function playerIn(arm: platform.OfferArm, adult = true): Promise<Player> {
  for (;;) {
    const p = await signIn(world, `of${++named}`);
    if (platform.offerArm(p.userId) !== arm) continue;
    if (adult) await prisma.user.update({ where: { id: p.userId }, data: { adultAttestedAt: new Date(Date.parse(NOW) - DAY) } });
    return p;
  }
}

const closeGate = (surface: string) => prisma.moneyGate.deleteMany({ where: { surface } });
const exposures = (userId: string) => prisma.experimentExposure.findMany({ where: { userId, experiment: platform.OFFERS_EXPERIMENT } });

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  // The starter pack's item, so the store has something to sell.
  await platformRepo.economy.syncCatalog(CATALOG.filter((i) => i.id === 'frm_open_late'));
  prices = { price_plus_monthly: { amountCents: 499, currency: 'usd', interval: 'month' }, price_starter: { amountCents: 499, currency: 'usd', interval: null } };
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 30 * 24 * 3600, payments });
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('which offers are eligible', () => {
  it('offers Afterclass+ and the store only while their money gates are open, and nothing when every gate is closed', async () => {
    const ana = await playerIn('rotation');
    const seen = async (): Promise<Set<string>> => {
      const d = await prisma.decision.findFirstOrThrow({ where: { id: (await next(ana)).body.decisionId } });
      return new Set((d.candidates as unknown as platform.Candidate[]).filter((c) => c.eligible).map((c) => c.action));
    };
    expect(await seen()).toEqual(new Set(['plus_offer', 'store_offer', 'none']));
    await closeGate('plus');
    expect(await seen()).toEqual(new Set(['store_offer', 'none']));
    expect((await next(ana)).body.card).toEqual({ kind: 'store_offer' });
    await closeGate('store');
    const res = await next(ana);
    expect(res.body.card).toBeNull();
    expect((await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } })).action).toBe('none');
  });

  it('puts nothing for sale in front of a player who said they are under 18, a box ticked at checkout or not', async () => {
    for (const adult of [false, true]) {
      const ana = await playerIn('rotation', adult);
      await prisma.user.update({ where: { id: ana.userId }, data: { minorSaidAt: new Date(NOW) } });
      const res = await next(ana);
      const d = await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
      expect((d.candidates as unknown as platform.Candidate[]).filter((c) => c.eligible).map((c) => c.action)).toEqual(['none']);
      expect([res.body.card, (await exposures(ana.userId)).length]).toEqual([null, 0]);
    }
  });

  it('offers neither when its page would say it is not open: no Afterclass+ price from Stripe, nothing in the store to buy', async () => {
    const ana = await playerIn('rotation');
    prices = { price_plus_monthly: null, price_starter: null };
    const res = await next(ana);
    const d = await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
    expect((d.candidates as unknown as platform.Candidate[]).filter((c) => c.eligible).map((c) => c.action)).toEqual(['none']);
    expect(res.body.card).toBeNull();
    // What the card would link to agrees: /plus and /store both say nothing is open.
    expect((await call<platform.PlusResponse>(world, ana, 'GET', '/api/v1/plus')).body.open).toBe(false);
    const store = (await call<platform.StoreResponse>(world, ana, 'GET', '/api/v1/store')).body;
    expect([store.starter?.price ?? null, store.season?.pass.price ?? null, store.drops.length]).toEqual([null, null, 0]);
  });

  it('never offers Afterclass+ to a member', async () => {
    const ana = await playerIn('bandit');
    await prisma.plusSubscription.create({
      data: {
        id: 'sub_1', userId: ana.userId, customerId: 'cus_1', status: 'active',
        currentPeriodStart: new Date(Date.parse(NOW) - DAY), currentPeriodEnd: new Date(Date.parse(NOW) + 20 * DAY), amountCents: 499, currency: 'usd',
      },
    });
    for (let i = 0; i < 20; i++) {
      later(HOUR);
      expect((await next(ana)).body.card).toEqual({ kind: 'store_offer' });
    }
  });
});

describe('who gets the bandit', () => {
  it('gives a player not known to be 18 or older fixed rotation, never the bandit, and stores no exposure', async () => {
    const kid = await playerIn('bandit', false); // the hash says bandit; no attestation says rotation
    const shown: string[] = [];
    for (let day = 0; day < 4; day++) {
      const res = await next(kid);
      const d = await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
      expect(d.policy).toBe('baseline-1+rotation');
      shown.push(d.action);
      later(DAY);
    }
    // One offer a campus day, cycling through the two that are open.
    expect(new Set(shown)).toEqual(new Set(['plus_offer', 'store_offer']));
    expect(shown[0]).not.toBe(shown[1]);
    expect(await exposures(kid.userId)).toEqual([]);
  });

  it('enrolls a player who attested 18+ in their arm, with an exposure for each offer card and none for NO_ACTION', async () => {
    const [b, r] = [await playerIn('bandit'), await playerIn('rotation')];
    const bd = await prisma.decision.findUniqueOrThrow({ where: { id: (await next(b)).body.decisionId } });
    const rd = await prisma.decision.findUniqueOrThrow({ where: { id: (await next(r)).body.decisionId } });
    expect(bd.policy).toBe(BANDIT);
    expect(rd.policy).toBe(ROTATION);
    expect((await exposures(b.userId)).map((x) => x.arm)).toEqual(['bandit']);
    expect((await exposures(r.userId)).map((x) => x.arm)).toEqual(['rotation']);
    await closeGate('plus');
    await closeGate('store');
    expect((await next(b)).body.card).toBeNull();
    expect(await exposures(b.userId)).toHaveLength(1);
  });
});

describe('what the bandit learns from', () => {
  it("counts only real players' closed decisions the bandit chose, at this campus", async () => {
    const [real, syn, rot] = [await playerIn('bandit'), await playerIn('bandit'), await playerIn('rotation')];
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });
    const record = (userId: string, policy: string, action: string, tenantId = TENANT_ID) =>
      platformRepo.decisions.record({ tenantId, userId, surface: 'home', policy, action, candidates: [], policyVersions: [LEGACY_DECISIONS.id], now: new Date(world.clock.now) });
    const ids = {
      followed: await record(real.userId, BANDIT, 'plus_offer'),
      ignored: await record(real.userId, BANDIT, 'plus_offer'),
      open: await record(real.userId, BANDIT, 'store_offer'),
      synthetic: await record(syn.userId, BANDIT, 'store_offer'),
      rotation: await record(rot.userId, ROTATION, 'store_offer'),
    };
    for (const [who, id] of [[real, ids.followed], [syn, ids.synthetic], [rot, ids.rotation]] as const) expect((await act(who, id)).status).toBe(204);
    later(DAY + 1);
    await world.app.runEvents?.(); // the sweep closes the rest with an explicit no-outcome
    expect((await prisma.decision.findUniqueOrThrow({ where: { id: ids.open } })).outcome).toBe('none');
    await record(real.userId, BANDIT, 'store_offer'); // a fresh one, still open: not an outcome yet
    // Followed and ignored on the same day by the same player: one player-day, followed.
    expect(await platformRepo.decisions.offerStats({ tenantId: TENANT_ID, policy: BANDIT })).toEqual([
      { action: 'plus_offer', closed: 1, acted: 1 },
      { action: 'store_offer', closed: 1, acted: 0 },
    ]);
    expect(await platformRepo.decisions.offerStats({ tenantId: 'ten_other', policy: BANDIT })).toEqual([]);
    // With plus followed and store not, the bandit shows plus unless it explores.
    const picks: string[] = [];
    for (let i = 0; i < 30; i++) {
      later(37_000);
      picks.push((await next(real)).body.card?.kind ?? 'none');
    }
    expect(picks.filter((k) => k === 'plus_offer').length).toBeGreaterThan(20);
  });

  it('counts one player-day however often that player reloads and taps, so one player cannot steer the campus', async () => {
    const [heavy, other] = [await playerIn('bandit'), await playerIn('bandit')];
    const record = (userId: string, action: string) =>
      platformRepo.decisions.record({ tenantId: TENANT_ID, userId, surface: 'home', policy: BANDIT, action, candidates: [], policyVersions: [LEGACY_DECISIONS.id], now: new Date(world.clock.now) });
    for (let i = 0; i < 40; i++) expect((await act(heavy, await record(heavy.userId, 'store_offer'))).status).toBe(204);
    await record(other.userId, 'plus_offer');
    await act(other, await record(other.userId, 'plus_offer'));
    later(DAY + 1);
    await world.app.runEvents?.();
    expect(await platformRepo.decisions.offerStats({ tenantId: TENANT_ID, policy: BANDIT })).toEqual([
      { action: 'plus_offer', closed: 1, acted: 1 },
      { action: 'store_offer', closed: 1, acted: 1 },
    ]);
    // A second day is a second player-day.
    await act(heavy, await record(heavy.userId, 'store_offer'));
    later(DAY + 1);
    await world.app.runEvents?.();
    expect((await platformRepo.decisions.offerStats({ tenantId: TENANT_ID, policy: BANDIT })).find((r) => r.action === 'store_offer')).toEqual({ action: 'store_offer', closed: 2, acted: 2 });
  });

  it('reads its counts through an index on campus and policy, not a scan of every campus', async () => {
    const idx = await prisma.$queryRaw<Array<{ indexdef: string }>>`SELECT indexdef FROM pg_indexes WHERE tablename = 'decisions'`;
    expect(idx.map((i) => i.indexdef)).toContainEqual(expect.stringMatching(/\(tenant_id, policy\)/));
  });
});

describe('the staff read (O-01)', () => {
  it('takes day 7 from the true first exposure, whatever the report window, and counts only players first exposed in it', async () => {
    const p = await playerIn('bandit');
    const at = (d: string) => new Date(`2026-12-${d}T12:00:00.000Z`);
    const expose = (d: string) => platformRepo.experiments.expose({ experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId: p.userId, arm: 'bandit', zeroCharges: false, now: at(d) });
    await expose('01');
    await expose('11');
    await prisma.gameDay.create({ data: { userId: p.userId, gameId: 'quad', day: new Date('2026-12-08T00:00:00.000Z'), tenantId: TENANT_ID } });
    const read = (since: string) =>
      platformRepo.experiments.offerRead({ experiment: platform.OFFERS_EXPERIMENT, since: at(since), now: at('28'), tenantId: TENANT_ID, policies: { bandit: BANDIT, rotation: ROTATION } });
    // First exposed on the 1st, back on the 8th: day 7 met.
    expect(await read('01')).toEqual([{ arm: 'bandit', players: 1, closed: 0, acted: 0, d7Players: 1, d7Returned: 1 }]);
    // A window starting on the 5th does not make the 11th their first day (which would read the 18th as day 7).
    expect(await read('05')).toEqual([]);
  });

  it('reads per arm the offers followed of those closed, and day 7 return from the first exposure, real players only', async () => {
    const [b1, b2, r1, syn] = [await playerIn('bandit'), await playerIn('bandit'), await playerIn('rotation'), await playerIn('rotation')];
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });
    const first: Record<string, string> = {};
    for (const p of [b1, b2, r1, syn]) first[p.userId] = (await next(p)).body.decisionId;
    expect((await act(b1, first[b1.userId] as string)).status).toBe(204);
    // b1 reloads and taps again the same day: still one player-day, so the arm's numbers below do not move.
    for (let i = 0; i < 5; i++) {
      const again = (await next(b1)).body.decisionId;
      expect((await act(b1, again)).status).toBe(204);
    }
    expect((await act(syn, first[syn.userId] as string)).status).toBe(204);
    // b2 and r1 let theirs lapse; an unenrolled player's rotation is not O-01's.
    const kid = await playerIn('rotation', false);
    await next(kid);
    later(DAY + 1);
    await world.app.runEvents?.();
    // Day 7 after the first exposure: b1 and r1 play; the load-test account too, which counts for nothing.
    const day7 = new Date(Date.parse('2026-12-17T00:00:00.000Z'));
    for (const p of [b1, r1, syn]) await prisma.gameDay.create({ data: { userId: p.userId, gameId: 'quad', day: day7, tenantId: TENANT_ID } });
    const dean = await signIn(world, 'dean');
    await promote(dean, 'admin');
    // Before day 7 has ended nobody is in the D7 denominator.
    const early = await call<platform.StaffGrowthResponse>(world, dean, 'GET', '/api/v1/staff/growth');
    expect(early.body.offers).toEqual([
      { arm: 'bandit', players: 2, closed: 2, acted: 1, d7Players: 0, d7Returned: 0 },
      { arm: 'rotation', players: 1, closed: 1, acted: 0, d7Players: 0, d7Returned: 0 },
    ]);
    world.clock.now = Date.parse('2026-12-18T01:00:00.000Z');
    const report = await call<platform.StaffGrowthResponse>(world, dean, 'GET', '/api/v1/staff/growth');
    expect(report.body.offers).toEqual([
      { arm: 'bandit', players: 2, closed: 2, acted: 1, d7Players: 2, d7Returned: 1 },
      { arm: 'rotation', players: 1, closed: 1, acted: 0, d7Players: 1, d7Returned: 1 },
    ]);
  });
});
