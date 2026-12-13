// FIRST shadow (docs/FIRST.md, ADR-0026): detectors, the director replay, the scorer, reproducibility, and
// that nothing at runtime imports it. Run: node --test scripts/first/shadow.test.mjs (needs @quad/core built).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameplay } from './core.mjs';
import { CHANCE_SHIFT_DAYS, DEFAULT_THRESHOLDS, GATE, HELDOUT_SEEDS, TRAIN_SEEDS, chanceScore, detect, directorTriggers, score, summarize, truth } from './shadow.mjs';
import { termArchive } from './term-archive.mjs';

const MIN = 60_000;
const START = Date.parse('2026-09-01T10:00:00Z'); // 10:00 UTC: outside the quiet hours (01-08)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A hand-made archive in UTC: `perMinute(m)` plays a minute from players spread over the board, plus `extra` events. */
function archive(minutes, perMinute, extra = []) {
  const events = [];
  for (let m = 0; m < minutes; m += 1) {
    const n = perMinute(m);
    for (let j = 0; j < n; j += 1) events.push({ type: 'PixelPlaced', x: (m * 7 + j * 31) % 200, y: (m * 13 + j * 17) % 200, actor: `p${(m * 5 + j) % 97}`, burstOf: null, at: START + m * MIN + Math.floor((j * MIN) / (n + 1)) });
  }
  const all = [...events, ...extra].sort((a, b) => a.at - b.at).map((e, i) => ({ seq: i + 1, ...e }));
  return { width: 256, height: 256, timeZone: 'UTC', start: START, end: START + minutes * MIN, events: all, staffNotes: [] };
}

/** Two players trading one 4x4 square from minute `from` for `len` minutes: each paints the cell the other just painted, `k` a minute. */
function fight(from, len, k = 2, x0 = 220, y0 = 220, actors = ['a', 'b']) {
  const out = [];
  for (let m = from; m < from + len; m += 1) for (let j = 0; j < k; j += 1) for (const [s, actor] of actors.entries()) out.push({ type: 'PixelPlaced', x: x0 + ((m * k + j) % 4), y: y0 + (((m * k + j) >> 2) % 4), actor, burstOf: null, at: START + m * MIN + (j * 2 + s) * 1000 });
  return out;
}

test('surge: a step to 4x is called, and before the real director calls the same minutes busy', () => {
  const a = archive(180, (m) => (m >= 120 ? 12 : 3));
  const d = detect(a).filter((x) => x.kind === 'surge');
  assert.equal(d.length, 1);
  const [trigger] = directorTriggers(a).filter((t) => t.kind === 'surge');
  assert.ok(trigger, 'the director calls the step busy');
  assert.ok(d[0].start < trigger.start, `detection ${(d[0].start - START) / MIN} after trigger ${(trigger.start - START) / MIN}`);
  assert.ok(d[0].confidence > 0 && d[0].confidence <= 1);
});

test('stagnation: a drop to a tenth is called; a steady canvas calls nothing', () => {
  const a = archive(180, (m) => (m >= 120 ? (m % 10 === 0 ? 1 : 0) : 6));
  assert.deepEqual(detect(a).map((x) => x.kind), ['stagnation']);
  assert.deepEqual(detect(archive(240, () => 4)), []);
});

test('unknown: too thin a baseline or the quiet hours call nothing (FIRST: no call on partial data)', () => {
  // 0.2 plays a minute is below minBasePerMin: a spike on it is not a surge, a lull is not stagnation.
  assert.deepEqual(detect(archive(180, (m) => (m >= 120 && m < 123 ? 4 : m % 5 === 0 ? 1 : 0))).filter((x) => x.kind !== 'battle'), []);
  const night = archive(180, (m) => (m >= 120 ? 12 : 3));
  const shifted = { ...night, start: night.start - 7 * 60 * MIN, end: night.end - 7 * 60 * MIN, events: night.events.map((e) => ({ ...e, at: e.at - 7 * 60 * MIN })) };
  assert.deepEqual(detect(shifted), [], 'the same surge at 03:00-06:00 UTC is in the quiet hours');
});

test('battle: two players trading one square is called there; one player repainting it is not', () => {
  const a = archive(120, () => 2, fight(80, 15));
  const b = detect(a).filter((x) => x.kind === 'battle');
  assert.equal(b.length, 1);
  assert.ok(b[0].region.x >= 216 && b[0].region.y >= 216 && b[0].region.w <= 8, JSON.stringify(b[0].region));
  assert.deepEqual(detect(archive(120, () => 2, fight(80, 15, 2, 220, 220, ['a', 'a']))).filter((x) => x.kind === 'battle'), []);
});

