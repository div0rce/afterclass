// A browser suite's sign-in call (scripts/e2e-sign-in.mjs): it waits out the server's budget once, for
// as long as the server says, and every other refusal still stops the suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { postSignIn } from './e2e-sign-in.mjs';

const answer = (status, headers = {}) => ({ status: () => status, headers: () => headers, text: async () => `body ${status}` });
/** A context whose server gives `answers` in turn, with what was asked and how long was waited. */
function server(...answers) {
  const asked = [];
  const waits = [];
  const context = { request: { post: async (url, { data }) => (asked.push([url, data]), answers[asked.length - 1]) } };
  const ask = () => postSignIn(context, '/verify/request', { email: 'a@b.edu' }, { what: 'sign-in request', expected: 202, wait: async (ms) => void waits.push(ms) });
  return { ask, asked, waits };
}

test('a call the server takes is asked once, with no wait', async () => {
  const s = server(answer(202));
  assert.equal((await s.ask()).status(), 202);
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.waits, []);
});

test('a call over the budget waits as long as the server says, then asks the same thing again', async () => {
  const s = server(answer(429, { 'retry-after': '12' }), answer(202));
  assert.equal((await s.ask()).status(), 202);
  assert.deepEqual(s.waits, [13_000]);
  assert.deepEqual(s.asked[1], s.asked[0]);
});

test('a second refusal, and any other error, stop the suite with the reason', async () => {
  await assert.rejects(server(answer(429, { 'retry-after': '1' }), answer(429)).ask(), /sign-in request: 429 body 429/);
  const broken = server(answer(500));
  await assert.rejects(broken.ask(), /sign-in request: 500 body 500/);
  assert.equal(broken.asked.length, 1);
});

test('every browser suite signs in through it', () => {
  for (const suite of ['e2e-platform', 'e2e-quad-gameplay', 'e2e-layout']) {
    const text = readFileSync(new URL(`./${suite}.mjs`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /request\.post\([^)]*auth\/verify\/(request|confirm)/, suite);
    assert.match(text, /postSignIn\(context, .*verify\/request/, suite);
  }
});
