// What the CI workflow promises about its own runs (.github/workflows/ci.yml): an outdated run of a pull request
// stops, a run on main never does, and a stopped run cannot count as a pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

/** One value of the workflow's top-level concurrency block, worked out for a run. */
function concurrency(key, github) {
  const block = /^concurrency:\n((?: {2}.*\n)+)/m.exec(workflow)?.[1] ?? '';
  const line = new RegExp(`^ {2}${key}: (.*)$`, 'm').exec(block)?.[1];
  assert.ok(line, `concurrency has ${key}`);
  return line.replace(/\$\{\{(.*?)\}\}/g, (_, expression) => String(new Function('github', `return (${expression})`)(github)));
}
const pullRequest = (number, runId) => ({ event_name: 'pull_request', run_id: runId, event: { pull_request: { number } } });
const main = (runId) => ({ event_name: 'push', run_id: runId, event: {} });

test('a newer push to a pull request stops the older run, and no other pull request', () => {
  assert.equal(concurrency('group', pullRequest(7, 1)), concurrency('group', pullRequest(7, 2)));
  assert.notEqual(concurrency('group', pullRequest(7, 1)), concurrency('group', pullRequest(8, 2)));
  assert.equal(concurrency('cancel-in-progress', pullRequest(7, 2)), 'true');
});

test('a run on main is never stopped or left waiting for another', () => {
  assert.notEqual(concurrency('group', main(1)), concurrency('group', main(2)));
  assert.equal(concurrency('cancel-in-progress', main(2)), 'false');
});

test('verify runs even when a check was stopped, and then fails', () => {
  const verify = workflow.slice(workflow.indexOf('\n  verify:\n'));
  assert.ok(verify.includes('\n    if: always()\n'));
  for (const check of ['QUALITY', 'INTEGRATION', 'RELEASE', 'BROWSER', 'IOS', 'LOOK']) assert.ok(verify.includes(`test "$${check}_RESULT" = success`), check);
});