test('quiet hours follow the local clock when an archive starts mid-hour', () => {
  const a = archive(180, (m) => (m >= 155 ? 12 : 3));
  const at = (iso) => {
    const d = Date.parse(iso) - START;
    return { ...a, start: a.start + d, end: a.end + d, events: a.events.map((e) => ({ ...e, at: e.at + d })) };
  };
  assert.equal(detect(at('2026-09-01T12:30:00Z')).filter((x) => x.kind === 'surge').length, 1, 'by day the step is a surge');
  // From 22:30 the step lands at 01:05 UTC, inside the director's 01:00-08:00 quiet hours.
  assert.deepEqual(detect(at('2026-09-01T22:30:00Z')).filter((x) => x.kind === 'surge'), []);
});

test('battle: ownership follows Burst cells; Burst cells alone are not contested plays', () => {
  const cells = [0, 1, 2, 3, 4, 5].map((i) => ({ x: 220 + (i % 3), y: 220 + Math.floor(i / 3) }));
  const at = (m, s) => START + m * MIN + s * 1000;
  // Each minute b bursts over three cells and a takes them back by hand, and a bursts over the other three and b takes those back.
  const reclaim = [];
  const burstsOnly = [];
  for (let m = 80; m < 90; m += 1) {
    cells.forEach((c, i) => {
      const [burster, other] = i < 3 ? ['b', 'a'] : ['a', 'b'];
      reclaim.push({ type: 'PixelPlaced', ...c, actor: burster, burstOf: `${burster}${m}`, at: at(m, i) }, { type: 'PixelPlaced', ...c, actor: other, burstOf: null, at: at(m, 20 + i) });
      burstsOnly.push({ type: 'PixelPlaced', ...c, actor: (m + i) % 2 ? 'a' : 'b', burstOf: `x${m}`, at: at(m, i) });
    });
  }
  assert.equal(detect(archive(120, () => 2, reclaim)).filter((x) => x.kind === 'battle').length, 1, 'taking back a Burst cell is contested');
  assert.deepEqual(detect(archive(120, () => 2, burstsOnly)).filter((x) => x.kind === 'battle'), []);
});

test('command line: a recorded archive prints its detections in full', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'first-shadow-'));
  const file = path.join(dir, 'term.json');
  const a = archive(180, (m) => (m >= 120 ? 12 : 3));
  writeFileSync(file, JSON.stringify({ timeZone: a.timeZone, width: a.width, height: a.height, events: a.events, staffNotes: [] }));
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/first/shadow.mjs'), '--archive', file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [out] = JSON.parse(r.stdout).archives;
  assert.ok(Array.isArray(out.detections) && out.detections.length > 0);
  for (const d of out.detections) assert.deepEqual(Object.keys(d).sort(), ['confidence', 'kind', 'region', 'start']);
});

test('battle: two players each repainting their own half of a square is no battle', () => {
  const own = [];
  for (let m = 80; m < 100; m += 1) for (let j = 0; j < 2; j += 1) for (const [s, actor] of ['a', 'b'].entries()) own.push({ type: 'PixelPlaced', x: 220 + s * 2 + (j % 2), y: 220 + (m % 4), actor, burstOf: null, at: START + m * MIN + (j * 2 + s) * 1000 });
  assert.deepEqual(detect(archive(120, () => 2, own)).filter((x) => x.kind === 'battle'), []);
});

test('battle: two fights far apart are two detections, one long fight is one', () => {
  const two = detect(archive(120, () => 2, [...fight(70, 20), ...fight(70, 20, 2, 20, 20, ['c', 'd'])])).filter((x) => x.kind === 'battle');
  assert.equal(two.length, 2);
  assert.equal(detect(archive(200, () => 2, fight(70, 100))).filter((x) => x.kind === 'battle').length, 1);
});

test('causal: every detection is made from plays strictly before its minute', () => {
  const cases = [archive(180, (m) => (m >= 120 ? 12 : 3)), archive(180, (m) => (m >= 120 ? (m % 10 === 0 ? 1 : 0) : 6)), archive(120, () => 2, fight(80, 15))];
  for (const a of cases) {
    const all = detect(a);
    assert.ok(all.length > 0);
    for (const d of all) {
      const before = detect({ ...a, end: d.start + MIN, events: a.events.filter((e) => e.at < d.start) });
      assert.ok(before.some((x) => x.kind === d.kind && x.start === d.start), `${d.kind} at minute ${(d.start - START) / MIN}`);
    }
  }
});

