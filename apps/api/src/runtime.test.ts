import { describe, expect, it } from 'vitest';
import { loadPayments } from './runtime.js';

describe('payments from the environment', () => {
  const env = (key: string) => ({ STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_PLUS_MONTHLY: 'p' });

  it('knows a test key from a live one, so the money board never calls test money live', () => {
    for (const [kind, test] of [['sk_live', false], ['rk_live', false], ['sk_test', true], ['anything', true]] as const) {
      expect(loadPayments(env(`${kind}_x`)).payments?.test, kind).toBe(test);
    }
  });

  it('is off while any of the three is missing', () => {
    expect(loadPayments({ ...env('sk_test_x'), STRIPE_WEBHOOK_SECRET: ' ' }).payments).toBeUndefined();
  });
});
