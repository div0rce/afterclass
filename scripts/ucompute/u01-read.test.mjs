import assert from 'node:assert/strict';
import { test } from 'node:test';
import { u01Gate } from './u01-read.mjs';

const row = (arm, over = {}) => ({ arm, saved: 400, refused: 0, fellBack: 0, queued: 40, upheld: 40, medianHours: 10, flagged: 0, dismissedFlags: 0, wrongApprovals: 4, wrongUpheld: 2, ...over });

test('met: half the median, no more wrong approvals, guardrails inside', () => {
  assert.deepEqual(u01Gate([row('human', { medianHours: 40 }), row('prescreen', { medianHours: 20, flagged: 30, dismissedFlags: 15, refused: 8 })]), { met: true, why: [] });
});

test('not met on the metric, the wrong approvals, dismissed flags or refusals', () => {
  const human = row('human', { medianHours: 40 });
  assert.equal(u01Gate([human, row('prescreen', { medianHours: 20.1 })]).met, false);
  assert.equal(u01Gate([human, row('prescreen', { medianHours: 5, wrongApprovals: 5 })]).met, false);
  // Flagging many harmless names fast is not a win: most flags dismissed fails it.
  assert.equal(u01Gate([human, row('prescreen', { medianHours: 1, flagged: 30, dismissedFlags: 16 })]).met, false);
  assert.equal(u01Gate([human, row('prescreen', { medianHours: 5, refused: 9 })]).met, false);
});

test('underpowered or mostly fallen back is not readable, never met', () => {
  assert.equal(u01Gate([row('human', { medianHours: 40, upheld: 29 }), row('prescreen', { medianHours: 1 })]).met, null);
  assert.equal(u01Gate([row('human', { medianHours: 40 }), row('prescreen', { medianHours: 1, fellBack: 41 })]).met, null);
  assert.equal(u01Gate([row('prescreen')]).met, null);
});
