// The brain at the homepage card, end to end (ADR-0045): who it is asked about and who it never is; that
// a watching brain changes nothing a player sees; what it learns, from whom, and how a payment is tied
// to the card before it; what it does once live, and to which half; and the staff read. Payments are
// written as the money ledger posts them: nothing here reaches Stripe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import type { StripeClient, StripePrice } from '../platform/stripe.js';
import { CATALOG } from '../platform/catalog.js';
import { TENANT_ID, call, makeWorld, platformRepo, policyId, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-04-15T15:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LEARN = { tenantId: TENANT_ID, days: platform.BRAIN_LEARN_DAYS };

let world: World;
let named = 0;
let paid = 0;

const prices: Record<string, StripePrice> = { price_plus_monthly: { amountCents: 499, currency: 'usd', interval: 'month' }, price_starter: { amountCents: 499, currency: 'usd', interval: null } };
const stripe = { getPrice: async (id: string) => prices[id] ?? null } as unknown as StripeClient;
const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: 'whsec_test', prices: { starter: 'price_starter' } };

/** `ms` before (negative) or after the test's now. */
const at = (ms: number): Date => new Date(Date.parse(NOW) + ms);
const next = (p: Player, body: Record<string, unknown> = { quad: false }) => call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', body);
const stored = async (p: Player, body?: Record<string, unknown>) => {
  const res = await next(p, body);
  expect(res.status).toBe(200);
  const row = await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
  return { card: res.body.card, row, thought: row.thought as unknown as platform.StoredThought | null };
};
const report = (p: Player | null, q = '') => call<platform.StaffBrainResponse>(world, p, 'GET', `/api/v1/staff/brain${q}`);

async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 30 * 24 * 3600, payments, rewards });
}

/** A player who has been here a month; 18 or older from the start unless told otherwise. */
async function player(over: { arm?: platform.BrainArm; adult?: Date | null } = {}): Promise<Player> {
  for (;;) {
    const p = await signIn(world, `br${++named}`);
    if (over.arm && platform.brainArm(p.userId) !== over.arm) continue;
    await prisma.user.update({ where: { id: p.userId }, data: { createdAt: at(-60 * DAY), adultAttestedAt: over.adult === undefined ? at(-50 * DAY) : over.adult } });
    return p;
  }
}

const options = (...eligible: string[]) => platform.NEXT_ACTIONS.map((action) => ({ action, eligible: action === 'none' || eligible.includes(action), score: 0, why: 'test' }));
const OFFERS = options('plus_offer', 'store_offer');

/** What a stored thought holds. Only a player known to be 18 or older then has one: `thought: null` is a card shown before that. */
const thinking = (action: string, arm: platform.BrainArm = 'brain', live = false) => ({ policy: 'brain-2', action, situation: 'quiet', explored: false, choices: 3, moves: [], arm, live });

const RULES = [platform.BRAIN_POLICY, platform.BRAIN_EXPLORE_POLICY];
async function shown(p: Player, action: string, when: Date, over: { acted?: boolean; candidates?: unknown[]; policy?: string; thought?: object | null; tenantId?: string } = {}) {
  const thought = over.thought === undefined ? thinking(action) : over.thought;
  return prisma.decision.create({
    data: {
      tenantId: over.tenantId ?? TENANT_ID, userId: p.userId, surface: 'home', policy: over.policy ?? 'baseline-1', policyVersions: [await policyId('next-baseline')], action,
      candidates: (over.candidates ?? OFFERS) as object[], createdAt: when, outcome: over.acted ? 'acted' : 'none', outcomeAt: when, ...(thought ? { thought } : {}),
    },
  });
}
async function payment(p: Player, when: Date, over: { action?: string | null; cents?: number; kind?: string; ref?: string; currency?: string; tenantId?: string } = {}) {
  const ref = over.ref ?? `ref_${++paid}`;
  await prisma.moneyEvent.create({
    data: { id: `me_${++paid}`, source: 'plus', kind: over.kind ?? 'paid', ref, amountCents: over.cents ?? 499, currency: over.currency ?? 'usd', at: when, tenantId: over.tenantId ?? TENANT_ID, userId: p.userId, decisionAction: over.action === undefined ? 'plus_offer' : over.action, postedAt: when },
  });
  return ref;
}
const sitting = (p: Player, when: Date) => prisma.sitting.create({ data: { tenantId: TENANT_ID, userId: p.userId, startedAt: when, endedAt: new Date(when.getTime() + 60_000), firstSurface: 'feed', lastSurface: 'feed' } });
const learn = () => platformRepo.brain.learned({ ...LEARN, now: at(0) });

