import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SlotLineView } from './sponsor-line';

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
