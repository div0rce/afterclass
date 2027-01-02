import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hung, onceMoreIfHung } from './hung.mjs';

/** Does each of these in turn, and counts. */
const turns = (...each) => {
  const take = async () => each[take.times++]();
  take.times = 0;
  return take;
};
/** A real command that runs out of its time. */
const hang = () => execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { timeout: 150, stdio: 'ignore' });
const broken = () => { throw new Error('the app is gone'); };

test('a still the simulator hung in is taken once more', async () => {
  const take = turns(hang, () => 'a picture');
  let said = 0;
  assert.equal(await onceMoreIfHung(take, () => { said += 1; }), 'a picture');
  assert.deepEqual([take.times, said], [2, 1]);
});

test('a simulator that hangs twice fails the still', async () => {
  const take = turns(hang, hang, () => 'a picture');
  await assert.rejects(onceMoreIfHung(take), hung);
  assert.equal(take.times, 2);
});

test('a fault in the app is never given a second go', async () => {
  const take = turns(broken, () => 'a picture');
  await assert.rejects(onceMoreIfHung(take), /the app is gone/);
  assert.equal(take.times, 1);
});

test('every still is taken this way, and starts the app over', () => {
  const walk = readFileSync(new URL('./pictures.mjs', import.meta.url), 'utf8');
  assert.match(walk, /const shoot = [^\n]*=> part\(name, \(\) => onceMoreIfHung\(async \(\) => \{\n {2}stop\(phone\);/);
});
