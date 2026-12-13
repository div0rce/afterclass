// The Cherry Meta gate (scripts/check-meta.mjs, ADR-0024): a good manifest and registers pass; a
// surface with no telemetry, a removed emitter, an unlisted page or card, a missing leakage source, and
// an opportunity with no real control or alternative explanation each fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, checkLeakage, checkOpportunities, checkSurfaces, code, placeholder, routeOf } from './check-meta.mjs';

const FILES = {
  'apps/web/src/app/layout.tsx': '<body>{children}<SurfaceView /></body>',
  'apps/web/src/platform/surface-view.tsx': "void api('POST', '/api/v1/views', { surface });",
  'packages/core/src/platform/surfaces.ts': "{ id: 'home', route: '/' },\n{ id: 'friends', route: '/friends' },\nexport const CARD_SURFACES = ['card.streak'];",
  'apps/web/src/platform/streak.tsx': '<section><SurfaceView id="card.streak" /></section>',
};
const read = (files) => (f) => files[f] ?? null;

const manifest = () => ({
  events: {
    page_view: {
      emit: [{ file: 'apps/web/src/app/layout.tsx', has: '<SurfaceView />' }, { file: 'apps/web/src/platform/surface-view.tsx', has: "'/api/v1/views'" }],
      per: [{ file: 'packages/core/src/platform/surfaces.ts', has: "{ id: '{id}', route: '{route}' }" }],
    },
    card_view: { emit: [], per: [{ file: '{file}', has: '<SurfaceView id="{id}" />' }] },
  },
  surfaces: [
    { id: 'home', kind: 'page', route: '/', file: 'apps/web/src/app/(platform)/page.tsx', events: ['page_view'] },
    { id: 'friends', kind: 'page', route: '/friends', file: 'apps/web/src/app/(platform)/friends/page.tsx', events: ['page_view'] },
    { id: 'card.streak', kind: 'card', component: 'StreakCard', file: 'apps/web/src/platform/streak.tsx', events: ['card_view'] },
  ],
  exempt: [{ component: 'EventCard', file: 'apps/web/src/platform/events.tsx', reason: 'One item in a list; the page counts itself.' }],
});
const scan = {
  pages: ['apps/web/src/app/(platform)/page.tsx', 'apps/web/src/app/(platform)/friends/page.tsx'],
  cards: [{ component: 'StreakCard', file: 'apps/web/src/platform/streak.tsx' }, { component: 'EventCard', file: 'apps/web/src/platform/events.tsx' }],
};
const surfaces = (m = manifest(), files = FILES, s = scan) => checkSurfaces(m, { read: read(files), ...s });

test('a complete manifest whose emitters are all in the code passes', () => {
  assert.deepEqual(surfaces(), []);
});

test('a surface in the manifest that emits no telemetry event fails', () => {
  const m = manifest();
  m.surfaces[1].events = [];
  assert.deepEqual(surfaces(m), ['surface friends emits no telemetry event']);
  delete m.surfaces[1].events;
  assert.deepEqual(surfaces(m), ['surface friends emits no telemetry event']);
});

test('telemetry removed from the code fails: the layout mount, the API call, a surface id, a card mount', () => {
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/app/layout.tsx': '<body>{children}</body>' }).join(), /event page_view: "<SurfaceView \/>" not found/);
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/platform/surface-view.tsx': 'export {}' }).join(), /\/api\/v1\/views/);
  assert.match(surfaces(manifest(), { ...FILES, 'packages/core/src/platform/surfaces.ts': "{ id: 'home', route: '/' }," }).join(), /surface friends, event page_view/);
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/platform/streak.tsx': '<section />' }).join(), /surface card.streak, event card_view/);
  // A mount left only in a comment holds nothing.
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/app/layout.tsx': '<body>{children}{/* <SurfaceView /> */}</body>' }).join(), /not found/);
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/platform/streak.tsx': '// <SurfaceView id="card.streak" />' }).join(), /card_view/);
});

test('an unknown event, a wrong route and a missing file fail', () => {
  const m = manifest();
  m.surfaces[0].events = ['page_veiw'];
  m.surfaces[1].route = '/friend';
  m.surfaces[2].file = 'apps/web/src/platform/gone.tsx';
  const p = surfaces(m, FILES, { ...scan, cards: [] });
  assert.ok(p.includes('surface home names unknown event page_veiw'));
  assert.ok(p.some((x) => x.includes('serves /friends, not /friend')));
  assert.ok(p.some((x) => x.includes('gone.tsx does not exist')));
});

