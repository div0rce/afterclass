// The copy lint (scripts/copy-lint.mjs) flags what ADR-0015 rules out and lets real numbers through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lint } from './copy-lint.mjs';

const rules = (text) => lint(text).map((f) => f.rule);

test('flags wording ADR-0015 rules out', () => {
  assert.deepEqual(rules('<p>Only 3 left!</p>'), ['fake-scarcity']);
  assert.deepEqual(rules('<p>Selling fast</p>'), ['fake-scarcity']);
  assert.deepEqual(rules('<p>Only three left</p>'), ['fake-scarcity']);
  assert.deepEqual(rules('<p>Hurry up</p>'), ['pressure']);
  assert.deepEqual(rules('<b>Act now</b>'), ['pressure']);
  assert.deepEqual(rules('<p>Offer ends in 2 hours</p>'), ['fake-deadline']);
  assert.deepEqual(rules("<span>'00:59:59'</span>"), ['fake-deadline']);
  assert.deepEqual(rules('<p>Free! Then $4.99 a month</p>'), ['free-with-price']);
  assert.deepEqual(rules('<p>Free with a $0.99 add-on</p>'), ['free-with-price']);
  assert.deepEqual(rules('<h2>Recommended for you</h2>'), ['disguised-ad']);
});

test('lets real numbers, plain facts, comments and allowed lines through', () => {
  assert.deepEqual(rules('<p>Only {left} left</p>'), []);
  assert.deepEqual(rules('<p>Ends in {formatCountdown(ms)}</p>'), []);
  assert.deepEqual(rules('<p>Liability is limited to $0, since the service is free.</p>'), []);
  assert.deepEqual(rules('<p>Afterclass+ is $4.99 a month.</p>'), []);
  assert.deepEqual(rules('<p>No hurry: your charges come back on their own.</p>'), []);
  assert.deepEqual(rules('// never write "act now" in copy'), []);
  assert.deepEqual(rules('{/* copy-lint: allow fake-deadline the launch is fixed */}\n<p>Opens at 18:00:00 sharp</p>'), []);
  assert.deepEqual(rules('<p>Last chance</p> {/* copy-lint: allow pressure the event really closes tonight */}'), []);
  // An allow names one rule; it does not silence the others.
  assert.deepEqual(rules('{/* copy-lint: allow pressure */}\n<p>Only 3 left</p>'), ['fake-scarcity']);
});

test('players read "crew", and code keeps its own word', () => {
  assert.deepEqual(rules('points each. A bigger guild'), ['guild']);
  assert.deepEqual(rules("lede: 'Join a guild today'"), ['guild']);
  assert.deepEqual(rules('<Link href="/guilds">Your crew</Link>'), []);
  assert.deepEqual(rules("const name = viewer.guild?.name ?? 'your crew';"), []);
  assert.deepEqual(rules('// The page of one guild'), []);
});

test("the event log's numbering is not copy", () => {
  assert.deepEqual(rules('{meta.eventCount.toLocaleString()} events (seq {meta.fromSeq}–{meta.toSeq})'), ['engine-words']);
  assert.deepEqual(rules('void fetchArchiveAt(term, seq).then((snap) => {'), []);
  assert.deepEqual(rules('const next = Math.min(seq + 1, maxSeq);'), []);
});