beforeEach(async () => {
  await reset();
  await seedWorld();
  await platformRepo.economy.syncCatalog(CATALOG.filter((i) => i.id === 'frm_open_late'));
  await start();
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('who it is asked about', () => {
  it('thinks about a player who confirmed 18 or older, and stores why in cents beside the decision', async () => {
    const { row, thought } = await stored(await player());
    expect(thought).toMatchObject({ policy: 'brain-2', live: false, explored: false, situation: 'quiet' });
    expect(thought?.moves.map((m) => m.action)).toEqual([...platform.NEXT_ACTIONS]);
    const allowed = thought?.moves.filter((m) => m.dropped === null) ?? [];
    expect(allowed.map((m) => m.action)).toEqual(['plus_offer', 'store_offer', 'none']);
    expect(allowed.every((m) => m.later > 0)).toBe(true);
    // The rules it thought with are a stored version, like every policy's.
    expect(row.policyVersions).toContain(await policyId('brain'));
  });

  it('is never asked about a player under 18 or of unknown age, even while it is live', async () => {
    await start({ brain: { liveFrom: 20270401 } });
    for (const minorSaidAt of [null, at(-DAY)]) {
      const p = await player({ arm: 'brain', adult: null });
      await prisma.user.update({ where: { id: p.userId }, data: { minorSaidAt } });
      const { row, thought } = await stored(p);
      expect(thought).toBeNull();
      // An age nobody knows gets the fixed turn. Under 18 gets nothing for sale at all.
      expect([row.policy, platform.isOfferAction(row.action)]).toEqual(minorSaidAt ? ['baseline-1', false] : ['baseline-1+rotation', true]);
      expect(row.policyVersions).not.toContain(await policyId('brain'));
    }
  });
});

describe('a player who said they are under 18 and later ticked the box at checkout', () => {
  it('is still under 18: not put to the brain, not in O-01, and not learned from', async () => {
    await start({ brain: { liveFrom: 20270401 } });
    const p = await player({ arm: 'brain' });
    await shown(p, 'plus_offer', at(-5 * DAY));
    await prisma.user.update({ where: { id: p.userId }, data: { minorSaidAt: at(-2 * DAY) } });
    await platformRepo.plus.attestAdult(p.userId, at(-DAY));
    const { row, thought } = await stored(p);
    expect(thought).toBeNull();
    expect([row.policy, row.action]).toEqual(['baseline-1', 'none']);
    expect(await prisma.experimentExposure.count({ where: { userId: p.userId } })).toBe(0);
    expect(await learn()).toEqual(platform.NOTHING_LEARNED);
  });
});

describe('while it only watches', () => {
  it('changes nothing: the rules choose for both halves, whatever the brain would do', async () => {
    // A campus where offers cost visits, so the brain would show nothing.
    for (let i = 0; i < 6; i++) {
      const p = await player();
      for (let d = 3; d < 27; d += 2) await shown(p, i % 2 ? 'plus_offer' : 'store_offer', at(-d * DAY));
    }
    for (const arm of ['brain', 'rules'] as const) {
      const { row, thought, card } = await stored(await player({ arm }));
      expect(thought).toMatchObject({ arm, live: false, action: 'none' });
      expect(platform.isOfferAction(row.action)).toBe(true);
      expect(card).not.toBeNull();
      expect(row.policy).toMatch(/^baseline-1\+o01-/);
    }
  });

  it('is out of the way when it cannot read: the card still comes, with no thought', async () => {
    const p = await player();
    await prisma.$executeRawUnsafe('ALTER TABLE "money_events" RENAME TO "money_events_away"');
    try {
      const { row, thought } = await stored(p);
      expect(thought).toBeNull();
      expect(platform.isOfferAction(row.action)).toBe(true);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "money_events_away" RENAME TO "money_events"');
    }
  });

  it('gives the same answer when the page is reloaded', async () => {
    const p = await player();
    const first = (await stored(p)).thought;
    world.clock.now += 20 * 60_000;
    expect((await stored(p)).thought).toEqual(first);
  });
});

describe('what it learns', () => {
  it('counts a player-day once however often the page was loaded, followed if any was, and back if they came the next day', async () => {
    const [ana, bob] = [await player(), await player()];
    for (let i = 0; i < 5; i++) await shown(ana, 'plus_offer', at(-5 * DAY + i * 60_000), { acted: i === 2 });
    await shown(ana, 'store_offer', at(-4 * DAY)); // back the next day
    await shown(bob, 'plus_offer', at(-5 * DAY)); // not back
    expect((await learn()).counts).toEqual([
      { situation: 'quiet', action: 'plus_offer', days: 2, followed: 1, back: 1, payments: 0, cents: 0 },
      { situation: 'quiet', action: 'store_offer', days: 1, followed: 0, back: 0, payments: 0, cents: 0 },
    ]);
  });

  it('counts a visit anywhere the next day as coming back, not only the homepage', async () => {
    const ana = await player();
    await shown(ana, 'plus_offer', at(-5 * DAY));
    await sitting(ana, at(-4 * DAY));
    const l = await learn();
    expect(l.counts[0]).toMatchObject({ days: 1, back: 1 });
    // What a visit is worth is spread over the same visits, or a visit would look dearer than it is.
    expect(l.visitDays).toBe(2);
  });

  it('waits until the next day is over, and looks no further back than its window', async () => {
    const ana = await player();
    await shown(ana, 'plus_offer', at(0));
    await shown(ana, 'plus_offer', at(-DAY)); // its next day is today, still going
    await shown(ana, 'plus_offer', at(-(platform.BRAIN_LEARN_DAYS + 2) * DAY));
    expect((await learn()).counts).toEqual([]);
  });

  it('learns nothing from a load-test account, a player not known to be 18, a card shown before they said so, or a day with nothing to choose', async () => {
    const [syn, unknown, minor, late, alone] = [await player(), await player({ adult: null }), await player(), await player({ adult: at(-3 * DAY) }), await player()];
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });
    await prisma.user.update({ where: { id: minor.userId }, data: { minorSaidAt: at(-DAY) } });
    for (const p of [syn, unknown, minor, late]) {
      await shown(p, 'plus_offer', at(-5 * DAY), p === unknown || p === late ? { thought: null } : {});
      await payment(p, at(-5 * DAY + HOUR));
    }
    await shown(alone, 'none', at(-5 * DAY), { candidates: options() });
    expect((await learn()).counts).toEqual([]);
    // The one with nothing to choose was still here that day: that is a visit, and the only one counted.
    expect(await learn()).toMatchObject({ visitDays: 1, visitCents: 0 });
  });

  it("learns nothing from a day its own rules left it one move, though the baseline had more", async () => {
    const [resting, free] = [await player(), await player()];
    await shown(resting, 'none', at(-5 * DAY), { policy: 'brain-2', thought: { ...thinking('none', 'brain', true), choices: 1 } });
    await shown(free, 'none', at(-5 * DAY), { policy: 'brain-2', thought: thinking('none', 'brain', true) });
    expect((await learn()).counts).toEqual([{ situation: 'quiet', action: 'none', days: 1, followed: 0, back: 0, payments: 0, cents: 0 }]);
  });

  it('learns nothing from staff, a banned account or a person\u2019s second account (ADR-0041)', async () => {
    const [first, second, mod, out] = [await player(), await player(), await player(), await player()];
    for (const p of [first, second, mod, out]) await shown(p, 'plus_offer', at(-3 * DAY), { acted: true });
    expect((await learn()).counts[0]).toMatchObject({ days: 4 });
    await prisma.user.updateMany({ where: { id: { in: [first.userId, second.userId] } }, data: { identityKey: 'same-mailbox' } });
    await prisma.user.update({ where: { id: second.userId }, data: { createdAt: at(-20 * DAY) } });
    await promote(mod, 'moderator');
    await prisma.membership.updateMany({ where: { userId: out.userId }, data: { status: 'banned' } });
    expect((await learn()).counts[0]).toMatchObject({ days: 1, followed: 1 });
    expect((await learn()).visitDays).toBe(1);
  });

  it('keeps apart what happens when there is a game to play and when there is not', async () => {
    const ana = await player();
    await shown(ana, 'play_quad', at(-6 * DAY), { candidates: options('play_quad', 'plus_offer') });
    await shown(ana, 'plus_offer', at(-4 * DAY));
    expect((await learn()).counts.map((c) => [c.situation, c.action])).toEqual([['play', 'play_quad'], ['quiet', 'plus_offer']]);
  });

  it('ties a payment to the last matching offer in the day before it, once, and drops one taken back or in another currency', async () => {
    const [ana, bob, cyd, dee] = [await player(), await player(), await player(), await player()];
    // Two days of the same offer and one payment after the second: one payment, not two.
    await shown(ana, 'plus_offer', at(-6 * DAY));
    await shown(ana, 'plus_offer', at(-6 * DAY + 20 * HOUR));
    await payment(ana, at(-6 * DAY + 21 * HOUR));
    // Taken back.
    await shown(bob, 'plus_offer', at(-6 * DAY));
    const ref = await payment(bob, at(-6 * DAY + HOUR));
    await payment(bob, at(-2 * DAY), { kind: 'reversed', ref, cents: -499 });
    // A day and an hour later: not this card's.
    await shown(cyd, 'plus_offer', at(-6 * DAY));
    await payment(cyd, at(-5 * DAY + HOUR));
    await shown(dee, 'plus_offer', at(-6 * DAY));
    await payment(dee, at(-6 * DAY + HOUR), { currency: 'eur' });
    const l = await learn();
    expect(l.counts).toHaveLength(1);
    expect(l.counts[0]).toMatchObject({ action: 'plus_offer', payments: 1, cents: 499 });
    expect(l.visitCents).toBe(998); // ana's and cyd's
  });

  it('keeps what it learned from a player who checks out again, which writes their 18-or-older day anew', async () => {
    const ana = await player();
    await shown(ana, 'plus_offer', at(-5 * DAY));
    await payment(ana, at(-5 * DAY + HOUR));
    const before = await learn();
    expect(before).toMatchObject({ visitDays: 1, visitCents: 499 });
    await platformRepo.plus.attestAdult(ana.userId, at(-HOUR));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).adultAttestedAt).toEqual(at(-HOUR));
    expect(await learn()).toEqual(before);
  });

  it('counts two things bought after one card as one paid day worth both, so neither is lost to the score', async () => {
    const ana = await player();
    await shown(ana, 'store_offer', at(-5 * DAY));
    await payment(ana, at(-5 * DAY + HOUR), { action: 'store_offer', cents: 299 });
    await payment(ana, at(-5 * DAY + 2 * HOUR), { action: 'store_offer', cents: 499 });
    const l = await learn();
    expect(l.counts[0]).toMatchObject({ days: 1, payments: 1, cents: 798 });
    // A rate times a price must give back the money: the price is a paid day's, not a single buy's.
    const g = platform.BRAIN_GUESS;
    expect(platform.oddsOf('store_offer', 'quiet', l).price).toBeCloseTo((g.cents.store_offer * g.payments + 798) / (g.payments + 1), 6);
  });

  it("never credits a payment after yesterday's card to the same card of the day before", async () => {
    const ana = await player();
    await shown(ana, 'plus_offer', at(-2 * DAY + 8 * HOUR)); // 23:00 two days ago
    await shown(ana, 'plus_offer', at(-DAY - 14 * HOUR)); // 01:00 yesterday, not learned from until tomorrow
    await payment(ana, at(-DAY - 13 * HOUR));
    expect((await learn()).counts).toEqual([{ situation: 'quiet', action: 'plus_offer', days: 1, followed: 0, back: 1, payments: 0, cents: 0 }]);
    // Tomorrow it counts, once, for the card that came before it.
    const tomorrow = await platformRepo.brain.learned({ ...LEARN, now: at(DAY) });
    expect(tomorrow.counts[0]).toMatchObject({ days: 2, payments: 1, cents: 499 });
  });

  it("counts a player's money at the campus the ledger booked it to, and at every campus only when all are asked for", async () => {
    const elsewhere = 'tnt_brain_other';
    await prisma.tenant.create({ data: { id: elsewhere, slug: 'brain-other', publicTitle: 'Other U', status: 'active' } });
    const ana = await player();
    await shown(ana, 'plus_offer', at(-5 * DAY));
    await shown(ana, 'plus_offer', at(-5 * DAY), { tenantId: elsewhere });
    await payment(ana, at(-5 * DAY + HOUR), { action: null });
    const read = async (tenantId: string | null) => ({
      visitCents: (await platformRepo.brain.learned({ tenantId, now: at(0), days: 28 })).visitCents,
      arms: (await platformRepo.brain.read({ tenantId, since: at(-28 * DAY), visitsSince: at(-28 * DAY), live: false, policies: RULES })).arms.map((a) => a.cents),
    });
    expect(await read(TENANT_ID)).toEqual({ visitCents: 499, arms: [499] });
    expect(await read(elsewhere)).toEqual({ visitCents: 0, arms: [0] });
    expect(await read(null)).toEqual({ visitCents: 499, arms: [499] });
  });

  it("reads a campus's counts once for players who arrive together, and again after a failed read", async () => {
    const brain = platformRepo.brain as { learned: typeof platformRepo.brain.learned };
    const real = brain.learned;
    let reads = 0;
    let fail = true;
    brain.learned = async (input) => {
      reads++;
      await new Promise((r) => setTimeout(r, 50));
      if (fail) throw new Error('the database is away');
      return real(input);
    };
    try {
      const { createBrain } = await import('../platform/brain.js');
      const mind = createBrain({ repo: platformRepo, now: () => at(0), rewards: { brain: { liveFrom: 0 }, experiments: { act: 1 } }, warn: () => undefined } as unknown as Parameters<typeof createBrain>[0]);
      const people = [await player(), await player(), await player()];
      const all = () => Promise.all(people.map((p) => mind.consider({ userId: p.userId, tenantId: TENANT_ID } as Parameters<typeof mind.consider>[0], OFFERS)));
      expect(await all()).toEqual([null, null, null]);
      expect(reads).toBe(1);
      fail = false;
      expect((await all()).every((t) => t !== null)).toBe(true);
      expect(reads).toBe(2);
      await all();
      expect(reads).toBe(2);
    } finally {
      brain.learned = real;
    }
  });

  it("keeps to a campus's own players", async () => {
    await shown(await player(), 'plus_offer', at(-5 * DAY));
    expect((await platformRepo.brain.learned({ tenantId: 'somewhere-else', now: at(0), days: 28 }))).toEqual(platform.NOTHING_LEARNED);
    expect((await platformRepo.brain.learned({ tenantId: null, now: at(0), days: 28 })).counts).toHaveLength(1);
  });

  it('knows four things about the player, over whole days before today', async () => {
    const ana = await player();
    const ask = () => platformRepo.brain.player({ userId: ana.userId, now: at(0), days: 28, restDays: 7 });
    expect(await ask()).toEqual({ here: 0, possible: 28, ignored: 0, paidLately: false });
    await shown(ana, 'plus_offer', at(0)); // today: not yet
    await shown(ana, 'plus_offer', at(-DAY));
    await shown(ana, 'store_offer', at(-2 * DAY));
    await shown(ana, 'plus_offer', at(-2 * DAY + HOUR), { acted: true }); // one followed: the day was not passed over
    await shown(ana, 'plus_offer', at(-9 * DAY)); // before the week
    await payment(ana, at(-8 * DAY));
    expect(await ask()).toEqual({ here: 3, possible: 28, ignored: 1, paidLately: false });
    await payment(ana, at(-HOUR));
    expect((await ask()).paidLately).toBe(true);
    // Someone who joined three days ago is not held to four weeks.
    await prisma.user.update({ where: { id: ana.userId }, data: { createdAt: at(-3 * DAY) } });
    expect(await ask()).toMatchObject({ here: 3, possible: 3 });
  });
});

