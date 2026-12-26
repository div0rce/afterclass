import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DealCalculator, ShopDeal, dollars } from './deal-calculator';

const PRICES = { month: { amountCents: 4900, currency: 'usd' }, year: null } as const;

describe('the shop deal calculator', () => {
  it('writes dollars the way a menu does', () => {
    expect(dollars(1700)).toBe('$17');
    expect(dollars(1360)).toBe('$13.60');
    expect(dollars(850)).toBe('$8.50');
  });

  it('opens on an answer: the deal, both orders and three labelled controls', () => {
    const html = renderToStaticMarkup(<DealCalculator prices={PRICES} />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('20% off <span>$17 or more</span>');
    expect(html).toContain('<span>You keep now</span><b>$8.40</b>');
    expect(html).toContain('<span>With the deal</span><b>$8.50</b>');
    expect(html.match(/type="range"/g)).toHaveLength(3);
    for (const label of ['A usual order', 'Food cost', 'Percent off']) expect(html).toMatch(new RegExp(`<label for="[^"]+">${label}</label>`));
    expect(html).toContain('<b>6</b> orders from new customers cover the $49 month.');
    // The email carries the deal, and goes to us.
    expect(html).toContain('href="mailto:hello@afterclass.lol?');
    expect(html).toContain(encodeURIComponent('The deal I want: 20% off $17 or more.'));
  });

  it('says it is an estimate off the normal menu price', () => {
    expect(renderToStaticMarkup(<ShopDeal />)).toContain('An estimate from your numbers: after food, before wages and card fees. The percent comes off your normal menu price.');
  });

  it('says nothing about the price of a plan until Stripe has given one', () => {
    for (const prices of [undefined, null, { month: null, year: null }]) {
      const html = renderToStaticMarkup(<DealCalculator prices={prices} />);
      expect(html).not.toContain('new customers');
      expect(html).toContain('$17 or more');
    }
  });
});
