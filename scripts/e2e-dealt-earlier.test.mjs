import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayTooYoung, dealtEarlier } from './e2e-dealt-earlier.mjs';

test('a suite waits only in the first minutes of the campus day', () => {
  assert.equal(dayTooYoung(new Date('2027-01-02T05:00:00Z')), 180_000);
  assert.equal(dayTooYoung(new Date('2027-01-02T05:01:30Z')), 90_000);
  assert.equal(dayTooYoung(new Date('2027-01-02T05:03:00Z')), 0);
  assert.equal(dayTooYoung(new Date('2027-01-02T04:59:59Z')), 0);
  assert.equal(dayTooYoung(new Date('2027-07-02T04:00:30Z')), 150_000, 'in summer time too');
});

test('a run is moved back and never to the day before', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T17:00:00Z') });
  const asked = [];
  await dealtEarlier(async (...a) => asked.push(a), 'ten', 'exam');
  assert.equal(asked.length, 1);
  assert.match(asked[0][0], /greatest\(began_at - interval '20 minutes', date_trunc\('day'/);
  assert.deepEqual(asked[0][1], ['ten', 'exam']);
});
