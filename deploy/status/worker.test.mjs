// node --test deploy/status/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks, verdict, overall, page, CHECKS } from './worker.js';

const clock = (steps) => { let i = 0; return () => steps[i++ % steps.length]; };

test('an answering, fast site is up; slow past 2 s; an error or a timeout is down', () => {
  assert.equal(verdict({ ok: true, ms: 120 }), 'up');
  assert.equal(verdict({ ok: true, ms: 2500 }), 'slow');
  assert.equal(verdict({ ok: false, ms: 5000 }), 'down');
});

test('one down check makes the whole page say something is down', () => {
  assert.equal(overall([{ ok: true, ms: 1 }, { ok: false, ms: 1 }]).tone, 'down');
  assert.equal(overall([{ ok: true, ms: 1 }, { ok: true, ms: 3000 }]).tone, 'slow');
  assert.equal(overall([{ ok: true, ms: 1 }, { ok: true, ms: 1 }]).tone, 'up');
});

test('probes every public check and treats a 5xx or a thrown fetch as down', async () => {
  const seen = [];
  const fake = async (url) => {
    seen.push(url);
    if (url.includes('/readyz')) throw new Error('timeout');
    return { status: url.includes('canvas') ? 502 : 200 };
  };
  const results = await runChecks(fake, clock([0, 100]));
  assert.deepEqual(seen, CHECKS.map((c) => c.url));
  assert.deepEqual(results.map(verdict), ['up', 'down', 'down']);
});

test('the page escapes what it prints and names the contact address', () => {
  const html = page([{ name: '<b>x</b>', what: 'y', ok: true, ms: 5 }], '2026-12-06 20:00:00');
  assert.ok(!html.includes('<b>x</b>'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(html.includes('hello@afterclass.lol'));
});
