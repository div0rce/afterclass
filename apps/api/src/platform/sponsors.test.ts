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
