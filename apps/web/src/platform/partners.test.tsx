import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { KitFigures, MediaKit, Partners, figureText } from './partners';

describe('the media kit block', () => {
  it('shows an exact count, or "under N" for a count below the floor, never a small number', () => {
    expect(figureText({ exact: 1234 })).toBe('1,234');
    expect(figureText({ under: 50 })).toBe('under 50');
    const kit = platform.mediaKitFrom({ players: 812, weeklyActives: 12, playDays: 3400, slotViews: 9000, slotClicks: 0 }, new Date('2026-12-10T15:00:00Z'));
    const html = renderToStaticMarkup(<KitFigures kit={kit} />);
    expect(html).toContain('<b>812</b>');
    expect(html).toContain('<b>3,400</b>');
    expect(html).toContain('<b>under 50</b>');
    expect(html).not.toContain('<b>12</b>');
    expect(html).not.toContain('<b>0</b>');
    expect(html).toContain('shown as “under 50”');
    expect(html).toContain('December 10, 2026');
  });
});

describe('the partners page', () => {
  const html = renderToStaticMarkup(<Partners />);

  it('names the three monthly tiers, invoiced, with no checkout', () => {
    for (const price of ['$99', '$249', '$499']) expect(html).toContain(`<b>${price}</b>`);
    expect(html).toContain('Prices are per month, billed by invoice');
    expect(html).not.toMatch(/checkout|stripe/i);
  });

  it('lists every banned category and shows a labelled sample line', () => {
    for (const label of Object.values(platform.BANNED_SPONSOR_CATEGORIES)) expect(html).toContain(label);
    expect(html).toContain('>Sponsored<');
    expect(html).toContain('Presented by <strong>Your business</strong>');
  });

  it('points only at hello@afterclass.lol and the printable kit', () => {
    expect(html).toContain('href="mailto:hello@afterclass.lol?subject=Sponsoring%20Afterclass"');
    expect(html.match(/mailto:[^"?]+/g)).toEqual(['mailto:hello@afterclass.lol']);
    expect(html).toContain('href="/partners/media-kit"');
  });
});

describe('the printable media kit', () => {
  it('lists every banned category from the same list the API enforces', () => {
    const html = renderToStaticMarkup(<MediaKit />);
    for (const label of Object.values(platform.BANNED_SPONSOR_CATEGORIES)) expect(html).toContain(label.toLowerCase());
  });
});