test('causal: cutting the archive at any minute leaves earlier detections unchanged', () => {
  const a = termArchive(TRAIN_SEEDS[0], { days: 7 });
  const all = detect(a);
  for (const cut of [2, 4, 6]) {
    const end = a.start + cut * 1440 * MIN;
    const part = detect({ ...a, end, events: a.events.filter((e) => e.at < end) });
    assert.deepEqual(part, all.filter((d) => d.start < end));
  }
});

test('the director replay is the real directorDecision on the archive counts', () => {
  const a = archive(180, (m) => (m >= 120 ? 12 : 3));
  const [t] = directorTriggers(a).filter((x) => x.kind === 'surge');
  const m = (t.start - START) / MIN;
  const count = (from, to) => a.events.filter((e) => e.at >= START + from * MIN && e.at < START + to * MIN).length;
  const call = (k) => gameplay.directorDecision(gameplay.DEFAULT_RULES, { now: START + k * MIN, timeZone: 'UTC', last10: count(k - 10, k), last60: count(k - 60, k), players: 1, events: [], firedToday: 0, notBefore: null, pick: 0 });
  assert.equal(call(m).reason, 'busy');
  assert.notEqual(call(m - 1).reason, 'busy');
  const off = { ...gameplay.DEFAULT_RULES, director: { ...gameplay.DEFAULT_RULES.director, enabled: false } };
  assert.deepEqual(directorTriggers(a, off), []);
});

test('scorer: hits, lead, late and one trigger per detection, by hand', () => {
  const at = (m) => START + m * MIN;
  const sq = { x: 10, y: 10, w: 8, h: 8 };
  const detections = [
    { kind: 'surge', region: sq, start: at(10), confidence: 1 }, // hit, lead 4
    { kind: 'surge', region: sq, start: at(12), confidence: 1 }, // the trigger is taken: miss
    { kind: 'surge', region: sq, start: at(100), confidence: 1 }, // nothing within 30 minutes: miss
    { kind: 'stagnation', region: sq, start: at(55), confidence: 1 }, // after its trigger started: late
    { kind: 'stagnation', region: sq, start: at(300), confidence: 1 }, // same minute as its trigger: not before it, late
    { kind: 'battle', region: { x: 100, y: 100, w: 8, h: 8 }, start: at(205), confidence: 1 }, // wrong place: miss, though first in line
    { kind: 'battle', region: sq, start: at(200), confidence: 1 }, // hit, lead 10
  ];
  const triggers = [
    { kind: 'surge', start: at(14), end: at(20) },
    { kind: 'surge', start: at(140), end: at(150) },
    { kind: 'stagnation', start: at(50), end: at(60) },
    { kind: 'stagnation', start: at(300), end: at(305) },
    { kind: 'battle', start: at(210), end: at(210), region: { x: 12, y: 12, w: 4, h: 4 } },
  ];
  const s = score(detections, triggers);
  assert.deepEqual(s.surge, { detections: 3, triggers: 2, hits: 1, late: 0, leads: [4] });
  assert.deepEqual(s.stagnation, { detections: 2, triggers: 2, hits: 0, late: 2, leads: [] });
  assert.deepEqual(s.battle, { detections: 2, triggers: 1, hits: 1, late: 0, leads: [10] });
  const g = { battle: { precision: 0.5, leadMin: 10 }, surge: { precision: 0.3, leadMin: 4 }, stagnation: { precision: 0, leadMin: 0 } };
  const sum = summarize([s], g);
  assert.equal(sum.kinds.surge.precision, 0.333);
  assert.equal(sum.kinds.surge.recall, 0.5);
  assert.equal(sum.kinds.surge.leadMedianMin, 4);
  assert.equal(sum.kinds.surge.met, true);
  assert.equal(sum.kinds.battle.met, true);
  assert.equal(sum.kinds.stagnation.met, false, 'no hit, no lead: not met whatever the threshold');
  assert.equal(sum.met, false);
  assert.equal(summarize([s], { ...g, surge: { precision: 0.34, leadMin: 4 } }).kinds.surge.met, false);
  assert.equal(summarize([s], { ...g, surge: { precision: 0.3, leadMin: 4.5 } }).kinds.surge.met, false);
});

