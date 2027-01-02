// What the CI workflow promises about its own runs (.github/workflows/ci.yml): an outdated run of a pull request
// stops, a run on main never does, and a stopped run cannot count as a pass. And what no workflow may do: deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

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
  const gates = { QUALITY: 'quality', INTEGRATION: 'integration', RELEASE: 'release_validation', BROWSER: 'browser_suites', LOOK: 'look', IOS: 'ios_build' };
  const needs = /^ {4}needs: \[(.*)\]$/m.exec(verify)?.[1].split(', ');
  assert.deepEqual(needs?.toSorted(), Object.values(gates).toSorted());
  for (const [name, job] of Object.entries(gates)) {
    assert.ok(verify.includes(`\n          ${name}_RESULT: \${{ needs.${job}.result }}\n`), `${name}_RESULT is what ${job} came to`);
    assert.ok(verify.includes(`test "$${name}_RESULT" = success`), `${job} has to succeed`);
  }
});

// Merging does not deploy (docs/DEPLOYMENT.md §9). A workflow once sent every push to main to a public Vercel address.
test('no workflow deploys, and none holds a hosting token', () => {
  const folder = new URL('../.github/workflows/', import.meta.url);
  const files = readdirSync(folder).filter((name) => /\.ya?ml$/.test(name));
  assert.ok(files.includes('ci.yml'), 'the workflows were found');
  for (const name of files) {
    const text = readFileSync(new URL(name, folder), 'utf8');
    assert.doesNotMatch(text, /vercel|netlify|wrangler|flyctl|release\.sh|ship\.sh/i, `${name} deploys nowhere`);
  }
});

// Main's run of 26 December passed every browser suite and was cut off while it put its tools away: 25 minutes,
// for a job that takes 23 on a good day. A job that is cut off reads as a failure.
test('the jobs that open every page have room to finish on a slow runner', () => {
  for (const [name, least] of [['browser suites (Quad and Afterclass)', 55], ['look check (every screen, before and after)', 35]]) {
    const job = workflow.slice(workflow.indexOf(`name: ${name}`));
    assert.ok(Number(/timeout-minutes: (\d+)/.exec(job)[1]) >= least, `${name} is cut off before it can finish`);
  }
});

// A browser suite that no job runs proves nothing. The one that tries every way out of every game was the
// first to be added after the others were wired (docs/FRONTEND.md §9h).
test('every browser suite the repository has is run by a job', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const suites = Object.keys(scripts).filter((name) => /^test:e2e(:|$)/.test(name) && name !== 'test:e2e:install');
  assert.ok(suites.includes('test:e2e:in-play') && suites.length >= 5, 'the suites were found');
  for (const name of suites) assert.match(workflow, new RegExp(`pnpm ${name}$`, 'm'), `no job runs ${name}`);
});

test('the iPhone app has time for all its pictures on a slow Mac', () => {
  const pictures = readFileSync(new URL('../.github/workflows/ios-pictures.yml', import.meta.url), 'utf8');
  assert.ok(Number(/timeout-minutes: (\d+)/.exec(pictures)[1]) >= 120, 'the pictures are cut off before the last is taken and kept');
});
