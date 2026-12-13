import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quiverGate } from './pulse-gate.mjs';

test('the 2026-12-12 run meets the gate: 81.8 ms against 0.29 ms, every output identical', () => {
  assert.deepEqual(quiverGate({ postgresP95: 81.8, quiverP95: 0.29, identical: true }).met, true);
});

test('exactly 2x at p95 meets it; under 2x does not', () => {
  assert.equal(quiverGate({ postgresP95: 2, quiverP95: 1, identical: true }).met, true);
  assert.equal(quiverGate({ postgresP95: 1.99, quiverP95: 1, identical: true }).met, false);
});

test('any differing output fails it, however fast', () => {
  assert.equal(quiverGate({ postgresP95: 100, quiverP95: 1, identical: false }).met, false);
});
