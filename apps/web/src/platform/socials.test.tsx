import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiteFoot } from './socials';

describe('the footer', () => {
  it('links Afterclass on Instagram and TikTok, and no other network', () => {
    const html = renderToStaticMarkup(<SiteFoot />);
    const external = [...html.matchAll(/href="(https?:[^"]+)"/g)].map((m) => m[1]);
    expect(external).toEqual(['https://www.instagram.com/afterclass.lol', 'https://www.tiktok.com/@afterclass.lol']);
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('rel="noopener"');
  });
});
