import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { ShopScene, signLines } from './shop-art';

describe('a shop, drawn', () => {
  it('draws every kind of shop, each differently, in the shop\'s color', () => {
    const drawn = platform.SHOP_ART_KINDS.map((kind) => renderToStaticMarkup(<ShopScene look={{ kind, color: '#123456', logo: null }} name="Corner" />));
    expect(new Set(drawn).size).toBe(platform.SHOP_ART_KINDS.length);
    for (const html of drawn) expect(html).toContain('fill="#123456"');
  });

  it('hangs a name on the sign only when asked, on two lines when it is long', () => {
    expect(renderToStaticMarkup(<ShopScene look={platform.shopLook('Corner')} name="Corner" />)).not.toContain('<text');
    expect(renderToStaticMarkup(<ShopScene look={platform.shopLook('Corner')} name="Corner" sign />)).toContain('>Corner</text>');
    expect(signLines('Corner Boba')).toEqual(['Corner Boba']);
    expect(signLines('Easton Ave Bagels')).toEqual(['Easton Ave', 'Bagels']);
    expect(signLines('Supercalifragilistic')).toEqual(['Supercalifragilistic']);
  });

  it('shows a logo only when the shop has one, and a shutter in place of the keeper when shut', () => {
    const open = renderToStaticMarkup(<ShopScene look={{ kind: 'pizza', color: '#ff7a1a', logo: '/sponsors/a.png' }} name="A" />);
    expect(open).toContain('<image href="/sponsors/a.png"');
    expect(open).toContain('data-kind="pizza"');
    const shut = renderToStaticMarkup(<ShopScene look={{ kind: 'pizza', color: '#ff7a1a', logo: null }} name="A" shut />);
    expect(shut).toContain('data-shut');
    expect(shut).not.toContain('<image');
    expect(shut).not.toContain('fd-a-bob');
  });
});
