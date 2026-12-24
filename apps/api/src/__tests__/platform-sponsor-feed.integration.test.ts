// Sponsored cards in the feed and billing a shop (docs/SPONSORS.md §11–§13, docs/FEED.md §11), through
// the real app and database: the fixed slots, the daily cap, who sees none, the view counted only when
// seen, an invoiced placement that serves nothing until Stripe's signed event says paid, and the
// shop's visit counts.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { feed, type platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import { signForTest, type StripeClient } from '../platform/stripe.js';
import { FakeInvoices } from './fake-invoices.js';
import { PLATFORM_HOST, TENANT_ID, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-20T18:00:00.000Z';
const HOUR = 3600_000;
const SECRET = 'whsec_test_only_not_a_real_secret';
const ITEM = 'drop-test-pin';
const at = (hours: number): string => new Date(Date.parse(NOW) + hours * HOUR).toISOString();

class FakeStripe extends FakeInvoices {
  async createCheckout(): Promise<never> { throw new Error('not under test'); }
  async expireCheckout(): Promise<null> { return null; }
  async createPortal(): Promise<never> { throw new Error('not under test'); }
  async getSubscription(): Promise<null> { return null; }
  async cancelSubscription(): Promise<null> { return null; }
  async getPrice(): Promise<null> { return null; }
  async createPaymentCheckout(): Promise<never> { throw new Error('not under test'); }
  async getCheckoutSession(): Promise<null> { return null; }
}

let world: World;
let stripe: FakeStripe;
let ana: Player;
let dean: Player;
let rosa: Player;
let events = 0;

const payments = (tax?: 'none' | 'stripe'): Payments => ({ stripe: stripe as StripeClient, priceId: 'price_plus_monthly', webhookSecret: SECRET, ...(tax ? { sponsorTax: tax } : {}) });
const desk = (p: Player) => call<platform.StaffSponsorsResponse>(world, p, 'GET', '/api/v1/staff/sponsors');
const catchUp = (p: Player | null) => call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed');
const mix = (p: Player, qs = '') => call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix${qs}`);
const seen = (p: Player, id: string) => call(world, p, 'POST', `/api/v1/feed/sponsor/${id}/seen`, {});
const bill = (p: Player, payload: Record<string, unknown>) => call<platform.InvoiceResponse>(world, p, 'POST', '/api/v1/staff/sponsor-invoices', payload);
const counter = async (metric: string, key: string): Promise<number> => (await prisma.dailyCounter.aggregate({ where: { metric, key }, _sum: { n: true } }))._sum.n ?? 0;

async function shop(name: string): Promise<string> {
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name, category: 'food' });
  expect(made.status, made.raw).toBe(201);
  return made.body.id;
}

/** A feed placement made by dean and approved by rosa. */
async function card(sponsorId: string, over: Record<string, unknown> = {}): Promise<string> {
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
    sponsorId, slot: 'feed', text: 'Pancakes after class, every night.', link: 'https://griddle.example.com/menu', startsAt: at(-1), endsAt: at(24 * 7), ...over,
  });
  expect(made.status, made.raw).toBe(201);
  expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${made.body.id}/approve`, {})).status).toBe(200);
  return made.body.id;
}

/** Enough public cards that the catch-up reaches its fourth slot. */
async function threeCards(): Promise<void> {
  const ben = await signIn(world, 'ben');
  const cat = await signIn(world, 'cat');
  for (let i = 0; i < 3; i += 1) {
    await platformRepo.feed.add({ tenantId: TENANT_ID, kind: 'knockout.rps', actorUserId: ben.userId, subjectUserId: cat.userId, ref: `m${i}`, round: i + 1, at: new Date(Date.parse(NOW) - (i + 1) * HOUR) });
  }
}

