import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';
import { DealAsk, DealElsewhere, DealKey, DealLive, DealLost, clockLeft, dealKey, dealLine, dealNow, screenMode } from './shop-deal';

const coupon: platform.PlayerCoupon = {
  id: 'c1', sponsor: 'Hansel n Griddle', offer: '20% off', minCents: 1800, look: { kind: 'pancakes', color: '#e5484d', logo: null }, every: 'week', state: 'ready',
  claimedAt: '2027-01-01T17:00:00.000Z', redeemBy: '2027-01-30T17:00:00.000Z', activeMs: 0, againOn: null,
};
const nothing = (): void => undefined;

describe("a shop's deal in use", () => {
  it('asks first: the deal, the shop, the least to spend, how often and how long', () => {
    const html = renderToStaticMarkup(<DealAsk coupon={coupon} busy={false} note="" go={nothing} close={nothing} />);
    for (const part of ['20% off', 'at Hansel n Griddle', '$18 or more', 'Once a week, for 30 minutes.', '>Activate</button>', '>Not yet</button>']) expect(html).toContain(part);
  });

  it("shows the cashier the deal, the least to spend, whose it is and the clock, drawn as that shop", () => {
    const html = renderToStaticMarkup(<DealLive coupon={{ ...coupon, state: 'active' }} name="@night_owl" left={29 * 60_000 + 5_000} close={nothing} />);
    for (const part of ['20% off', 'at Hansel n Griddle', '$18 or more', '@night_owl', '29:05', 'data-kind="pancakes"']) expect(html).toContain(part);
    expect(html).not.toContain('Activate');
  });

  it('says nothing of a minimum when the offer has none', () => {
    const none = { ...coupon, minCents: null };
    expect(renderToStaticMarkup(<DealAsk coupon={none} busy={false} note="" go={nothing} close={nothing} />)).not.toContain('or more');
    expect(renderToStaticMarkup(<DealLive coupon={none} name="@a" left={1} close={nothing} />)).not.toContain('or more');
  });

  it('shows no deal on a screen that another one replaced', () => {
    const html = renderToStaticMarkup(<DealElsewhere busy={false} note="" take={nothing} close={nothing} />);
    expect(html).toContain('Open on another screen');
    expect(html).not.toContain('20% off');
  });

  it('shows no deal on a phone that cannot ask whose screen it is', () => {
    const html = renderToStaticMarkup(<DealLost close={nothing} />);
    expect(html).toContain('No signal');
    expect(html).not.toContain('20% off');
  });

  it('believes only an answer about whose screen it is: a miss changes nothing by itself', () => {
    expect(screenMode({ ok: true, data: { here: true, activeMs: 5 } })).toBe('live');
    expect(screenMode({ ok: true, data: { here: false, activeMs: 5 } })).toBe('elsewhere');
    expect(screenMode({ ok: false, data: null })).toBeNull();
    // Ended: the countdown closes it.
    expect(screenMode({ ok: true, data: { here: false, activeMs: 0 } })).toBeNull();
  });

  it('has a key only while there is something to press', () => {
    expect((['ready', 'active', 'used', 'over'] as const).map(dealKey)).toEqual(['Activate', 'Show it', null, null]);
    const key = (state: platform.DealState): string => renderToStaticMarkup(<DealKey coupon={{ ...coupon, state }} onChange={nothing} className="k" />);
    expect(key('ready')).toContain('>Activate</button>');
    expect(key('used')).toBe('');
  });

  it('counts down in minutes and seconds, and never past zero', () => {
    expect([30 * 60_000, 65_000, 1, 0, -5].map(clockLeft)).toEqual(['30:00', '1:05', '0:01', '0:00', '0:00']);
  });

  it('says where a deal stands in one line', () => {
    expect(dealLine(coupon)).toBe('Once a week.');
    expect(dealLine({ ...coupon, every: 'any' })).toBe('As often as you like.');
    expect(dealLine({ ...coupon, every: 'once' })).toBe('Good once, by Jan 30.');
    expect(dealLine({ ...coupon, state: 'active' })).toBe('On now.');
    // The campus's day, whatever zone the phone is in.
    expect(dealLine({ ...coupon, state: 'used', againOn: '2027-01-11' })).toBe('Used. Yours again Monday, Jan 11.');
    expect(dealLine({ ...coupon, state: 'used' })).toBe('Used.');
  });
});

describe('a deal whose half hour ran out', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ended: platform.PlayerCoupon = { ...coupon, state: 'used' };
  const answer = (body: unknown, status = 200): void => void vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status })));

  it('is what the server says: good again when it ended in a new week', async () => {
    answer({ coupons: [{ ...coupon, id: 'other', state: 'used' }, { ...coupon, state: 'ready' }] });
    expect(await dealNow(ended)).toMatchObject({ id: 'c1', state: 'ready' });
  });

  it('is over when it is no longer listed, and unknown when nothing answered', async () => {
    answer({ coupons: [] });
    expect(await dealNow(ended)).toMatchObject({ id: 'c1', state: 'over', activeMs: 0 });
    answer({}, 503);
    expect(await dealNow(ended)).toBeNull();
  });
});
