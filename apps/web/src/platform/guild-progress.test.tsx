import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { EmblemPicker, GuildProgress, trophyLine } from './guild-ui';

const progression: platform.GuildProgression = {
  xp: 1700,
  level: 3,
  nextLevelXp: 3000,
  streak: 2,
  challenge: { target: 3, members: 1, met: false },
  weeks: [
    { weekStart: '2026-11-23T00:00:00.000Z', score: 900, rank: 2, challengeMet: true },
    { weekStart: '2026-11-16T00:00:00.000Z', score: 800, rank: 4, challengeMet: true },
  ],
  podiums: 1,
};

describe('guild progress', () => {
  it('shows the level, the xp bar, the challenge, the streak and the closed weeks', () => {
    const html = renderToStaticMarkup(<GuildProgress progression={progression} />);
    expect(html).toContain('Level 3');
    expect(html).toContain('1,700 / 3,000 xp');
    // The bar runs from this level's floor (1500) to the next level.
    expect(html).toContain('max="1500" value="200"');
    expect(html).toContain('This week’s challenge');
    expect(html).toMatch(/1<small> of 3<\/small>/);
    expect(html).toMatch(/2<small> weeks<\/small>/);
    expect(html).toContain('Past weeks (2)');
    expect(html).toContain('Week of Nov 23, 2026');
    expect(html).toContain('Challenge met');
  });

  it('says so when no week has closed, and invents nothing', () => {
    const html = renderToStaticMarkup(<GuildProgress progression={{ ...progression, xp: 0, level: 1, nextLevelXp: 500, streak: 0, weeks: [], podiums: 0 }} />);
    expect(html).toContain('No closed weeks yet');
    expect(html).not.toContain('Past weeks');
  });

  it('tells a weekly podium from an event podium', () => {
    expect(trophyLine({ kind: 'week', rank: 1, at: '2026-11-23T00:00:00.000Z' })).toEqual({ title: 'Week of Nov 23, 2026' });
    expect(trophyLine({ kind: 'event', event: 'fall-cup', title: 'Fall Cup', rank: 2, at: '2026-11-20T00:00:00.000Z' })).toEqual({ title: 'Fall Cup', href: '/events/fall-cup' });
  });

  it('shows colors above the guild level as locked, with the level that unlocks them', () => {
    const emblem = { shape: 'shield', fg: '#f7f4ea', bg: '#0fa697', pattern: 'stripes' } as const;
    const low = renderToStaticMarkup(<EmblemPicker value={emblem} onChange={() => undefined} level={1} />);
    expect(low).toContain('Bronze, unlocks at guild level 3');
    expect(low).toContain('Royal, unlocks at guild level 5');
    // Visible on the swatch too, not only in a tooltip a phone never shows.
    expect([...low.matchAll(/L(\d)<\/small>/g)].map((m) => m[1])).toEqual(['3', '3', '5', '5', '3', '3', '5', '5']);
    const mid = renderToStaticMarkup(<EmblemPicker value={emblem} onChange={() => undefined} level={3} />);
    expect(mid).not.toContain('Bronze, unlocks');
    expect(mid).toContain('Royal, unlocks at guild level 5');
  });
});
