// The Cherry Null gate (scripts/check-null.mjs, ADR-0025): a complete, justified, fresh review passes;
// each failure mode fails, and the two-read-dates rule is judged on a fixed clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beaten, checkReview, experiments, readDates, sources } from './check-null.mjs';

const EXPERIMENTS = `# Experiments

## Register

| id | Hypothesis | Metric | Method | Read | Status | Grade |
|---|---|---|---|---|---|---|
| G-01 | Baseline. | Funnel. | Passive. | 2026-12-20 (first D7), 2027-01-12, then every 4 weeks | running from this PR's deploy | E2 |
| O-01 | Bandit beats rotation. | Followed. | Randomized. | 8 weeks after deploy, once. Underpowered: read once more at 12 weeks | running from this PR's deploy | E0 |
| B-01 | A sponsor pays. | Signed. | Business test. | 2027-02-01, once | waiting | E0 |

## Decisions

### 2026-12-06: register opened

### 2026-12-12: O-01 registered
`;

const FILES = {
  'docs/meta/surfaces.json': JSON.stringify({ surfaces: [{ id: 'home' }, { id: 'canvas' }] }),
  'apps/api/src/app.ts': 'await app.register(makeNextRoutes(platform));\nawait app.register(makePixelRoutes(p, r));',
  'apps/api/src/runtime.ts': "const url = env['DATABASE_URL'];\nconst k = process.env.STRIPE_SECRET_KEY;",
  'apps/api/src/runtime.test.ts': "env['TEST_ONLY_VAR']",
  'packages/core/src/platform/offers.ts': '// ported from div0rce/adaptive-mobs, src/main/java',
  'packages/core/src/gameplay/rules.ts': 'export const DEFAULT_RULES: Rules = {\n  battery: { cap: 3 },\n  events: {\n    frenzy: { enabled: true, durationSec: 120 },\n  },\n  rally: { enabled: true, capBonus: 1 },\n};\nconst OTHER = { ghost: { enabled: true } };',
  'docs/ADR.md': 'The decision, as written.',
  'docs/EXPERIMENTS.md': EXPERIMENTS,
};
const read = (files) => (f) => files[f] ?? null;
const live = (files = FILES) => sources({ read: read(files), files: Object.keys(files) });
const exps = experiments(EXPERIMENTS);

const review = () => ({
  date: '2026-12-13',
  items: [
    {
      id: 'quad', kind: 'feature', decision: 'do_nothing', because: 'The only game; every play feeds the platform.',
      evidence: [{ file: 'docs/ADR.md', has: 'The decision' }],
      covers: { surfaces: ['canvas'], modules: ['makePixelRoutes'], env: ['DATABASE_URL'], rules: ['frenzy', 'rally'] },
    },
    {
      id: 'card', kind: 'feature', decision: 'test', because: 'G-01 reads the baseline before any change.',
      evidence: [{ experiment: 'G-01' }], covers: { surfaces: ['home'], modules: ['makeNextRoutes'] },
    },
    {
      id: 'bandit', kind: 'integration', decision: 'test', because: 'O-01 has not read yet; the owner rule decides then.',
      evidence: [{ experiment: 'O-01' }], covers: { repos: ['adaptive-mobs'] },
      experiments: ['O-01'], baseline: 'Fixed rotation, the control arm.', deployed: null,
    },
    {
      id: 'stripe', kind: 'integration', decision: 'do_nothing', because: 'The payment rail for the paid surfaces.',
      evidence: [{ file: 'docs/ADR.md' }], covers: { env: ['STRIPE_SECRET_KEY'] },
      experiments: [], baseline: 'No experiment: a dependency, the alternative is no paid product.', deployed: null,
    },
  ],
});
const check = (r = review(), opts = {}) =>
  checkReview(r, { read: read(FILES), live: live(), exps, today: '2026-12-13', ...opts });
const fails = (problems, re) => assert.ok(problems.some((p) => re.test(p)), `expected ${re} in:\n  ${problems.join('\n  ')}`);

test('sources: surfaces, registered modules, env vars outside tests, portfolio repos, switchable rules in DEFAULT_RULES only', () => {
  const s = live();
  assert.deepEqual([...s.surfaces], ['home', 'canvas']);
  assert.deepEqual([...s.modules], ['makeNextRoutes', 'makePixelRoutes']);
  assert.deepEqual([...s.env].sort(), ['DATABASE_URL', 'STRIPE_SECRET_KEY']);
  assert.deepEqual([...s.repos], ['adaptive-mobs']);
  assert.deepEqual([...s.rules], ['frenzy', 'rally']);
});

