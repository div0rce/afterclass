import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { Sponsored, codeLine, dropLine, wordSpan } from './feed-sponsor';

const card: feed.SponsoredCard = {
  id: 's1', kind: 'sponsor', spot: 0, sponsor: 'Hansel n Griddle', look: { kind: 'pancakes', color: '#e5484d', logo: null }, text: 'Pancakes after class, every night.', image: null,
  href: '/api/v1/slots/go/p1', coupon: null, drop: null,
};

describe('a sponsored card in the feed', () => {
  it('says "Sponsored" on the scene and "Presented by" under it, and its link goes through the counter', () => {
    const html = renderToStaticMarkup(<Sponsored card={card} />);
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Sponsored · Presented by <strong>Hansel n Griddle</strong>');
    expect(html).toContain('aria-label="Sponsored: presented by Hansel n Griddle"');
    expect(html).toContain('href="/api/v1/slots/go/p1"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
    expect(html).toContain('data-kind="sponsor"');
    // Drawn as that shop: its food and its color, and nothing loaded from anywhere.
    expect(html).toContain('data-kind="pancakes"');
    expect(html).toContain('fill="#e5484d"');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<image');
    expect(html).not.toContain('Get my code');
  });

  it("sizes the shop's name behind the scene by its longest word, so a long name fits", () => {
    expect(wordSpan('Hansel n Griddle')).toBe(7);
    expect(wordSpan('Boba')).toBe(4);
    expect(wordSpan('Q')).toBe(4);
    expect(wordSpan('Thai Noodle Housewarming')).toBe(12);
  });

  it('holds out the coupon as a ticket, with the offer in words and one button', () => {
    const html = renderToStaticMarkup(<Sponsored card={{ ...card, coupon: { placementId: 'p1', offer: 'Free syrup with any stack' } }} />);
    expect(html).toContain('Free syrup with any stack');
    expect(html).toContain('>Get my code</button>');
    expect(html).not.toContain('>Visit<');
  });

  it('points at the shop\'s drop when one is open, by the name of what it gives', () => {
    const drop = { name: 'Week one', place: 'the counter on Easton Ave', item: { name: 'Griddle pin', art: { kind: 'pixels', size: 1, rows: ['#'] } as never } };
    expect(dropLine(drop)).toBe('Griddle pin is waiting at the counter on Easton Ave');
    expect(dropLine({ ...drop, item: null })).toBe('Week one is waiting at the counter on Easton Ave');
    expect(renderToStaticMarkup(<Sponsored card={{ ...card, drop }} />)).toContain('Griddle pin is waiting at the counter on Easton Ave');
  });

  it('shows the shop\'s own logo on its awning: the shop\'s first, else the placement\'s image', () => {
    expect(renderToStaticMarkup(<Sponsored card={{ ...card, image: '/sponsors/griddle.png' }} />)).toContain('<image href="/sponsors/griddle.png"');
    const own = renderToStaticMarkup(<Sponsored card={{ ...card, image: '/sponsors/griddle.png', look: { ...card.look, logo: '/sponsors/own.svg' } }} />);
    expect(own).toContain('<image href="/sponsors/own.svg"');
    expect(own).not.toContain('griddle.png');
  });

  it('says when a code is good until, or that it was used', () => {
    expect(codeLine({ redeemBy: '2027-01-30T17:00:00.000Z', redeemedAt: null }, 'America/New_York')).toBe('Show it at the counter by Jan 30');
    expect(codeLine({ redeemBy: '2027-01-30T17:00:00.000Z', redeemedAt: '2027-01-21T17:00:00.000Z' }, 'America/New_York')).toBe('This code has been used.');
  });
});