/** Every sponsored card of the mix's first `pages` pages, with the slot it followed. */
async function mixSponsors(p: Player, pages = 4): Promise<{ all: feed.MixCard[]; ads: feed.SponsorMixCard[] }> {
  const all: feed.MixCard[] = [];
  let from: number | null = 0;
  for (let i = 0; i < pages && from !== null; i += 1) {
    const res = await mix(p, `?from=${from}`);
    expect(res.status, res.raw).toBe(200);
    all.push(...res.body.cards);
    from = res.body.next;
  }
  return { all, ads: all.filter((c): c is feed.SponsorMixCard => c.kind === 'sponsor') };
}

async function deliver(type: string, object: Record<string, unknown>, opts: { id?: string; signature?: string } = {}): Promise<number> {
  const raw = JSON.stringify({ id: opts.id ?? `evt_${++events}`, object: 'event', type, data: { object } });
  const res = await world.app.inject({
    method: 'POST', url: '/api/v1/plus/webhook',
    headers: { host: PLATFORM_HOST, 'content-type': 'application/json; charset=utf-8', 'stripe-signature': opts.signature ?? signForTest(raw, SECRET, new Date(world.clock.now)) },
    payload: raw,
  });
  return res.statusCode;
}
const paidEvent = (stripeId: string, ref: string, id?: string) => deliver('invoice.paid', { id: stripeId, object: 'invoice', metadata: { sponsor_invoice_id: ref } }, id ? { id } : {});

async function fresh(tax: 'none' | 'stripe' | null = 'none', withStripe = true): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  stripe = new FakeStripe();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600, ...(withStripe ? { payments: payments(tax ?? undefined) } : {}) });
  ana = await signIn(world, 'ana');
  dean = await signIn(world, 'dean');
  rosa = await signIn(world, 'rosa');
  await promote(dean, 'admin');
  await promote(rosa, 'admin');
}

beforeEach(() => fresh());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the catch-up slot', () => {
  it('is the fourth card, labelled by the sponsor, only for a signed-in reader with three cards before it', async () => {
    const id = await card(await shop('Hansel n Griddle'));
    expect((await catchUp(ana)).body.sponsored).toBeUndefined();
    await threeCards();
    const res = await catchUp(ana);
    expect(res.status, res.raw).toBe(200);
    expect(res.body.cards.length).toBeGreaterThanOrEqual(3);
    expect(res.body.sponsored).toMatchObject({ kind: 'sponsor', spot: 0, sponsor: 'Hansel n Griddle', text: 'Pancakes after class, every night.', href: `/api/v1/slots/go/${id}`, coupon: null, drop: null });
    expect(res.body.cards.some((c) => (c as { kind: string }).kind === 'sponsor')).toBe(false);
    expect((await catchUp(null)).body.sponsored).toBeUndefined();
    // The same card comes back on a reload: one served row, and nothing written to the feed's own tables.
    expect((await catchUp(ana)).body.sponsored?.id).toBe(res.body.sponsored?.id);
    expect(await prisma.sponsorShow.count({ where: { userId: ana.userId } })).toBe(1);
    expect(await prisma.feedShow.count({ where: { kind: 'sponsor' } })).toBe(0);
  });

  it('counts a view when the card was seen, once, and only for the reader it was served to', async () => {
    const id = await card(await shop('Hansel n Griddle'));
    await threeCards();
    const served = (await catchUp(ana)).body.sponsored;
    expect(await counter('sponsor_view', id)).toBe(0);
    expect((await seen(dean, served?.id ?? '')).status).toBe(404);
    expect((await seen(ana, served?.id ?? '')).status).toBe(204);
    expect((await seen(ana, served?.id ?? '')).status).toBe(204);
    expect(await counter('sponsor_view', id)).toBe(1);
    expect((await seen(ana, 'nope')).status).toBe(404);
    expect((await call(world, null, 'POST', `/api/v1/feed/sponsor/${served?.id}/seen`, {})).status).toBe(401);
  });

  it('shows none to an Afterclass+ member, and none while the sponsors gate is closed', async () => {
    await card(await shop('Hansel n Griddle'));
    await threeCards();
    await prisma.$executeRawUnsafe(`DELETE FROM "money_gates" WHERE "surface" = 'sponsors'`);
    expect((await catchUp(ana)).body.sponsored).toBeUndefined();
    await prisma.$executeRawUnsafe(`INSERT INTO "money_gates" ("surface", "state", "evidence_kind", "reason", "approved_at") VALUES ('sponsors', 'approved', 'pre-gate launch', 'live before M6', now())`);
    expect((await catchUp(ana)).body.sponsored).toBeDefined();
    const now = new Date(world.clock.now);
    await prisma.plusSubscription.create({
      data: { id: 'sub_dean', userId: dean.userId, customerId: 'cus_dean', status: 'active', currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + 30 * 24 * HOUR), amountCents: 499, currency: 'usd' },
    });
    expect((await catchUp(dean)).body.sponsored).toBeUndefined();
    expect((await mixSponsors(dean)).ads).toEqual([]);
  });
});

