// Drunk Deadline's hands when the quit question opens (docs/DEADLINE.md §2, docs/FRONTEND.md §9h). The page
// forgets its fingers then, and the round has to be told, or a hand goes on holding with no finger down:
// on a corner for as long as the player stays awake, or on the lid or the file.
import { readFileSync } from 'node:fs';
import { deadline as dl, runs } from '@quad/core';
import { describe, expect, it } from 'vitest';
import type { ApiResult } from './api';
import { handsOff } from './deadline-hands';
import { Solo } from './run-client';

const TICK = 1000 / runs.TPS;
/** A night whose trouble, where nights have one, keeps to the tabs: nothing of it reaches the lid or the corners. */
const SEED = 23;

interface Desk {
  readonly solo: Solo<dl.State>;
  readonly s: dl.State;
  /** Let this many ticks go by, with a tap on the head whenever it sinks: nobody here falls asleep. */
  readonly pass: (ticks: number) => void;
  /** Go on until this is so. False when it never was, in twenty seconds. */
  readonly until: (so: () => boolean) => boolean;
}
type Send = <T>(path: string, body: unknown) => Promise<ApiResult<T>>;

async function desk(send?: Send): Promise<Desk> {
  const solo = new Solo<dl.State>(dl.RULES, { counts: () => send !== undefined, onChange: () => undefined, seed: () => SEED, ...(send ? { send } : {}) });
  expect(await solo.play()).toBe(true);
  const s = solo.state as dl.State;
  let now = 1000;
  /** Frames, a tick apart, until the round is `ticks` older or `so` is. Never more of them than that could take. */
  const go = (ticks: number, so: () => boolean): void => {
    const end = s.at + ticks;
    for (let frames = 0; frames < 2 * ticks + 30 && s.at < end && !so(); frames += 1) {
      if (s.drop > 40) solo.act([2]);
      solo.frame((now += TICK));
    }
  };
  return {
    solo,
    s,
    pass: (ticks) => {
      const end = s.at + ticks;
      go(ticks, () => false);
      expect(s.at).toBeGreaterThanOrEqual(end);
    },
    until: (so) => {
      go(20 * runs.TPS, so);
      return so();
    },
  };
}

/** The left hand, on its corner with the thumb still down. */
async function onTheCorner(send?: Send): Promise<Desk> {
  const d = await desk(send);
  const [x, y] = dl.CORNERS[0] as readonly [number, number];
  expect(d.solo.act([0, 0, x, y])).toBe(true);
  expect(d.until(() => d.s.hands[0].grip === 'corner')).toBe(true);
  expect(d.s.hands[0].held).toBe(true);
  return d;
}

/** The quit question, as the page asks it: the hands first, then the clock. "Keep playing" starts the clock again. */
function askAndKeepPlaying(d: Desk): void {
  handsOff(d.solo);
  d.solo.hold(true);
  d.solo.hold(false);
}

describe('both hands come off the desk when the quit question opens', () => {
  it('a hand on its corner is let go, rests its six seconds and slides off', async () => {
    const d = await onTheCorner();
    askAndKeepPlaying(d);
    expect(d.s.hands[0]).toMatchObject({ held: false, grip: 'corner', lie: dl.REST });
    d.pass(dl.REST - 5);
    expect(d.s.hands[0].grip).toBe('corner');
    d.pass(10);
    expect(d.s.hands[0]).toMatchObject({ held: false, grip: 'none' });
  });

  it('which it never does while the round thinks the thumb is down: the fault this keeps out', async () => {
    const d = await onTheCorner();
    d.solo.hold(true);
    d.solo.hold(false);
    d.pass(3 * dl.REST);
    expect(d.s.hands[0]).toMatchObject({ held: true, grip: 'corner' });
  });

  it('a hand on the lid lets it fall', async () => {
    const d = await onTheCorner();
    expect(d.solo.act([0, 1, 400, dl.lidY(0)])).toBe(true);
    expect(d.until(() => d.s.hands[1].grip === 'lid')).toBe(true);
    expect(d.solo.act([0, 1, 400, dl.lidY(60)])).toBe(true);
    expect(d.until(() => d.s.lid >= 20)).toBe(true);
    expect(d.s.step).toBe('lid');
    askAndKeepPlaying(d);
    expect(d.s.hands.map((h) => [h.held, h.grip])).toEqual([[false, 'corner'], [false, 'none']]);
    d.pass(30);
    expect(d.s.lid).toBe(0);
  });

  it('is said before the clock is held, because a held round hears nothing', async () => {
    const d = await onTheCorner();
    d.solo.hold(true);
    handsOff(d.solo);
    d.solo.hold(false);
    expect(d.s.hands[0].held).toBe(true);
  });

  it('asks nothing of a hand that is not down, and nothing of a page with no round', async () => {
    const d = await desk();
    const before = JSON.stringify(d.s);
    handsOff(d.solo);
    expect(JSON.stringify(d.s)).toBe(before);
    const said: number[][] = [];
    handsOff({ act: (nums) => said.push([...nums]) > 0 });
    expect(said).toEqual([[1, 0], [1, 1]]);
    expect(() => {
      handsOff(null);
      handsOff(undefined);
    }).not.toThrow();
  });

  it('is written down like any other touch, so the server works out the same round', async () => {
    const sent: { log?: unknown }[] = [];
    const d = await onTheCorner(async <T>(_path: string, body: unknown) => {
      sent.push(JSON.parse(JSON.stringify(body)) as { log?: unknown });
      const data = sent.length === 1 ? { id: 'r1', seed: SEED, version: dl.RULES.version, kind: 'plain', kit: {} } : { score: 0, before: null, place: 1, of: 1 };
      return { ok: true, status: 200, data: data as T, message: '' };
    });
    const at = d.s.at;
    askAndKeepPlaying(d);
    // Nothing more is done: midnight comes, the email is not written, and the round goes in as it stands.
    d.until(() => d.solo.phase !== 'playing');
    for (let more = 0; more < 40 && d.solo.phase === 'playing'; more += 1) d.until(() => d.solo.phase !== 'playing');
    await new Promise((r) => setTimeout(r, 0));
    expect(d.solo.phase).toBe('over');
    const log = runs.readLog(dl.RULES, sent[1]?.log);
    expect(log).toContainEqual([at, 1, 0]);
    expect((log ?? []).filter(([, what]) => what === 1)).toEqual([[at, 1, 0]]);
    const again = runs.replay(dl.RULES, SEED, log as runs.Log);
    expect(again.finished).toBe(true);
    expect(again.state).toEqual(d.solo.state);
  });
});

describe('the page', () => {
  const page = readFileSync(new URL('./deadline-game.tsx', import.meta.url), 'utf8');

  it('tells the round whenever it forgets its own fingers', () => {
    const told = /const letGoAll = useCallback\(\(\): void => \{[^}]*handsOff\(soloRef\.current\);/.test(page);
    expect(told, 'letGoAll says handsOff(soloRef.current) before anything else in it').toBe(true);
  });

  it('and does so before it holds the clock for the question', () => {
    const inOrder = /if \(open\) letGoAll\(\);\s*soloRef\.current\?\.hold\(open\);/.test(page);
    expect(inOrder, 'onAsk calls letGoAll() and only then hold(open)').toBe(true);
  });
});
