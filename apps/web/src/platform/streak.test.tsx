import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

let data: platform.StreakResponse;
vi.mock('./api', () => ({ api: vi.fn(), useApi: () => ({ data, error: '', status: 200, reload: () => undefined }) }));
const { FreezeOffer, StreakCard, StreakStrip } = await import('./streak');

const BASE: platform.StreakResponse = {
  current: 7,
  best: 9,
  freezes: 1,
  maxFreezes: 2,
  freezePrice: 200,
  playedToday: false,
  freezesNeeded: 0,
  comebackDue: false,
  comebackTickets: 150,
  day: '2026-12-06',
  endsAt: '2099-12-07T05:00:00.000Z',
  timeZone: 'America/New_York',
  dailies: [
    { id: '2026-12-06:1', label: 'Play any Afterclass game', goal: 1, progress: 1, tickets: 15, done: true },
    { id: '2026-12-06:10', label: 'Score 10 points today on any game', goal: 10, progress: 4, tickets: 30, done: false },
  ],
  rules: ['Your streak grows by one for each campus day.'],
  freezeRule: 'A missed day uses one freeze automatically if you hold one, and your streak carries on.',
};

describe('the streak card', () => {
  it('shows the server’s numbers, the deadline and the rules', () => {
    data = BASE;
    const html = renderToStaticMarkup(<StreakCard />);
    expect(html).toContain('7 days');
    expect(html).toContain('best 9');
    expect(html).toContain('1 of 2 freezes held');
    expect(html).toContain('make it 8');
    expect(html).toContain('4 of 10');
    expect(html).toContain('Paid');
    expect(html).toContain('uses one freeze automatically');
    expect(html).toContain('dateTime="2099-12-07T05:00:00.000Z"');
  });

  it('says when a freeze will be used, and when a comeback pays', () => {
    data = { ...BASE, freezesNeeded: 1, comebackDue: true };
    const html = renderToStaticMarkup(<StreakCard />);
    expect(html).toContain('a freeze covers it');
    expect(html).toContain('Welcome back');
    data = { ...BASE, current: 0 };
    expect(renderToStaticMarkup(<StreakCard />)).toContain('Your streak ended');
  });

  it('fits on one line on the homepage', () => {
    data = BASE;
    const html = renderToStaticMarkup(<StreakStrip />);
    expect(html).toContain('<strong>7</strong> day streak');
    expect(html).toContain('1/2 dailies');
    expect(html).toContain('Play today');
  });

  it('sells a freeze for its price, and not past the most a player can hold', () => {
    data = BASE;
    expect(renderToStaticMarkup(<FreezeOffer onBought={() => undefined} />)).toContain('Buy for');
    data = { ...BASE, freezes: 2 };
    expect(renderToStaticMarkup(<FreezeOffer onBought={() => undefined} />)).toContain('the most');
  });
});
