import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NextCardView } from './next-card';

const QUAD = 'https://quad.afterclass.lol';

describe('the what-next card', () => {
  it('renders nothing at all for NO_ACTION', () => {
    expect(renderToStaticMarkup(<NextCardView card={null} quadUrl={QUAD} />)).toBe('');
  });

  it('asks to play Quad, linking to the game', () => {
    const html = renderToStaticMarkup(<NextCardView card={{ kind: 'play_quad' }} quadUrl={QUAD} />);
    expect(html).toContain('aria-label="What next"');
    expect(html).toContain(`href="${QUAD}"`);
    expect(html).toContain('>Play Quad</a>');
  });

  it('says how many of your cells changed, in true numbers', () => {
    const one = renderToStaticMarkup(<NextCardView card={{ kind: 'territory', cells: 1 }} quadUrl={QUAD} />);
    expect(one).toContain('<strong>1 of your cells</strong> on Quad was painted over');
    const many = renderToStaticMarkup(<NextCardView card={{ kind: 'territory', cells: 1200 }} quadUrl={QUAD} />);
    expect(many).toContain('<strong>1,200 of your cells</strong> on Quad were painted over');
    expect(many).toContain('>See the canvas</a>');
  });

  it('shows nothing when there is no Quad link to send the player to', () => {
    expect(renderToStaticMarkup(<NextCardView card={{ kind: 'play_quad' }} quadUrl={null} />)).toBe('');
  });

  it('labels a sponsor offer as sponsored, through the click counter', () => {
    const html = renderToStaticMarkup(
      <NextCardView card={{ kind: 'sponsor_offer', id: 'p1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/api/v1/slots/go/p1' }} quadUrl={null} />,
    );
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Presented by <strong>Hansel n Griddle</strong>');
    expect(html).toContain('href="/api/v1/slots/go/p1"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
  });
});