describe('once it is live', () => {
  beforeEach(() => start({ brain: { liveFrom: 20270415 } }));

  it('chooses for its half, under its own name, and leaves the other half and O-01 alone', async () => {
    const mine = await player({ arm: 'brain' });
    for (let d = 1; d <= 3; d++) await shown(mine, 'plus_offer', at(-d * DAY)); // passed over on three days: it rests
    const his = await stored(mine);
    expect(his.thought).toMatchObject({ arm: 'brain', live: true, action: 'none' });
    expect(his.row).toMatchObject({ action: 'none', policy: 'brain-2' });
    expect(his.card).toBeNull();

    const other = await player({ arm: 'rules' });
    for (let d = 1; d <= 3; d++) await shown(other, 'plus_offer', at(-d * DAY));
    const theirs = await stored(other);
    expect(theirs.row.policy).toMatch(/^baseline-1\+o01-/);
    expect(theirs.card).not.toBeNull();

    // An offer the brain picked is no exposure to O-01, whose arms are the bandit and the rotation.
    const seen = await stored(await player({ arm: 'brain' }));
    expect(seen.row.policy).toMatch(/^brain-2/);
    const exposed = await prisma.experimentExposure.findMany({ where: { experiment: platform.OFFERS_EXPERIMENT } });
    expect(exposed.map((x) => x.userId)).toEqual([other.userId]);
  });

  it('never puts an offer over a game the player has not played today', async () => {
    const kinds = new Set<string>();
    // A day it explores may show nothing instead, so the move is measured; never an offer.
    for (let i = 0; i < 12; i++) kinds.add((await stored(await player({ arm: 'brain' }), {})).card?.kind ?? 'none');
    expect(kinds.has('play_quad')).toBe(true);
    expect([...kinds].filter((k) => platform.isOfferAction(k))).toEqual([]);
  });

  it('starts on the campus day it was given, not before', async () => {
    await start({ brain: { liveFrom: 20270416 } });
    const p = await player({ arm: 'brain' });
    expect((await stored(p)).thought?.live).toBe(false);
    world.clock.now = Date.parse('2027-04-16T03:59:00Z'); // still the 15th at Rutgers
    expect((await stored(p)).thought?.live).toBe(false);
    world.clock.now = Date.parse('2027-04-16T04:01:00Z');
    expect((await stored(p)).thought?.live).toBe(true);
  });
});

