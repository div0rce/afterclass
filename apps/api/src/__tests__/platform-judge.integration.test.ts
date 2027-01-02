// The judge against the database (ADR-0046): each experiment starts by itself with its plan stored, is
// read on its date from the rows players leave behind, once, and the winner is what everyone then gets.
// Plans and reads cannot be changed. Players and payments are written straight to the tables.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { feed, platform } from '@quad/core';
import { feedArm, planHash, runJudge, settled } from '../platform/judge.js';
import { mergeRewards } from '../platform/rewards.js';
import type { Payments } from '../platform/platform.js';
import type { StripeClient } from '../platform/stripe.js';
import { PLATFORM_HOST, TENANT_ID, call, makeWorld, platformRepo, policyId, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const START = '2027-03-01T15:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** `days` after the start. */
const on = (days: number, ms = 0): Date => new Date(Date.parse(START) + days * DAY + ms);

let world: World;
let clock = on(0);
let made = 0;
const warned: string[] = [];
const stripe = { getPrice: async () => ({ amountCents: 499, currency: 'usd', interval: 'month' }) } as unknown as StripeClient;
/** Afterclass+ on sale, so there is an offer to show. */
const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: 'whsec_test', prices: {} };

/** The judge's own view of the platform, on this file's clock. A new one asks afresh who won. */
const desk = (rewards: unknown = {}) => ({ repo: platformRepo, now: () => clock, warn: (m: string, e: unknown) => void warned.push(`${m}: ${(e as Error).message}`), rewards: mergeRewards(rewards) });
const look = async (when: Date, rewards: unknown = {}): Promise<void> => {
  clock = when;
  await runJudge(desk(rewards));
};
const readsOf = (experiment: string) => prisma.experimentRead.findMany({ where: { experiment }, orderBy: { due: 'asc' } });
const runOf = (id: string) => prisma.experimentRun.findUnique({ where: { id } });

