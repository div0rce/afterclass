import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

let data: platform.StaffSittingsResponse | undefined;
vi.mock('./api', () => ({ useApi: () => ({ data, error: null }) }));
const { SittingsDesk, span } = await import('./desk-sittings');

const rate = (k: number, n: number): platform.Rate => ({ k, n, rate: n ? k / n : null, low: n ? 0.1 : null, high: n ? 0.9 : null, small: n < 30 });

describe('the staff Visits room', () => {
  it('says so when nothing has been counted', () => {
    data = { since: '2027-01-12', days: 7, campus: null, sittings: 0, idle: rate(0, 0), activeSeconds: null, timed: 0, lengths: [], surfaces: [] };
    expect(renderToStaticMarkup(<SittingsDesk />)).toContain('No visits yet');
  });

  it('shows each page with how many visits reached it, acted there and ended there, and never a person', () => {
    data = {
      since: '2027-01-12', days: 7, campus: null, sittings: 40, idle: rate(10, 40), activeSeconds: 200, timed: 30,
      lengths: [{ length: 'under1', share: rate(8, 40) }],
      surfaces: [{ surface: 'feed', reached: 36, did: rate(20, 36), ended: rate(22, 40) }],
    };
    const html = renderToStaticMarkup(<SittingsDesk />);
    expect(html).toContain('<code>feed</code>');
    expect(html).toContain('n=36');
    expect(html).toContain('3 min 20 s');
    expect(html).toContain('Under a minute');
  });

  it('writes a time under a minute in seconds', () => {
    expect(span(40)).toBe('40 s');
  });
});
