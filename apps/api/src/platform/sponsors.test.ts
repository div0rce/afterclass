import { describe, expect, it } from 'vitest';
import { platform as p } from '@quad/core';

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

  it('sells $99, $249 and $499 a month, each only from the two slots there are', () => {
    expect(p.SPONSOR_TIERS.map((t) => t.monthlyUsd)).toEqual([99, 249, 499]);
    for (const t of p.SPONSOR_TIERS) {
      expect(t.includes.join(' ')).toMatch(/game card|event page/);
      // A tier buys placements, never a promised number of views or clicks.
      expect(t.includes.join(' ')).not.toMatch(/\d[\d,]* (views|impressions|clicks)|guarantee/i);
    }
    // An event placement belongs to one campus (§2), so no tier can offer events at every campus.
    for (const t of p.SPONSOR_TIERS) for (const line of t.includes) if (/event page/.test(line)) expect(line).not.toMatch(/every campus/);
  });
});
