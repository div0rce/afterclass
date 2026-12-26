import { describe, expect, it } from 'vitest';
import { platform as p } from '@quad/core';
import { campusDay, reportSince } from './sponsors.js';

describe('sponsor categories', () => {
  it('refuses every banned category by name, and an unknown or missing one', () => {
    for (const banned of ['alcohol', 'gambling', 'crypto', 'loot_boxes']) expect(p.sponsorRefusal(banned, 'Acme')).toMatch(/not accepted/);
    expect(p.sponsorRefusal(undefined, 'Acme')).toBe('Pick a category.');
    expect(p.sponsorRefusal('weapons', 'Acme')).toBe('Pick a category.');
    expect(p.sponsorRefusal('food', 'Hansel n Griddle', 'Pancakes after class', 'https://example.com')).toBeNull();
  });

  it('refuses a banned business filed under an allowed category', () => {
    expect(p.sponsorRefusal('food', 'Scarlet Brewery')).toMatch(/Brewery/);
    expect(p.sponsorRefusal('entertainment', 'Fun night', 'Play poker with us')).toMatch(/poker/);
    expect(p.sponsorRefusal('tech', 'Chain Co', 'Buy Bitcoin today')).toMatch(/Bitcoin/);
    expect(p.sponsorRefusal('other', 'X', 'https://sportsbook.example.com/promo')).toMatch(/sportsbook/);
    // Whole words only: a forum is not rum, a winner is not wine.
    expect(p.sponsorRefusal('campus', 'Debate forum', 'Be the winner of the week')).toBeNull();
  });
});

describe('placement windows', () => {
  const window = { startsAt: new Date('2026-12-10T00:00:00Z'), endsAt: new Date('2026-12-17T00:00:00Z') };
  const at = (iso: string) => new Date(iso);

  it('is live only when approved and inside [start, end)', () => {
    const approved = { ...window, status: 'approved' as const };
    expect(p.placementState(approved, at('2026-12-09T23:59:59Z'))).toBe('scheduled');
    expect(p.placementState(approved, at('2026-12-10T00:00:00Z'))).toBe('live');
    expect(p.placementState(approved, at('2026-12-16T23:59:59Z'))).toBe('live');
    expect(p.placementState(approved, at('2026-12-17T00:00:00Z'))).toBe('ended');
  });

  it('a draft is never live, and a pulled one is ended at once', () => {
    expect(p.placementState({ ...window, status: 'draft' }, at('2026-12-12T00:00:00Z'))).toBe('draft');
    expect(p.placementState({ ...window, status: 'draft' }, at('2026-12-18T00:00:00Z'))).toBe('ended');
    expect(p.placementState({ ...window, status: 'ended' }, at('2026-12-12T00:00:00Z'))).toBe('ended');
  });
});

describe('house lines and the subscriber hook', () => {
  it('turns a house line a day, each pointing at a page of ours', () => {
    const seen = new Set(['2026-12-10', '2026-12-11', '2026-12-12'].map((d) => p.houseLine(d).id));
    expect(seen.size).toBe(p.HOUSE_LINES.length);
    expect(p.houseLine('2026-12-10')).toEqual(p.houseLine('2026-12-10'));
    for (const h of p.HOUSE_LINES) expect(h.href).toMatch(/^\/[a-z]+$/);
  });

  it('shows sponsor lines to subscribers by default; hides them only when the owner says hide', () => {
    expect(p.SPONSOR_LINES_FOR_SUBSCRIBERS).toBe('show');
    expect(p.showsSponsorLines({ subscriber: true })).toBe(true);
    expect(p.showsSponsorLines({ subscriber: true }, 'hide')).toBe(false);
    expect(p.showsSponsorLines({ subscriber: false }, 'hide')).toBe(true);
  });
});

