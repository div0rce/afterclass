import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

const rate = (k: number, n: number): platform.Rate => ({ k, n, rate: n ? k / n : null, low: n ? 0.1 : null, high: n ? 0.9 : null, small: n < 30 });
const returns = { d1: rate(0, 0), d7: rate(0, 0), d30: rate(0, 0) };
const REPORT: platform.StaffGrowthResponse = {
  campus: null,
  campuses: [],
  weeks: 12,
  since: '2026-09-21',
  funnel: { visits: 40, signedUp: rate(12, 40), signups: 12, played: rate(9, 12), ...returns },
  cohorts: [],
  sources: [],
  invites: { opens: 0, shares: {}, signups: 0, played: rate(0, 0), referred: returns, organic: returns },
  activity: { day: '2026-12-15', dau: 7, wau: 9, mau: 11, stickiness: rate(7, 11) },
  releaseReturns: [
    { week: 2, start: '2026-12-08T22:00:00.000Z', active: 8, back: null },
    { week: 1, start: '2026-12-01T22:00:00.000Z', active: 9, back: rate(6, 9) },
  ],
  revenue: { cents: { usd: 998 }, subscriptions: 2, unpriced: 0 },
  nextCard: [
    { action: 'none', delivered: 20, acted: 0, none: 18, open: 2, policies: ['next-baseline@5a8148025ea4'] },
    { action: 'play_quad', delivered: 10, acted: 3, none: 6, open: 1, policies: ['next-baseline@3bda3a1f2cfd', 'next-baseline@5a8148025ea4'] },
  ],
  pulse: [
    { arm: 'holdout', players: 40, returned: 12, zeroPlayers: 31, zeroReturned: 8 },
    { arm: 'pulse', players: 42, returned: 20, zeroPlayers: 33, zeroReturned: 15 },
  ],
  offers: [
    { arm: 'bandit', players: 35, closed: 120, acted: 30, d7Players: 31, d7Returned: 10 },
    { arm: 'rotation', players: 33, closed: 110, acted: 22, d7Players: 30, d7Returned: 11 },
  ],
};
vi.mock('./api', () => ({ useApi: () => ({ data: REPORT, error: '' }) }));
const { GrowthDesk } = await import('./desk-growth');

describe('the Growth room', () => {
  it('shows active players, release-week return and MRR, each number with its evidence grade', () => {
    const html = renderToStaticMarkup(<GrowthDesk />);
    expect(html).toContain('Active players · 2026-12-15');
    expect(html).toMatch(/Daily \(DAU\)<\/dt><dd><span class="ad-graded">7<abbr class="ad-grade" title="Grade A/);
    expect(html).toMatch(/Monthly \(MAU, 28 days\)<\/dt><dd><span class="ad-graded">11<abbr class="ad-grade" title="Grade A/);
    expect(html).toMatch(/DAU of MAU<\/dt><dd><span class="ad-graded">.*?<abbr class="ad-grade" title="Grade B/);
    expect(html).toContain('Week 1');
    // Week 2's return waits for week 3 to end: "none due yet", never "not counted".
    expect(html).toMatch(/Week 2<\/th>.*?<td><span class="ad-graded"><span class="ad-rate"><b>–<\/b><small>none due yet<\/small>/);
    expect(html).not.toContain('not counted');
    expect(html).toMatch(/MRR \(Afterclass\+\)<\/dt><dd><span class="ad-graded">\$9\.98<abbr class="ad-grade" title="Grade B/);
  });

  it('shows how the homepage card closed per action: followed of closed, no outcome and still open', () => {
    const html = renderToStaticMarkup(<GrowthDesk />);
    expect(html).toContain('What next card');
    // Followed is 3 of the 9 closed (3 acted + 6 no outcome), never of all 10 shown.
    expect(html).toMatch(/Play Quad<\/th><td class="ad-num">10<\/td><td><span class="ad-rate" title="3 of 9[^"]*"><b>33%<\/b>/);
    expect(html).toContain('n=9');
    // Nothing shown cannot be followed: no share for it.
    expect(html).toMatch(/Nothing shown<\/th><td class="ad-num">20<\/td><td>-<\/td>/);
  });

  it("shows Quad Pulse's holdout per arm: the registered no-charge return first, all players beside it", () => {
    const html = renderToStaticMarkup(<GrowthDesk />);
    expect(html).toContain('Quad Pulse holdout (P-01)');
    expect(html).toMatch(/Saw Pulse<\/th><td class="ad-num">33<\/td><td><span class="ad-rate" title="15 of 33[^"]*"><b>45%<\/b>/);
    expect(html).toMatch(/Holdout \(count only\)<\/th><td class="ad-num">31<\/td><td><span class="ad-rate" title="8 of 31[^"]*"><b>26%<\/b>/);
    expect(html).toContain('not separated');
  });

  it('shows O-01 per arm: offers followed of those closed, and day 7 return beside it', () => {
    const html = renderToStaticMarkup(<GrowthDesk />);
    expect(html).toContain('Offers: bandit against rotation (O-01)');
    expect(html).toMatch(/Bandit<\/th><td class="ad-num">35<\/td><td class="ad-num">120<\/td><td><span class="ad-rate" title="30 of 120[^"]*"><b>25%<\/b>.*?<td class="ad-num">31<\/td><td><span class="ad-rate" title="10 of 31/);
    expect(html).toMatch(/Fixed rotation<\/th><td class="ad-num">33<\/td><td class="ad-num">110<\/td><td><span class="ad-rate" title="22 of 110[^"]*"><b>20%<\/b>/);
    expect(html).toContain('no drop on day 7');
  });
});
