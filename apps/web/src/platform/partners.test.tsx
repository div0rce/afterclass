import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { KitFigures, MediaKit, Offers, Partners, PlanPrices, Prices, figureText } from './partners';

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

  it('is a picture of the deal: a shop, three steps, and one way to reach us', () => {
    expect(html).toContain('data-kind="sandwich"');
    // The sample shop wears a made-up logo of ours, from a file that is in the repository.
    const logo = /<image href="(\/sponsors\/[^"]+)"/.exec(html)?.[1] ?? '';
    expect(platform.isCreativePath(logo)).toBe(true);
    expect(existsSync(fileURLToPath(new URL(`../../public${logo}`, import.meta.url)))).toBe(true);
    expect(html).toContain('Put your shop in the game');
    for (const says of ['Students scan your sticker', 'Your shop is in their game', 'They show your code']) expect(html).toContain(says);
    expect(html).toContain('href="mailto:hello@afterclass.lol?subject=My%20shop%20in%20Afterclass"');
    expect(html.match(/mailto:[^"?]+/g)).toEqual(['mailto:hello@afterclass.lol']);
    expect(html.match(/<h1/g)).toHaveLength(1);
    // An owner can work out a deal before writing to us.
    expect(html).toContain('href="/partners/deal"');
    // Few words: the page is art, prices and a button.
    expect(html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length).toBeLessThan(45);
    // Before Stripe has answered, no price is on the page, and no numbers of ours are offered.
    expect(html).not.toMatch(/\$\d/);
    expect(html).not.toContain('under 50');
    expect(html).not.toContain('/partners/media-kit');
  });

  it('shows Free and the price Stripe gave with how it renews and ends, and asks instead of inventing one', () => {
    const both = renderToStaticMarkup(<Prices prices={{ month: { amountCents: 4900, currency: 'usd' }, year: { amountCents: 39900, currency: 'usd' } }} />);
    expect(both).toContain('Free');
    expect(both).toContain('$49<small> a month</small>');
    expect(both).toContain('$399<small> a year</small>');
    expect(both).toContain('Renews at this price until you cancel. Cancel any time from your own link.');
    const none = renderToStaticMarkup(<Prices prices={{ month: null, year: null }} />);
    expect(none).toContain('Ask us');
    expect(none).not.toMatch(/\$\d/);
    expect(none).not.toContain('Renews');
    expect(renderToStaticMarkup(<Prices prices={null} />)).toContain('Ask us');
    const monthOnly = renderToStaticMarkup(<Prices prices={{ month: { amountCents: 4900, currency: 'usd' }, year: null }} />);
    expect(monthOnly).toContain('a month');
    expect(monthOnly).not.toContain('a year');
  });
});

describe('the media kit\'s offers', () => {
  it('shows the price Stripe gave, and asks instead of inventing one', () => {
    const both = renderToStaticMarkup(<Offers prices={{ month: { amountCents: 4900, currency: 'usd' }, year: { amountCents: 39900, currency: 'usd' } }} />);
    expect(both).toContain('<b>Free</b>');
    expect(both).toContain('<b>$49</b><span>a month</span>');
    expect(both).toContain('<b>$399</b><span>a year</span>');
    expect(renderToStaticMarkup(<PlanPrices prices={{ month: null, year: null }} />)).toContain('Ask us for the price');
  });
});

describe('the printable media kit', () => {
  it('lists every banned category from the same list the API enforces', () => {
    const html = renderToStaticMarkup(<MediaKit />);
    for (const label of Object.values(platform.BANNED_SPONSOR_CATEGORIES)) expect(html).toContain(label.toLowerCase());
  });
});
