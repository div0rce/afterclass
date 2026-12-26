import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { ShopSales, registerAsk, registerSaid } from './shop-sales';

const nothing = (): void => undefined;
const sold = (orders: number, cents: number): platform.RegisterSales => ({ orders, cents, source: 'register' });
const page = (months: platform.ShopMonth[], state: platform.RegisterState | null = 'on'): string =>
  renderToStaticMarkup(<ShopSales months={months} register={state ? { kind: 'square', state } : null} busy={false} onConnect={nothing} onDisconnect={nothing} />);

describe("a shop's two numbers", () => {
  it('sets activated and sold side by side, each under its own name, and never adds them', () => {
    const html = page([{ month: '2027-02', activated: 41, sales: sold(18, 51_240) }]);
    expect(html).toContain('>February</h2>');
    expect(html).toContain('<dt>deals activated</dt><dd>41</dd>');
    expect(html).toContain('<dt>sales, $512</dt><dd>18</dd>');
    expect(html).not.toContain('59');
    // An activation is never called a sale.
    expect(html).not.toMatch(/paid|bought|redeemed/i);
  });

  it('shows no second number until something counted one, and a nought once something does', () => {
    const none = page([{ month: '2027-02', activated: 41, sales: null }], null);
    expect(none).not.toContain('data-kind="sold"');
    expect(none).not.toContain('<button');
    expect(page([{ month: '2027-02', activated: 0, sales: sold(0, 0) }])).toContain('<dt>sales, $0</dt><dd>0</dd>');
  });

  it('says one of a thing as one, and last month in a line', () => {
    const html = page([{ month: '2027-02', activated: 1, sales: sold(1, 1_800) }, { month: '2027-01', activated: 1_204, sales: sold(300, 640_099) }]);
    expect(html).toContain('<dt>deal activated</dt>');
    expect(html).toContain('<dt>sale, $18</dt>');
    expect(html).toContain('January: 1,204 activated, 300 sales, $6,400');
    expect(page([{ month: '2027-02', activated: 3, sales: null }, { month: '2027-01', activated: 5, sales: null }])).toContain('January: 5 activated</p>');
  });

  it('has one thing to do about the register, or none', () => {
    const month = [{ month: '2027-02', activated: 0, sales: null }];
    expect(page(month, 'off')).toContain('>Connect Square</button>');
    expect(page(month, 'off')).not.toContain('Disconnect');
    expect(page(month, 'lost')).toContain('>Connect Square again</button>');
    expect(page(month, 'no_discount')).toContain('make a discount named Afterclass');
    expect(registerAsk({ kind: 'square', state: 'on' })).toEqual({ say: '', key: null });
    for (const state of ['on', 'lost', 'no_discount'] as const) expect(page(month, state)).toContain('>Disconnect Square</button>');
  });

  it('says why it did not connect: their own no, an account another shop has, or anything else', () => {
    expect(registerSaid('no')).toBe('Not connected. You can do it any time.');
    expect(registerSaid('taken')).toContain('already counts for another shop');
    expect(registerSaid('failed')).toContain('Try connecting again');
  });

  it('draws nothing without a month', () => {
    expect(page([])).toBe('');
  });
});
