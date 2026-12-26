import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { SlotLineView, dealsNow } from './sponsor-line';

describe('a slot line', () => {
  it('labels a sponsor line "Sponsored" and "Presented by", and its link goes through the counter', () => {
    const html = renderToStaticMarkup(<SlotLineView line={{ kind: 'sponsor', id: 'p1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/api/v1/slots/go/p1' }} />);
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Presented by <strong>Hansel n Griddle</strong>');
    expect(html).toContain('aria-label="Sponsored: presented by Hansel n Griddle"');
    expect(html).toContain('href="/api/v1/slots/go/p1"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
    expect(html).not.toContain('<img');
  });

  it('shows an image only when the line has one', () => {
    const html = renderToStaticMarkup(<SlotLineView line={{ kind: 'sponsor', id: 'p1', sponsor: 'Griddle', text: 'Hi', image: '/sponsors/griddle.png', href: '/x' }} />);
    expect(html).toContain('src="/sponsors/griddle.png"');
  });

  it('offers a coupon only when the line carries one, with the offer in words', () => {
    const plain = renderToStaticMarkup(<SlotLineView line={{ kind: 'sponsor', id: 'p1', sponsor: 'Griddle', text: 'Hi', href: '/x' }} />);
    expect(plain).not.toContain('Get this deal');
    const html = renderToStaticMarkup(<SlotLineView line={{ kind: 'sponsor', id: 'p1', sponsor: 'Griddle', text: 'Hi', href: '/x', coupon: 'Free syrup with any stack' }} />);
    expect(html).toContain('Free syrup with any stack');
    expect(html).toContain('>Get this deal</button>');
    expect(html).toContain('>Sponsored<');
  });

  it('labels a house line as ours, never as sponsored', () => {
    const html = renderToStaticMarkup(<SlotLineView line={{ kind: 'house', id: 'invite', text: 'Afterclass is better with your friends here.', cta: 'Invite them', href: '/api/v1/slots/go/house.invite' }} />);
    expect(html).toContain('>From Afterclass<');
    expect(html).not.toContain('Sponsored');
    expect(html).not.toContain('Presented by');
    expect(html).toContain('>Invite them</a>');
  });
});

describe('the deals on You', () => {
  const deal = (id: string, state: platform.DealState): platform.PlayerCoupon => ({ id, sponsor: 'Griddle', offer: '20% off', minCents: 1800, look: { kind: 'burger', color: '#e5484d', logo: null } as unknown as platform.ShopLook, every: 'day', state, claimedAt: '2027-02-10T18:00:00.000Z', redeemBy: '2027-03-10T18:00:00.000Z', activeMs: 0, againOn: null });
  const states = (list: readonly platform.PlayerCoupon[]): string[] => list.map((d) => `${d.id} ${d.state}`);

  it('a deal used here shows as used until the server answers again, and then the server is right (regression)', () => {
    const list = { coupons: [deal('a', 'ready'), deal('b', 'ready')] };
    const changed = { from: list, deals: new Map([['a', deal('a', 'used')]]) };
    expect(states(dealsNow(list, null))).toEqual(['a ready', 'b ready']);
    expect(states(dealsNow(list, changed))).toEqual(['a used', 'b ready']);
    // The next day's list says it is good again.
    expect(states(dealsNow({ coupons: [deal('a', 'ready'), deal('b', 'ready')] }, changed))).toEqual(['a ready', 'b ready']);
  });

  it('one that is over leaves the list, and no list is no deals', () => {
    expect(states(dealsNow({ coupons: [deal('a', 'over'), deal('b', 'ready')] }, null))).toEqual(['b ready']);
    expect(dealsNow(undefined, null)).toEqual([]);
  });
});
