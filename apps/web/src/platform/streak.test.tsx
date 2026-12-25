import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { platform } from '@quad/core';

let data: platform.StreakResponse;
vi.mock('./api', () => ({ api: vi.fn(), useApi: () => ({ data, error: '', status: 200, reload: () => undefined }) }));
const { FIRE_COLORS, FIRE_H, FIRE_STAGES, FIRE_W } = await import('./streak-fire');
const { FreezeOffer, StreakCard, StreakFlame, watchDayEnd } = await import('./streak');

/** The server's answer with some of it changed, and its own line to match. */
const say = (s: Omit<platform.StreakResponse, 'standing'>): platform.StreakResponse => ({ ...s, standing: platform.streakStanding(s) });

const BASE = say({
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
});

describe('the streak card', () => {
  it('shows the server’s numbers and the deadline as things, with no sentence on the card', () => {
    data = BASE;
    const html = renderToStaticMarkup(<StreakCard />);
    expect(html).toContain('<span class="sk-n">7</span>');
    expect(html).toContain('Best streak </span>9');
    expect(html).toContain('1 of 2 freezes held. Get a freeze');
    expect(html).toContain('href="/shop#freezes"');
    expect(html).toContain('dateTime="2099-12-07T05:00:00.000Z"');
    // What a reader of the screen hears is still the whole standing.
    expect(html).toContain('make it 8');
    // The rules and the explanations are the tutorial's (docs/RETENTION.md §3): none is printed here.
    const seen = html.replace(/aria-label="[^"]*"/g, '').replace(/<[^>]+>/g, ' ');
    for (const gone of ['uses one freeze automatically', 'Your streak grows', 'All the rules', 'make it 8', 'Play any Afterclass game']) expect(seen).not.toContain(gone);
  });

  it('draws the dailies as one bar cut where each pays, filled left to right by the same score', () => {
    data = BASE;
    const html = renderToStaticMarkup(<StreakCard />);
    const stops = html.split('class="sk-stop"').slice(1);
    expect(stops).toHaveLength(BASE.dailies.length);
    expect(html).toContain('data-done="true"');
    expect(html).toContain(' paid</span>');
    for (const d of BASE.dailies) expect(html).toContain(`${d.label}: ${d.progress} of ${d.goal}`);
    // The figures can be read, not only heard: each cut prints the score so far over its goal.
    for (const d of BASE.dailies) expect(html.replace(/<!-- -->/g, '')).toContain(`>${Math.min(d.progress, d.goal)}/${d.goal}<`);
  });

  it('marks the freeze the next play will spend, and says when a comeback pays', () => {
    data = say({ ...BASE, playedToday: false, freezesNeeded: 1, comebackDue: true });
    const html = renderToStaticMarkup(<StreakCard />);
    expect(html).toContain('class="sk-block" data-ice="due"');
    expect(html).toContain('1 used on your next play');
    expect(html).toContain('a freeze covers it');
    expect(html).toContain('Welcome back');
    data = say({ ...BASE, playedToday: false, current: 0 });
    expect(renderToStaticMarkup(<StreakCard />)).toContain('Your streak ended');
    data = say({ ...BASE, playedToday: true });
    const played = renderToStaticMarkup(<StreakCard />);
    expect(played).toContain('data-today="done"');
    expect(played).toContain('class="sk-today-done"');
    expect(played).not.toContain('data-ice="due"');
  });

  it('burns the same stage on the card and in the bar, and moves up on the day each stage starts', () => {
    const stageAt = (html: string): string | undefined => /data-stage="(\d)"/.exec(html)?.[1];
    for (const [days, stage] of [[0, 0], [1, 1], [2, 1], [3, 2], [6, 2], [7, 3], [13, 3], [14, 4], [29, 4], [30, 5], [99, 5], [100, 6], [1200, 6]] as const) {
      data = say({ ...BASE, current: days });
      expect(stageAt(renderToStaticMarkup(<StreakCard />)), `${days} days on the card`).toBe(String(stage));
      expect(stageAt(renderToStaticMarkup(<StreakFlame />)), `${days} days in the bar`).toBe(String(stage));
    }
  });

  it('draws a fire that only ever grows, in more than one color, with a face once it is lit', () => {
    const flame = 'rRvoOpyYaw';
    const count = (rows: readonly string[], of: string): number => rows.join('').split('').filter((ch) => of.includes(ch)).length;
    const lit = FIRE_STAGES.map(({ rows }) => count(rows, flame));
    expect(lit[0]).toBe(0);
    lit.forEach((n, i) => expect(n, `stage ${i} is bigger than the one before`).toBeGreaterThan(i === 0 ? -1 : (lit[i - 1] ?? 0)));
    for (const { from, rows } of FIRE_STAGES) {
      expect(rows, `from ${from}`).toHaveLength(FIRE_H);
      expect(new Set(rows.map((r) => r.length)), `from ${from}`).toEqual(new Set([FIRE_W]));
      // Every cell has a color, or it would be a hole in the drawing.
      expect(rows.join('').replace(/\./g, '').split('').filter((ch) => !FIRE_COLORS[ch]), `from ${from}`).toEqual([]);
      if (from === 0) continue;
      expect(new Set(rows.join('').split('').filter((ch) => flame.includes(ch))).size, `from ${from}`).toBeGreaterThanOrEqual(4);
      // The eyes are ink with flame on both sides, inside the fire and not on its outline.
      expect(rows.some((r) => /[rRvoOpyYawehH]k+[rRvoOpyYawehH]+k+[rRvoOpyYawehH]/.test(r)), `from ${from}`).toBe(true);
    }
  });

  it('puts the count in the bar with its label', () => {
    data = BASE;
    const lit = renderToStaticMarkup(<StreakFlame />);
    expect(lit).toContain('>7</span>');
    expect(lit).toContain('aria-label="7 day streak, play today to keep it"');
    data = say({ ...BASE, current: 0, playedToday: true });
    expect(renderToStaticMarkup(<StreakFlame />)).toContain('aria-label="0 day streak"');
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
    data = say({ ...BASE, freezes: 2 });
    expect(renderToStaticMarkup(<FreezeOffer onBought={() => undefined} />)).toContain('the most');
  });
});
