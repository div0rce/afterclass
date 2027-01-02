import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { samePicture } from './compare.mjs';
import { DRAWN, UNDRAWN, hangTheSky, steadyShot } from './drawn.mjs';
import { PAINTED } from './still.mjs';

const SRC = fileURLToPath(new URL('../../apps/web/src', import.meta.url));
const files = readdirSync(SRC, { recursive: true }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
const source = (file) => readFileSync(path.join(SRC, file), 'utf8');

test('the camera waits for every picture a page draws by itself', () => {
  const painters = files.filter((f) => /dataset\['drawn'\] =/.test(source(f)));
  assert.ok(painters.length >= 3, 'the pages mark what they have drawn with data-drawn');
  for (const file of painters) {
    const waited = DRAWN.some((each) => new RegExp(`className="${each.split(' ')[0].slice(1)}"`).test(source(file)));
    assert.ok(waited, `${file} draws a picture of its own that scripts/look/drawn.mjs does not wait for, so it can be photographed empty`);
  }
});

test('nothing is waited for that no page has', () => {
  const all = files.map(source).join('\n');
  for (const each of DRAWN) assert.ok(all.includes(`className="${each.split(' ')[0].slice(1)}"`), `${each} is on no page`);
  assert.equal(UNDRAWN.split(', ').length, DRAWN.length);
});

test('the sun and the moon are photographed in one place, whatever the time', () => {
  const at = (left, top) => ({ style: { left, top } });
  const early = [at('-120px', '-131px')];
  const late = [at('-117px', '-133px')];
  const had = globalThis.document;
  try {
    for (const sky of [early, late]) {
      globalThis.document = { querySelectorAll: (selector) => (selector === '.hs-body' ? sky : []) };
      hangTheSky();
    }
  } finally {
    globalThis.document = had;
  }
  assert.deepEqual(early, late);
  const world = source('platform/world/world.tsx');
  assert.equal(world.match(/<svg className="hs-body"[^\n]*data-look="live"/g)?.length, 2, 'the sun and the moon are both .hs-body, and both painted over');
});

test('a screen caught out of place twice running is not the photograph', async () => {
  const film = (...frames) => { let i = 0; return async () => Buffer.from(frames[Math.min(i++, frames.length - 1)]); };
  const wait = async () => {};
  const caught = await steadyShot(film('next door', 'next door', 'home'), wait);
  assert.equal(caught.shot.toString(), 'home');
  assert.equal(caught.steady, true);
  let n = 0;
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1))), wait)).steady, false, 'a screen that never holds still is said to');
});

// On Jan 1 the letters of one page came out two ways, a shade apart, and the look check stopped before its first screen.
test('a picture a shade off is the same picture, and a screen that fades a shade at a time still moves', async () => {
  const wait = () => Promise.resolve();
  const shade = (pixels, resized = false) => ({ compare: () => Promise.resolve({ pixels, resized }) });
  const [one, two] = [Buffer.from('one'), Buffer.from('two')];
  assert.equal(await samePicture(shade(0), one, two), true);
  assert.equal(await samePicture(shade(1), one, two), false);
  assert.equal(await samePicture(shade(0, true), one, two), false);
  let n = 0;
  const alike = (a, b) => Math.abs(Number(a) - Number(b)) <= 1;
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1) % 2)), wait, { alike })).steady, true);
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1))), wait, { alike })).steady, false);
});

test('a QR code is painted over, since it holds the port its side of the comparison runs on', () => {
  assert.ok(PAINTED.split(', ').includes('.ac-qr'));
  assert.match(source('platform/qr.tsx'), /<svg className="ac-qr"/, 'the one QR drawing goes by that name');
  assert.match(readFileSync(new URL('./capture.mjs', import.meta.url), 'utf8'), /mask: \[page\.locator\(PAINTED\)\]/, 'the camera paints it over');
});

// On Jan 1 the letters of one page came out two ways, a shade apart, and the look check stopped before its first screen.
test('a picture a shade off is the same picture, and a screen that fades a shade at a time still moves', async () => {
  const wait = () => Promise.resolve();
  const shade = (pixels, resized = false) => ({ compare: () => Promise.resolve({ pixels, resized }) });
  const [one, two] = [Buffer.from('one'), Buffer.from('two')];
  assert.equal(await samePicture(shade(0), one, two), true);
  assert.equal(await samePicture(shade(1), one, two), false);
  assert.equal(await samePicture(shade(0, true), one, two), false);
  let n = 0;
  const alike = (a, b) => Math.abs(Number(a) - Number(b)) <= 1;
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1) % 2)), wait, { alike })).steady, true);
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1))), wait, { alike })).steady, false);
});

// On Jan 1 the letters of one page came out two ways, a shade apart, and the look check stopped before its first screen.
test('a picture a shade off is the same picture, and a screen that fades a shade at a time still moves', async () => {
  const wait = () => Promise.resolve();
  const shade = (pixels, resized = false) => ({ compare: () => Promise.resolve({ pixels, resized }) });
  const [one, two] = [Buffer.from('one'), Buffer.from('two')];
  assert.equal(await samePicture(shade(0), one, two), true);
  assert.equal(await samePicture(shade(1), one, two), false);
  assert.equal(await samePicture(shade(0, true), one, two), false);
  let n = 0;
  const alike = (a, b) => Math.abs(Number(a) - Number(b)) <= 1;
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1) % 2)), wait, { alike })).steady, true);
  assert.equal((await steadyShot(async () => Buffer.from(String((n += 1))), wait, { alike })).steady, false);
});

test('a page something has been moving over is painted whole before its photograph, and the camera is tried on it', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.match(read('./flows.mjs'), /await freshPaint\(page\);\n\s*await shoot\(name\)/, "Eyes Down's moments differ from run to run without it");
  assert.match(read('./capture.mjs'), /chromium\.launch\(\{ args: CAMERA,/, 'the lit window in the room differs from run to run without it');
  assert.match(read('./capture.mjs'), /await paintsWhole\(browser\);/);
});