describe('links and images', () => {
  it('takes only an https link on a named host', () => {
    expect(p.isSponsorLink('https://example.com')).toBe(true);
    expect(p.isSponsorLink('https://shop.example.com/deal?x=1#top')).toBe(true);
    for (const bad of ['http://example.com', 'javascript:alert(1)', 'https://user:pw@example.com', 'https://example.com/a b', '//example.com', 'https://localhost']) {
      expect(p.isSponsorLink(bad)).toBe(false);
    }
  });

  it('takes only an image file of our own under /sponsors/', () => {
    expect(p.isCreativePath('/sponsors/acme.png')).toBe(true);
    for (const bad of ['https://cdn.example.com/a.png', '/sponsors/../x.png', '/other/a.png', '/sponsors/a.gif']) expect(p.isCreativePath(bad)).toBe(false);
  });
});

describe('our record of a deal taken', () => {
  it('draws XXXXX-XXXXX from the readable alphabet, every letter reachable', () => {
    let i = 0;
    expect(p.couponCode((n) => i++ % n)).toBe('ABCDE-FGHJK');
    expect(p.couponCode((n) => n - 1)).toBe('99999-99999');
    expect(new Set(p.COUPON_ALPHABET).size).toBe(30);
    expect(p.COUPON_ALPHABET).not.toMatch(/[01ILOU]/);
  });

  it('stays redeemable 14 days past the window', () => {
    expect(p.couponRedeemBy(new Date('2026-12-31T05:00:00Z')).toISOString()).toBe('2027-01-14T05:00:00.000Z');
  });
});

describe('the monthly report', () => {
  it('writes one CSV row per sponsor per month, quoting names and defusing formulas', () => {
    const csv = p.sponsorReportCsv([
      { month: '2027-01', sponsor: { id: 's1', name: 'Hansel, n "Griddle"' }, views: 3, clicks: 1, claimed: 2, redeemed: 1, visits: 9, repeats: 4, sales: { orders: 18, cents: 51_240, source: 'shop' } },
      { month: '2026-12', sponsor: { id: 's2', name: '=HYPERLINK("x")' }, views: 0, clicks: 0, claimed: 0, redeemed: 0, visits: 0, repeats: 0, sales: null },
    ]);
    expect(csv.split('\r\n')).toEqual([
      'month,sponsor_id,sponsor,views,clicks,deals_taken,deals_activated,drop_visits,drop_repeat_visits,register_orders,register_dollars,register_counted_by',
      '2027-01,s1,"Hansel, n ""Griddle""",3,1,2,1,9,4,18,512.40,shop',
      `2026-12,s2,"'=HYPERLINK(""x"")",0,0,0,0,0,0,,,`,
      '',
    ]);
  });

  it('files a count on the campus calendar day, UTC with no campus', () => {
    const lateNewYearsEve = new Date('2027-01-01T04:30:00Z'); // 23:30 on Dec 31 in New Brunswick
    expect(campusDay(lateNewYearsEve, 'ten_rutgers')).toBe('2026-12-31');
    expect(campusDay(lateNewYearsEve, '')).toBe('2027-01-01');
  });

  it('starts on the first of the month, months - 1 back', () => {
    expect(reportSince(new Date('2027-01-15T12:00:00Z'), 1)).toBe('2027-01-01');
    expect(reportSince(new Date('2027-01-15T12:00:00Z'), 12)).toBe('2026-02-01');
  });
});

