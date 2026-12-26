import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { ShopPlan, planFace, planLine, planPrice } from './shop-plan';

const base: platform.ShopPlanResponse = {
  shop: 'Griddle House', look: { kind: 'pancakes', color: '#e5484d', logo: null }, interval: 'month', status: 'active', live: true, amountCents: 4900, currency: 'usd',
  periodEnd: '2027-03-12T15:00:00.000Z', liveUntil: '2027-03-12T15:00:00.000Z', cancelAtPeriodEnd: false, pausedUntil: null,
  terms: platform.PLAN_TERMS.month, proof: null, months: [{ month: '2027-02', activated: 12, sales: null }], register: null,
};
const page = (over: Partial<platform.ShopPlanResponse>, justPaid = false): string =>
  renderToStaticMarkup(<ShopPlan plan={{ ...base, ...over }} token={'t'.repeat(43)} justPaid={justPaid} onChange={() => undefined} />);

describe("a shop's plan page", () => {
  it('says on, the renewal date and the price, with cancel and the card one tap away, and no pause', () => {
    const html = page({});
    expect(html).toContain('Your deal is on');
    expect(html).toContain('Renews Mar 12, 2027 at $49 a month.');
    for (const key of ['Cancel', 'Card and receipts']) expect(html).toContain(key);
    expect(html).not.toContain('Pause');
    expect(html).toContain(platform.PLAN_TERMS.month.join(' ').replace(/'/g, '&#x27;'));
    // The stage is the shop itself, open, in its own look and under its own name.
    expect(html).toContain('data-kind="pancakes"');
    expect(html).not.toContain('data-shut');
    expect(html).toContain('>Griddle House</text>');
  });

  it('shows a plan that is not paid as off, with one way to pay and no way to pause', () => {
    const html = page({ status: 'pending', live: false, amountCents: null, currency: null, periodEnd: null, liveUntil: null });
    expect(html).toContain('Your deal is off');
    expect(html).toContain('Pay on Stripe');
    // Its shutter is down while the deal is off.
    expect(html).toContain('data-shut');
    expect(html).not.toContain('Pause');
    expect(page({ status: 'pending', live: false }, true)).toContain('Waiting for Stripe');
    expect(page({ status: 'pending', live: false }, true)).not.toContain('Pay on Stripe');
  });

  it('shows the last month as counted, a zero for deals activated included, and nothing before one is written', () => {
    expect(page({})).not.toContain('spl-month');
    const html = page({ proof: { month: '2027-02', views: 1204, claimed: 1, redeemed: 0, visits: 0 } });
    expect(html).toContain('February');
    expect(html).toContain('<b>0</b> deals activated');
    expect(html).toContain('<b>1</b> deal taken');
    // The shop's page has no code, and an activation is not proof of a sale (SPONSORS.md §9.1).
    expect(html).not.toMatch(/code|used|sold|sale/i);
    expect(html).toContain('<b>1,204</b> views');
    expect(html).not.toContain('scan');
  });

  it('never says paid or on because the shop came back from Stripe', () => {
    expect(page({ status: 'pending', live: false }, true)).toContain('Your deal is off');
  });

  it('tells a paused, a cancelled, a late and an ended plan apart', () => {
    const paused = { pausedUntil: '2027-06-10T12:00:00.000Z' };
    expect(planFace({ ...base, ...paused })).toBe('paused');
    expect(planLine({ ...base, ...paused })).toBe('On until Mar 12, 2027, then off. No charge until Jun 10, 2027, then $49 a month again.');
    expect(page(paused)).toContain('Start again now');
    expect(planLine({ ...base, ...paused, live: false })).toContain('Off. No charge until Jun 10, 2027');
    const ending = { cancelAtPeriodEnd: true };
    expect(planFace({ ...base, ...ending })).toBe('ending');
    expect(page(ending)).toContain('Keep my deal on');
    expect(page(ending)).toContain('you are not charged again');
    // Paused and then cancelled: the end shows, with the way back.
    expect(planFace({ ...base, ...paused, ...ending })).toBe('ending');
    expect(page({ ...paused, ...ending })).toContain('Keep my deal on');
    expect(page({ ...paused, ...ending })).not.toContain('Start again now');
    expect(page({ status: 'past_due' })).toContain('Fix your card');
    expect(planFace({ ...base, status: 'past_due', live: false })).toBe('late');
    const ended = page({ status: 'ended', live: false });
    expect(ended).toContain('Ended. You are not being charged.');
    expect(ended).not.toContain('Cancel');
  });

  it('gives a yearly plan no pause, and shows no price it was not given', () => {
    const html = page({ interval: 'year', amountCents: 39900, terms: platform.PLAN_TERMS.year });
    expect(html).toContain('$399 a year');
    expect(html).not.toContain('Pause');
    expect(planPrice({ ...base, amountCents: null })).toBe('');
  });

  it('shows its numbers on any plan that was ever paid, and offers the register only while one runs', () => {
    const off = { register: { kind: 'square', state: 'off' } } as const;
    expect(page(off)).toContain('Connect Square');
    expect(page({ ...off, status: 'past_due' })).toContain('Connect Square');
    const ended = page({ ...off, status: 'ended', live: false });
    expect(ended).toContain('deals activated');
    expect(ended).not.toContain('Connect Square');
    expect(page({ ...off, status: 'pending', live: false })).not.toContain('deals activated');
  });

  it('says in words when connecting did not happen', () => {
    const html = renderToStaticMarkup(<ShopPlan plan={base} token={'t'.repeat(43)} justPaid={false} said="Not connected. You can do it any time." onChange={() => undefined} />);
    expect(html).toContain('role="alert">Not connected. You can do it any time.');
  });
});
