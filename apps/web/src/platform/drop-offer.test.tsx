import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { drops } from '@quad/core';
import { Offer } from './drop';
import { previewLook } from './desk-shop-look';

const coupon: NonNullable<drops.DropView['coupon']> = { placementId: 'p1', offer: 'Free coffee with any order', sponsor: 'Hansel n Griddle', look: { kind: 'pancakes', color: '#e5484d', logo: null } };

describe("a shop's offer under a drop", () => {
  it('is labelled, and drawn as that shop: its food and its color, nothing loaded when it has no logo', () => {
    const html = renderToStaticMarkup(<Offer coupon={coupon} />);
    expect(html).toContain('aria-label="Sponsored: an offer from Hansel n Griddle"');
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Presented by <strong>Hansel n Griddle</strong>');
    expect(html).toContain('data-kind="pancakes"');
    expect(html).toContain('fill="#e5484d"');
    expect(html).not.toContain('<image');
    expect(html).toContain('Get this deal');
  });

  it("shows the shop's logo once it has one, from Afterclass's own files", () => {
    const html = renderToStaticMarkup(<Offer coupon={{ ...coupon, look: { ...coupon.look, logo: '/sponsors/griddle.png' } }} />);
    expect(html).toContain('<image href="/sponsors/griddle.png"');
  });
});

describe("the desk's drawing of a shop while its look is edited", () => {
  const look = { kind: 'pizza', color: '#ff7a1a', logo: '/sponsors/old.png' } as const;

  it('follows the logo field: a new file, or none once the field is cleared', () => {
    expect(previewLook(look, ' /sponsors/new.svg ').logo).toBe('/sponsors/new.svg');
    expect(previewLook(look, '').logo).toBeNull();
  });

  it('draws no logo from a path the server would refuse', () => {
    expect(previewLook(look, 'https://example.com/logo.png').logo).toBeNull();
    expect(previewLook(look, '/sponsors/../secret.png').logo).toBeNull();
    expect(previewLook(look, '/spons').logo).toBeNull();
  });
});
