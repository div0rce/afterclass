import assert from 'node:assert/strict';
import { test } from 'node:test';
import { covers, goneRow, readChange, standing, unused } from './compare.mjs';

test('a change file gives its reasons and the pages it names', () => {
  const change = readChange('# The arcade goes back to the old look (mous, Dec 24)\n/\n/arcade\n\n  /room/*  \n');
  assert.deepEqual(change.why, ['The arcade goes back to the old look (mous, Dec 24)']);
  assert.deepEqual(change.patterns, ['/', '/arcade', '/room/*']);
});

test('a file with no # line has no reason', () => {
  assert.deepEqual(readChange('/arcade\n').why, []);
  assert.deepEqual(readChange('#\n/arcade\n').why, []);
});

test('a path names itself and nothing else', () => {
  assert.equal(covers('/arcade', '/arcade'), true);
  assert.equal(covers('/arcade', '/arcade/later'), false);
  assert.equal(covers('/', '/arcade'), false);
  assert.equal(covers('/u.x', '/uax'), false);
});

test('* stands for any run of characters', () => {
  assert.equal(covers('/room/*', '/room/lookactive'), true);
  assert.equal(covers('/room*', '/room'), true);
  assert.equal(covers('/room/*', '/room'), false);
  assert.equal(covers('*', '/anything/at/all'), true);
  assert.equal(covers('mail/*', 'mail/sign-in, code and link'), true);
});

test("a flow's screens answer to the page they start from, or to their own name", () => {
  assert.equal(covers('/start', '/start: Pick your name'), true);
  assert.equal(covers('/start: Pick*', '/start: Pick your name'), true);
  assert.equal(covers('/start: Pick*', '/start: This room is yours.'), false);
});

test("the look check reads the layout suite's PARTS, and every page with a [part] has one", async () => {
  const { PARTS, addresses, pages, readParts, uncovered } = await import('../pages.mjs');
  assert.ok(PARTS['/u/[handle]'].includes('me'));
  assert.deepEqual(uncovered(pages()), []);
  assert.deepEqual(addresses(['/u/[handle]', '/shop'], 'sam'), ['/u/sam', '/shop']);
  assert.throws(() => readParts('const OTHER = {};'), /no longer has/);
});

test('a screen that will not hold still fails, whether or not it moved before', () => {
  assert.equal(standing({ steady: true }, { steady: false }), 'moves');
  assert.equal(standing({ steady: false }, { steady: false }), 'moves');
  assert.equal(standing(undefined, { steady: false }), 'moves');
});

test('a screen is compared only when both sides held still', () => {
  assert.equal(standing({ steady: true }, { steady: true }), 'compare');
  assert.equal(standing({ steady: false }, { steady: true }), 'steadied');
  assert.equal(standing(undefined, { steady: true }), 'new');
  assert.equal(standing({ failed: 'timeout', steady: true }, { steady: true }), 'new');
});

test('a page this checkout removed keeps the values its own checkout gave it, and a seeded record adds an address', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = (await import('node:path')).default;
  const { PARTS, addresses, partsFor, uncovered } = await import('../pages.mjs');
  const old = mkdtempSync(path.join(tmpdir(), 'look-old-'));
  mkdirSync(path.join(old, 'scripts'));
  mkdirSync(path.join(old, 'apps', 'web', 'src', 'app'), { recursive: true });
  writeFileSync(path.join(old, 'scripts', 'e2e-layout.mjs'), "\nconst PARTS = {\n  '/gone/[id]': ['one'],\n  '/u/[handle]': ['somebody-else'],\n};\n");
  const parts = partsFor(path.join(old, 'apps', 'web', 'src', 'app'));
  assert.deepEqual(uncovered(['/gone/[id]'], parts), []);
  assert.deepEqual(uncovered(['/gone/[id]']), ['/gone/[id]']);
  assert.deepEqual(parts['/u/[handle]'], PARTS['/u/[handle]']);
  assert.deepEqual(addresses(['/gone/[id]'], 'sam', parts, { '/gone/[id]': ['two', 'one'] }), ['/gone/one', '/gone/two']);
  assert.equal(partsFor(undefined), PARTS);
});

test('a change file that names a removed screen has done its job', () => {
  const [removal, stale] = [{ file: 'removal.txt' }, { file: 'stale.txt' }];
  assert.equal(goneRow('out/old@phone', {}, removal, null).kind, 'gone, meant');
  assert.equal(goneRow('out/old@phone', {}, undefined, null).kind, 'gone');
  assert.deepEqual(unused([removal, stale], [goneRow('out/old@phone', {}, removal, null)]), [stale]);
});

test('a screen that will not open fails, whether or not it opened before', () => {
  assert.equal(standing({ steady: true }, { failed: 'timeout', steady: true }), 'shut');
  assert.equal(standing({ failed: 'timeout', steady: true }, { failed: 'timeout', steady: true }), 'shut');
});

test('staff pages that count what players do are photographed before anyone walks', async () => {
  const { addresses, countsFirst, pages } = await import('../pages.mjs');
  const { counts, rest } = countsFirst(addresses(pages(), 'look', undefined, {}));
  assert.deepEqual([...counts].sort(), ['/admin/board', '/admin/growth', '/admin/visits']);
  assert.ok(rest.includes('/admin/sponsors') && !rest.includes('/admin/growth'));
  const capture = await (await import('node:fs/promises')).readFile(new URL('./capture.mjs', import.meta.url), 'utf8');
  assert.ok(capture.indexOf('urls: counts }') > 0 && capture.indexOf('urls: counts }') < capture.indexOf('Promise.all(lines'));
});

test('every page has a picture of its own, the front page and /home too', async () => {
  const { pages, pictureName, sharedNames } = await import('../pages.mjs');
  assert.notEqual(pictureName('/'), pictureName('/home'));
  assert.equal(pictureName('/room-the whole hall'), 'room-the-whole-hall');
  assert.deepEqual(sharedNames(pages().map(pictureName)), []);
  assert.deepEqual(sharedNames(['out/home@phone', 'out/room@phone', 'out/home@phone', 'out/home@phone']), ['out/home@phone']);
});
