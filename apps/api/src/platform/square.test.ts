// What is read out of a Square order, and when a shop can connect at all (docs/SPONSORS.md §16). Nothing
// here reaches Square; the whole of it, connected, is in platform-registers.integration.test.ts.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { loadRegisters } from '../runtime.js';
import { keyringFromEnv } from '../security/secrets.js';
import { RegisterError, SQUARE_SCOPES, SquareRest, readSquareOrder } from './square.js';

const usd = (amount: number) => ({ amount, currency: 'USD' });
const order = { id: 'o1', state: 'COMPLETED', closed_at: '2027-02-03T17:00:00Z', total_money: usd(2_130), total_tax_money: usd(130), total_tip_money: usd(200), discounts: [{ catalog_object_id: 'D1' }, { name: 'typed in by hand' }] };

describe('readSquareOrder', () => {
  it('is what was paid for the goods: no tax, no tip', () => {
    expect(readSquareOrder(order)).toEqual({ id: 'o1', closedAt: new Date('2027-02-03T17:00:00Z'), cents: 1_800, discountIds: ['D1'], returns: [] });
  });

  it('is nothing for an order that is not finished, has no closing time or is not in dollars', () => {
    for (const over of [{ state: 'OPEN' }, { state: 'CANCELED' }, { closed_at: undefined }, { closed_at: 'soon' }, { id: '' }, { total_money: { amount: 2_130, currency: 'CAD' } }]) expect(readSquareOrder({ ...order, ...over })).toBeNull();
  });

  it('splits a return over the orders it came from, before tax', () => {
    const one = { ...order, returns: [{ source_order_id: 'a' }], return_amounts: { total_money: usd(530), tax_money: usd(30), tip_money: usd(0) } };
    expect(readSquareOrder(one)?.returns).toEqual([{ orderId: 'a', cents: 500 }]);
    const line = (total: number, tax: number) => ({ total_money: usd(total), total_tax_money: usd(tax) });
    const two = { ...one, returns: [{ source_order_id: 'a', return_line_items: [line(210, 10), line(105, 5)] }, { source_order_id: 'b', return_line_items: [line(215, 15)] }, { return_line_items: [line(999, 0)] }] };
    expect(readSquareOrder(two)?.returns).toEqual([{ orderId: 'a', cents: 300 }, { orderId: 'b', cents: 200 }]);
  });
});

describe('what we ask a shop for', () => {
  it('can read, and can change nothing', () => {
    expect([...SQUARE_SCOPES]).toEqual(['ORDERS_READ', 'ITEMS_READ', 'MERCHANT_PROFILE_READ']);
    const url = new URL(new SquareRest({ appId: 'made-up', secret: 'made-up-secret', environment: 'sandbox' }).authorizeUrl('st'));
    expect(url.origin).toBe('https://connect.squareupsandbox.com');
    expect(url.searchParams.get('scope')).not.toContain('WRITE');
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.href).not.toContain('made-up-secret');
  });

  it('says only a status when it fails, never what was sent', async () => {
    const down = new SquareRest({ appId: 'a', secret: 'made-up-secret', environment: 'sandbox', fetch: () => Promise.reject(new Error('made-up-secret')) });
    const err = await down.exchange('code').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RegisterError);
    expect(JSON.stringify([String(err), (err as Error).cause ?? null])).not.toContain('made-up-secret');
  });
});

describe('loadRegisters', () => {
  const env = { SQUARE_APP_ID: 'made-up', SQUARE_APP_SECRET: 'made-up-secret', SQUARE_ENVIRONMENT: 'sandbox' };
  const ring = keyringFromEnv({ SECRETS_KEYRING: `t1:${randomBytes(32).toString('base64')}`, SECRETS_ACTIVE_KEY_ID: 't1' });

  it('needs all three settings and a keyring, and says which is missing without saying its value', () => {
    expect(loadRegisters(env, ring).registers?.reader.kind).toBe('square');
    for (const [over, keys] of [[{ SQUARE_APP_ID: '' }, ring], [{ SQUARE_APP_SECRET: undefined }, ring], [{ SQUARE_ENVIRONMENT: 'prod' }, ring], [{}, null]] as const) {
      const got = loadRegisters({ ...env, ...over }, keys);
      expect(got.registers).toBeUndefined();
      expect(got.note).toMatch(/cannot connect Square/);
      expect(got.note).not.toContain('made-up-secret');
    }
  });
});

describe("a month's total typed in", () => {
  it('is whole numbers in range, and no dollars without an order', () => {
    expect(platform.readRegisterTotal({ orders: 3, cents: 5_400 })).toEqual({ orders: 3, cents: 5_400 });
    expect(platform.readRegisterTotal({ orders: 0, cents: 0 })).toEqual({ orders: 0, cents: 0 });
    for (const bad of [{ orders: 0, cents: 1 }, { orders: -1, cents: 0 }, { orders: 1.5, cents: 0 }, { orders: '3', cents: 0 }, { orders: 1 }, { orders: 100_001, cents: 1 }]) expect(platform.readRegisterTotal(bad)).toBeNull();
    expect(['2027-01', '2027-13', '1999-01', '2027-1'].map(platform.isReportMonth)).toEqual([true, false, false, false]);
    expect(platform.monthBefore('2027-01')).toBe('2026-12');
  });
});