describe('the media kit', () => {
  it('shows a count under the floor only as "under the floor", and the floor itself exactly', () => {
    expect(p.MEDIA_KIT_FLOOR).toBe(50);
    expect(p.kitFigure(0)).toEqual({ under: 50 });
    expect(p.kitFigure(49)).toEqual({ under: 50 });
    expect(p.kitFigure(50)).toEqual({ exact: 50 });
    expect(p.kitFigure(1234)).toEqual({ exact: 1234 });
  });

  it('applies the floor to every figure, so no small count leaves the server', () => {
    const kit = p.mediaKitFrom({ players: 7, weeklyActives: 3, playDays: 51, slotViews: 120, slotClicks: 49 }, new Date('2026-12-10T15:00:00Z'));
    expect(kit).toEqual({
      asOf: '2026-12-10T15:00:00.000Z', floor: 50, windowDays: 30,
      players: { under: 50 }, weeklyActives: { under: 50 }, playDays: { exact: 51 }, slotViews: { exact: 120 }, slotClicks: { under: 50 },
    });
  });

  it('counts its windows in whole UTC days, today included', () => {
    expect(p.daysBack(new Date('2026-12-10T15:00:00Z'), 7)).toBe('2026-12-04');
    expect(p.daysBack(new Date('2026-12-10T00:00:00Z'), 30)).toBe('2026-11-11');
    expect(p.daysBack(new Date('2026-12-10T23:59:59Z'), 1)).toBe('2026-12-10');
  });

  it('offers a free item and a paid code, with no price and no promised number written in', () => {
    const lines = [...p.SHOP_OFFERS.item.includes, ...p.SHOP_OFFERS.code.includes].join(' ');
    expect(p.SHOP_OFFERS.item.price).toBe('Free');
    // The price is Stripe's: none is written here, and nothing promises views, visits or sales.
    expect(lines).not.toMatch(/\$\d|\d[\d,]* (views|impressions|clicks|visits|customers)|guarantee/i);
    expect(lines).toMatch(/Cancel from your own link at any time/);
    expect(p.planPriceText({ amountCents: 4900, currency: 'usd' })).toBe('$49');
    expect(p.planPriceText({ amountCents: 4950, currency: 'usd' })).toBe('$49.50');
    expect(p.planPriceText({ amountCents: 4900, currency: 'eur' })).toBeNull();
    expect(p.planPriceText(null)).toBeNull();
  });

  it('keeps a plan\'s code on only while it is paid, with three days after a failed renewal', () => {
    const now = new Date('2027-03-10T12:00:00Z');
    const days = (n: number): Date => new Date(now.getTime() + n * 86_400_000);
    expect(p.planLive({ status: 'active', liveUntil: days(1), pausedUntil: null }, now)).toBe(true);
    expect(p.planLive({ status: 'ended', liveUntil: days(1), pausedUntil: null }, now)).toBe(true);
    expect(p.planLive({ status: 'past_due', liveUntil: days(-2), pausedUntil: null }, now)).toBe(true);
    expect(p.planLive({ status: 'past_due', liveUntil: days(-4), pausedUntil: null }, now)).toBe(false);
    expect(p.planLive({ status: 'active', liveUntil: days(-1), pausedUntil: days(60) }, now)).toBe(false);
    // Back from a pause with nothing paid since: no days of grace, only the hours a renewal takes to settle.
    expect(p.planLive({ status: 'active', liveUntil: days(-1), pausedUntil: null }, now)).toBe(false);
    expect(p.planLive({ status: 'active', liveUntil: new Date(now.getTime() - 3_600_000), pausedUntil: null }, now)).toBe(true);
    expect(p.planLive({ status: 'active', liveUntil: new Date(now.getTime() - 7 * 3_600_000), pausedUntil: null }, now)).toBe(false);
    expect(p.planLive({ status: 'ended', liveUntil: days(-1), pausedUntil: null }, now)).toBe(false);
    expect(p.planLive({ status: 'pending', liveUntil: null, pausedUntil: null }, now)).toBe(false);
    expect(p.planLive(null, now)).toBe(false);
    expect(p.pauseEnds(now, 0)).toBeNull();
    expect(p.pauseEnds(now, 5)).toBeNull();
    expect(p.pauseEnds(now, '2')).toBeNull();
    expect(p.pauseEnds(now, 3)?.toISOString()).toBe('2027-06-10T12:00:00.000Z');
    expect(p.planStatusOf('unpaid')).toBe('past_due');
    expect(p.planStatusOf('canceled')).toBe('ended');
    expect(p.planStatusOf('incomplete')).toBeNull();
    expect(p.isPlanToken('a'.repeat(43))).toBe(true);
    expect(p.isPlanToken('a'.repeat(42))).toBe(false);
  });
});

