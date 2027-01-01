// Last Bus's page (docs/LAST_BUS.md §4): what a visitor, a student and a closed game get, and a swipe as the rules take it.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bus, type runs } from '@quad/core';

const state = vi.hoisted(() => ({ player: undefined as unknown, home: undefined as unknown, asked: [] as (string | null)[] }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: state.player, refresh: () => Promise.resolve() }) }));
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    state.asked.push(path);
    return { data: path ? state.home : undefined, error: '', reload: () => undefined };
  },
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/bus', useRouter: () => ({ push: () => undefined }) }));
import { BusRoom, shoveOf } from './bus';

const home = (more: Partial<runs.RunHome> = {}): runs.RunHome => ({ open: true, best: 2940, today: 1200, color: '#cc0033', words: null, top: [], ...more });
const draw = (open = true): string => renderToStaticMarkup(<BusRoom open={open} />);

beforeEach(() => {
  state.player = { card: { handle: 'ana' } };
  state.home = home();
  state.asked = [];
});

describe('the lobby', () => {
  it('has a key to play and the best a student has done', () => {
    const html = draw();
    expect(state.asked).toContain('/api/v1/runs/bus');
    expect(html).toMatch(/<button[^>]*>Play<\/button>/);
    expect(html).toContain('2,940');
    expect(html).not.toContain('href="/shop"');
  });
  it('lets a visitor play, tells them it is practice and asks the server nothing about runs', () => {
    state.player = null;
    const html = draw();
    expect(state.asked).not.toContain('/api/v1/runs/bus');
    expect(html).toMatch(/<button[^>]*>Play<\/button>/);
    expect(html).toContain('Sign in');
  });
  it('has no key while the game is off, for the whole site or for one campus', () => {
    expect(draw(false)).not.toMatch(/>Play<\/button>/);
    state.home = home({ open: false });
    expect(draw()).not.toMatch(/>Play<\/button>/);
  });
});

describe('a swipe', () => {
  it('is always one the rules take, from the shortest to one across the screen', () => {
    for (const [dx, dy] of [[1, 0], [13, 0], [0, -84], [300, 300], [-2000, 5]] as const) {
      const nums = shoveOf(dx, dy);
      expect(bus.isTouch(nums), `${dx},${dy} became ${nums.join()}`).toBe(true);
      expect(Math.sign(nums[0])).toBe(Math.sign(dx));
    }
  });
  it('is harder the longer it is, up to a full one', () => {
    const size = (dx: number): number => Math.hypot(...shoveOf(dx, 0));
    expect(size(60)).toBeGreaterThan(size(30));
    expect(size(400)).toBe(size(84));
  });
});