test('chance: detections moved whole days are scored per shift and pooled; a gate with a margin needs precision above it', () => {
  assert.deepEqual(CHANCE_SHIFT_DAYS, [-3, -2, -1, 1, 2, 3]);
  const day = 1440 * MIN;
  const span = { start: START, end: START + 7 * day };
  const at = (d, m) => START + d * day + m * MIN;
  const sq = { x: 0, y: 0, w: 8, h: 8 };
  // A trigger at 12:10 every day: a detection at 12:00 on day 3 finds one on every shifted day too.
  const daily = Array.from({ length: 7 }, (_, d) => ({ kind: 'stagnation', start: at(d, 130), end: at(d, 140) }));
  const det = [{ kind: 'stagnation', region: sq, start: at(3, 120), confidence: 1 }];
  assert.deepEqual(chanceScore(det, daily, span).stagnation, { detections: 6, hits: 6 });
  // One trigger only on day 3: every shifted copy misses; copies outside the archive are dropped.
  const once = [{ kind: 'stagnation', start: at(3, 130), end: at(3, 140) }];
  assert.deepEqual(chanceScore(det, once, span).stagnation, { detections: 6, hits: 0 });
  assert.deepEqual(chanceScore([{ ...det[0], start: at(0, 120) }], once, span).stagnation, { detections: 3, hits: 1 }, 'days -3..-1 fall before the archive; +3 lands on the trigger');
  const g = { battle: { precision: 0, leadMin: 0, overChance: 0.15 }, surge: { precision: 0, leadMin: 0, overChance: 0.15 }, stagnation: { precision: 0.5, leadMin: 1, overChance: 0.15 } };
  const real = score(det, daily);
  assert.equal(real.stagnation.hits, 1);
  const noise = summarize([real], g, [chanceScore(det, daily, span)]);
  assert.equal(noise.kinds.stagnation.precision, 1);
  assert.equal(noise.kinds.stagnation.chancePrecision, 1);
  assert.equal(noise.kinds.stagnation.met, false, 'precision 1 is no better than chance 1');
  assert.equal(summarize([real], g, [chanceScore(det, once, span)]).kinds.stagnation.met, true);
  assert.equal(summarize([real], g).kinds.stagnation.met, false, 'no chance read: a margin gate cannot pass');
  assert.equal(summarize([real], { ...g, stagnation: { precision: 0.5, leadMin: 1 } }).kinds.stagnation.met, true, 'no margin in the gate: chance is not asked');
});

test('reproducible: the same seed gives the same archive and the same scores; another seed does not', () => {
  const digest = (seed) => {
    const a = termArchive(seed, { days: 14 });
    const d = detect(a);
    const s = { score: score(d, truth(a)), chance: chanceScore(d, truth(a), a) };
    return createHash('sha256').update(JSON.stringify({ e: a.events, n: a.staffNotes, s })).digest('hex');
  };
  assert.equal(digest(TRAIN_SEEDS[1]), digest(TRAIN_SEEDS[1]));
  assert.notEqual(digest(TRAIN_SEEDS[1]), digest(TRAIN_SEEDS[2]));
});

test('the split is disjoint and the thresholds are frozen', () => {
  assert.equal(new Set([...TRAIN_SEEDS, ...HELDOUT_SEEDS]).size, TRAIN_SEEDS.length + HELDOUT_SEEDS.length);
  assert.ok(Object.isFrozen(DEFAULT_THRESHOLDS));
});

test('the gate in code is the one registered as F-01 in docs/EXPERIMENTS.md', () => {
  const row = readFileSync(path.join(root, 'docs/EXPERIMENTS.md'), 'utf8').split('\n').find((l) => l.startsWith('| F-01 |'));
  assert.ok(row, 'F-01 is registered');
  assert.ok(GATE, 'GATE is set');
  for (const [kind, g] of Object.entries(GATE)) assert.ok(row.includes(`${kind}: precision at least ${g.precision}, at least ${g.overChance} above chance, and median lead at least ${g.leadMin} minutes`), kind);
});

test('offline only: no app or package imports the shadow, and the shadow imports nothing from apps/', () => {
  const skip = new Set(['node_modules', 'dist', '.next', '.turbo', 'coverage']);
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (skip.has(d.name) ? [] : d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  const runtime = ['apps', 'packages'].flatMap((d) => walk(path.join(root, d))).filter((f) => /\.(m?[jt]sx?|json)$/.test(f));
  assert.ok(runtime.length > 100, 'the walk found the runtime code');
  for (const f of runtime) assert.doesNotMatch(readFileSync(f, 'utf8'), /scripts\/first|first\/shadow|term-archive/, path.relative(root, f));
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const f of readdirSync(here).filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs'))) {
    const text = readFileSync(path.join(here, f), 'utf8');
    for (const [, spec] of text.matchAll(/(?:from\s+|import\()\s*(?:new URL\()?['"]([^'"]+)['"]/g)) {
      assert.ok(spec.startsWith('node:') || spec.startsWith('./') || spec === '../../packages/core/dist/index.js', `${f} imports ${spec}`);
    }
    assert.doesNotMatch(text, /\bpg\b|prisma|fetch\(/, `${f} reaches a database or the network`);
  }
});
