// The money ledger's pure rules (ADR-0033): totals as lines, and the timed pass's pacing.
import { describe, expect, it, vi } from 'vitest';
import { platform } from '@quad/core';
import { POST_EVERY_MS, createMoneyPass } from './money.js';

const row = (over: Partial<platform.MoneyTotalRow>): platform.MoneyTotalRow => ({ source: 'store', currency: 'usd', kind: 'paid', cents: 0, events: 0, offeredCents: 0, offeredEvents: 0, ...over });

describe('moneyLines', () => {
  it('is empty for no events', () => {
    expect(platform.moneyLines([])).toEqual([]);
  });

  it('nets what was taken back, and counts payments, not refunds', () => {
    const lines = platform.moneyLines([
      row({ kind: 'paid', cents: 2_000, events: 4, offeredCents: 1_000, offeredEvents: 2 }),
      row({ kind: 'reversed', cents: -500, events: 1, offeredCents: -500, offeredEvents: 1 }),
    ]);
    expect(lines).toEqual([{ source: 'store', currency: 'usd', paid: 2_000, reversed: 500, net: 1_500, payments: 4, afterOffer: { net: 500, payments: 2 } }]);
  });

  it('keeps currencies apart and lists sources in a fixed order', () => {
    const lines = platform.moneyLines([
      row({ source: 'shop_plan', cents: 4_900, events: 1 }),
      row({ source: 'store', currency: 'usd', cents: 499, events: 1 }),
      row({ source: 'store', currency: 'cad', cents: 699, events: 1 }),
      row({ source: 'plus', cents: 499, events: 1 }),
    ]);
    expect(lines.map((l) => `${l.source}:${l.currency}:${l.net}`)).toEqual(['plus:usd:499', 'store:cad:699', 'store:usd:499', 'shop_plan:usd:4900']);
  });

  it('leaves out a source or a kind it does not know', () => {
    expect(platform.moneyLines([row({ source: 'tips', cents: 100, events: 1 }), row({ kind: 'held', cents: 100, events: 1 })])).toEqual([]);
  });

  it('every source names the offer that sells it, or none', () => {
    expect(Object.keys(platform.MONEY_OFFER).sort()).toEqual([...platform.MONEY_SOURCES].sort());
    expect(platform.MONEY_OFFER.plus).toBe('plus_offer');
    expect(platform.MONEY_OFFER.store).toBe('store_offer');
  });
});

describe('the timed pass', () => {
  const world = (post: () => Promise<number>) => {
    const clock = { now: Date.parse('2027-01-19T15:00:00.000Z') };
    const warn = vi.fn();
    const run = createMoneyPass({ repo: { money: { post } } as never, now: () => new Date(clock.now), warn });
    return { clock, warn, run };
  };

  it('posts on its first run, then not again until five minutes have passed', async () => {
    const post = vi.fn(async () => 0);
    const { clock, run } = world(post);
    await run();
    clock.now += POST_EVERY_MS - 1;
    await run();
    expect(post).toHaveBeenCalledTimes(1);
    clock.now += 1;
    await run();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('logs a failure, does not throw, and tries again on the next run', async () => {
    const post = vi.fn(async () => 0).mockRejectedValueOnce(new Error('db down'));
    const { warn, run } = world(post);
    await expect(run()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    await run();
    expect(post).toHaveBeenCalledTimes(2);
  });
});
