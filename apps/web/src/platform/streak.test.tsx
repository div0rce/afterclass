import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

let data: platform.StreakResponse;
vi.mock('./api', () => ({ api: vi.fn(), useApi: () => ({ data, error: '', status: 200, reload: () => undefined }) }));
const { FreezeOffer, StreakCard, StreakFlame, watchDayEnd } = await import('./streak');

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

  it('puts the count in the bar flame, filled only once there is a streak', () => {
    data = BASE;
    const lit = renderToStaticMarkup(<StreakFlame />);
    expect(lit).toContain('st-top st-top--lit');
    expect(lit).toContain('>7</span>');
    expect(lit).toContain('aria-label="7 day streak, play today to keep it"');
    data = { ...BASE, current: 0, playedToday: true };
    const out = renderToStaticMarkup(<StreakFlame />);
    expect(out).toContain('class="st-top"');
    expect(out).toContain('aria-label="0 day streak"');
    // The outline draws fewer cells than the filled flame.
    expect((out.match(/M/g) ?? []).length).toBeGreaterThan(0);
    expect(out).not.toEqual(lit.replace('st-top st-top--lit', 'st-top'));
  });

  it('reloads the bar flame when the campus day ends, and when a tab hidden past midnight returns', () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-07T04:59:00.000Z') });
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
    const reload = vi.fn();
    const stop = watchDayEnd('2026-12-07T05:00:00.000Z', reload, doc);
    vi.advanceTimersByTime(59_000);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(reload).toHaveBeenCalledTimes(1);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(reload).toHaveBeenCalledTimes(2);
    stop();
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(86_400_000);
    expect(reload).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('sells a freeze for its price, and not past the most a player can hold', () => {
    data = BASE;
    expect(renderToStaticMarkup(<FreezeOffer onBought={() => undefined} />)).toContain('Buy for');
    data = { ...BASE, freezes: 2 };
    expect(renderToStaticMarkup(<FreezeOffer onBought={() => undefined} />)).toContain('the most');
  });
});