describe('below the line', () => {
  it('a sponsored card follows every seventh card: never first, never two together, at most one in eight', async () => {
    await card(await shop('Hansel n Griddle'));
    await card(await shop('Stuff Yer Face'));
    await card(await shop('Tacoria'));
    const { all, ads } = await mixSponsors(ana);
    expect(all.length, 'the test world needs a mix long enough to reach a sponsor slot').toBeGreaterThanOrEqual(8);
    expect(ads.length).toBeGreaterThanOrEqual(1);
    expect(all[0]?.kind).not.toBe('sponsor');
    for (const ad of ads) expect((ad.slot + 1) % 7).toBe(0);
    all.forEach((c, i) => {
      if (c.kind === 'sponsor') expect(all[i - 1]?.kind).not.toBe('sponsor');
    });
    for (let i = 0; i + 8 <= all.length; i += 1) expect(all.slice(i, i + 8).filter((c) => c.kind === 'sponsor').length).toBeLessThanOrEqual(1);
    // A sponsored card is never a row of the ranked mix or its counts.
    expect(await prisma.feedShow.count({ where: { kind: 'sponsor' } })).toBe(0);
    expect(await prisma.feedCount.count({ where: { kind: 'sponsor' } })).toBe(0);
  });

  it('shows one sponsor to one player at most twice a day, the catch-up counted in', async () => {
    await card(await shop('Hansel n Griddle'));
    await threeCards();
    expect((await catchUp(ana)).body.sponsored).toBeDefined();
    const { all, ads } = await mixSponsors(ana, 6);
    expect(all.filter((c) => c.kind !== 'sponsor').length, 'the mix must pass two sponsor slots').toBeGreaterThanOrEqual(14);
    expect(ads).toHaveLength(1);
    expect(await prisma.sponsorShow.count({ where: { userId: ana.userId } })).toBe(feed.SPONSOR_DAILY_CAP);
  });

  it('holds the daily cap when two requests fill different spots at once', async () => {
    const placementId = await card(await shop('Hansel n Griddle'));
    const row = await prisma.sponsorPlacement.findUniqueOrThrow({ where: { id: placementId } });
    const fill = (spot: number) => platformRepo.sponsors.serve({ userId: ana.userId, tenantId: TENANT_ID, day: '2027-01-20', spot, placementId, sponsorId: row.sponsorId, cap: feed.SPONSOR_DAILY_CAP, now: new Date(NOW) });
    expect(await fill(0)).not.toBeNull();
    const raced = await Promise.all([fill(1), fill(2), fill(3)]);
    expect(raced.filter((r) => r !== null)).toHaveLength(1);
    expect(await prisma.sponsorShow.count({ where: { userId: ana.userId } })).toBe(feed.SPONSOR_DAILY_CAP);
    // A spot already filled answers its own row, cap or no cap.
    expect((await fill(0))?.spot).toBe(0);
  });

  it('forgets which card a player was served after seven days', async () => {
    await card(await shop('Hansel n Griddle'));
    await threeCards();
    await catchUp(ana);
    await platformRepo.sponsors.purgeShows(new Date(Date.parse(NOW) - 6 * 24 * HOUR));
    expect(await prisma.sponsorShow.count()).toBe(1);
    await platformRepo.sponsors.purgeShows(new Date(Date.parse(NOW) + 24 * HOUR));
    expect(await prisma.sponsorShow.count()).toBe(0);
  });
});