describe('a billed placement', () => {
  const window = { startsAt: new Date('2027-01-10T00:00:00Z'), endsAt: new Date('2027-01-17T00:00:00Z'), status: 'approved' as const };
  const mid = new Date('2027-01-12T00:00:00Z');

  it('is not live, approved and in its window, until its invoice is paid', () => {
    expect(p.placementState({ ...window, billing: 'invoice', paidAt: null }, mid)).toBe('unpaid');
    expect(p.placementState({ ...window, billing: 'invoice', paidAt: null }, new Date('2027-01-09T00:00:00Z'))).toBe('unpaid');
    expect(p.placementState({ ...window, billing: 'invoice', paidAt: new Date('2027-01-11T00:00:00Z') }, mid)).toBe('live');
    expect(p.placementState({ ...window, billing: 'invoice', paidAt: null }, new Date('2027-01-17T00:00:00Z'))).toBe('ended');
  });

  it('needs no invoice when the spot is free', () => {
    expect(p.placementState({ ...window, billing: 'free', paidAt: null }, mid)).toBe('live');
  });

  it('reads an amount as typed, in cents, and refuses anything else', () => {
    expect(p.readInvoiceCents('249')).toBe(24_900);
    expect(p.readInvoiceCents('$1,249.50')).toBe(124_950);
    expect(p.readInvoiceCents(24_900)).toBe(24_900);
    for (const bad of ['0', '0.50', '12.5', '-20', '1e5', 'abc', '', '200000', 24_900.5, null]) expect(p.readInvoiceCents(bad)).toBeNull();
    expect(p.invoiceMoney(24_900)).toBe('$249');
    expect(p.invoiceMoney(124_950)).toBe('$1,249.50');
  });

  it('reads a billing email, and refuses a header-shaped one', () => {
    expect(p.readBillingEmail(' Owner@Shop.example ')).toBe('owner@shop.example');
    for (const bad of ['owner', 'a@b', 'a@b.example\nbcc: x@y.example', 'a b@c.example', 7]) expect(p.readBillingEmail(bad)).toBeNull();
  });

  it('prints the refund and tax terms on every invoice', () => {
    expect(p.INVOICE_TERMS).toMatch(/refund/i);
    expect(p.INVOICE_TAX_MODES).toEqual(['none', 'stripe']);
  });
});

describe('a shop\'s look', () => {
  it('is what staff set, and a steady default from the shop\'s name for whatever they did not', () => {
    const plain = p.shopLook('Hansel n Griddle');
    expect(plain.kind).toBe('shop');
    expect(p.SHOP_COLORS).toContain(plain.color);
    expect(plain.logo).toBeNull();
    expect(p.shopLook('Hansel n Griddle')).toEqual(plain);
    expect(new Set(['Hansel n Griddle', 'Corner Boba', 'Easton Ave Bagels', 'Stuff Yer Face', 'College Ave Tacos', 'Thai Noodle House'].map((n) => p.shopLook(n).color)).size).toBeGreaterThan(2);
    expect(p.shopLook('A', { artKind: 'pizza', artColor: '#AABBCC', logoUrl: '/sponsors/a.png' })).toEqual({ kind: 'pizza', color: '#aabbcc', logo: '/sponsors/a.png' });
  });

  it('never takes a kind it cannot draw, a color that is not a color, or a logo from anywhere but our own files', () => {
    const odd = p.shopLook('A', { artKind: 'casino', artColor: 'red; background:url(x)', logoUrl: 'https://cdn.example.com/a.png' });
    expect(odd.kind).toBe('shop');
    expect(p.isShopColor(odd.color)).toBe(true);
    expect(odd.logo).toBeNull();
    expect(p.isShopColor('#ff7a1')).toBe(false);
    expect(p.isShopArtKind('boba')).toBe(true);
  });
});