describe('the staff read', () => {
  it('says how often it agreed, where it differs, and reads each half in the mode it is in', async () => {
    const boss = await signIn(world, 'boss');
    await promote(boss, 'admin');
    const [ana, bob, syn] = [await player(), await player(), await player()];
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });
    await shown(ana, 'plus_offer', at(-3 * DAY), { thought: thinking('plus_offer') });
    await shown(ana, 'plus_offer', at(-2 * DAY), { thought: thinking('none') });
    await shown(bob, 'store_offer', at(-2 * DAY), { thought: thinking('plus_offer', 'rules') });
    await shown(syn, 'store_offer', at(-2 * DAY), { thought: thinking('none') });
    await shown(bob, 'none', at(-2 * DAY), { thought: { ...thinking('none', 'rules'), choices: 1 } }); // nothing to choose
    await payment(ana, at(-4 * DAY)); // before it was first thought about
    await payment(ana, at(-DAY));
    await payment(ana, at(-HOUR), { kind: 'reversed', cents: -100 });
    const res = await report(boss);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      campus: TENANT_ID, days: 28, policy: 'brain-2', mode: 'watching', liveFrom: null, thoughts: 3, agreed: 1,
      differs: [{ shown: 'plus_offer', brain: 'none', decisions: 1 }, { shown: 'store_offer', brain: 'plus_offer', decisions: 1 }],
      arms: [{ arm: 'brain', players: 1, visitDays: 2, cents: 399 }, { arm: 'rules', players: 1, visitDays: 1, cents: 0 }],
    });
    expect(JSON.stringify(res.body)).not.toContain(ana.userId);

    // Live: the weeks when both halves were treated alike are not read as a comparison.
    await start({ brain: { liveFrom: 20270401 } });
    await shown(ana, 'none', at(-HOUR), { thought: thinking('none', 'brain', true) });
    const chief = await signIn(world, 'chief');
    await promote(chief, 'admin');
    const live = await report(chief);
    expect(live.body).toMatchObject({ mode: 'live', liveFrom: '2027-04-01', arms: [{ arm: 'brain', players: 1, visitDays: 1 }] });
  });

  it('leaves out what an older set of rules thought, since the read names the rules it is about', async () => {
    const boss = await signIn(world, 'boss');
    await promote(boss, 'admin');
    const [ana, bob] = [await player(), await player()];
    const old = { policy: 'brain-1' };
    await shown(ana, 'plus_offer', at(-9 * DAY), { thought: { ...thinking('none'), ...old } });
    await shown(ana, 'plus_offer', at(-8 * DAY), { thought: { ...thinking('plus_offer'), policy: 'brain-1+explore' } });
    await shown(bob, 'store_offer', at(-8 * DAY), { thought: { ...thinking('store_offer', 'rules'), ...old } });
    await shown(ana, 'plus_offer', at(-2 * DAY), { thought: thinking('plus_offer') });
    await shown(ana, 'store_offer', at(-DAY), { thought: { ...thinking('none'), policy: platform.BRAIN_EXPLORE_POLICY } });
    const { body } = await report(boss);
    expect(body).toMatchObject({ policy: platform.BRAIN_POLICY, thoughts: 2, agreed: 1, differs: [{ shown: 'store_offer', brain: 'none', decisions: 1 }] });
    expect((body as { arms: unknown }).arms).toEqual([{ arm: 'brain', players: 1, visitDays: 2, cents: 0 }]);
  });

  it('counts a visit on any page from the first thought on, so a half that goes straight to a game is not read as gone', async () => {
    const ana = await player();
    await sitting(ana, at(-6 * DAY)); // before it was first thought about
    await shown(ana, 'plus_offer', at(-5 * DAY), { thought: thinking('plus_offer', 'brain', true) });
    await sitting(ana, at(-5 * DAY + HOUR)); // the same day: one visit
    await sitting(ana, at(-4 * DAY));
    await sitting(ana, at(-2 * DAY));
    const { arms } = await platformRepo.brain.read({ tenantId: TENANT_ID, since: at(-28 * DAY), visitsSince: at(-28 * DAY), live: true, policies: RULES });
    expect(arms).toEqual([{ arm: 'brain', players: 1, visitDays: 3, cents: 0 }]);
  });

  it('counts visits only as far back as visits are kept, however long the window, and money over all of it', async () => {
    expect(platform.BRAIN_LEARN_DAYS).toBeLessThan(platform.SITTING_KEEP_DAYS);
    const boss = await signIn(world, 'boss');
    await promote(boss, 'admin');
    const ana = await player();
    await shown(ana, 'plus_offer', at(-45 * DAY), { thought: thinking('plus_offer') }); // the game visits of these weeks are gone
    await shown(ana, 'plus_offer', at(-40 * DAY), { thought: thinking('plus_offer') });
    await payment(ana, at(-40 * DAY + HOUR));
    await shown(ana, 'plus_offer', at(-3 * DAY), { thought: thinking('plus_offer') });
    await sitting(ana, at(-2 * DAY));
    const { body: long } = await report(boss, '?days=56');
    expect(long).toMatchObject({ visitsSince: '2027-03-18T00:00:00.000Z', arms: [{ players: 1, visitDays: 2, cents: 499 }] });
    const { body: short } = await report(boss, '?days=7');
    expect(short.visitsSince).toBe(short.since);
  });

  it('is for admins, at their own campus whatever they ask for', async () => {
    expect((await report(null)).status).toBe(401);
    const ana = await signIn(world, 'ana');
    expect((await report(ana)).status).toBe(403);
    await promote(ana, 'moderator');
    expect((await report(ana)).status).toBe(403);
    await promote(ana, 'admin');
    expect((await report(ana, '?campus=somewhere-else')).body.campus).toBe(TENANT_ID);
  });
});