/** `n` players straight in the table. */
async function crowd(n: number, over: { isSynthetic?: boolean } = {}): Promise<string[]> {
  const ids = Array.from({ length: n }, () => `jd${++made}`);
  await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@rutgers.edu`, status: 'active', createdAt: on(-90), ...over })) });
  return ids;
}
async function started(id: platform.JudgedId, at = on(0)): Promise<void> {
  const plan = platform.PLANS[id];
  await platformRepo.judge.start({ id, plan, planHash: planHash(plan), startedAt: at, now: at });
}
/** Written as if the judge had read it: O-01 over, so C-01 may begin. */
async function over(id: platform.JudgedId, winner: string, verdict: 'met' | 'not_met' = 'met'): Promise<void> {
  await started(id, on(-100));
  await platformRepo.judge.record({ experiment: id, kind: 'read', due: on(-44), at: on(-44), verdict, because: 'test', winner, numbers: {} });
}

/** O-01: each player in `arm` is shown an offer on `days` days, follows it on `acted` of them, and is back on day 7 or not. */
async function offers(arm: platform.OfferArm, ids: string[], days: number, acted: number, back: number): Promise<void> {
  const policy = `${platform.BASELINE_POLICY}+${platform.offerPolicyName(arm)}`;
  const versions = [await policyId('next-baseline')];
  await prisma.experimentExposure.createMany({ data: ids.map((userId) => ({ experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId, arm, zeroCharges: false, createdAt: on(0) })) });
  await prisma.decision.createMany({ data: ids.flatMap((userId) => Array.from({ length: days }, (_, d) => ({
    tenantId: TENANT_ID, userId, surface: 'home', policy, policyVersions: versions, action: 'plus_offer', candidates: [], createdAt: on(d, HOUR), outcome: d < acted ? 'acted' : 'none', outcomeAt: on(d, 2 * HOUR),
  }))) });
  await prisma.gameDay.createMany({ data: ids.slice(0, back).map((userId) => ({ userId, tenantId: TENANT_ID, gameId: 'quad', day: new Date(on(7).toISOString().slice(0, 10)) })) });
}

/** C-01: a thought while live, `payers` of them pay `cents`, and everyone has `visits` days here. */
async function half(arm: platform.BrainArm, ids: string[], payers: number, cents: number, visits: number): Promise<void> {
  const versions = [await policyId('next-baseline')];
  await prisma.decision.createMany({ data: ids.map((userId) => ({
    tenantId: TENANT_ID, userId, surface: 'home', policy: 'baseline-1', policyVersions: versions, action: 'none', candidates: [], createdAt: on(0, HOUR),
    thought: { policy: 'brain-2', action: 'none', situation: 'quiet', explored: false, choices: 3, moves: [], arm, live: true },
  })) });
  await prisma.moneyEvent.createMany({ data: ids.slice(0, payers).map((userId) => ({ id: `me_${userId}`, source: 'plus', kind: 'paid', ref: `r_${userId}`, amountCents: cents, currency: 'usd', at: on(1), tenantId: TENANT_ID, userId, decisionAction: null, postedAt: on(1) })) });
  await visit(ids, visits, 30);
}
const visit = (ids: string[], visits: number, from: number) => prisma.sitting.createMany({ data: ids.flatMap((userId) => Array.from({ length: visits }, (_, d) => ({ tenantId: TENANT_ID, userId, startedAt: on(from + d), endedAt: on(from + d, 60_000), firstSurface: 'feed', lastSurface: 'feed' }))) });

beforeEach(async () => {
  await reset();
  await seedWorld();
  warned.length = 0;
  clock = on(0);
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('starting', () => {
  it('starts nothing where nothing has happened, and O-01 and P-01 at their first exposure, with the plan and its hash', async () => {
    await look(on(0), { feed: { learnFrom: 0 } });
    expect(await prisma.experimentRun.count()).toBe(0);

    const [a, b] = await crowd(2) as [string, string];
    const [load] = await crowd(1, { isSynthetic: true }) as [string];
    await prisma.experimentExposure.createMany({ data: [
      // A load run before the first player starts nothing.
      { experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId: load, arm: 'bandit', zeroCharges: false, createdAt: on(0) },
      { experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId: a, arm: 'bandit', zeroCharges: false, createdAt: on(1) },
      { experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId: b, arm: 'rotation', zeroCharges: false, createdAt: on(2) },
      { experiment: platform.PULSE_EXPERIMENT, tenantId: TENANT_ID, userId: a, arm: 'pulse', zeroCharges: true, createdAt: on(3) },
    ] });
    await look(on(4), { feed: { learnFrom: 0 } });
    expect((await runOf('O-01'))?.startedAt).toEqual(on(1));
    expect((await runOf('P-01'))?.startedAt).toEqual(on(3));
    expect(await runOf('O-01')).toMatchObject({ planHash: planHash(platform.PLANS['O-01']), plan: JSON.parse(JSON.stringify(platform.PLANS['O-01'])) });
    expect(await runOf('C-01')).toBeNull();
    expect(await runOf('M-01')).toBeNull();
  });

  it('starts M-01 on the day the feed starts learning, not before', async () => {
    await look(on(0), { feed: { learnFrom: 20270302 } });
    expect(await runOf('M-01')).toBeNull();
    await look(on(1), { feed: { learnFrom: 20270302 } });
    expect((await runOf('M-01'))?.startedAt).toEqual(new Date('2027-03-02T00:00:00Z'));
  });

  it('starts C-01 when O-01 is over, unless told only to write down', async () => {
    await over('O-01', 'rotation', 'not_met');
    await look(on(0), { experiments: { act: 0 } });
    expect(await runOf('C-01')).toBeNull();
    await look(on(1));
    expect((await runOf('C-01'))?.startedAt).toEqual(on(1));
    // Two servers, or a second look, start it once.
    await Promise.all([look(on(2)), look(on(2))]);
    expect((await runOf('C-01'))?.startedAt).toEqual(on(1));
  });
});

describe('O-01', () => {
  it('is read on its date and not before, once, and gives everyone the bandit when it was met', async () => {
    await offers('bandit', await crowd(40), 10, 3, 20);
    await offers('rotation', await crowd(40), 10, 1, 20);
    await look(on(56, -1));
    expect(await readsOf('O-01')).toEqual([]);
    await look(on(57));
    const [read, ...rest] = await readsOf('O-01');
    expect(rest).toEqual([]);
    expect(read).toMatchObject({ kind: 'read', verdict: 'met', winner: 'bandit', due: on(56), at: on(57) });
    const numbers = read?.numbers as unknown as platform.Reading;
    expect(numbers.test).toMatchObject({ players: 40, units: 400, metric: { n: 400, value: 0.3 }, guards: { 'back on day 7': { n: 40, value: 0.5 } } });
    expect(numbers.control.metric?.value).toBe(0.1);
    // C-01, which waited for it, begins in the same pass.
    expect((await runOf('C-01'))?.startedAt).toEqual(on(57));
    await look(on(58));
    expect(await readsOf('O-01')).toHaveLength(1);
  });

  it('taken two weeks late, counts nothing from after its date', async () => {
    const rotation = await crowd(40);
    await offers('bandit', await crowd(40), 10, 3, 20);
    await offers('rotation', rotation, 10, 1, 20);
    // While the server was off: rotation has ten good days, and new players come who are not of these 56 days.
    const versions = [await policyId('next-baseline')];
    const policy = `${platform.BASELINE_POLICY}+${platform.offerPolicyName('rotation')}`;
    await prisma.decision.createMany({ data: rotation.flatMap((userId) => Array.from({ length: 10 }, (_, d) => ({
      tenantId: TENANT_ID, userId, surface: 'home', policy, policyVersions: versions, action: 'plus_offer', candidates: [], createdAt: on(57 + d), outcome: 'acted', outcomeAt: on(57 + d, HOUR),
    }))) });
    await prisma.experimentExposure.createMany({ data: (await crowd(5)).map((userId) => ({ experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId, arm: 'rotation', zeroCharges: false, createdAt: on(58) })) });
    await look(on(70));
    const [read] = await readsOf('O-01');
    expect(read).toMatchObject({ due: on(56), at: on(70), verdict: 'met', winner: 'bandit' });
    expect((read?.numbers as unknown as platform.Reading).control).toMatchObject({ players: 40, units: 400, metric: { value: 0.1 } });
  });

  it('gives everyone rotation when fewer bandit players came back on day 7, whatever it sold', async () => {
    await offers('bandit', await crowd(40), 10, 5, 19);
    await offers('rotation', await crowd(40), 10, 1, 20);
    await look(on(56));
    expect((await readsOf('O-01'))[0]).toMatchObject({ verdict: 'not_met', because: 'back on day 7 fell', winner: 'rotation' });
  });

  it('waits once when too few came, then settles on rotation, and a load-test account is not a player', async () => {
    await offers('bandit', await crowd(29), 12, 6, 20);
    await offers('bandit', await crowd(40, { isSynthetic: true }), 12, 6, 20);
    await offers('rotation', await crowd(40), 10, 1, 20);
    await look(on(56));
    expect((await readsOf('O-01'))[0]).toMatchObject({ verdict: 'short', winner: null, because: 'too few players in bandit' });
    await look(on(84));
    expect((await readsOf('O-01')).map((r) => [r.verdict, r.winner])).toEqual([['short', null], ['short', 'rotation']]);
    await look(on(200));
    expect(await readsOf('O-01')).toHaveLength(2);
  });

  it('is never read once its plan has been edited: it says so instead', async () => {
    await offers('bandit', await crowd(40), 10, 3, 20);
    await platformRepo.judge.start({ id: 'O-01', plan: { edited: true }, planHash: 'a'.repeat(64), startedAt: on(0), now: on(0) });
    await look(on(60));
    expect(await readsOf('O-01')).toEqual([]);
    expect(warned).toContain('O-01 is not read: its plan changed after it started');
  });
});

describe('P-01', () => {
  it('reads who came back within 24 hours, of players with no charge', async () => {
    const versions = [await policyId('next-baseline')];
    const put = async (arm: platform.PulseArm, n: number, back: number, zeroCharges: boolean) => {
      const ids = await crowd(n);
      await prisma.experimentExposure.createMany({ data: ids.map((userId) => ({ experiment: platform.PULSE_EXPERIMENT, tenantId: TENANT_ID, userId, arm, zeroCharges, createdAt: on(0) })) });
      await prisma.decision.createMany({ data: ids.slice(0, back).map((userId) => ({ tenantId: TENANT_ID, userId, surface: 'home', policy: 'baseline-1', policyVersions: versions, action: 'none', candidates: [], createdAt: on(0, 5 * HOUR) })) });
    };
    await put('pulse', 60, 45, true);
    await put('holdout', 60, 15, true);
    await put('holdout', 60, 60, false); // with a charge: not the registered population
    await look(on(42));
    const [read] = await readsOf('P-01');
    expect(read).toMatchObject({ verdict: 'met', winner: 'pulse' });
    expect((read?.numbers as unknown as platform.Reading).control).toMatchObject({ players: 60, metric: { value: 0.25 } });
  });
});

describe('M-01', () => {
  const FROM = '2027-03-01';
  const shows = async (arm: feed.LearnArm, ids: string[], done: number, back: boolean, random = false) => {
    const days = back ? ['2027-03-01', '2027-03-02', '2027-03-03'] : ['2027-03-01', '2027-03-03'];
    await prisma.feedShow.createMany({ data: ids.flatMap((userId) => days.flatMap((day) => Array.from({ length: 10 }, (_, slot) => {
      const at = new Date(`${day}T16:00:00Z`);
      return { tenantId: TENANT_ID, userId, day, slot: slot + (random ? 50 : 0), kind: 'board', item: `b${slot}`, random, arm, situation: 'day-new', servedAt: at, shownAt: at, doneAt: slot < done ? at : null };
    }))) });
    if (!random) await prisma.dailyRun.createMany({ data: ids.map((userId) => ({ tenantId: TENANT_ID, userId, day: new Date(FROM), startedAt: on(0), finishedAt: on(0, HOUR) })) });
  };

  it('counts cards done of cards shown per player, leaves random draws out, and gives everyone the winner', async () => {
    const learned = await crowd(110);
    await shows('learned', learned, 4, true);
    await shows('learned', learned, 10, true, true); // random draws say nothing about the ranking
    await shows('start', await crowd(110), 2, true);
    const rewards = { feed: { learnFrom: 20270301 } };
    await look(new Date('2027-03-02T00:00:00Z'), rewards);
    await look(new Date('2027-03-15T00:00:00Z'), rewards);
    const [read] = await readsOf('M-01');
    expect(read).toMatchObject({ verdict: 'met', winner: 'learned' });
    // Days: three each. Back the next day after two of the three; the daily game finished on one.
    expect((read?.numbers as unknown as platform.Reading).test).toMatchObject({ players: 110, units: 330, metric: { value: 0.4 }, guards: { 'back the next day': { value: 2 / 3 }, 'daily game finished': { value: 1 / 3 } } });

    for (const id of [...learned, 'someone-new']) expect(await feedArm(desk(rewards), id, '2027-03-15', '2027-03-01')).toBe('learned');
    // Learning switched off is still off, and `act` 0 leaves each player their own arm.
    expect(await feedArm(desk(rewards), 'x', '2027-03-15', null)).toBe('start');
    const own = learned.map((id) => feed.learnArm(id, '2027-03-15', '2027-03-01'));
    expect(own).toContain('start');
    expect(await Promise.all(learned.map((id) => feedArm(desk({ experiments: { act: 0 } }), id, '2027-03-15', '2027-03-01')))).toEqual(own);
  });

  it('keeps the start feed when the learned one sends players away', async () => {
    await shows('learned', await crowd(160), 5, false);
    await shows('start', await crowd(160), 2, true);
    await started('M-01', new Date('2027-03-01T00:00:00Z'));
    await look(new Date('2027-03-15T00:00:00Z'), { feed: { learnFrom: 20270301 } });
    expect((await readsOf('M-01'))[0]).toMatchObject({ verdict: 'not_met', because: 'back the next day fell', winner: 'start' });
  });

  it('at its second read does not take a visit that was deleted for one that never happened', async () => {
    const begin = new Date('2027-03-01T00:00:00Z');
    const dayAt = (n: number, hour: number): Date => new Date(begin.getTime() + n * DAY + hour * HOUR);
    const versions = [await policyId('next-baseline')];
    // Every other day in the first two weeks and the last two, and back the day after each time.
    const days = [1, 3, 5, 7, 41, 43, 45, 47];
    const cards = async (arm: feed.LearnArm, done: number): Promise<string[]> => {
      const ids = await crowd(120);
      await prisma.feedShow.createMany({ data: ids.flatMap((userId) => days.flatMap((n) => Array.from({ length: 5 }, (_, slot) => {
        const at = dayAt(n, 16);
        return { tenantId: TENANT_ID, userId, day: at.toISOString().slice(0, 10), slot, kind: 'board', item: `b${slot}`, random: false, arm, situation: 'day-new', servedAt: at, shownAt: at, doneAt: slot < done ? at : null };
      }))) });
      return ids;
    };
    const [learned, start] = [await cards('learned', 3), await cards('start', 1)];
    // The learned half comes back to its room, which only a visit says; the other to the homepage, whose decisions are kept 90 days.
    await prisma.sitting.createMany({ data: learned.flatMap((userId) => days.map((n) => ({ tenantId: TENANT_ID, userId, startedAt: dayAt(n + 1, 16), endedAt: dayAt(n + 1, 17), firstSurface: 'room', lastSurface: 'room' }))) });
    await prisma.decision.createMany({ data: start.flatMap((userId) => days.map((n) => ({ tenantId: TENANT_ID, userId, surface: 'home', policy: 'baseline-1', policyVersions: versions, action: 'none', candidates: [], createdAt: dayAt(n + 1, 16) }))) });
    await started('M-01', begin);
    await platformRepo.judge.record({ experiment: 'M-01', kind: 'read', due: dayAt(14, 0), at: dayAt(14, 0), verdict: 'short', because: 'test', winner: null, numbers: {} });

    await platformRepo.sittings.sweep(new Date(dayAt(56, 0).getTime() - platform.SITTING_KEEP_DAYS * DAY));
    expect(await prisma.sitting.count()).toBe(120 * 4);
    await look(dayAt(56, 0), { feed: { learnFrom: 20270301 } });
    const read = (await readsOf('M-01'))[1];
    expect(read).toMatchObject({ verdict: 'met', winner: 'learned' });
    // The cards of all eight days, and the return after the four whose visits are still stored.
    const back = { n: 480, value: 1 };
    expect(read?.numbers).toMatchObject({ test: { units: 960, metric: { value: 0.6 }, guards: { 'back the next day': back } }, control: { units: 960, metric: { value: 0.2 }, guards: { 'back the next day': back } } });
  });

  it('excludes old feed cards first seen after the read, both as exposures and as returns', async () => {
    const [first, later] = (await crowd(2)).sort() as [string, string];
    const at = on(14);
    const after = new Date(at.getTime() + 1);
    const card = (userId: string, day: string, slot: number, shownAt: Date) => ({
      userId, tenantId: TENANT_ID, day, slot, kind: 'board', item: `b${slot}`, random: false, arm: 'start', situation: 'day-new', servedAt: on(0), shownAt,
    });
    await prisma.feedShow.createMany({ data: [
      card(first, FROM, 0, at),
      card(first, FROM, 1, after),
      card(first, '2027-03-02', 0, after),
      card(later, FROM, 0, after),
    ] });
    const rows = (when: Date) => platformRepo.judge.feedArms({ from: FROM, until: '2027-03-02', backFrom: FROM, at: when, zones: new Map([[TENANT_ID, 'America/New_York']]) });
    expect(await rows(at)).toMatchObject([{ shown: 1, days: 1, back: 0 }]);
    expect(await rows(after)).toMatchObject([{ shown: 2, days: 1, back: 1 }, { shown: 1, days: 1, back: 0 }]);
  });

  it('counts a visit late in the evening on the campus day, not the UTC one', async () => {
    const [id] = await crowd(1) as [string];
    await shows('start', [id], 1, false); // March 1 and 3
    const row = async () => (await platformRepo.judge.feedArms({ from: FROM, until: '2027-03-02', backFrom: FROM, at: on(30), zones: new Map([[TENANT_ID, 'America/New_York']]) }))[0];
    // 9 PM on March 1 in New Brunswick is March 2 in UTC: the same day here, so not a return.
    await prisma.sitting.create({ data: { tenantId: TENANT_ID, userId: id, startedAt: new Date('2027-03-02T02:00:00Z'), endedAt: new Date('2027-03-02T02:05:00Z'), firstSurface: 'feed', lastSurface: 'feed' } });
    expect(await row()).toMatchObject({ days: 1, back: 0 });
    // 9 PM on March 2 is March 3 in UTC: the next day here.
    await prisma.sitting.create({ data: { tenantId: TENANT_ID, userId: id, startedAt: new Date('2027-03-03T02:00:00Z'), endedAt: new Date('2027-03-03T02:05:00Z'), firstSurface: 'feed', lastSurface: 'feed' } });
    expect(await row()).toMatchObject({ days: 1, back: 1 });
  });
});

describe('C-01', () => {
  beforeEach(async () => {
    await over('O-01', 'bandit');
    await started('C-01');
  });

  it('gives everyone the brain when its half paid more and did not visit less', async () => {
    await half('brain', await crowd(310), 90, 499, 10);
    await half('rules', await crowd(310), 30, 499, 10);
    await look(on(56));
    const read = (await readsOf('C-01')).find((r) => r.kind === 'read');
    expect(read).toMatchObject({ verdict: 'met', winner: 'brain' });
    const numbers = read?.numbers as unknown as platform.Reading;
    expect(numbers.gap?.value).toBeCloseTo((60 * 499) / 310, 6);
    expect(numbers.gap?.low).toBeGreaterThan(0);
  });

  it('taken late, counts no payment, visit or player from after its date', async () => {
    const [brain, rules] = [await crowd(310), await crowd(310)];
    await half('brain', brain, 90, 499, 10);
    await half('rules', rules, 30, 499, 10);
    // While the server was off, the rules half pays more and visits more.
    await prisma.moneyEvent.createMany({ data: rules.map((userId) => ({ id: `late_${userId}`, source: 'plus', kind: 'paid', ref: `late_${userId}`, amountCents: 999, currency: 'usd', at: on(57), tenantId: TENANT_ID, userId, decisionAction: null, postedAt: on(57) })) });
    await visit(rules, 3, 57);
    await look(on(60));
    const read = (await readsOf('C-01')).find((r) => r.kind === 'read');
    expect(read).toMatchObject({ due: on(56), at: on(60), verdict: 'met', winner: 'brain' });
    expect((read?.numbers as unknown as platform.Reading).gap?.value).toBeCloseTo((60 * 499) / 310, 6);
  });

  it('taken so late that no visit is left, says it is short: a guard nobody could measure did not hold', async () => {
    await half('brain', await crowd(310), 90, 499, 10);
    await half('rules', await crowd(310), 30, 499, 10);
    await look(on(88));
    expect((await readsOf('C-01')).find((r) => r.kind === 'read')).toMatchObject({ due: on(56), verdict: 'short', winner: null, because: 'too few players in brain to read "visit days"' });
  });

  it('stops at a weekly look, for good, when its half is leaving; a week of good news decides nothing', async () => {
    const [brain, rules] = [await crowd(120), await crowd(120)];
    await half('brain', brain, 100, 999, 0);
    await half('rules', rules, 0, 0, 0);
    await look(on(7));
    expect(await readsOf('C-01')).toMatchObject([{ kind: 'check', verdict: 'fine', winner: null }]);
    await visit(rules, 5, 8);
    await look(on(14));
    const stop = (await readsOf('C-01'))[1];
    expect(stop).toMatchObject({ kind: 'check', verdict: 'stopped', because: 'visit days fell', winner: 'rules' });
    await look(on(56));
    expect(await readsOf('C-01')).toHaveLength(2);
  });
});

describe('what players get once an experiment is over', () => {
  const next = (p: Player) => call<platform.NextResponse>(world, p, 'POST', '/api/v1/next', { quad: false });
  const start = async (rewards: unknown = {}): Promise<void> => {
    await world?.app.close();
    world = await makeWorld({ at: START, sessionTtlSeconds: 90 * 24 * 3600, payments, rewards });
  };
  const adult = async (arm: (id: string) => boolean): Promise<Player> => {
    for (;;) {
      const p = await signIn(world, `judge${++made}`);
      if (!arm(p.userId)) continue;
      await prisma.user.update({ where: { id: p.userId }, data: { createdAt: on(-60), adultAttestedAt: on(-50) } });
      return p;
    }
  };
  const row = async (p: Player) => {
    const res = await next(p);
    expect(res.status).toBe(200);
    return prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
  };

  it('O-01: every enrolled player gets the winner, no more exposures are stored, and a minor stays on rotation', async () => {
    await over('O-01', 'bandit');
    await start();
    const was = await adult((id) => platform.offerArm(id) === 'rotation');
    expect((await row(was)).policy).toBe('baseline-1+o01-bandit');
    expect(await prisma.experimentExposure.count({ where: { userId: was.userId } })).toBe(0);
    const kid = await signIn(world, `judge${++made}`);
    expect((await row(kid)).policy).toBe('baseline-1+rotation');
  });

  it('O-01: nothing moves while `act` is 0', async () => {
    await over('O-01', 'bandit');
    await start({ experiments: { act: 0 } });
    expect((await row(await adult((id) => platform.offerArm(id) === 'rotation'))).policy).toBe('baseline-1+o01-rotation');
  });

  it('C-01: the brain chooses for its half while it runs, for everyone once it won, for nobody once it lost', async () => {
    await over('O-01', 'rotation', 'not_met');
    await started('C-01');
    await start();
    const chose = async (arm: platform.BrainArm) => (await row(await adult((id) => platform.brainArm(id) === arm))).policy.startsWith('brain-');
    expect([await chose('brain'), await chose('rules')]).toEqual([true, false]);

    await platformRepo.judge.record({ experiment: 'C-01', kind: 'read', due: on(-1), at: on(0), verdict: 'met', because: 'test', winner: 'brain', numbers: {} });
    await start();
    expect([await chose('brain'), await chose('rules')]).toEqual([true, true]);
  });

  it('C-01: lost means the rules choose for everyone, whatever day was set by hand', async () => {
    await started('C-01', on(-10));
    await platformRepo.judge.record({ experiment: 'C-01', kind: 'check', due: on(-3), at: on(-3), verdict: 'stopped', because: 'test', winner: 'rules', numbers: {} });
    await start({ brain: { liveFrom: 20270201 } });
    expect((await row(await adult((id) => platform.brainArm(id) === 'brain'))).policy).toMatch(/^baseline-1/);
  });

  it('goes on with what it last knew when it cannot be read', async () => {
    await over('O-01', 'bandit');
    const d = desk();
    expect((await settled(d)).winner('O-01')).toBe('bandit');
    const judge = platformRepo.judge as { runs: typeof platformRepo.judge.runs };
    const real = judge.runs;
    judge.runs = async () => { throw new Error('the database is away'); };
    try {
      clock = on(0, 2 * 60_000);
      expect((await settled(d)).winner('O-01')).toBe('bandit');
      expect((await settled(desk())).winner('O-01')).toBeNull();
      expect(warned).toHaveLength(2);
    } finally {
      judge.runs = real;
    }
  });

  it('is run by the timer, at most once an hour', async () => {
    await start({ feed: { learnFrom: 20270301 } });
    await world.app.runEvents?.();
    expect(await runOf('M-01')).not.toBeNull();
    const [a] = await crowd(1) as [string];
    await prisma.experimentExposure.create({ data: { experiment: platform.OFFERS_EXPERIMENT, tenantId: TENANT_ID, userId: a, arm: 'bandit', zeroCharges: false, createdAt: on(0) } });
    world.clock.now += 59 * 60_000;
    await world.app.runEvents?.();
    expect(await runOf('O-01')).toBeNull();
    world.clock.now += 60_000;
    await world.app.runEvents?.();
    expect(await runOf('O-01')).not.toBeNull();
  });
});

describe('the staff read', () => {
  it('is the operator\'s alone, and says what is running, what is over and when it is read next', async () => {
    world = await makeWorld({ at: START });
    await over('O-01', 'bandit');
    await started('C-01');
    await platformRepo.judge.start({ id: 'M-01', plan: {}, planHash: 'b'.repeat(64), startedAt: on(0), now: on(0) });
    const url = '/api/v1/staff/experiments';
    expect((await call(world, null, 'GET', url)).status).toBe(401);
    const p = await signIn(world, `judge${++made}`);
    expect((await call(world, p, 'GET', url)).status).toBe(403);
    await promote(p, 'admin');
    expect((await call(world, p, 'GET', url)).status).toBe(403);
    await promote(p, 'operator');
    const res = await world.app.inject({ method: 'GET', url, headers: { host: PLATFORM_HOST, cookie: p.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const seen = res.json<platform.StaffExperimentsResponse>();
    expect(seen.acts).toBe(true);
    expect(seen.experiments.map((e) => [e.id, e.state, e.winner, e.nextRead])).toEqual([
      ['P-01', 'waiting', null, null],
      ['O-01', 'over', 'bandit', null],
      ['M-01', 'changed', null, null],
      ['C-01', 'running', null, on(56).toISOString()],
      ['W-01', 'waiting', null, null],
    ]);
    expect(seen.experiments[1]?.reads).toHaveLength(1);
    expect(seen.forecasts.back).toEqual({ days: 0, brier: null, plain: null, bins: [] });
  });

  it('sets what the brain said against what happened: back the next day, and paid', async () => {
    const versions = [await policyId('next-baseline')];
    const [a, b] = await crowd(2) as [string, string];
    const think = (userId: string, when: Date) => prisma.decision.create({ data: {
      tenantId: TENANT_ID, userId, surface: 'home', policy: 'baseline-1', policyVersions: versions, action: 'plus_offer', candidates: [], createdAt: when,
      thought: { policy: 'brain-2', action: 'none', situation: 'quiet', explored: false, choices: 3, arm: 'rules', live: false, moves: [{ action: 'plus_offer', back: 0.8, paid: 0.05 }, { action: 'none', back: 0.1, paid: 0 }] },
    } });
    await think(a, on(0));
    await think(b, on(0));
    await prisma.sitting.create({ data: { tenantId: TENANT_ID, userId: a, startedAt: on(1), endedAt: on(1, 60_000), firstSurface: 'feed', lastSurface: 'feed' } });
    await prisma.moneyEvent.create({ data: { id: 'me_cal', source: 'plus', kind: 'paid', ref: 'cal', amountCents: 499, currency: 'usd', at: on(0, HOUR), tenantId: TENANT_ID, userId: b, decisionAction: 'plus_offer', postedAt: on(1) } });
    // The forecast of the card that was shown, not of the one the brain would have shown.
    expect(await platformRepo.brain.forecasts({ now: on(3), days: 28 })).toEqual([
      { what: 'back', p: 0.8, days: 2, hits: 1 },
      { what: 'paid', p: 0.05, days: 2, hits: 1 },
    ]);
    // A day whose tomorrow is not over is left out.
    expect(await platformRepo.brain.forecasts({ now: on(1), days: 28 })).toEqual([]);
  });
});

describe('what is written stays written', () => {
  it('refuses to change or remove a plan or a read', async () => {
    await over('O-01', 'bandit');
    await expect(prisma.experimentRun.update({ where: { id: 'O-01' }, data: { planHash: 'c'.repeat(64) } })).rejects.toThrow(/append-only/i);
    await expect(prisma.experimentRun.deleteMany()).rejects.toThrow(/append-only/i);
    await expect(prisma.experimentRead.updateMany({ data: { winner: 'rotation' } })).rejects.toThrow(/append-only/i);
    await expect(prisma.experimentRead.deleteMany()).rejects.toThrow(/append-only/i);
    await expect(prisma.$executeRawUnsafe('TRUNCATE TABLE "experiment_reads"')).rejects.toThrow(/append-only/i);
  });

  it('refuses a second winner, an early read, a check that wins and a read of nothing', async () => {
    await started('C-01');
    const put = (over: Partial<Parameters<typeof platformRepo.judge.record>[0]>) => platformRepo.judge.record({ experiment: 'C-01', kind: 'read', due: on(56), at: on(56), verdict: 'met', because: 't', winner: 'brain', numbers: {}, ...over });
    await expect(put({ at: on(55) })).rejects.toThrow();
    await expect(put({ kind: 'check', verdict: 'met' })).rejects.toThrow();
    await expect(put({ verdict: 'met', winner: null })).rejects.toThrow();
    await expect(put({ experiment: 'O-01' })).rejects.toThrow();
    expect(await put({})).toBe(true);
    expect(await put({ verdict: 'not_met', winner: 'rules' })).toBe(false);
    expect(await put({ due: on(84), at: on(84), winner: 'rules', verdict: 'not_met' })).toBe(false);
    expect(await readsOf('C-01')).toMatchObject([{ winner: 'brain' }]);
  });
});
