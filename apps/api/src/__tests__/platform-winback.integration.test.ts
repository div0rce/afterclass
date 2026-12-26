// Save and win back, end to end (ADR-0039, docs/NOTIFICATIONS.md §15): each kind of loss brings one inbox
// line and one email with the true date and Stripe's price, once, at the right time; the held half gets
// nothing; nobody who must not be sold to is; and what the judge decides from the two halves is what
// everyone then gets. Records are written as the webhook would leave them: nothing here reaches Stripe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { CATALOG } from '../platform/catalog.js';
import { planHash, runJudge } from '../platform/judge.js';
import { mergeRewards } from '../platform/rewards.js';
import type { Payments } from '../platform/platform.js';
import type { StripeClient } from '../platform/stripe.js';
import { TENANT_ID, call, makeWorld, platformRepo, policyId, prisma, reset, seedWorld, signIn, type World } from './harness.js';

/** 11 AM on a Monday in New Brunswick, in term. */
const NOW = '2027-04-19T15:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (days: number): Date => new Date(Date.parse(NOW) + days * DAY);
const stripe = { getPrice: async (id: string) => ({ amountCents: id === 'price_starter' ? 299 : 599, currency: 'usd', interval: id === 'price_starter' ? null : 'month' }) } as unknown as StripeClient;
const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: 'whsec_test', prices: { starter: 'price_starter' } };

let world: World;
let n = 0;
/** An id in this half, not used yet. */
const idIn = (arm: platform.WinbackArm): string => {
  for (;;) {
    const id = `wb${++n}`;
    if (platform.winbackArm(id) === arm) return id;
  }
};
async function player(over: { arm?: platform.WinbackArm; isSynthetic?: boolean; minorSaidAt?: Date; adultAttestedAt?: Date | null; status?: string; banned?: boolean; offersOffAt?: Date; plusCheckoutAt?: Date } = {}): Promise<string> {
  const { arm = 'sent', banned, ...user } = over;
  const id = idIn(arm);
  await prisma.user.create({ data: { id, email: `${id}@rutgers.edu`, status: 'active', adultAttestedAt: at(-40), ...user, memberships: { create: { tenantId: TENANT_ID, role: 'player', status: banned ? 'banned' : 'active' } } } });
  return id;
}
const sub = (userId: string, ends: number, over: { status?: string; cancelAtPeriodEnd?: boolean; createdAt?: Date } = {}) =>
  prisma.plusSubscription.create({ data: { id: `sub_wb_${++n}`, userId, customerId: `cus_${n}`, status: 'active', currentPeriodStart: at(ends - 30), currentPeriodEnd: at(ends), amountCents: 499, currency: 'usd', createdAt: at(ends - 30), ...over } });
const leaving = async (over: Parameters<typeof player>[0] = {}): Promise<string> => {
  const id = await player(over);
  await sub(id, 2, { cancelAtPeriodEnd: true });
  return id;
};
const left = (userId: string, product: string, days: number) => prisma.cataloguePurchase.create({ data: { userId, product, status: 'expired', holdUntil: at(days), createdAt: at(days) } });
const pay = (userId: string, days: number, cents = 499, source = 'plus') =>
  prisma.moneyEvent.create({ data: { id: `me_${++n}`, source, kind: cents < 0 ? 'reversed' : 'paid', ref: `r${n}`, amountCents: cents, currency: 'usd', at: at(days), tenantId: TENANT_ID, userId, postedAt: at(days) } });

const open = async (over: Parameters<typeof makeWorld>[0] = {}): Promise<void> => {
  await world?.app.close();
  world = await makeWorld({ at: NOW, payments, ...over });
};
/** Run the timed pass as the listener would, ten minutes on so it is due. */
const pass = async (): Promise<void> => {
  world.clock.now += 11 * 60_000;
  await world.app.runWinback?.();
};
const lines = (userId: string) => prisma.notification.findMany({ where: { userId, type: 'offer.back' } });
const rows = () => prisma.winback.findMany({ orderBy: { at: 'asc' } });
const mailTo = (userId: string) => world.mail.messages.filter((m) => m.to === `${userId}@rutgers.edu`);