test('a page or a card that ships but is in no surface and not exempt fails; an exemption needs a reason', () => {
  const extra = { pages: [...scan.pages, 'apps/web/src/app/(platform)/market/page.tsx'], cards: [...scan.cards, { component: 'BigCard', file: 'apps/web/src/platform/wardrobe.tsx' }] };
  assert.deepEqual(surfaces(manifest(), FILES, extra), [
    'page apps/web/src/app/(platform)/market/page.tsx is in no surface and not exempt',
    'card BigCard (apps/web/src/platform/wardrobe.tsx) is in no surface and not exempt',
  ]);
  const m = manifest();
  m.exempt[0].reason = 'TBD';
  assert.deepEqual(surfaces(m), ['exemption EventCard gives no reason']);
});

const leak = (source, i) => ({
  id: `L-${i + 1}`, source, leak: 'Visitors who never register.', detection: 'Funnel analysis per source.',
  evidence: 'Counted in apps/api/src/platform/growth.ts.', grade: 'E0', owner: 'Growth measurement', status: 'instrumented',
});
const exists = (f) => f === 'apps/api/src/platform/growth.ts';

test('the leakage register needs each of the 18 sources once, a grade, a status and evidence that exists', () => {
  const rows = SOURCES.map(leak);
  assert.equal(SOURCES.length, 18);
  assert.deepEqual(checkLeakage(rows, { exists }), []);
  assert.deepEqual(checkLeakage(rows.slice(1), { exists }), ['leakage source "Acquisition" has no row']);
  const bad = SOURCES.map(leak);
  bad[0] = { ...bad[0], grade: 'E9', status: 'fine', owner: 'none', evidence: 'See apps/api/src/platform/gone.ts:12.' };
  assert.deepEqual(checkLeakage(bad, { exists }), [
    'leakage L-1: owner is empty or a placeholder',
    'leakage L-1: grade "E9" is not E0-E5',
    `leakage L-1: status "fine" is not one of unmeasured, partial, instrumented, measured, out-of-scope`,
    'leakage L-1: evidence apps/api/src/platform/gone.ts:12 does not exist',
  ]);
});

const opp = (over = {}) => ({
  id: 'OPP-01', leaks: ['L-1'], finding: 'No page counted a signed-in view.', hypothesis: 'Views give later levers a denominator.',
  alternative: 'A view is a page load, not attention.', intervention: 'Count views per page.', control: 'Decisions stored per homepage view.',
  negative: 'One more request per page.', status: 'running', grade: 'E0', ...over,
});

test('an opportunity with a real control and alternative explanation passes', () => {
  assert.deepEqual(checkOpportunities([opp()], { leakIds: new Set(['L-1']) }), []);
});

test('an opportunity with no control fails', () => {
  const noControl = opp();
  delete noControl.control;
  assert.deepEqual(checkOpportunities([noControl]), ['opportunity OPP-01: control is empty or a placeholder']);
  assert.deepEqual(checkOpportunities([opp({ control: '' })]), ['opportunity OPP-01: control is empty or a placeholder']);
});

test('an opportunity with no alternative explanation fails', () => {
  const noAlt = opp();
  delete noAlt.alternative;
  assert.deepEqual(checkOpportunities([noAlt]), ['opportunity OPP-01: alternative is empty or a placeholder']);
});

test('a placeholder control or alternative fails', () => {
  for (const p of ['none', 'None.', 'TBD', 'n/a', 'N/A', 'todo', '-', '?', 'unknown', '   ', 'no control']) {
    assert.deepEqual(
      checkOpportunities([opp({ control: p, alternative: p })]),
      ['opportunity OPP-01: alternative is empty or a placeholder', 'opportunity OPP-01: control is empty or a placeholder'],
      p,
    );
  }
});

test('an opportunity needs a known status, a grade and known leakage rows, and an empty register fails', () => {
  assert.deepEqual(checkOpportunities([opp({ status: 'done', grade: 'A', leaks: ['L-99'] })], { leakIds: new Set(['L-1']) }), [
    'opportunity OPP-01: status "done" is not one of open, registered, running, blocked, kept, removed, disproven',
    'opportunity OPP-01: grade "A" is not E0-E5',
    'opportunity OPP-01: unknown leakage row L-99',
  ]);
  assert.deepEqual(checkOpportunities([]), ['the opportunity register has no rows']);
});

test('helpers: placeholders, comment stripping and page routes', () => {
  assert.equal(placeholder('The I-01 baseline policy.'), false);
  assert.equal(placeholder('tbd'), true);
  assert.equal(code("a // b\nc /* d */ e {/* f */} 'https://x'"), "a \nc  e  'https://x'");
  assert.equal(routeOf('apps/web/src/app/(platform)/page.tsx'), '/');
  assert.equal(routeOf('apps/web/src/app/(platform)/u/[handle]/page.tsx'), '/u/[handle]');
  assert.equal(routeOf('apps/web/src/app/archives/[term]/replay/page.tsx'), '/archives/[term]/replay');
});
