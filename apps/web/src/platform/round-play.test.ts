// One round on one card of the feed (docs/FEED.md §7.17), with the drawing and the browser stood in for: a tap
// starts it, what is done is sent, leaving drops it, and the reel is told once when all there is to say is known.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { runs } from '@quad/core';
import type { Borrower, Pool } from './round-pool';
import type { RoundStage } from './round-stage';
import { CALM_MS, Round, type RoundInput } from './round-play';

/** Ten ticks a round; what is done is the score. */
interface Count { t: number; n: number }
const rules = {
  id: 'bus', version: 1, maxTicks: 30, maxTouches: 50,
  start: () => ({ t: 0, n: 0 }), isTouch: (nums: readonly number[]) => nums.length === 1, touch: (s: Count) => { s.n += 1; return true; },
  step: (s: Count) => { s.t += 1; }, over: (s: Count) => s.t >= 30, score: (s: Count) => s.n,
} as unknown as runs.RunRules<unknown>;
function makeStage() {
  const calls = { frames: [] as boolean[], fresh: 0, demo: 0 };
  const stage = {
    rules, lead: 0, bot: () => { calls.demo += 1; return []; }, frame: (_s: unknown, _n: number, live: boolean) => calls.frames.push(live),
    cue: () => 'Swipe', count: (s: Count) => s.n, left: () => 1, held: () => undefined,
    down: () => undefined, move: () => undefined, up: () => undefined, key: (_s: unknown, k: { code: string }) => k.code === 'Space',
    fresh: () => { calls.fresh += 1; }, dispose: () => undefined,
  } as unknown as RoundStage;
  return { calls, stage };
}
let now = 0;
let frames: (() => void)[] = [];
/** Let `ms` go by, a frame every sixteen. */
async function run(ms: number): Promise<void> {
  for (const until = now + ms; now < until;) {
    now += 16;
    const due = frames;
    frames = [];
    for (const f of due) f();
    await vi.advanceTimersByTimeAsync(16);
  }
}
beforeEach(() => {
  [now, frames] = [1_000, []];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Sent = { path: string; body: Record<string, unknown> };
const ok = (data: unknown) => ({ data, status: 200, message: '', details: undefined });
const no = (status: number, reason?: string) => ({ data: null, status, message: 'No.', details: reason ? { reason } : undefined });
const DEAL = { id: 'r1', seed: 5, version: 1, kind: 'round', kit: {} };
function card(over: Partial<RoundInput> = {}, answers?: (sent: Sent) => unknown) {
  const { calls, stage } = makeStage();
  const sent: Sent[] = [];
  const pool = { borrow: (_g: string, _l: unknown, who: Borrower) => { if (who.active() || !held.who) { held.who = who; who.onStage(stage); } }, giveBack: () => { held.who = null; } };
  const held: { who: Borrower | null } = { who: null };
  const done = vi.fn();
  const round = new Round({
    game: 'bus', look: { campus: '#000', bus: null, reduced: false }, practice: () => false, seed: 1, tells: { word: () => undefined, feel: () => undefined }, onDone: done, pool: pool as unknown as Pool,
    send: ((path: string, body: Record<string, unknown>) => {
      sent.push({ path, body });
      return Promise.resolve(answers?.({ path, body }) ?? (path.endsWith('/r1') ? ok({ score: (body['log'] as unknown[]).length, before: null, place: null, of: 0, round: { left: true } }) : ok(DEAL)));
    }) as never, ...over,
  }, () => ({}) as HTMLElement);
  round.near(true);
  round.show(1);
  return { round, calls, sent, done, held };
}

describe('a round on a card', () => {
  it('is played by the computer until the reader presses it, and then by them', async () => {
    const { round, calls } = card();
    expect(round.snap).toMatchObject({ phase: 'rest', drawn: true });
    await run(500);
    expect(calls.demo).toBeGreaterThan(5);
    expect(calls.frames.every((live) => !live)).toBe(true);
    await round.play();
    expect(round.snap.phase).toBe('live');
    const before = calls.demo;
    await run(200);
    expect(calls.demo).toBe(before);
    expect(calls.frames.at(-1)).toBe(true);
    round.close();
  });

  it('sends what was done, says the number at once, and tells the reel once, when the thumb is still', async () => {
    const { round, sent, done, held } = card();
    await round.play();
    await run(100);
    held.who?.act([1]);
    held.who?.act([1]);
    await run(1000);
    expect(round.snap).toMatchObject({ phase: 'over', calm: false, said: { number: '2', line: 'Beat that.' } });
    expect(sent.map((s) => s.path)).toEqual(['/api/v1/runs/bus', '/api/v1/runs/bus/r1']);
    expect(sent[0]?.body).toEqual({ kind: 'round' });
    await round.play(); // the thumb that was still going
    expect(round.snap.phase).toBe('over');
    expect(done).not.toHaveBeenCalled();
    await run(CALM_MS + 50);
    expect(done).toHaveBeenCalledOnce();
    expect(done.mock.calls[0]?.[0]).toMatchObject({ sub: expect.stringContaining('in the feed') as string });
    await round.play();
    expect(round.snap.phase).toBe('live');
    round.close();
  });

  it('is dropped when the reader leaves the card, and nothing is sent of it', async () => {
    const { round, sent, done } = card();
    await round.play();
    await run(100);
    round.show(0.2);
    expect(round.snap.phase).toBe('rest');
    round.show(1);
    await run(2000);
    expect(sent).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    round.close();
  });

  it('of a visitor counts for nothing and is sent nowhere', async () => {
    const { round, sent, done } = card({ practice: () => true });
    await round.play();
    await run(1100 + CALM_MS);
    expect(sent).toEqual([]);
    expect(done).toHaveBeenCalledOnce();
    round.close();
  });

  it('against somebody asks for theirs, once, and deals a fresh one when theirs is gone', async () => {
    const first = card({ moment: 'm1' });
    await first.round.play();
    expect(first.sent[0]?.body).toEqual({ kind: 'round', moment: 'm1' });
    await run(1100 + CALM_MS);
    await first.round.play();
    expect(first.sent.at(-1)?.body).toEqual({ kind: 'round' });
    first.round.close();
    const late = card({ moment: 'm1' }, ({ body }) => (body['moment'] ? no(409, 'gone') : undefined));
    await late.round.play();
    expect(late.sent.map((s) => s.body)).toEqual([{ kind: 'round', moment: 'm1' }, { kind: 'round' }]);
    expect(late.round.snap).toMatchObject({ phase: 'live', problem: '' });
    late.round.close();
  });

  it('that could not be dealt says why, and can be pressed again', async () => {
    let down = true;
    const { round } = card({}, () => (down ? no(0) : undefined));
    await round.play();
    expect(round.snap).toMatchObject({ phase: 'rest', problem: 'No.' });
    down = false;
    await round.play();
    expect(round.snap).toMatchObject({ phase: 'live', problem: '' });
    round.close();
  });

  it('whose score did not get through keeps it, sends it again, and holds the reel till then', async () => {
    let down = true;
    const { round, done } = card({}, ({ path }) => (down && path.endsWith('/r1') ? no(0) : undefined));
    await round.play();
    await run(1100 + CALM_MS);
    expect(round.snap).toMatchObject({ phase: 'over', unsent: true });
    expect(done).not.toHaveBeenCalled();
    down = false;
    round.again();
    await run(50);
    expect(round.snap.unsent).toBe(false);
    expect(done).toHaveBeenCalledOnce();
    round.close();
  });

  it('pressed before its stage is there begins when it is', async () => {
    let bring: (() => void) | undefined;
    const { stage } = makeStage();
    const pool = { borrow: (_g: string, _l: unknown, who: Borrower) => { bring = () => who.onStage(stage); }, giveBack: () => undefined };
    const { round } = card({ pool: pool as unknown as Pool });
    await round.play();
    expect(round.snap).toMatchObject({ phase: 'rest', drawn: false });
    bring?.();
    await run(32);
    expect(round.snap.phase).toBe('live');
    round.close();
  });

  it('takes the keys that are its own while it is played, and none before', async () => {
    const { round } = card();
    expect(round.key('Space', true)).toBe(false);
    await round.play();
    expect(round.key('Space', true)).toBe(true);
    expect(round.key('ArrowDown', true)).toBe(false);
    round.close();
  });

  it('holds still for somebody who asked for less motion', async () => {
    const { round, calls } = card({ look: { campus: '#000', bus: null, reduced: true } });
    await run(500);
    expect(calls.demo).toBe(0);
    expect(calls.frames.length).toBeGreaterThan(0);
    round.close();
  });
});