beforeEach(async () => {
  await reset();
  await seedWorld();
  const { starter, plus } = mergeRewards({});
  await platformRepo.economy.syncCatalog(CATALOG.filter((i) => i.id === starter.itemId || i.id === plus.itemId));
  await open();
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('what each loss brings', () => {
  it('a membership about to end: its true last day and their own price, once, however often the pass runs', async () => {
    const id = await leaving();
    await Promise.all([pass(), platformRepo.winback.due({ now: at(0), tenantIds: [], kinds: ['leaving'], after: '', limit: 1 })]);
    await pass();
    expect(await lines(id)).toMatchObject([{ data: { kind: 'leaving', day: 'Wednesday, April 21' } }]);
    const [mail, ...rest] = mailTo(id);
    expect(rest).toEqual([]);
    expect(mail?.subject).toBe('Your Afterclass+ ends Wednesday, April 21');
    expect(mail?.text).toContain('nothing more will be charged');
    expect(mail?.text).toContain('Your tickets and the Plus frame are yours to keep.');
    expect(mail?.text).toContain('$4.99 a month and renews until you cancel');
    expect(mail?.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(await rows()).toMatchObject([{ kind: 'leaving', userId: id, arm: 'sent', emailedAt: expect.any(Date) }]);
  });

  it('two servers at once send one', async () => {
    const id = await leaving();
    const other = await makeWorld({ at: NOW, payments });
    try {
      await Promise.all([world.app.runWinback?.(), other.app.runWinback?.()]);
      expect(await lines(id)).toHaveLength(1);
      expect(world.mail.messages.length + other.mail.messages.length).toBe(1);
    } finally {
      await other.app.close();
    }
  });

  it('a checkout for Afterclass+ that closed unpaid: only once Stripe can no longer take the payment, at the price it sells for now', async () => {
    const id = await player({ plusCheckoutAt: at(-1) });
    await pass();
    expect(await rows()).toEqual([]);
    world.clock.now += 60 * 60_000;
    await pass();
    expect(mailTo(id)[0]?.text).toContain('Nothing was charged');
    expect(mailTo(id)[0]?.text).toContain('$5.99 a month');
  });

  it('says nothing about a checkout that was paid, or to a member', async () => {
    const paid = await player({ plusCheckoutAt: at(-2) });
    await sub(paid, 28, { createdAt: at(-1.9) });
    const member = await player({ plusCheckoutAt: at(-2) });
    await sub(member, 10);
    await pass();
    expect(await rows()).toEqual([]);
  });

  it('something left in the store: named, while it is still on sale, and not once they went back for it', async () => {
    const [a, gone, back] = [await player(), await player(), await player()];
    await left(a, 'starter', -2);
    await left(gone, 'drop:never-was', -2);
    await left(back, 'starter', -2);
    await prisma.cataloguePurchase.create({ data: { userId: back, product: 'starter', status: 'pending', liveKey: `${back}:starter`, sessionId: 'cs_x', holdUntil: at(1), createdAt: at(-1) } });
    await pass();
    expect(await lines(a)).toMatchObject([{ data: { kind: 'store_unpaid', name: 'the starter pack' } }]);
    expect(mailTo(a)[0]?.text).toContain('for $2.99, one payment');
    expect(await rows()).toHaveLength(1);
  });

  it('a membership that ended two weeks ago, not one that ended yesterday, nor one that is back', async () => {
    const id = await player();
    await sub(id, -15, { status: 'canceled' });
    await sub(await player(), -1, { status: 'canceled' });
    const back = await player();
    await sub(back, -15, { status: 'canceled' });
    await sub(back, 14);
    await pass();
    expect(mailTo(id)[0]?.subject).toBe('Your Afterclass+ is off. Want it back?');
    expect(await rows()).toMatchObject([{ kind: 'ended', userId: id }]);
  });

  it('one message of any kind in 30 days, the most pressing first', async () => {
    const id = await leaving();
    await left(id, 'starter', -2);
    await pass();
    await pass();
    expect(await rows()).toMatchObject([{ kind: 'leaving' }]);
  });
});

describe('who gets none', () => {
  it('the held half: written down, and nothing sent', async () => {
    const id = await leaving({ arm: 'held' });
    await pass();
    expect(await rows()).toMatchObject([{ userId: id, arm: 'held', emailedAt: null }]);
    expect(await prisma.notification.count()).toBe(0);
    expect(world.mail.messages).toEqual([]);
    // And the table itself refuses to say one was mailed.
    await expect(prisma.winback.updateMany({ data: { emailedAt: at(0) } })).rejects.toThrow();
  });

  it('anyone not known to be 18, load-test, deleted or banned, who turned it off, or who paid this week', async () => {
    for (const over of [{ adultAttestedAt: null }, { minorSaidAt: at(-1) }, { isSynthetic: true }, { status: 'deleted' }, { banned: true }, { offersOffAt: at(-1) }]) await leaving(over);
    await pay(await leaving(), -3, 299, 'store');
    await pass();
    expect(await rows()).toEqual([]);
  });

  it('nobody at night, on a break, with the money gate closed, with no price, or with the switch at 0', async () => {
    await leaving();
    await open({ at: '2027-04-19T02:00:00.000Z' }); // 10 PM the evening before
    await pass();
    await open({ rewards: { winback: { on: 0 } } });
    await pass();
    await open({ payments: { ...payments, stripe: { getPrice: async () => null } as unknown as StripeClient } });
    await pass();
    await prisma.$executeRaw`DELETE FROM money_gates WHERE surface = 'plus'`;
    await open();
    await pass();
    const onBreak = await player();
    await sub(onBreak, -34 + 2, { cancelAtPeriodEnd: true }); // two days ahead of March 16, in spring break
    await prisma.$executeRaw`INSERT INTO money_gates (surface, state, evidence_kind, reason, approved_at) VALUES ('plus', 'approved', 'pre-gate launch', 'test', now())`;
    await open({ at: '2027-03-16T15:00:00.000Z' });
    await pass();
    expect(await rows()).toEqual([]);
  });

  it('no email without a signing key, but the inbox line; and the one-click unsubscribe stops both', async () => {
    await open({ hashSecret: null });
    const a = await leaving();
    await pass();
    expect([await lines(a), world.mail.messages]).toMatchObject([[{}], []]);

    await open();
    const b = await leaving();
    await pass();
    const token = new URL(/<(.+)>/.exec(mailTo(b)[0]?.headers?.['List-Unsubscribe'] ?? '')?.[1] ?? '').searchParams.get('token');
    expect((await call(world, null, 'POST', '/api/v1/email/unsubscribe', { token })).body).toMatchObject({ kind: 'offer' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: b } })).offersOffAt).not.toBeNull();
    // The next loss, once the 30 days are over, brings nothing.
    await prisma.winback.deleteMany();
    await pass();
    expect(await prisma.winback.count({ where: { userId: b } })).toBe(0);
  });

  it('is a switch in Settings, and goes with the account', async () => {
    const p = await signIn(world, 'ana');
    const res = await call<platform.AccountResponse>(world, p, 'PATCH', '/api/v1/account', { mail: { offers: false } });
    expect(res.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: p.userId } })).offersOffAt).not.toBeNull();
    await prisma.winback.create({ data: { kind: 'ended', ref: 'x', userId: p.userId, tenantId: TENANT_ID, arm: 'sent', at: at(0) } });
    expect(await platformRepo.erasure.erase(p.userId, at(0), [])).toBe('ok');
    expect(await rows()).toEqual([]);
  });

  it('forgets a row after a year', async () => {
    const id = await player();
    await prisma.winback.createMany({ data: [-366, -364].map((d) => ({ kind: 'ended', ref: `r${d}`, userId: id, tenantId: TENANT_ID, arm: 'sent', at: at(d) })) });
    await pass();
    expect(await rows()).toMatchObject([{ ref: 'r-364' }]);
  });
});

