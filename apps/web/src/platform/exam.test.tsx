// Eyes Down's page (docs/EYES_DOWN.md §6): what a visitor, a student and a closed game get, and who it says saw what.
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exam, type runs } from '@quad/core';

const state = vi.hoisted(() => ({ player: undefined as unknown, home: undefined as unknown, asked: [] as (string | null)[] }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: state.player, refresh: () => Promise.resolve() }) }));
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    state.asked.push(path);
    return { data: path ? state.home : undefined, error: '', reload: () => undefined };
  },
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/exam', useRouter: () => ({ push: () => undefined }) }));
import { ExamRoom, caughtLine, gearName, nextUp } from './exam';

const home = (more: Partial<runs.RunHome> = {}): runs.RunHome => ({ open: true, best: 370, today: 200, color: '#cc0033', words: null, top: [], ...more });
const draw = (open = true): string => renderToStaticMarkup(<ExamRoom open={open} />);

beforeEach(() => {
  state.player = { card: { handle: 'ana' } };
  state.home = home();
  state.asked = [];
});

const button = (html: string, name: string): string => new RegExp(`<button[^>]*>${name}`).exec(html)?.[0] ?? '';
const gear = (coins: number, kit: runs.Kit = {}): runs.Gear => ({ coins, kit, reach: 1 });

describe('the lobby', () => {
  it('has two ways in: the year a student is in, and the exam everybody gets today', () => {
    state.home = home({ gear: gear(20, { year: 2 }) });
    const html = draw();
    expect(state.asked).toContain('/api/v1/runs/exam');
    expect(html).toMatch(/<button[^>]*>Play<small>Junior year<\/small>/);
    expect(html).toMatch(/<button[^>]*>Today&#x27;s exam<small>You have 2\.00<\/small>/);
    expect(html).toContain('<b>3.70</b>');
    expect(html).not.toContain('370');
    expect(html).not.toContain('href="/shop"');
  });
  it('sells only what was earned: a key for what there are credits for, and none that takes tickets', () => {
    state.home = home({ gear: gear(45, { lens: 3, year: 3 }) });
    const html = draw();
    expect(html).toContain('45 credits');
    expect(html.match(/class="ex-buy"[^>]*>/g)).toHaveLength(3); // the camera and the years are all there is
    expect(/aria-label="Good friends: 40 credits"/.test(html)).toBe(true);
    expect(/<button[^>]*disabled=""[^>]*aria-label="Good friends/.test(html)).toBe(false);
    expect(/<button[^>]*disabled=""[^>]*aria-label="Fake cough: 50 credits/.test(html)).toBe(true);
    expect(html.match(/All yours/g)).toHaveLength(2);
    expect(html).toContain('Senior year');
    expect(html.replace(/<[^>]*>/g, ' ')).not.toMatch(/ticket|\$|buy/i);
  });
  it('lets a visitor play, tells them it is practice, and asks the server nothing about runs', () => {
    state.player = null;
    const html = draw();
    expect(state.asked).not.toContain('/api/v1/runs/exam');
    expect(button(html, 'Play')).not.toBe('');
    expect(html).toContain('This is practice.');
    expect(html).not.toContain('Bookbag');
  });
  it('has no key while the game is off, for the whole site or for one campus', () => {
    expect(button(draw(false), 'Play')).toBe('');
    state.home = home({ open: false });
    expect(button(draw(), 'Play')).toBe('');
  });
});

describe('what it says', () => {
  it('about who saw what', () => {
    expect([['prof', 'peek'], ['ta', 'film'], ['snitch', 'note'], ['ear', 'film']].map(([by, saw]) => caughtLine({ by, saw } as exam.State))).toEqual([
      'The professor saw you copying.', 'A TA saw your phone.', 'The student beside you saw the note.', 'The one with the ears heard you.',
    ]);
  });
  it('about the next upgrade: the cheapest one left, by its name', () => {
    expect(nextUp({})).toEqual({ id: 'lens', cost: 30 });
    expect(nextUp({ lens: 1 })).toEqual({ id: 'cover', cost: 40 });
    expect(nextUp({ year: 3, lens: 3, cover: 2, cough: 2, poker: 2 })).toBeNull();
    expect([gearName('year', {}), gearName('year', { year: 2 }), gearName('cough', {})]).toEqual(['Sophomore year', 'Senior year', 'Fake cough']);
  });
});

describe('the sheet', () => {
  it('keeps every key a thumb presses at least 44 px', () => {
    const css = readFileSync(new URL('./exam.css', import.meta.url), 'utf8');
    for (const key of ['.ex-choice', '.ex-quit', '.ex-friend', '.ex-key', '.ex-cough', '.ex-buy']) {
      const rules = [...css.matchAll(new RegExp(`\\n\\${key} \\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join();
      const size = Number(/(?:min-)?height: (\d+)px/.exec(rules)?.[1]);
      expect(size, key).toBeGreaterThanOrEqual(44);
    }
  });
});
