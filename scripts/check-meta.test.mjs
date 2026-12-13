// The Cherry Meta gate (scripts/check-meta.mjs, ADR-0024): a good manifest and registers pass; a
// surface with no telemetry, a removed emitter, an unlisted page or card, a missing leakage source, and
// an opportunity with no real control or alternative explanation each fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, cardsIn, checkLeakage, checkOpportunities, checkSurfaces, code, live, placeholder, routeOf } from './check-meta.mjs';

const FILES = {
  'apps/web/src/app/layout.tsx': '<body>{children}<SurfaceView /></body>',
  'apps/web/src/platform/surface-view.tsx': "void api('POST', '/api/v1/views', { surface });",
  'packages/core/src/platform/surfaces.ts': "{ id: 'home', route: '/' },\n{ id: 'friends', route: '/friends' },\nexport const CARD_SURFACES = ['card.streak'];",
  'apps/web/src/platform/streak.tsx': 'export function StreakCard() { return <section><SurfaceView id="card.streak" /></section>; }',
  'apps/web/src/platform/events.tsx': 'export function EventCard() { return null; }',
  'apps/api/src/platform/mail.ts': "await send(email('rival'));\nrepo.rivals.claim({",
};
const read = (files) => (f) => files[f] ?? null;

const manifest = () => ({
  events: {
    page_view: {
      emit: [{ file: 'apps/web/src/app/layout.tsx', has: '<SurfaceView />' }, { file: 'apps/web/src/platform/surface-view.tsx', has: "'/api/v1/views'" }],
      per: [{ file: 'packages/core/src/platform/surfaces.ts', has: "{ id: '{id}', route: '{route}' }" }],
    },
    card_view: { emit: [], per: [{ file: '{file}', has: '<SurfaceView id="{id}" />' }] },
    rival_notice: { emit: [{ file: 'apps/api/src/platform/mail.ts', has: 'repo.rivals.claim({' }] },
  },
  surfaces: [
    { id: 'home', kind: 'page', route: '/', file: 'apps/web/src/app/(platform)/page.tsx', events: ['page_view'] },
    { id: 'friends', kind: 'page', route: '/friends', file: 'apps/web/src/app/(platform)/friends/page.tsx', events: ['page_view'] },
    { id: 'card.streak', kind: 'card', component: 'StreakCard', file: 'apps/web/src/platform/streak.tsx', events: ['card_view'] },
    { id: 'email.rival', kind: 'email', events: ['rival_notice'], evidence: [{ file: 'apps/api/src/platform/mail.ts', has: "send(email('rival'))" }] },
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
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/platform/streak.tsx': 'export function StreakCard() { return <section />; }' }).join(), /surface card.streak, event card_view/);
  // A mount left only in a comment holds nothing.
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/app/layout.tsx': '<body>{children}{/* <SurfaceView /> */}</body>' }).join(), /not found/);
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/platform/streak.tsx': 'export function StreakCard() {}\n// <SurfaceView id="card.streak" />' }).join(), /card_view/);
});

test('every surface needs a proof of its own: naming an event another surface emits is not enough', () => {
  const m = manifest();
  // /policy dropped from the core list and switched to an event with no per-surface check.
  m.surfaces[1].events = ['rival_notice'];
  assert.deepEqual(surfaces(m), ['surface friends has no proof of its own: name an event with a per-surface check or give its own evidence']);
  const ghost = manifest();
  ghost.surfaces.push({ id: 'email.ghost', kind: 'email', events: ['rival_notice'] });
  assert.deepEqual(surfaces(ghost), ['surface email.ghost has no proof of its own: name an event with a per-surface check or give its own evidence']);
  const gone = manifest();
  gone.surfaces[3].evidence[0].has = "send(email('weekly'))";
  assert.match(surfaces(gone).join(), /surface email.rival: "send\(email\('weekly'\)\)" not found/);
});

test('a page file is only covered as kind "page", checked by route and core id', () => {
  const m = manifest();
  m.surfaces[1] = { id: 'friends', kind: 'panel', component: 'Friends', file: 'apps/web/src/app/(platform)/friends/page.tsx', events: ['rival_notice'], evidence: [{ file: 'apps/api/src/platform/mail.ts', has: 'repo.rivals.claim({' }] };
  const p = surfaces(m, { ...FILES, 'apps/web/src/app/(platform)/friends/page.tsx': 'export function Friends() {}' });
  assert.ok(p.some((x) => x.includes('surface friends: a page file is kind "page"')), p.join('\n'));
  assert.ok(p.includes('page apps/web/src/app/(platform)/friends/page.tsx is in no surface and not exempt'), p.join('\n'));
  const notPage = manifest();
  notPage.surfaces[0].file = 'apps/web/src/platform/home.tsx';
  assert.match(surfaces(notPage).join(), /surface home: a page file is kind "page"/);
});

test('proof must be live shipped code: not a doc, a test, a string or behind false &&', () => {
  const at = (file) => {
    const m = manifest();
    m.events.page_view.emit[1].file = file;
    return surfaces(m, { ...FILES, [file]: "void api('POST', '/api/v1/views', { surface });" }).join();
  };
  assert.match(at('docs/META.md'), /docs\/META.md is not shipped code/);
  assert.match(at('apps/web/src/platform/surface-view.test.tsx'), /is not shipped code/);
  assert.match(at('apps/web/src/__tests__/views.tsx'), /is not shipped code/);
  const layout = (text) => surfaces(manifest(), { ...FILES, 'apps/web/src/app/layout.tsx': text }).join();
  assert.match(layout('<body>{children}{false && <SurfaceView />}</body>'), /"<SurfaceView \/>" not found in live code/);
  assert.match(layout('<body>{children}{null && (<SurfaceView />)}</body>'), /not found in live code/);
  assert.match(layout('if (false) {\n <SurfaceView />'), /not found in live code/);
  assert.match(layout("<body>{children}</body>\nexport const doc = '<SurfaceView />';"), /not found in live code/);
  const streak = 'export function StreakCard() { return null; }\nexport const doc = `<SurfaceView id="card.streak" />`;';
  assert.match(surfaces(manifest(), { ...FILES, 'apps/web/src/platform/streak.tsx': streak }).join(), /surface card.streak, event card_view/);
  // A snippet that opens a template string, or sits after a live &&, still holds.
  assert.equal(live("api<X>('POST', `/api/v1/slots/${slot}`, {})", "api<X>('POST', `/api/v1/slots/${slot}`"), true);
  assert.equal(live('{signedIn && <SurfaceView />}', '<SurfaceView />'), true);
});

test('a listed or exempt component must exist in its file', () => {
  const m = manifest();
  m.exempt[0].component = 'GoneCard';
  m.surfaces[2].component = 'OldStreakCard';
  const p = surfaces(m, FILES, { ...scan, cards: [scan.cards[0]] });
  assert.ok(p.includes('exemption GoneCard: apps/web/src/platform/events.tsx declares no such component'), p.join('\n'));
  assert.ok(p.some((x) => x.startsWith('surface card.streak: apps/web/src/platform/streak.tsx declares no component OldStreakCard')), p.join('\n'));
});

test('cards are found in every export form', () => {
  const text = 'export async function PromoCard() {}\nexport default function RivalCard() {}\nexport const ShopCard = () => null;\nexport function PlainCard() {}\nfunction LocalCard() {}\n// export function OldCard() {}';
  assert.deepEqual(cardsIn(text, 'f.tsx').map((c) => c.component), ['PromoCard', 'RivalCard', 'ShopCard', 'PlainCard']);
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
const readRepo = (f) => ({ 'apps/api/src/platform/growth.ts': "count(day, '', 'visit', key);" })[f] ?? null;
const exists = readRepo;

test('the leakage register needs each of the 18 sources once, a grade, a status and evidence that exists', () => {
  const rows = SOURCES.map(leak);
  assert.equal(SOURCES.length, 18);
  assert.deepEqual(checkLeakage(rows, { read: exists }), []);
  assert.deepEqual(checkLeakage(rows.slice(1), { read: exists }), ['leakage source "Acquisition" has no row']);
  const bad = SOURCES.map(leak);
  bad[0] = { ...bad[0], grade: 'E9', status: 'fine', owner: 'none', evidence: 'See apps/api/src/platform/gone.ts and apps/api/src/platform/growth.ts:12.' };
  assert.deepEqual(checkLeakage(bad, { read: exists }), [
    'leakage L-1: owner is empty or a placeholder',
    'leakage L-1: grade "E9" is not E0-E5',
    `leakage L-1: status "fine" is not one of unmeasured, partial, instrumented, measured, out-of-scope`,
    'leakage L-1: evidence apps/api/src/platform/gone.ts does not exist',
    'leakage L-1: evidence apps/api/src/platform/growth.ts:12 cites a line number; give a snippet in "cites"',
  ]);
});

test('a leakage citation is a snippet that must be in the file, comments included', () => {
  const rows = SOURCES.map(leak);
  rows[0].cites = [{ file: 'apps/api/src/platform/growth.ts', has: "'visit'" }];
  assert.deepEqual(checkLeakage(rows, { read: exists }), []);
  rows[0].cites = [{ file: 'apps/api/src/platform/growth.ts', has: "'share'" }];
  assert.deepEqual(checkLeakage(rows, { read: exists }), [`leakage L-1: cited "'share'" not found in apps/api/src/platform/growth.ts`]);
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
  for (const p of [
    'none', 'None.', 'TBD', 'n/a', 'N/A', 'todo', '-', '?', 'unknown', '   ', 'no control', '--------------',
    // Long enough to pass a length test, still saying nothing.
    'Not applicable', 'To be determined', 'Not applicable here', 'none (TBD later)', 'No control yet', 'TBD TBD TBD TBD', 'None for now, see later',
  ]) {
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
  // Real text that happens to use the words stays real.
  assert.equal(placeholder('Evidence gaps: levers with no control.'), false);
  assert.equal(placeholder('Players who had none of it before the change.'), false);
  assert.equal(code("a // b\nc /* d */ e {/* f */} 'https://x'"), "a \nc  e  'https://x'");
  assert.equal(routeOf('apps/web/src/app/(platform)/page.tsx'), '/');
  assert.equal(routeOf('apps/web/src/app/(platform)/u/[handle]/page.tsx'), '/u/[handle]');
  assert.equal(routeOf('apps/web/src/app/archives/[term]/replay/page.tsx'), '/archives/[term]/replay');
});
