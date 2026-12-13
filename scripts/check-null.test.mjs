// The Cherry Null gate (scripts/check-null.mjs, ADR-0025): a complete, justified, fresh review passes;
// each failure mode fails, and the two-read-dates rule is judged on a fixed clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beaten, checkReview, experiments, readDates, sources } from './check-null.mjs';

const EXPERIMENTS = `# Experiments

## Register

| id | Hypothesis | Metric | Method | Read | Status | Grade |
|---|---|---|---|---|---|---|
| G-01 | Baseline. | Funnel. No threshold. | Passive. | 2026-12-20 (first D7), 2027-01-12, then every 4 weeks | running from this PR's deploy | E2 |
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
  'apps/api/package.json': '{}',
  'apps/ops-mcp/package.json': '{}',
  'apps/ops-mcp/src/index.ts': "const ops = process.env['OPS_DATABASE_URL'];",
  'apps/web/src/app/opengraph-image.tsx': 'export default function Image() {}',
  'apps/web/src/app/page.tsx': 'export default function Page() {}',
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
      covers: { surfaces: ['canvas'], modules: ['makePixelRoutes'], env: ['DATABASE_URL'], apps: ['api'], rules: ['frenzy', 'rally'] },
    },
    {
      id: 'card', kind: 'feature', decision: 'test', because: 'G-01 reads the baseline before any change.',
      evidence: [{ experiment: 'G-01' }], covers: { surfaces: ['home'], modules: ['makeNextRoutes'], metadata: ['opengraph-image.tsx'] },
      experiments: ['G-01'],
    },
    {
      id: 'bandit', kind: 'integration', decision: 'test', because: 'O-01 has not read yet; the owner rule decides then.',
      evidence: [{ experiment: 'O-01' }], covers: { repos: ['adaptive-mobs'] },
      experiments: ['O-01'], baseline: 'Fixed rotation, the control arm.', deployed: null,
    },
    {
      id: 'stripe', kind: 'integration', decision: 'do_nothing', because: 'The payment rail for the paid surfaces.',
      evidence: [{ file: 'docs/ADR.md', has: 'decision' }], covers: { env: ['STRIPE_SECRET_KEY'] },
      experiments: [], baseline: 'No experiment: a dependency, the alternative is no paid product.', deployed: null,
    },
    {
      id: 'ops', kind: 'feature', decision: 'do_nothing', because: 'The read-only ops view the owner queries.',
      evidence: [{ file: 'docs/ADR.md', has: 'written' }], covers: { apps: ['ops-mcp'], env: ['OPS_DATABASE_URL'] },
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
  assert.deepEqual([...s.env].sort(), ['DATABASE_URL', 'OPS_DATABASE_URL', 'STRIPE_SECRET_KEY']);
  assert.deepEqual([...s.apps].sort(), ['api', 'ops-mcp']);
  assert.deepEqual([...s.metadata], ['opengraph-image.tsx']);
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
  fails(check(s), /item bandit: experiment Z-01 is not in EXPERIMENTS.md/);
});

test('two-read-dates rule, fixed clock: not met after two past reads and not removed fails; met, or removed, passes', () => {
  const r = review();
  r.items[2].deployed = '2026-12-14';
  // Reads at 2027-02-08 (8 weeks) and 2027-03-08 (12 weeks).
  const on = (today, x = r, opts = {}) => check({ ...x, date: today }, { today, reviewDates: [today], ...opts });
  assert.deepEqual(on('2027-02-10'), [], 'one past read decides nothing yet');
  fails(on('2027-03-08'), /item bandit: O-01 has had 2 read dates \(2027-02-08, 2027-03-08\) without beating its baseline/);
  const met = experiments(EXPERIMENTS.replace('| 8 weeks after deploy, once. Underpowered: read once more at 12 weeks | running from this PR\'s deploy |', '| 8 weeks after deploy, once. Underpowered: read once more at 12 weeks | met (2027-03-08) |'));
  assert.deepEqual(on('2027-03-08', r, { exps: met }), []);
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

test('the kind and the experiments list do not exempt an item from the null rule', () => {
  // Deployed 2026-10-01: O-01 read on 2026-11-26 (8 weeks) and 2026-12-24 (12 weeks), not met.
  const on = (r, today = '2027-01-01') => check({ ...r, date: today }, { today, reviewDates: [today] });
  const r = review();
  r.items[2].deployed = '2026-10-01';
  fails(on(r), /item bandit: O-01 has had 2 read dates/);
  const feature = review();
  feature.items[2] = { ...feature.items[2], kind: 'feature', deployed: '2026-10-01' };
  const p = on(feature);
  fails(p, /item bandit covers a portfolio repo, so it is an integration/);
  fails(p, /item bandit: O-01 has had 2 read dates/);
  const unlisted = review();
  unlisted.items[2] = { ...unlisted.items[2], experiments: [], deployed: '2026-10-01' };
  fails(on(unlisted), /item bandit: evidence cites O-01, so its experiments list names it/);
  // A feature with no repo is held by the experiment's threshold, not its kind.
  const pulse = review();
  pulse.items[1] = { ...pulse.items[1], evidence: [{ experiment: 'O-01' }], experiments: ['O-01'], deployed: '2026-10-01' };
  pulse.items[2] = { ...pulse.items[2], experiments: [], evidence: [{ file: 'docs/ADR.md', has: 'decision' }] };
  fails(on(pulse), /item card: O-01 has had 2 read dates/);
  // A baseline with "No threshold" has nothing to beat: its reads never remove the feature.
  const base = review();
  base.date = '2027-03-01';
  assert.deepEqual(check(base, { today: '2027-03-01', reviewDates: ['2027-03-01'] }).filter((x) => /G-01 has had/.test(x)), []);
});

test('a feature with a relative read needs its deploy date too, and its reads drive the cadence', () => {
  const r = review();
  r.items[1] = { ...r.items[1], evidence: [{ experiment: 'O-01' }], experiments: ['O-01'], deployed: null };
  r.items[2] = { ...r.items[2], experiments: [], evidence: [{ file: 'docs/ADR.md', has: 'decision' }] };
  fails(check(r, { today: '2027-02-06', reviewDates: ['2027-02-06'] }), /item card: O-01's first read may be due/);
  r.items[1].deployed = '2026-12-13';
  // First read 2027-02-07; a review dated 2027-02-01 is stale for it 8 days later.
  fails(check({ ...r, date: '2027-02-01' }, { today: '2027-02-15', reviewDates: ['2027-02-01'] }), /O-01 had a read date on 2027-02-07 and no review since/);
  // Two items list O-01: each one's deploy date counts, not just the first item's.
  const two = review();
  two.items[1].experiments = ['G-01', 'O-01'];
  two.items[2].deployed = '2026-12-13';
  fails(check({ ...two, date: '2027-02-01' }, { today: '2027-02-15', reviewDates: ['2027-02-01'] }), /O-01 had a read date on 2027-02-07 and no review since/);
});

test('deployed must fall between the registration and the review date', () => {
  const r = review();
  r.items[2].deployed = '2099-01-01';
  fails(check(r), /item bandit: deployed 2099-01-01 is after the review date 2026-12-13/);
  r.items[2].deployed = '2026-12-01';
  fails(check(r), /item bandit: deployed 2026-12-01 is before O-01 was registered \(2026-12-12\)/);
  r.items[2].deployed = '2026-12-12';
  assert.deepEqual(check(r), []);
});

test('met is the whole Status cell, not its first word', () => {
  for (const status of ['met', 'Met.', 'kept', 'met (2027-02-06)']) assert.equal(beaten({ status }), true, status);
  for (const status of ['met? no, not met', 'kept running', 'met, then not met', 'not met', 'underpowered (2027-02-06)']) assert.equal(beaten({ status }), false, status);
});

test('evidence must say what it shows: no empty snippet, no path outside the repo, one pointer with a snippet or experiment', () => {
  const cases = [
    [[{ file: 'docs/ADR.md', has: '' }], /docs\/ADR.md has an empty snippet/],
    [[{ file: '../../etc/hosts', has: 'x' }], /is outside the repo/],
    [[{ file: '/etc/hosts', has: 'x' }], /is outside the repo/],
    [[{ file: 'docs/ADR.md' }], /no evidence pointer says what it shows/],
  ];
  for (const [evidence, re] of cases) {
    const r = review();
    r.items[0].evidence = evidence;
    fails(check(r), re);
  }
});

test('every app and every link-preview or icon route is a live source', () => {
  const r = review();
  r.items[4].covers.apps = [];
  fails(check(r), /apps ops-mcp is live and in no item/);
  const s = review();
  s.items[1].covers.metadata = [];
  fails(check(s), /metadata opengraph-image.tsx is live and in no item/);
  const t = review();
  t.items[4].covers.env = [];
  fails(check(t), /env OPS_DATABASE_URL is live and in no item/);
});

test('a scheduled workflow runs the gate, so staleness fails without a push', async () => {
  const { readFileSync } = await import('node:fs');
  const wf = readFileSync(new URL('../.github/workflows/cherry-null.yml', import.meta.url), 'utf8');
  assert.match(wf, /^on:\n\s+schedule:\n\s+- cron: "[^"]+"/m);
  assert.match(wf, /run: node scripts\/check-null\.mjs/);
});