describe("how often a shop's deal can be used", () => {
  const now = new Date('2027-01-06T17:00:00.000Z'); // Wednesday noon in New Brunswick
  const use = (over: Partial<p.DealUse> = {}): p.DealUse => ({ codeId: 'c', sponsorId: 's', period: 'week:2027-01-04', activeUntil: new Date(now.getTime() - 1), ...over });
  const deal = { codeId: 'c', sponsorId: 's', period: 'week:2027-01-04', live: true, useBy: new Date('2027-02-14T00:00:00.000Z') };

  it('is one period at a time: the day, the week from Monday, the month, or the one offer', () => {
    expect(p.DEAL_EVERY.map((e) => p.dealPeriod(e, '2027-01-10', 'p1', now))).toEqual(['day:2027-01-10', 'week:2027-01-04', 'month:2027-01', 'once:p1']);
    expect(p.dealPeriod('week', '2027-01-11', 'p1', now)).toBe('week:2027-01-11');
    expect(p.dealPeriod('week', '2027-01-01', 'p1', now)).toBe('week:2026-12-28');
  });

  it('comes back on the first day of the next one', () => {
    expect(p.DEAL_EVERY.map((e) => p.dealAgain(e, '2027-01-10'))).toEqual(['2027-01-11', '2027-01-11', '2027-02-01', null]);
    expect(p.dealAgain('month', '2027-12-31')).toBe('2028-01-01');
    expect(p.dealAgain('month', '2027-02-28')).toBe('2027-03-01');
  });

  it('is ready, active, used, then ready again next period', () => {
    expect(p.dealState(deal, [], now)).toBe('ready');
    expect(p.dealState(deal, [use({ activeUntil: new Date(now.getTime() + 1) })], now)).toBe('active');
    expect(p.dealState(deal, [use({ activeUntil: now })], now)).toBe('used');
    expect(p.dealState(deal, [use({ period: 'week:2026-12-28' })], now)).toBe('ready');
    // A screen opened before midnight on Sunday stays up into Monday.
    expect(p.dealState(deal, [use({ period: 'week:2026-12-28', activeUntil: new Date(now.getTime() + 1) })], now)).toBe('active');
  });

  it("is one limit for the shop, whichever of its offers was used, and nobody else's", () => {
    expect(p.dealState({ ...deal, codeId: 'other' }, [use()], now)).toBe('used');
    expect(p.dealState({ ...deal, codeId: 'other' }, [use({ activeUntil: new Date(now.getTime() + 1) })], now)).toBe('used');
    expect(p.dealState(deal, [use({ codeId: 'x', sponsorId: 'another shop' })], now)).toBe('ready');
  });

  it('once the offer is over, is still good for a player who took it and never used it, until its day', () => {
    const over = { ...deal, live: false };
    expect(p.dealState(over, [], now)).toBe('ready');
    expect(p.dealState({ ...over, useBy: new Date(now.getTime() - 1) }, [], now)).toBe('over');
    expect(p.dealState(over, [use({ period: 'week:2026-12-28' })], now)).toBe('over');
    expect(p.dealState(over, [use()], now)).toBe('over');
  });

  it('has no limit for a member unless the owner set one, and never gives a member less than everyone', () => {
    expect(p.dealEveryFor(true, 'week', 'any')).toBe('any');
    expect(p.dealEveryFor(false, 'week', 'any')).toBe('week');
    expect(p.dealEveryFor(true, 'week', 'day')).toBe('day');
    expect(p.dealEveryFor(true, 'day', 'month')).toBe('day');
    expect(p.dealPeriod('any', '2027-01-10', 'p1', now)).not.toBe(p.dealPeriod('any', '2027-01-10', 'p1', new Date(now.getTime() + 1)));
    expect(p.dealAgain('any', '2027-01-10')).toBeNull();
  });

  it('takes a rule it knows, and a screen named at random', () => {
    expect(['day', 'week', 'month', 'once'].every(p.isDealEvery)).toBe(true);
    expect([undefined, 'always', '', 7].some(p.isDealEvery)).toBe(false);
    expect(p.isScreenId('a1'.repeat(16))).toBe(true);
    expect(['short', 'x'.repeat(65), 'has a space here ok', null].some(p.isScreenId)).toBe(false);
  });
});

describe('the least a student spends for a deal', () => {
  it('is whole cents from $1 to $500', () => {
    expect([100, 1800, 1250, 50_000].every(p.isDealMinimum)).toBe(true);
    expect([99, 50_001, 0, -1, 18.5, '1800', null, Number.NaN].some(p.isDealMinimum)).toBe(false);
  });

  it('is written beside the offer wherever the offer is', () => {
    expect(p.dealText('20% off', 1800)).toBe('20% off, $18 or more');
    expect(p.dealText('20% off', 1250)).toBe('20% off, $12.50 or more');
    expect(p.dealText('20% off', null)).toBe('20% off');
  });
});
