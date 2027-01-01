// A page's side of a solo run (docs/RUNS.md): what it writes down is what the server needs to work out
// the same score, whatever the phone's frame rate, and nothing is lost when the connection is.
import { bus, runs } from '@quad/core';
import { describe, expect, it } from 'vitest';
import type { ApiResult } from './api';
import { Solo } from './run-client';

const ok = (data: unknown): ApiResult<never> => ({ ok: true, status: 200, data: data as never, message: '' });
const no = (status: number): ApiResult<never> => ({ ok: false, status, data: null, message: `said ${status}` });
const DEAL: runs.RunDeal = { id: 'r1', seed: 99, version: bus.RULES.version };
const DONE: runs.RunDone = { score: 1, before: null, place: 1, of: 1 };

function page(answers: Array<ApiResult<never>>, counts = true) {
  const sent: Array<{ path: string; body: unknown }> = [];
  const solo = new Solo(bus.RULES, {
    counts: () => counts,
    onChange: () => undefined,
    seed: () => 99,
    send: async (path, body) => {
      sent.push({ path, body: JSON.parse(JSON.stringify(body)) as unknown });
      return answers.shift() ?? no(500);
    },
  });
  return { solo, sent };
}
/** Play to the end at a frame every `ms`, shoving as the rules' own player would and mashing besides. */
async function through(solo: Solo<bus.State>, ms: number): Promise<void> {
  for (let now = 1000; solo.phase === 'playing'; now += ms) {
    const s = solo.frame(now);
    if (!s || solo.phase !== 'playing') break;
    const did = bus.bot(s, 1);
    if (did) solo.act(did);
    solo.act([0, -100]);
  }
  await new Promise((r) => setTimeout(r, 0));
}

describe('a solo run on a page', () => {
  it.each([7, 16.7, 33.4, 120])('sends a log that comes to the score on the screen, at a frame every %s ms', async (ms) => {
    const { solo, sent } = page([ok(DEAL), ok(DONE)]);
    expect(await solo.play()).toBe(true);
    await through(solo, ms);
    expect(sent.map((s) => s.path)).toEqual(['/api/v1/runs/bus', '/api/v1/runs/bus/r1']);
    const log = runs.readLog(bus.RULES, (sent[1]?.body as { log: unknown }).log);
    expect(log).not.toBeNull();
    const again = runs.replay(bus.RULES, DEAL.seed, log as runs.Log);
    expect(again.finished).toBe(true);
    expect(again.state).toEqual(solo.state);
    expect(solo).toMatchObject({ phase: 'over', done: DONE, unsent: false });
  });

  it('waits while the player is away or being counted in', async () => {
    const { solo } = page([ok(DEAL)]);
    await solo.play();
    solo.hold(true);
    solo.frame(0);
    expect(solo.frame(200)?.at).toBe(0);
    expect(solo.act([0, -100])).toBe(false);
    solo.hold(false);
    solo.frame(1000);
    expect(solo.frame(1105)?.at).toBe(3);
    // Ten seconds in another app are not ten seconds of the run.
    expect(solo.frame(11_105)?.at).toBe(3);
    expect(solo.frame(11_210)?.at).toBe(6);
  });

  it('keeps the run when the score did not get through, and sends the same one again', async () => {
    const { solo, sent } = page([ok(DEAL), no(0), ok(DONE)]);
    await solo.play();
    await through(solo, 33.4);
    expect(solo).toMatchObject({ phase: 'over', unsent: true, done: null, problem: 'said 0' });
    await solo.finish();
    expect(solo).toMatchObject({ phase: 'over', unsent: false, done: DONE, problem: '' });
    expect(sent[2]).toEqual(sent[1]);
  });

  it('says so when a run is refused, and does not offer to send it again', async () => {
    const { solo } = page([ok(DEAL), no(422)]);
    await solo.play();
    await through(solo, 33.4);
    expect(solo).toMatchObject({ unsent: false, problem: 'said 422' });
    const lost = page([ok(DEAL), no(409)]).solo;
    await lost.play();
    await through(lost, 33.4);
    expect(lost).toMatchObject({ unsent: false, problem: '' });
  });

  it('does not start without a seed, or on rules the server no longer plays', async () => {
    const shut = page([no(404)]).solo;
    expect(await shut.play()).toBe(false);
    expect(shut).toMatchObject({ phase: 'idle', problem: 'said 404', state: null });
    const old = page([ok({ ...DEAL, version: 99 })]).solo;
    expect(await old.play()).toBe(false);
    expect(old.problem).toMatch(/Reload/);
  });

  it('is practice for a visitor: nothing is asked for and nothing is sent', async () => {
    const { solo, sent } = page([], false);
    await solo.play();
    await through(solo, 33.4);
    expect(solo).toMatchObject({ phase: 'over', practice: true, done: null });
    expect(sent).toEqual([]);
  });
});
