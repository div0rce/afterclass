// The store's pure parts (docs/PAYMENTS.md §11): season tier math, the prestige ladder, the season's
// dates, what each purchase grants, the one-time Checkout form and the configured prices.
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { cataloguePrices } from '../runtime.js';
import { CATALOG, DROPS } from './catalog.js';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';
import { CLAIM_GRACE_MS, grantFor, isStoreEvent, seasonWindow, storeOnSale } from './store.js';
import { parseCheckout, paymentCheckoutForm } from './stripe.js';

describe('season tiers', () => {
  const tiers = [{ count: 25 }, { count: 100 }, { count: 250 }];
  it('reaches a tier at exactly its points, and names the next one', () => {
    expect([0, 24, 25, 99, 100, 249, 250, 10_000].map((p) => platform.tiersReached(p, tiers))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(platform.nextTier(24, tiers)).toEqual({ count: 25 });
    expect(platform.nextTier(100, tiers)).toEqual({ count: 250 });
    expect(platform.nextTier(250, tiers)).toBeNull();
  });

  it('keeps each track in ascending order, whatever order an override gives', () => {
    const merged = mergeRewards({ season: { paid: [{ count: 50, tickets: 5 }, { count: 10, tickets: 1 }] } });
    expect(merged.season.paid.map((t) => t.count)).toEqual([10, 50]);
    expect(merged.season.free).toEqual(DEFAULT_REWARDS.season.free);
  });

  it('takes string overrides for the season and refuses other types', () => {
    const merged = mergeRewards({ season: { id: 'season-2', name: 7, startsAt: '2027-04-01T00:00:00.000Z' } });
    expect(merged.season).toMatchObject({ id: 'season-2', name: DEFAULT_REWARDS.season.name, startsAt: '2027-04-01T00:00:00.000Z' });
  });

  it('dates the season, with claims open a week past its end, and refuses dates that do not read', () => {
    const w = seasonWindow(DEFAULT_REWARDS.season);
    expect(w?.claimBy.getTime()).toBe(Date.parse(DEFAULT_REWARDS.season.endsAt) + CLAIM_GRACE_MS);
    expect(seasonWindow({ ...DEFAULT_REWARDS.season, endsAt: 'soon' })).toBeNull();
    expect(seasonWindow({ ...DEFAULT_REWARDS.season, endsAt: DEFAULT_REWARDS.season.startsAt })).toBeNull();
  });

  it('rewards only items that exist and are never sold for tickets', () => {
    for (const t of [...DEFAULT_REWARDS.season.free, ...DEFAULT_REWARDS.season.paid]) {
      if (t.itemId) expect(CATALOG.find((i) => i.id === t.itemId)?.price, t.itemId).toBeNull();
    }
  });
});

describe('the prestige ladder', () => {
  it('ranks by tickets spent, with the next rank', () => {
    expect(platform.prestigeOf(0)).toEqual({ level: 0, rank: null, spent: 0, next: { name: 'Regular', spent: 1000 } });
    expect(platform.prestigeOf(999).level).toBe(0);
    expect(platform.prestigeOf(1000)).toMatchObject({ level: 1, rank: 'Regular', next: { name: 'Patron' } });
    expect(platform.prestigeOf(100_000)).toMatchObject({ level: 5, rank: 'Legend', next: null });
  });
});

describe('what a purchase grants', () => {
  it('the starter pack: bought tickets and its item; a pass: nothing at once; a drop: its item', () => {
    expect(grantFor(DEFAULT_REWARDS, { product: 'starter' })).toMatchObject({ tickets: 500, kind: 'catalogue.starter', itemId: 'frm_open_late' });
    expect(grantFor(DEFAULT_REWARDS, { product: 'season:season-1' })).toMatchObject({ tickets: 0, label: 'Season One pass' });
    expect(grantFor(DEFAULT_REWARDS, { product: 'drop:bnr_first_edition' })).toMatchObject({ tickets: 0, itemId: 'bnr_first_edition' });
    expect(grantFor(DEFAULT_REWARDS, { product: 'mystery' })).toBeNull();
  });

  it('compares the starter pack against a real shop price', () => {
    const item = CATALOG.find((i) => i.id === DEFAULT_REWARDS.starter.itemId);
    expect(item?.price).toBeGreaterThan(0);
  });

  it('every drop has a true stock and no ticket price', () => {
    for (const id of DROPS) expect(CATALOG.find((i) => i.id === id), id).toMatchObject({ price: null, maxSupply: expect.any(Number) });
  });
});

describe('Stripe', () => {
  it('opens a one-time Managed Payments checkout naming the purchase, expiring with its hold', () => {
    expect(paymentCheckoutForm({ userId: 'u1', purchaseId: 'p1', priceId: 'price_x', expiresAt: new Date('2027-01-01T00:31:00Z'), successUrl: 's', cancelUrl: 'c' })).toEqual({
      mode: 'payment',
      'line_items[0][price]': 'price_x',
      'line_items[0][quantity]': '1',
      'managed_payments[enabled]': 'true',
      client_reference_id: 'u1',
      'metadata[user_id]': 'u1',
      'metadata[purchase_id]': 'p1',
      expires_at: String(Date.parse('2027-01-01T00:31:00Z') / 1000),
      success_url: 's',
      cancel_url: 'c',
    });
  });

  it('reads a Checkout Session and refuses anything else', () => {
    expect(parseCheckout({ object: 'checkout.session', id: 'cs_1', status: 'complete', payment_status: 'paid', payment_intent: { id: 'pi_1' }, amount_total: 499, currency: 'usd', metadata: { purchase_id: 'p1' } }))
      .toEqual({ id: 'cs_1', status: 'complete', paymentStatus: 'paid', paymentIntentId: 'pi_1', amountCents: 499, currency: 'usd', purchaseId: 'p1', url: null, subscriptionId: null });
    expect(parseCheckout({ object: 'subscription', id: 'sub_1' })).toBeNull();
  });

  it('sends only payment-mode sessions, refunds and disputes to the store', () => {
    expect(isStoreEvent('checkout.session.completed', { mode: 'payment' })).toBe(true);
    expect(isStoreEvent('checkout.session.completed', { mode: 'subscription' })).toBe(false);
    expect(isStoreEvent('charge.refunded', {})).toBe(true);
    expect(isStoreEvent('charge.dispute.created', {})).toBe(true);
    expect(isStoreEvent('invoice.paid', {})).toBe(false);
  });

  it('reads catalogue prices from the environment, keeping only price ids', () => {
    expect(cataloguePrices('{"starter":"price_1AbC","season":"nope","drop:x":"price_2"}')).toEqual({ starter: 'price_1AbC', 'drop:x': 'price_2' });
    expect(cataloguePrices('not json')).toEqual({});
    expect(cataloguePrices(undefined)).toEqual({});
    expect(cataloguePrices('["price_1"]')).toEqual({});
  });
});

describe('whether the store has something to sell this player (the homepage store offer, ADR-0023)', () => {
  const usd = { amountCents: 499, currency: 'usd' };
  const item = { id: 'bnr_first_edition', name: 'First edition', rarity: 'rare', art: {} } as unknown as platform.StoreItem;
  const drop = (d: Partial<platform.StoreResponse['drops'][number]>) => ({ item, price: usd, left: 3, of: 10, owned: false, pending: false, ...d });
  const view = (v: Partial<platform.StoreResponse>): platform.StoreResponse => ({ season: null, starter: null, drops: [], ...v });
  const starter = (price: platform.Money | null) =>
    ({ price, tickets: 500, item, shopPrice: 100, worth: 600, bought: price === null, pending: false }) as platform.StoreResponse['starter'];
  const pass = (price: platform.Money | null) => ({ pass: { price, owned: price === null, pending: false } }) as unknown as platform.SeasonView;

  it('is open with a starter price, a pass price, or a drop with stock left that they do not own', () => {
    expect(storeOnSale(view({ starter: starter(usd) }))).toBe(true);
    expect(storeOnSale(view({ season: pass(usd) }))).toBe(true);
    expect(storeOnSale(view({ drops: [drop({})] }))).toBe(true);
    expect(storeOnSale(view({ drops: [drop({ left: 0, pending: true })] }))).toBe(true); // their held unit, to resume
  });

  it('is not open when the starter is bought, the pass owned and every drop sold out or owned', () => {
    expect(storeOnSale(view({}))).toBe(false);
    expect(storeOnSale(view({ starter: starter(null), season: pass(null), drops: [drop({ left: 0 }), drop({ owned: true })] }))).toBe(false);
  });
});