describe('billing a shop', () => {
  const invoiced = async (): Promise<{ sponsorId: string; placementId: string }> => {
    const sponsorId = await shop('Hansel n Griddle');
    return { sponsorId, placementId: await card(sponsorId, { billing: 'invoice' }) };
  };

  it('stays shut until Stripe is set up and sales tax is decided', async () => {
    await fresh(null);
    const { sponsorId, placementId } = await invoiced();
    expect((await desk(dean)).body.billing).toMatchObject({ open: false });
    const res = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    expect(res.status).toBe(503);
    expect(stripe.made).toEqual([]);
    await fresh('none', false);
    expect((await desk(dean)).body.billing).toMatchObject({ open: false });
  });

  it('an invoiced placement serves nothing, approved and in its window, until the signed paid event', async () => {
    const { sponsorId, placementId } = await invoiced();
    await threeCards();
    expect((await desk(dean)).body.placements.find((p) => p.id === placementId)).toMatchObject({ state: 'unpaid', billing: 'invoice', invoice: null });
    expect((await catchUp(ana)).body.sponsored).toBeUndefined();

    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    expect(made.status, made.raw).toBe(201);
    expect(made.body.invoice).toMatchObject({ status: 'open', amountCents: 24_900, placements: [placementId], createdBy: 'dean' });
    expect(made.body.invoice.url).toMatch(/^https:\/\/invoice\.stripe\.com\//);
    expect(stripe.made[0]).toMatchObject({ amountCents: 24_900, currency: 'usd', dueDays: 14, tax: 'none', ref: made.body.invoice.id });
    expect(stripe.made[0]?.footer).toMatch(/refund/i);
    // The shop's address is at Stripe and nowhere in our database.
    expect([...stripe.customers.values()][0]).toMatchObject({ email: 'owner@griddle.example.com', name: 'Hansel n Griddle' });
    expect(JSON.stringify(await prisma.sponsor.findMany())).not.toContain('owner@');
    expect(JSON.stringify(await prisma.sponsorInvoice.findMany())).not.toContain('owner@');
    expect((await catchUp(ana)).body.sponsored).toBeUndefined();

    const stripeId = [...stripe.invoices.keys()][0] as string;
    // An event with a bad signature changes nothing, and neither does one that says paid when Stripe does not.
    expect(await paidEvent(stripeId, made.body.invoice.id, 'evt_forged')).toBe(200);
    expect((await catchUp(ana)).body.sponsored).toBeUndefined();
    expect(await deliver('invoice.paid', { id: stripeId, object: 'invoice', metadata: { sponsor_invoice_id: made.body.invoice.id } }, { signature: 't=1,v1=00' })).toBe(400);

    stripe.pay(stripeId, new Date(world.clock.now));
    expect(await paidEvent(stripeId, made.body.invoice.id, 'evt_paid')).toBe(200);
    expect(await paidEvent(stripeId, made.body.invoice.id, 'evt_paid')).toBe(200);
    expect((await desk(dean)).body.placements.find((p) => p.id === placementId)).toMatchObject({ state: 'live', invoice: { status: 'paid' } });
    expect((await catchUp(ana)).body.sponsored).toMatchObject({ sponsor: 'Hansel n Griddle' });
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.invoice.paid' } })).toBe(1);
    // Paid: it cannot be voided here, and its placements cannot be billed twice.
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/void`, { reason: 'Mistake.' })).status).toBe(409);
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '249' })).status).toBe(409);
  });

  it('answers 503 so Stripe retries when the invoice cannot be read, and records nothing', async () => {
    const { sponsorId, placementId } = await invoiced();
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '100', email: 'owner@griddle.example.com' });
    const stripeId = [...stripe.invoices.keys()][0] as string;
    stripe.pay(stripeId, new Date(world.clock.now));
    stripe.invoicesDown = true;
    expect(await paidEvent(stripeId, made.body.invoice.id, 'evt_retry')).toBe(503);
    stripe.invoicesDown = false;
    expect(await paidEvent(stripeId, made.body.invoice.id, 'evt_retry')).toBe(200);
    expect((await desk(dean)).body.invoices[0]).toMatchObject({ status: 'paid' });
  });

  it('refuses a bad amount, a missing address, a free placement and another shop\'s placement', async () => {
    const { sponsorId, placementId } = await invoiced();
    const free = await card(sponsorId);
    const other = await card(await shop('Tacoria'), { billing: 'invoice' });
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '0', email: 'a@b.example' })).status).toBe(422);
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '249' })).status).toBe(422);
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'not an address' })).status).toBe(422);
    expect((await bill(dean, { sponsorId, placementIds: [other], amount: '249', email: 'a@b.example' })).status).toBe(422);
    expect((await bill(dean, { sponsorId, placementIds: [free], amount: '249', email: 'a@b.example' })).status).toBe(409);
    expect((await bill(ana, { sponsorId, placementIds: [placementId], amount: '249', email: 'a@b.example' })).status).toBe(403);
    expect(stripe.made).toEqual([]);
  });

  it('keeps an invoice Stripe did not take as not sent; sending again carries the same one on', async () => {
    const { sponsorId, placementId } = await invoiced();
    stripe.failAfterDraft = true;
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    expect(made.status, made.raw).toBe(202);
    expect(made.body.invoice.status).toBe('creating');
    const again = await call<platform.InvoiceResponse>(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/send`, {});
    expect(again.status, again.raw).toBe(200);
    expect(again.body.invoice.status).toBe('open');
    expect(stripe.invoices.size).toBe(1);
    expect(stripe.made[1]?.stripeInvoiceId).toBe([...stripe.invoices.keys()][0]);
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/send`, {})).status).toBe(409);
  });

  it('an invoice Stripe finalized but never sent can still be sent', async () => {
    const { sponsorId, placementId } = await invoiced();
    stripe.failAfterDraft = true;
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    const stripeId = [...stripe.invoices.keys()][0] as string;
    // Stripe finalized it, the send failed, and the finalized event arrives.
    stripe.invoices.set(stripeId, { id: stripeId, status: 'open', ref: made.body.invoice.id, paidAt: null, hostedUrl: `https://invoice.stripe.com/i/${stripeId}`, totalCents: 24_900 });
    expect(await deliver('invoice.finalized', { id: stripeId, object: 'invoice', metadata: { sponsor_invoice_id: made.body.invoice.id } })).toBe(200);
    expect((await desk(dean)).body.invoices[0]).toMatchObject({ status: 'creating', sentAt: null });
    const again = await call<platform.InvoiceResponse>(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/send`, {});
    expect(again.status, again.raw).toBe(200);
    expect(again.body.invoice.status).toBe('open');
  });

  it('an invoice discarded while Stripe made its draft is never sent, and its draft is deleted', async () => {
    const { sponsorId, placementId } = await invoiced();
    let dropped: unknown = null;
    stripe.whileDrafting = async () => {
      const id = (await desk(dean)).body.invoices[0]?.id ?? '';
      dropped = (await call(world, rosa, 'POST', `/api/v1/staff/sponsor-invoices/${id}/void`, { reason: 'Made by mistake.' })).raw;
    };
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    expect(dropped).toBe(JSON.stringify({ state: 'dropped' }));
    expect(made.status, made.raw).toBe(409);
    expect(stripe.invoices.size).toBe(0);
    expect((await desk(dean)).body.invoices).toEqual([]);
    // The placement is free to be billed again, once.
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '249' })).status).toBe(201);
    expect([...stripe.invoices.values()].map((i) => i.status)).toEqual(['open']);
  });

  it('a second send that overlaps the first leaves the sent invoice alone', async () => {
    const { sponsorId, placementId } = await invoiced();
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    const stripeId = [...stripe.invoices.keys()][0] as string;
    // The slower request hears of the same draft after the first one has sent it.
    expect(await platformRepo.sponsors.invoiceAtStripe(made.body.invoice.id, stripeId)).toBe(true);
    expect(await platformRepo.sponsors.invoiceAtStripe(made.body.invoice.id, 'in_other')).toBe(false);
    expect(stripe.invoices.get(stripeId)?.status).toBe('open');
    expect((await desk(dean)).body.invoices[0]).toMatchObject({ status: 'open' });
  });

  it('an invoice marked uncollectible and then paid late starts its placement', async () => {
    const { sponsorId, placementId } = await invoiced();
    await threeCards();
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    const stripeId = [...stripe.invoices.keys()][0] as string;
    const old = stripe.invoices.get(stripeId);
    if (!old) throw new Error('no invoice at Stripe');
    stripe.invoices.set(stripeId, { ...old, status: 'uncollectible' });
    expect(await deliver('invoice.marked_uncollectible', { id: stripeId, object: 'invoice', metadata: { sponsor_invoice_id: made.body.invoice.id } })).toBe(200);
    expect((await catchUp(ana)).body.sponsored).toBeUndefined();
    stripe.pay(stripeId, new Date(world.clock.now));
    expect(await paidEvent(stripeId, made.body.invoice.id)).toBe(200);
    expect((await desk(dean)).body.placements.find((p) => p.id === placementId)).toMatchObject({ state: 'live', invoice: { status: 'paid' } });
    expect((await catchUp(ana)).body.sponsored).toMatchObject({ sponsor: 'Hansel n Griddle' });
  });

  it('an invoice marked uncollectible keeps its placement until it is voided', async () => {
    const { sponsorId, placementId } = await invoiced();
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    const stripeId = [...stripe.invoices.keys()][0] as string;
    const old = stripe.invoices.get(stripeId);
    if (!old) throw new Error('no invoice at Stripe');
    stripe.invoices.set(stripeId, { ...old, status: 'uncollectible' });
    expect(await deliver('invoice.marked_uncollectible', { id: stripeId, object: 'invoice', metadata: { sponsor_invoice_id: made.body.invoice.id } })).toBe(200);
    expect((await desk(dean)).body.invoices[0]).toMatchObject({ status: 'uncollectible' });
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '199' })).status).toBe(409);
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/void`, { reason: 'Billing it again.' })).body).toEqual({ state: 'void' });
    expect(stripe.invoices.get(stripeId)?.status).toBe('void');
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '199' })).status).toBe(201);
  });

  it('only the operator changes the billing address a shop already has', async () => {
    const { sponsorId, placementId } = await invoiced();
    expect((await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' })).status).toBe(201);
    const next = await card(sponsorId, { billing: 'invoice' });
    const refused = await bill(rosa, { sponsorId, placementIds: [next], amount: '99', email: 'someone@else.example.com' });
    expect(refused.status, refused.raw).toBe(403);
    expect([...stripe.customers.values()].map((c) => c.email)).toEqual(['owner@griddle.example.com']);
    expect(stripe.made).toHaveLength(1);
    const opal = await signIn(world, 'opal');
    await promote(opal, 'operator');
    const moved = await bill(opal, { sponsorId, placementIds: [next], amount: '99', email: 'books@griddle.example.com' });
    expect(moved.status, moved.raw).toBe(201);
    expect([...stripe.customers.values()].map((c) => c.email)).toEqual(['books@griddle.example.com']);
  });

  it('voids an unpaid invoice at Stripe first, and the placement can be billed again', async () => {
    const { sponsorId, placementId } = await invoiced();
    const made = await bill(dean, { sponsorId, placementIds: [placementId], amount: '249', email: 'owner@griddle.example.com' });
    const stripeId = [...stripe.invoices.keys()][0] as string;
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/void`, {})).status).toBe(422);
    const gone = await call(world, dean, 'POST', `/api/v1/staff/sponsor-invoices/${made.body.invoice.id}/void`, { reason: 'Wrong amount.' });
    expect(gone.body).toEqual({ state: 'void' });
    expect(stripe.invoices.get(stripeId)?.status).toBe('void');
    const second = await bill(dean, { sponsorId, placementIds: [placementId], amount: '199' });
    expect(second.status, second.raw).toBe(201);
    expect(second.body.invoice.amountCents).toBe(19_900);
  });
});

describe('what a shop is told', () => {
  it('counts a visit and a repeat visit at its drops, in the monthly report', async () => {
    await prisma.item.deleteMany({ where: { id: ITEM } });
    await prisma.item.createMany({ data: [{ id: ITEM, kind: 'collectible', name: 'Launch pin', rarity: 'rare', price: null, art: { kind: 'pixels', size: 1, rows: ['#'] } }] });
    const sponsorId = await shop('Hansel n Griddle');
    const make = async (name: string) => {
      const made = await call<{ code: string }>(world, dean, 'POST', '/api/v1/staff/drops', { name, place: 'The counter', itemId: ITEM, startsAt: at(-1), endsAt: at(24 * 5), sponsorId });
      expect(made.status, made.raw).toBe(201);
      return made.body.code;
    };
    const one = await make('Week one');
    const two = await make('Week two');
    expect((await call(world, ana, 'POST', `/api/v1/drops/${one}/claim`, {})).status).toBe(201);
    expect((await call(world, ana, 'POST', `/api/v1/drops/${one}/claim`, {})).status).toBeLessThan(500);
    expect((await call(world, rosa, 'POST', `/api/v1/drops/${one}/claim`, {})).status).toBe(201);
    expect((await call(world, ana, 'POST', `/api/v1/drops/${two}/claim`, {})).status).toBe(201);
    // The order of claims decides a repeat: the earlier claim is never one, whatever came after it.
    const drops = await prisma.drop.findMany({ where: { sponsorId }, orderBy: { name: 'asc' } });
    const [first, second] = [await prisma.dropClaim.findFirstOrThrow({ where: { userId: ana.userId, dropId: drops[0]?.id ?? '' } }), await prisma.dropClaim.findFirstOrThrow({ where: { userId: ana.userId, dropId: drops[1]?.id ?? '' } })];
    expect(await platformRepo.drops.visitedBefore(sponsorId, ana.userId, first.dropId, first.claimedAt)).toBe(false);
    expect(await platformRepo.drops.visitedBefore(sponsorId, ana.userId, second.dropId, second.claimedAt)).toBe(true);
    const report = await call<platform.SponsorReportResponse>(world, dean, 'GET', '/api/v1/staff/sponsor-report');
    expect(report.body.rows).toEqual([expect.objectContaining({ month: '2027-01', sponsor: { id: sponsorId, name: 'Hansel n Griddle' }, visits: 3, repeats: 1 })]);
    const listed = await call<{ drops: Array<{ shop: unknown }>; shops: unknown[] }>(world, dean, 'GET', '/api/v1/staff/drops');
    expect(listed.body.drops[0]?.shop).toEqual({ id: sponsorId, name: 'Hansel n Griddle' });
    expect(listed.body.shops).toEqual([{ id: sponsorId, name: 'Hansel n Griddle' }]);
  });

  it('a drop staff made for the shop shows on its feed card, attached to a placement or not', async () => {
    await prisma.item.deleteMany({ where: { id: ITEM } });
    await prisma.item.createMany({ data: [{ id: ITEM, kind: 'collectible', name: 'Launch pin', rarity: 'rare', price: null, art: { kind: 'pixels', size: 1, rows: ['#'] } }] });
    const sponsorId = await shop('Hansel n Griddle');
    await card(sponsorId);
    await threeCards();
    expect((await catchUp(ana)).body.sponsored?.drop).toBeNull();
    const made = await call(world, dean, 'POST', '/api/v1/staff/drops', { name: 'Week one', place: 'The counter', itemId: ITEM, startsAt: at(-1), endsAt: at(24 * 5), sponsorId });
    expect(made.status, made.raw).toBe(201);
    expect((await catchUp(ana)).body.sponsored?.drop).toMatchObject({ name: 'Week one', place: 'The counter' });
  });
});
