// The feed's stages (docs/FEED.md §7.17): one a game, carried from card to card, and put away when the last card
// lets go. The browser is stood in for: what is checked is who has the canvas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEEP_MS, Pool, type Borrower } from './round-pool';
import type { RoundStage, StageInput, StageLook } from './round-stage';

const look: StageLook = { campus: '#cc0033', bus: null, reduced: false };
type Canvas = { at: Borrower['host'] | null; className: string; dataset: Record<string, string>; remove: () => void; getContext: () => unknown };
const lost = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  lost.mockClear();
  vi.stubGlobal('document', { createElement: (): Canvas => ({ at: null, className: '', dataset: {}, remove() { this.at = null; }, getContext: () => ({ getExtension: () => ({ loseContext: lost }) }) }) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Who extends Borrower { up: boolean; has: RoundStage | null; blank: boolean }
function card(up = false): Who {
  const who: Who = {
    up, has: null, blank: false,
    host: { append: (canvas: Canvas) => { canvas.at = who.host; } } as unknown as HTMLElement,
    active: () => who.up, act: () => true, tells: { word: () => undefined, feel: () => undefined },
    onStage: (stage) => { who.has = stage; }, onBlank: () => { who.blank = true; },
  };
  return who;
}
function opened() {
  const made: { input: StageInput; stage: RoundStage; fresh: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[] = [];
  const open = vi.fn((_game: string, input: StageInput) => {
    const [fresh, dispose] = [vi.fn(), vi.fn()];
    const stage = { fresh, dispose } as unknown as RoundStage;
    made.push({ input, stage, fresh, dispose });
    return Promise.resolve(stage);
  });
  return { made, open, pool: new Pool(open as never) };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('the stages of the feed', () => {
  it('are built once a game, however many cards of it come by', async () => {
    const { pool, open, made } = opened();
    const [a, b] = [card(true), card()];
    pool.borrow('bus', look, a);
    pool.borrow('bus', look, a);
    await settle();
    expect(a.has).toBe(made[0]?.stage);
    pool.borrow('bus', look, b);
    await settle();
    expect(open).toHaveBeenCalledTimes(1);
    expect(b.has).toBeNull(); // near, and waiting
    pool.giveBack('bus', a);
    expect(b.has).toBe(made[0]?.stage);
    expect((made[0]?.input.canvas as unknown as Canvas).at).toBe(b.host);
  });

  it('go to the card that is up before any other, and back in line behind it', async () => {
    const { pool, made } = opened();
    const [near, up] = [card(), card(true)];
    pool.borrow('exam', look, near);
    await settle();
    pool.borrow('exam', look, up);
    expect([near.has, up.has]).toEqual([null, made[0]?.stage]);
    expect(made[0]?.fresh).toHaveBeenCalled();
    pool.giveBack('exam', up);
    expect(near.has).toBe(made[0]?.stage);
  });

  it('give what is done on them to the card that has them now', async () => {
    const { pool, made } = opened();
    const [a, b] = [card(true), card(true)];
    a.act = () => true;
    (b as { act: Borrower['act'] }).act = () => false;
    pool.borrow('bus', look, a);
    await settle();
    expect(made[0]?.input.act([])).toBe(true);
    pool.borrow('bus', look, b);
    expect(made[0]?.input.act([])).toBe(false);
    expect(made[0]?.input.tells()).toBe(b.tells);
  });

  it('are put away a while after the last card let go, and not when another came back first', async () => {
    const { pool, open, made } = opened();
    const a = card(true);
    pool.borrow('bus', look, a);
    await settle();
    pool.giveBack('bus', a);
    await vi.advanceTimersByTimeAsync(KEEP_MS - 100);
    pool.borrow('bus', look, a);
    await vi.advanceTimersByTimeAsync(KEEP_MS);
    expect(made[0]?.dispose).not.toHaveBeenCalled();
    pool.giveBack('bus', a);
    await vi.advanceTimersByTimeAsync(KEEP_MS + 1);
    expect(made[0]?.dispose).toHaveBeenCalledOnce();
    expect(lost, 'the browser gets its 3D place back at once').toHaveBeenCalled();
    pool.borrow('bus', look, a);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('say so when this device cannot draw one, to every card that wants it', async () => {
    const pool = new Pool((() => Promise.reject(new Error('no WebGL'))) as never);
    const [a, b] = [card(true), card()];
    pool.borrow('bus', look, a);
    pool.borrow('bus', look, b);
    await settle();
    expect([a.blank, b.blank]).toEqual([true, true]);
    const c = card();
    pool.borrow('bus', look, c);
    expect(c.blank).toBe(true);
  });
});
