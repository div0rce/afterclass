import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { feed } from '@quad/core';

vi.mock('./player', () => ({ usePlayer: () => ({ player: null, refresh: () => Promise.resolve() }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/feed', useRouter: () => ({}) }));

const { PlayHere, isPlainTap } = await import('./daily-here');
const { Today, Waiting, todaySub } = await import('./feed');

const card = (over: Partial<feed.TodayCard> = {}): feed.TodayCard => ({ id: 'today', kind: 'today', daily: 'open', streak: 0, result: null, ...over });
const tap = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

describe('the key that plays today\'s game where it is', () => {
  it('is still a link to the game, for a new tab and before the scripts run', () => {
    expect(renderToStaticMarkup(<PlayHere className="k">Go</PlayHere>)).toMatch(/<a[^>]*href="\/daily"/);
    expect(renderToStaticMarkup(<PlayHere campus="rutgers">Go</PlayHere>)).toMatch(/href="\/daily\?campus=rutgers"/);
  });

  it('takes over a plain tap only', () => {
    expect(isPlainTap(tap)).toBe(true);
    for (const held of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey', 'defaultPrevented'] as const) expect(isPlainTap({ ...tap, [held]: true })).toBe(false);
    expect(isPlainTap({ ...tap, button: 1 })).toBe(false);
  });
});

describe('the feed while it loads', () => {
  it('already shows the first card\'s own scene, so nothing changes color when it lands', () => {
    const scene = (html: string): string => /<svg class="fd-board".*?<\/svg>/s.exec(html)?.[0] ?? '';
    const color = (html: string): string => /style="([^"]*)"/.exec(html)?.[1] ?? '';
    const [waiting, landed] = [renderToStaticMarkup(<Waiting />), renderToStaticMarkup(<Today card={card()} campus={null} />)];
    expect(scene(waiting)).not.toBe('');
    expect(scene(waiting)).toBe(scene(landed));
    expect(color(waiting)).toBe(color(landed));
  });
});

describe('the Today card', () => {
  it('offers the game only when there is one to play', () => {
    expect(renderToStaticMarkup(<Today card={card()} campus={null} />)).toMatch(/href="\/daily"[^>]*>Give me five/);
    const off = renderToStaticMarkup(<Today card={card({ daily: 'off' })} campus={null} />);
    expect(off).not.toContain('/daily');
    expect(off).not.toContain('are up');
    expect(off).toMatch(/href="\/arcade"/);
    expect(renderToStaticMarkup(<Today card={card({ daily: 'done', result: { score: 212, points: [90, 80, 42, 0, 0] } })} campus={null} />)).not.toContain('<a ');
  });

  it('says how the game is won to a player with no streak, and the streak to one who has it', () => {
    expect(todaySub(card())).toBe('Say what nobody else says.');
    expect(todaySub(card({ streak: 6 }))).toBe('Day 6 of your streak.');
    expect(todaySub(card({ daily: 'done', result: { score: 1212, points: [] } }))).toBe('1,212 so far. It settles at midnight.');
    expect(todaySub(card({ daily: 'off', streak: 3 }))).toBe('');
  });
});
