import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELOAD_MS, standingLine, throttle, watch, type Source } from './rps';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('throttle (the RPS stream reloads)', () => {
  it('reads at once, then at most once a second however many frames arrive, and always after the last', () => {
    const run = vi.fn();
    const refresh = throttle(run, RELOAD_MS);
    refresh();
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(1);
    // 32 matches move inside one second: one more read, at the end of the window.
    for (let i = 0; i < 32; i += 1) {
      vi.advanceTimersByTime(20);
      refresh();
    }
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RELOAD_MS);
    expect(run).toHaveBeenCalledTimes(2);
    // A minute of frames every 50 ms stays inside the 240-a-minute read budget.
    for (let i = 0; i < 1_200; i += 1) {
      refresh();
      vi.advanceTimersByTime(50);
    }
    expect(run.mock.calls.length).toBeLessThanOrEqual(62);
  });

  it('runs nothing once cancelled', () => {
    const run = vi.fn();
    const refresh = throttle(run, RELOAD_MS);
    refresh();
    refresh.cancel();
    vi.advanceTimersByTime(RELOAD_MS);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('watch (the RPS live stream)', () => {
  const stream = (): { source: Source; send: (frame: object) => void } => {
    const source: Source = { onmessage: null, onerror: null, close: vi.fn() };
    return { source, send: (frame) => source.onmessage?.call(source as EventSource, new MessageEvent('message', { data: JSON.stringify(frame) })) };
  };

  it('reads again as soon as the stream says hello, so nothing that moved while connecting is missed', () => {
    const reload = vi.fn();
    const { source, send } = stream();
    const stop = watch('t1', reload, () => undefined, () => source);
    send({ type: 'hello', standing: 'playing' });
    vi.advanceTimersByTime(0);
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
    expect(source.close).toHaveBeenCalled();
  });

  it('folds a burst of match frames into one read a second, and says when you are knocked out', () => {
    const reload = vi.fn();
    const out = vi.fn();
    const { source, send } = stream();
    watch('t1', reload, out, () => source);
    for (let i = 0; i < 32; i += 1) send({ type: 'match', live: {} });
    send({ type: 'spectate', live: [] });
    vi.advanceTimersByTime(RELOAD_MS);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(out).toHaveBeenCalledTimes(1);
  });
});

describe('standingLine (where you stand in a tournament)', () => {
  it('says matches are still being played only while they are', () => {
    expect(standingLine('live', 'spectating', true)).toBe("You're out. You're watching the matches still being played.");
    expect(standingLine('live', 'spectating', false)).toBe('Watching. Call the winners below.');
    for (const out of [true, false]) expect(standingLine('done', 'spectating', out)).toBe('This one is over.');
    expect(standingLine('done', 'champion', false)).toBe('Champion.');
  });
});
