// Last Bus's page (docs/LAST_BUS.md §4): what a visitor, a student and a closed game get, what the page asks for, and a swipe as the rules take it.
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
import { BusRoom } from './bus';
import { cueOf, shoveOf } from './bus-hands';
import { toGo } from './bus-gear';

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
    expect(html).toContain('Beat your 1,200');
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

describe('the upgrades', () => {
  const tile = (html: string, id: string): string => new RegExp(`<button[^>]*data-item="${id}"[^>]*>`).exec(html)?.[0] ?? '';
  it('say their real price, and only what the coins reach can be pressed', () => {
    state.home = home({ gear: { coins: 40, kit: { arms: 1 }, reach: 3 } });
    const html = draw();
    expect(tile(html, 'bag')).toContain('Hit more people. Level 0 of 5. 30 coins');
    expect(tile(html, 'bag')).not.toContain('disabled');
    expect(tile(html, 'arms')).toContain('Level 1 of 5. 70 coins');
    expect(tile(html, 'arms')).toContain('disabled');
    expect(html).toContain('Furthest: Gym');
  });
  it('have none left to buy once they are all held, and the whole line is home', () => {
    state.home = home({ gear: { coins: 9999, kit: Object.fromEntries(bus.SHOP.map((i) => [i.id, i.costs.length])), reach: bus.LINE.length } });
    const html = draw();
    for (const { id } of bus.SHOP) expect(tile(html, id)).toMatch(/Full.*disabled|disabled.*Full/);
    expect(html).toContain('You made it home.');
  });
  it('name the nearest one and how far it is, and nothing once one is in reach', () => {
    expect(toGo({ coins: 21, kit: { arms: 1 }, reach: 2 })).toEqual({ id: 'bag', more: 9 });
    expect(toGo({ coins: 30, kit: { arms: 1 }, reach: 2 })).toBeNull();
  });
  it('are never sold for anything but coins from this game', () => {
    state.home = home({ gear: { coins: 0, kit: {}, reach: 0 } });
    expect(draw()).not.toMatch(/ticket|\$|href="\/shop/i);
  });
});

describe('what the page asks for', () => {
  const at = (): bus.State => bus.start(5, {});
  it('is the first shove, until there has been one', () => {
    expect(cueOf(at(), false)).toBe('shove');
    expect(cueOf(at(), true)).toBeNull();
  });
  it('is to let it out once the stress is full, and then the move itself', () => {
    bus.MOVES.forEach((move, i) => {
      const s = at();
      s.me.y = s.people.reduce((y, p) => Math.max(y, p.y), 0) + 120;
      s.stress = bus.FULL;
      s.raged = i;
      expect(cueOf(s, true)).toBe('full');
      expect(bus.touch(s, [0, -90])).toBe(true);
      if (move !== 'scream') return expect(cueOf(s, true)).toBe(move);
      expect(cueOf(s, true)).toBe('hold');
      bus.touch(s, [1]);
      expect(cueOf(s, true)).toBe('wait');
      for (let t = 0; t <= bus.BREATH; t += 1) bus.step(s);
      expect(cueOf(s, true)).toBe('go');
      bus.touch(s, [2]);
      expect(cueOf(s, true)).toBeNull();
    });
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
