// A how-to (docs/FRONTEND.md §9b-2): what its cards say, whose numbers they are, and when it opens.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

let data: platform.StreakResponse | undefined;
const asked: (string | null)[] = [];
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    asked.push(path);
    return { data: path === null ? undefined : data, error: '', status: 200, reload: () => undefined };
  },
}));
const { How, HowSheet, howSeen, markHowSeen, opensUnasked, streakCards } = await import('./howto');

const BASE: platform.StreakResponse = {
  current: 3,
  best: 3,
  freezes: 1,
  maxFreezes: 2,
  freezePrice: 200,
  freezeEvery: 7,
  playedToday: true,
  freezesNeeded: 0,
  comebackDue: false,
  comebackTickets: 150,
  comebackAfterDays: 7,
  comebackCooldownDays: 30,
  day: '2026-12-06',
  endsAt: '2099-12-07T05:00:00.000Z',
  timeZone: 'America/New_York',
  dailies: [
    { id: '2026-12-06:1', label: 'Play any Afterclass game', goal: 1, progress: 1, tickets: 15, done: true },
    { id: '2026-12-06:10', label: 'Score 10 points today on any game', goal: 10, progress: 4, tickets: 30, done: false },
  ],
  rules: [],
  freezeRule: '',
};

const said = (s: platform.StreakResponse): string =>
  streakCards(s)
    .map((c) => `${c.word} | ${c.line} | ${c.sub ?? ''}`)
    .join('\n');

afterEach(() => {
  vi.unstubAllGlobals();
  asked.length = 0;
  data = undefined;
});

describe('the streak how-to', () => {
  it('is five cards, one for each rule, each with a word, a line and a picture', () => {
    const cards = streakCards(BASE);
    expect(cards.map((c) => c.id)).toEqual(['streak', 'freeze', 'held', 'dailies', 'back']);
    for (const card of cards) {
      expect(card.word.length).toBeGreaterThan(0);
      expect(card.line.length).toBeGreaterThan(0);
      // A how-to is read at a glance: a line a thumb can cover, and small print no longer than a line.
      expect(card.line.length).toBeLessThanOrEqual(52);
      expect((card.sub ?? '').length).toBeLessThanOrEqual(48);
      expect(renderToStaticMarkup(<>{card.scene}</>)).toContain('<svg');
    }
  });

  it('says that a freeze is spent by itself, and what happens without one', () => {
    const text = said(BASE);
    expect(text).toContain('a freeze covers it, by itself');
    expect(text).toContain('Miss more than you hold and it starts over.');
    expect(text).toContain('Never money.');
  });

  it('takes every number from the server', () => {
    const text = said(BASE);
    expect(text).toContain('×2');
    expect(text).toContain('Hold up to 2. Earn one every 7 days of streak.');
    expect(text).toContain('Or 200 tickets in the shop.');
    expect(text).toContain('Away 7 days or more? First play back pays 150.');
    expect(text).toContain('at most every 30 days.');

    const other = said({ ...BASE, maxFreezes: 3, freezeEvery: 5, freezePrice: 1250, comebackAfterDays: 10, comebackTickets: 90, comebackCooldownDays: 1 });
    expect(other).toContain('×3');
    expect(other).toContain('Hold up to 3. Earn one every 5 days of streak.');
    expect(other).toContain('Or 1,250 tickets in the shop.');
    expect(other).toContain('Away 10 days or more? First play back pays 90.');
    expect(other).toContain('at most every day.');
    // Nothing of the first table is left on the page.
    for (const stale of ['200', '150', '30 days', 'every 7']) expect(other).not.toContain(stale);
  });

  it('draws as many freezes as can be held, and the payout the server named', () => {
    const cards = streakCards({ ...BASE, maxFreezes: 3, comebackTickets: 90 });
    const held = renderToStaticMarkup(<>{cards.find((c) => c.id === 'held')?.scene}</>);
    expect([...held.matchAll(/class="st-a-drop"/g)]).toHaveLength(3);
    expect(renderToStaticMarkup(<>{cards.find((c) => c.id === 'back')?.scene}</>)).toContain('+90');
  });
});

describe('the sheet a how-to opens', () => {
  it('has a way on at every card, a way out at every card, and ends on "Got it"', () => {
    const html = renderToStaticMarkup(<HowSheet title="How streaks work" cards={streakCards(BASE)} onClose={() => undefined} />);
    expect(html).toContain('<dialog class="ht" aria-label="How streaks work"');
    expect([...html.matchAll(/class="fd-key"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['Next', 'Next', 'Next', 'Next', 'Got it']);
    expect(html).toContain('class="ht-close" aria-label="Close"');
    expect([...html.matchAll(/<h2 class="fd-line">/g)]).toHaveLength(5);
    // Where you are is drawn on every card.
    expect([...html.matchAll(/class="st-pips st-tour-pips"/g)]).toHaveLength(5);
  });
});

describe('the "?" key', () => {
  it('is named for what it explains and waits for the numbers', () => {
    const waiting = renderToStaticMarkup(<How id="streak" />);
    expect(waiting).toContain('aria-label="How streaks work"');
    expect(waiting).toContain('disabled=""');
    expect(waiting).not.toContain('<dialog');
    expect(asked).toEqual(['/api/v1/streak']);
  });

  it('loads nothing itself when the page hands it the numbers', () => {
    const ready = renderToStaticMarkup(<How id="streak" data={BASE} />);
    expect(ready).not.toContain('disabled');
    expect(asked).toEqual([null]);
    // Closed until it is pressed or due: the sheet is not in the page.
    expect(ready).not.toContain('<dialog');
  });
});

describe('opening unasked', () => {
  const due = (s: platform.StreakResponse): boolean => s.current > 0 || s.freezes > 0;

  it('waits until there is a streak to keep or a freeze to spend', () => {
    expect(opensUnasked({ due }, { ...BASE, current: 0, freezes: 0 }, false)).toBe(false);
    expect(opensUnasked({ due }, { ...BASE, current: 1, freezes: 0 }, false)).toBe(true);
    expect(opensUnasked({ due }, { ...BASE, current: 0, freezes: 1 }, false)).toBe(true);
  });

  it('opens once: not when seen, not when seeing cannot be remembered, not before the numbers', () => {
    expect(opensUnasked({ due }, BASE, true)).toBe(false);
    expect(opensUnasked({ due }, BASE, null)).toBe(false);
    expect(opensUnasked({ due }, undefined, false)).toBe(false);
    expect(opensUnasked({ due }, null, false)).toBe(false);
  });

  it('is remembered by the browser, per how-to and version', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
    expect(howSeen('streak')).toBe(false);
    markHowSeen('streak');
    expect(howSeen('streak')).toBe(true);
    expect([...kept.keys()]).toEqual(['ac.how.streak.1']);
  });

  it('cannot say when storage is switched off', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('denied');
      },
    });
    expect(howSeen('streak')).toBeNull();
    expect(() => markHowSeen('streak')).not.toThrow();
  });
});
