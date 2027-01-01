// Fat Sandwich's page (docs/SANDWICH.md §7): what a visitor, a student and a closed game get, what a result
// says, and that what plays on the page is what its first play teaches.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { runs } from '@quad/core';
import * as sw from '@quad/sandwich';

const state = vi.hoisted(() => ({ player: undefined as unknown, home: undefined as unknown, asked: [] as (string | null)[] }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: state.player, refresh: () => Promise.resolve() }) }));
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    state.asked.push(path);
    return { data: path ? state.home : undefined, error: '', reload: () => undefined };
  },
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/sandwich', useRouter: () => ({ push: () => undefined }) }));
import { SandwichRoom, nearOf, saidOf } from './sandwich';
import { DRILL, LESSON } from './sandwich-lesson';
import { faceOf } from './sandwich-scene';

const home = (more: Partial<runs.RunHome> = {}): runs.RunHome => ({ open: true, best: 21, today: 18, rung: 2, color: '#cc0033', words: null, top: [], ...more });
const draw = (open = true): string => renderToStaticMarkup(<SandwichRoom open={open} />);

beforeEach(() => {
  state.player = { card: { handle: 'ana' } };
  state.home = home();
  state.asked = [];
});

describe('the lobby', () => {
  it("has a key to play, the student's best and the cook they are up to", () => {
    const html = draw();
    expect(state.asked).toContain('/api/v1/runs/sandwich');
    expect(html).toMatch(/<button[^>]*>Play<\/button>/);
    expect(html).toContain('Your best 21');
    expect(html).toContain(`Beat ${sw.COOKS[2]}`);
    expect(html).toContain('2 of 7 cooks beaten this month');
    expect(html).not.toContain('href="/shop"');
  });
  it('says when every cook is beaten, and when the next ones come', () => {
    state.home = home({ rung: sw.COOKS.length });
    expect(draw()).toContain('You beat them all');
    expect(draw()).toContain('New cooks next month.');
  });
  it('lets a visitor play, tells them it is practice and asks the server nothing about runs', () => {
    state.player = null;
    const html = draw();
    expect(state.asked).not.toContain('/api/v1/runs/sandwich');
    expect(html).toContain('This is practice.');
    expect(html).toContain(`Beat ${sw.COOKS[0]}`);
  });
  it('is shut, with a way back, until the game is on', () => {
    const shut = draw(false);
    expect(shut).toContain('isn&#x27;t open here yet');
    expect(shut).toContain('href="/arcade"');
    expect(shut).not.toMatch(/>Play</);
    state.home = home({ open: false });
    expect(draw()).toContain('isn&#x27;t open here yet');
  });
});

describe('a result', () => {
  it('says what the next one has to do, in real numbers', () => {
    expect(nearOf(14, null)).toBe('Your first one');
    expect(nearOf(18, 20)).toBe('2 short of your best');
    expect(nearOf(20, 20)).toBe('Your best, again');
    expect(nearOf(23, 20)).toBe('New best, by 3');
  });
});

describe('a sandwich', () => {
  const fx = (t: sw.Fx['t'], at: number, seat: sw.Seat = 0, n = 0): sw.Fx => ({ t, at, seat, n, x: 0, y: 0 });
  it('says what happened to it, and keeps quiet about a plain drop', () => {
    expect(saidOf(fx('clean', 1, 0, 1))).toBe('Dead center');
    expect(saidOf(fx('clean', 1, 0, 4))).toBe('4 in a row');
    expect(saidOf(fx('land', 1))).toBe('');
  });
  it('has a face that goes by what just happened on it', () => {
    const s = sw.start(4);
    s.at = 300;
    expect(faceOf(s, 0)).toBe('ok');
    s.fx.push(fx('clean', 290), fx('fell', 295, 1));
    expect([faceOf(s, 0), faceOf(s, 1)]).toEqual(['happy', 'sad']);
    s.fx.push(fx('splat', 299));
    expect(faceOf(s, 0)).toBe('worried');
    s.at = 900;
    expect(faceOf(s, 0)).toBe('ok');
  });
});

describe('the first play', () => {
  it('teaches the drop, the grease and a prize, each made by the player, on the real rules', () => {
    const s = DRILL.start();
    const did: string[] = [];
    for (const step of LESSON.steps) {
      if (!step.until) continue;
      for (let n = 0; n < 1200 && step.when && !step.when(s); n += 1) DRILL.step(s, 1000 / sw.TPS);
      expect(step.until(s), `${step.id} is not done before it is asked`).toBe(false);
      DRILL.answer(s, step);
      expect(step.until(s), `${step.id} is done by doing it`).toBe(true);
      did.push(step.id);
    }
    expect(did).toEqual(['drop', 'throw', 'again', 'third', 'prize']);
    // All of it in a few seconds of play, and nothing thrown back while it is taught.
    expect(sw.T.round - s.left).toBeLessThan(9);
    expect(s.fx.filter((f) => f.seat === 0 && (f.t === 'splat' || f.t === 'fell'))).toEqual([]);
    expect(s.sides[1].stack.some((l) => l.greased) || s.fx.some((f) => f.seat === 1 && f.t === 'splat')).toBe(true);
  });
});
