// The games file a browser suite changes for a moment comes back as it was (docs/TESTING.md §5.2).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { withGames } from './e2e-games-file.mjs';

const copy = () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'games-')), 'games.json');
  writeFileSync(file, '{ "daily": { "enabled": true, "seconds": 5 } }\n');
  return file;
};

test('the change is there while the work runs, on top of what the file said, and gone after it', async () => {
  const file = copy();
  const was = readFileSync(file, 'utf8');
  let during;
  assert.equal(await withGames({ quad: { enabled: false }, daily: { enabled: false } }, async () => (during = JSON.parse(readFileSync(file, 'utf8'))), file), true);
  assert.deepEqual(during, { daily: { enabled: false, seconds: 5 }, quad: { enabled: false } });
  assert.equal(readFileSync(file, 'utf8'), was);
});

test('work that fails still leaves the file as it was, and its error is not swallowed', async () => {
  const file = copy();
  const was = readFileSync(file, 'utf8');
  await assert.rejects(
    withGames({ quad: { enabled: false } }, async () => {
      throw new Error('the page did not open');
    }, file),
    /the page did not open/,
  );
  assert.equal(readFileSync(file, 'utf8'), was);
});

test("nothing runs without a file, or on the repository's own", async () => {
  const tracked = fileURLToPath(new URL('./e2e-games.json', import.meta.url));
  const was = readFileSync(tracked, 'utf8');
  let ran = 0;
  for (const file of ['', tracked]) assert.equal(await withGames({ quad: { enabled: false } }, async () => (ran += 1), file), false);
  assert.equal(ran, 0);
  assert.equal(readFileSync(tracked, 'utf8'), was);
});