test('experiments: the register rows, their read cells, status and registration date', () => {
  assert.deepEqual([...exps.keys()], ['G-01', 'O-01', 'B-01']);
  assert.equal(exps.get('O-01').registered, '2026-12-12');
  assert.equal(exps.get('G-01').registered, null);
  assert.equal(beaten({ status: 'met (2027-02-06)' }), true);
  assert.equal(beaten({ status: 'kept' }), true);
  assert.equal(beaten({ status: 'not met (2027-02-06)' }), false);
  assert.equal(beaten({ status: 'running from this PR' }), false);
});

test('readDates: absolute dates, offsets from deploy, and "then every N weeks"', () => {
  assert.deepEqual(readDates(exps.get('O-01').read, '2027-01-01', '2027-01-01').dates, ['2027-02-26', '2027-03-26']);
  assert.equal(readDates(exps.get('O-01').read, null, '2027-01-01').relative, true);
  assert.deepEqual(readDates(exps.get('G-01').read, null, '2027-03-01').dates, ['2026-12-20', '2027-01-12', '2027-02-09', '2027-03-09']);
});

test('a complete, justified, fresh review passes', () => {
  assert.deepEqual(check(), []);
});

test('a live source in no item fails, for each kind', () => {
  const cases = [
    ['surfaces', 'canvas', /surfaces canvas is live and in no item/],
    ['modules', 'makePixelRoutes', /modules makePixelRoutes is live and in no item/],
    ['env', 'DATABASE_URL', /env DATABASE_URL is live and in no item/],
    ['rules', 'frenzy', /rules frenzy is live and in no item/],
  ];
  for (const [kind, key, re] of cases) {
    const r = review();
    r.items[0].covers[kind] = r.items[0].covers[kind].filter((k) => k !== key);
    fails(check(r), re);
  }
  const r = review();
  delete r.items[2].covers;
  fails(check(r), /repos adaptive-mobs is live and in no item/);
});

test('a covered key that is not live any more fails as stale', () => {
  const r = review();
  r.items[0].covers.modules.push('makeGoneRoutes');
  fails(check(r), /makeGoneRoutes is not live any more/);
  r.items[0].covers.nonsense = ['x'];
  fails(check(r), /unknown source kind "nonsense"/);
});

test('a missing or unknown decision fails', () => {
  const r = review();
  delete r.items[0].decision;
  fails(check(r), /item quad: decision "undefined"/);
  r.items[0].decision = 'keep';
  fails(check(r), /item quad: decision "keep"/);
});

test('a keep with no real "because" fails, and so does a review with no removal and a missing keep', () => {
  for (const because of [undefined, '', 'TBD', 'none really', 'short']) {
    const r = review();
    r.items[0].because = because;
    const p = check(r);
    fails(p, /item quad: kept with no real "because"/);
    fails(p, /no removal and not every item has a "keep, because"/);
  }
});

test('evidence must resolve: a file, a snippet in it, or a registered experiment, never a line number', () => {
  const cases = [
    [[], /item quad: no evidence/],
    [[{ file: 'docs/GONE.md' }], /evidence docs\/GONE.md does not exist/],
    [[{ file: 'docs/ADR.md', has: 'not in the file' }], /"not in the file" not found in docs\/ADR.md/],
    [[{ file: 'docs/ADR.md:12' }], /cites a line number/],
    [[{ experiment: 'Z-99' }], /experiment Z-99 is not in EXPERIMENTS.md/],
    [[{ url: 'https://example.com' }], /neither \{ file \} nor \{ experiment \}/],
  ];
  for (const [evidence, re] of cases) {
    const r = review();
    r.items[0].evidence = evidence;
    fails(check(r), re);
  }
});

test('a remove needs a real removal and a status; a done removal whose keys are still live fails', () => {
  const r = review();
  r.items[3] = { ...r.items[3], decision: 'remove', status: 'removed', removal: 'Removed the Stripe client and its keys in this PR.' };
  fails(check(r), /item stripe is removed, but env STRIPE_SECRET_KEY is still live/);
  fails(check(r), /env STRIPE_SECRET_KEY is live and in no item/);
  r.items[3].status = 'pending';
  assert.deepEqual(check(r), []);
  r.items[3].removal = 'tbd';
  fails(check(r), /a remove says what was removed/);
  r.items[3].removal = 'Removed the Stripe client and its keys in this PR.';
  r.items[3].status = 'maybe';
  fails(check(r), /"removed" \(done in this review\) or "pending"/);
});