describe('W-01', () => {
  const START = -60;
  const desk = (day: number) => ({ repo: platformRepo, now: () => at(START + day), warn: (m: string, e: unknown) => { throw new Error(`${m}: ${(e as Error).message}`); }, rewards: mergeRewards({}) });
  /** `count` players due one at the start; `payers` of them pay, `back` of them open the homepage. */
  const half = async (arm: platform.WinbackArm, count: number, payers: number, back: number): Promise<void> => {
    const versions = [await policyId('next-baseline')];
    const ids = Array.from({ length: count }, () => idIn(arm));
    await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@rutgers.edu`, status: 'active' })) });
    await prisma.winback.createMany({ data: ids.map((id) => ({ kind: 'ended', ref: id, userId: id, tenantId: TENANT_ID, arm, at: at(START) })) });
    await prisma.moneyEvent.createMany({ data: ids.slice(0, payers).map((userId) => ({ id: `me_${userId}`, source: 'plus', kind: 'paid', ref: userId, amountCents: 499, currency: 'usd', at: at(START + 3), tenantId: TENANT_ID, userId, postedAt: at(START + 3) })) });
    await prisma.decision.createMany({ data: ids.slice(0, back).map((userId) => ({ tenantId: TENANT_ID, userId, surface: 'home', policy: 'baseline-1', policyVersions: versions, action: 'none', candidates: [], createdAt: at(START + 5) })) });
  };
  const read = () => prisma.experimentRead.findFirst({ where: { experiment: 'W-01' } });

  it('starts with the first message due, and sends to everyone once it earned more', async () => {
    await half('sent', 120, 40, 60);
    await half('held', 120, 5, 60);
    await runJudge(desk(1));
    expect(await prisma.experimentRun.findUnique({ where: { id: 'W-01' } })).toMatchObject({ startedAt: at(START), planHash: planHash(platform.PLANS['W-01']) });
    await runJudge(desk(56));
    const row = await read();
    expect(row).toMatchObject({ verdict: 'met', winner: 'sent' });
    expect((row?.numbers as unknown as platform.Reading).test).toMatchObject({ players: 120, metric: { value: (40 * 499) / 120 }, guards: { 'back within 14 days': { value: 0.5 } } });
    const id = await leaving({ arm: 'held' });
    await pass();
    expect(await lines(id)).toHaveLength(1);
  });

  it('goes quiet for everyone when it earned no more', async () => {
    await half('sent', 120, 10, 60);
    await half('held', 120, 10, 60);
    await runJudge(desk(1));
    await runJudge(desk(56));
    expect(await read()).toMatchObject({ verdict: 'not_met', winner: 'held' });
    await leaving();
    await pass();
    expect(await prisma.winback.count({ where: { kind: 'leaving' } })).toBe(0);
  });

  it('loses when it sends players away, whatever it sold', async () => {
    await half('sent', 120, 60, 20);
    await half('held', 120, 0, 90);
    await runJudge(desk(1));
    await runJudge(desk(56));
    expect(await read()).toMatchObject({ verdict: 'not_met', because: 'back within 14 days fell', winner: 'held' });
  });

  it('counts a player once, from the first, only in their 14 days, less what was taken back, and not before those are over', async () => {
    const [a, b, synthetic] = [await player(), await player(), await player({ isSynthetic: true })];
    const due = (userId: string, days: number) => prisma.winback.create({ data: { kind: 'ended', ref: `${userId}${days}`, userId, tenantId: TENANT_ID, arm: 'sent', at: at(days) } });
    await due(a, -50);
    await due(a, -19);
    await due(b, -13);
    await due(synthetic, -50);
    await pay(a, -51);
    await pay(a, -40);
    await pay(a, -39, -200);
    await pay(a, -35);
    expect(await platformRepo.winback.halves({ since: at(-60), now: at(0) })).toEqual([{ arm: 'sent', cents: 299, back: false }]);
  });
});
