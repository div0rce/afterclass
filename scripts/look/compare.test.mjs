import assert from 'node:assert/strict';
import { test } from 'node:test';
import { covers, readChange } from './compare.mjs';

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
  assert.equal(covers('/start: Pick*', '/start: Bring friends?'), false);
});