test('a remove, done, passes once its keys are gone', () => {
  const r = review();
  r.items[3] = { ...r.items[3], decision: 'remove', status: 'removed', removal: 'Removed the Stripe client and its keys in this PR.' };
  const files = { ...FILES, 'apps/api/src/runtime.ts': "const url = env['DATABASE_URL'];" };
  assert.deepEqual(checkReview(r, { read: read(files), live: live(files), exps, today: '2026-12-13' }), []);
});

test('an integration needs an experiments list, a real baseline and known experiment ids', () => {
  const r = review();
  delete r.items[3].experiments;
  r.items[3].baseline = 'n/a';
  const p = check(r);
  fails(p, /integration stripe: no experiments list/);
  fails(p, /integration stripe: no real baseline/);
  const s = review();
  s.items[2].experiments = ['Z-01'];
  fails(check(s), /integration bandit: experiment Z-01 is not in EXPERIMENTS.md/);
});

test('two-read-dates rule, fixed clock: not met after two past reads and not removed fails; met, or removed, passes', () => {
  const r = review();
  r.items[2].deployed = '2026-12-14';
  // Reads at 2027-02-08 (8 weeks) and 2027-03-08 (12 weeks).
  const on = (today, x = r) => check(x, { today, reviewDates: [today] });
  assert.deepEqual(on('2027-02-10'), [], 'one past read decides nothing yet');
  fails(on('2027-03-08'), /bandit: O-01 has had 2 read dates \(2027-02-08, 2027-03-08\) without beating its baseline/);
  const met = experiments(EXPERIMENTS.replace('| 8 weeks after deploy, once. Underpowered: read once more at 12 weeks | running', '| 8 weeks after deploy, once. Underpowered: read once more at 12 weeks | met'));
  assert.deepEqual(check(r, { today: '2027-03-08', reviewDates: ['2027-03-08'], exps: met }), []);
  const removed = review();
  removed.items[2] = { ...removed.items[2], deployed: '2026-12-14', decision: 'remove', status: 'pending', removal: 'Rotation stays; remove the bandit arm after the owner signs off.' };
  assert.deepEqual(on('2027-03-08', removed), []);
});

test('a relative read with no deploy date fails once its earliest possible first read is due', () => {
  // O-01 registered 2026-12-12; 8 weeks later is 2027-02-06.
  assert.deepEqual(check(review(), { today: '2027-02-05', reviewDates: ['2027-02-05'] }), []);
  fails(check(review(), { today: '2027-02-06', reviewDates: ['2027-02-06'] }), /O-01's first read may be due \(registered 2026-12-12\); record "deployed"/);
  const r = review();
  r.items[2].deployed = 'soon';
  fails(check(r), /deployed "soon" is not YYYY-MM-DD/);
});

test('cadence: a review over 31 days old fails; so does a read date passed more than 7 days with no review since', () => {
  fails(check(review(), { today: '2027-01-14', reviewDates: ['2026-12-13'] }), /more than 31 days old/);
  assert.equal(check(review(), { today: '2026-12-27', reviewDates: ['2026-12-13'] }).some((p) => /G-01 had a read date/.test(p)), false, 'inside the 7-day grace');
  fails(check(review(), { today: '2026-12-28', reviewDates: ['2026-12-13'] }), /G-01 had a read date on 2026-12-20 and no review since/);
  const r = review();
  r.date = '2026-12-21';
  assert.deepEqual(check(r, { today: '2026-12-28', reviewDates: ['2026-12-13', '2026-12-21'] }), []);
  fails(check(review(), { today: '2026-12-12', reviewDates: ['2026-12-13'] }), /dated after today/);
});

test('an empty review, a bad date, a doubled id and an unknown kind fail', () => {
  fails(check({ date: '2026-12-13', items: [] }), /the review has no items/);
  const r = review();
  r.date = 'yesterday';
  r.items[1].id = 'quad';
  r.items[1].kind = 'thing';
  const p = check(r, { reviewDates: ['2026-12-13'] });
  fails(p, /review date "yesterday"/);
  fails(p, /item quad is listed twice/);
  fails(p, /kind "thing"/);
});
