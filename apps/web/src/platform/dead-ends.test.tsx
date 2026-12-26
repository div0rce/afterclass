// A screen with nothing on it yet still leads somewhere (docs/FRONTEND.md, "Empty is a door").
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { Today } from './feed';
import { QuickMatch } from './rps';
import { wayOn } from './hunt';
import { firstKey } from './scores';

const today = (over: Partial<feed.TodayCard>): string => renderToStaticMarkup(<Today card={{ id: 'today', kind: 'today', daily: 'open', streak: 0, result: null, ...over }} campus={null} />);

describe("the feed's first card", () => {
  it('is the arcade on a day with no daily, and never promises five prompts', () => {
    const html = today({ daily: 'off', streak: 4 });
    expect(html).toContain('href="/arcade"');
    expect(html).toContain('Any game keeps your 4-day streak.');
    expect(html).not.toContain('five');
    expect(html).not.toContain('/daily');
  });

  it('is the daily when there is one', () => {
    expect(today({})).toContain('href="/daily"');
    expect(today({})).toContain('five are up');
    expect(today({ daily: 'done', result: { score: 300, points: [100, 100, 100, 0, 0] } })).not.toContain('fd-key');
  });
});

describe('the RPS room with no tournament', () => {
  it('has a hand to throw, and a way on once the hands are used up', () => {
    const on = renderToStaticMarkup(<QuickMatch left={3} />);
    for (const move of ['Rock', 'Paper', 'Scissors']) expect(on).toContain(`aria-label="${move}"`);
    expect(on).toContain('3 hands left today');
    const out = renderToStaticMarkup(<QuickMatch left={0} />);
    expect(out).not.toContain('aria-label="Rock"');
    expect(out).toContain('href="/arcade"');
  });
});

describe('an empty scoreboard', () => {
  it('leads to the thing that puts you on it', () => {
    expect(firstKey('quad.placed', 'http://quad.example')).toEqual({ label: 'Place the first pixel', href: 'http://quad.example/canvas' });
    expect(firstKey('quad.placed', null).href).toBe('/arcade');
    expect(firstKey('points', null).href).toBe('/achievements');
    expect(firstKey('invites', null).href).toBe('/invite');
    expect(firstKey('guilds', null).href).toBe('/guilds');
    expect(firstKey('a.new.board', null).href).toBe('/arcade');
  });
});

describe('a hunt', () => {
  const season = (state: 'upcoming' | 'live' | 'ended', earned = false): Parameters<typeof wayOn>[0] => ({ state, bonus: { earned } });

  it('leads on in every state for a player, and a visitor has the sign-in key until it ends', () => {
    expect(wayOn(season('live', true), true)?.href).toBe('/locker');
    expect(wayOn(season('live'), true)?.href).toBe('/guilds');
    expect(wayOn(season('upcoming'), true)?.href).toBe('/arcade');
    expect(wayOn(season('ended'), true)?.href).toBe('/arcade');
    expect(wayOn(season('ended'), false)?.href).toBe('/arcade');
    expect(wayOn(season('live'), false)).toBeNull();
  });
});
