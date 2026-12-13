// Afterclass — Cherry Meta gate (docs/adr/0024-cherry-meta-v0.md, docs/META.md). Three files under
// docs/meta/ are checked against the code:
//
//   surfaces.json       every page under apps/web/src/app and every exported `*Card` component is a
//                       surface or is exempt with a reason, and every surface names at least one
//                       telemetry event whose emitting code is still there (each event's `emit` and
//                       `per` snippets, and a surface's own `evidence`, must appear in the named file).
//                       Each surface carries a proof of its own: an event `per` snippet filled with its
//                       id, or its own `evidence`, so naming an event some other surface emits is not
//                       enough. A page file is always `kind: "page"`, checked by route and core id.
//                       Proof lives in shipped code: apps/ or packages/, no test files, not inside a
//                       string literal, not behind a constant `false &&`.
//   leakage.json        the 18 leakage sources of the plan, each with where value leaks, evidence, a
//                       FIRST evidence grade, an owner and a status. Evidence cites files; a precise
//                       anchor is a `cites` snippet, never a line number, which goes stale silently.
//   opportunities.json  each row has a finding, hypothesis, alternative explanation, intervention,
//                       control, negative effects, status and grade; none of them empty or a placeholder.
//
// ponytail: snippets are plain substrings of the source with comments removed, not an AST walk. A
// renamed call, a deleted mount, a mount kept only in a string or behind a literal `false &&` fails;
// a call kept but never reached for a subtler reason does not. The unit and integration tests hold
// that part; an AST reachability pass is the upgrade if a dodge like that ever lands.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GRADES = ['E0', 'E1', 'E2', 'E3', 'E4', 'E5'];
/** The 18 sources, as named in the plan (afterclass-ops plan/vision-gap.md, turn 124). */
export const SOURCES = [
  'Acquisition', 'Onboarding', 'Attention', 'Gameplay', 'Spectatorship', 'Advertising', 'Subscriptions', 'Commerce', 'Checkout',
  'Pricing', 'Sponsorships', 'Creators', 'Referrals', 'Retention', 'Infrastructure', 'Engineering', 'Experimentation', 'Portfolio',
];
export const LEAK_STATUS = ['unmeasured', 'partial', 'instrumented', 'measured', 'out-of-scope'];
export const OPP_STATUS = ['open', 'registered', 'running', 'blocked', 'kept', 'removed', 'disproven'];
export const OPP_FIELDS = ['finding', 'hypothesis', 'alternative', 'intervention', 'control', 'negative', 'status', 'grade'];
const LEAK_FIELDS = ['leak', 'detection', 'evidence', 'owner'];

/**
 * A value that says nothing: empty, too short, a stand-in anywhere in it ("TBD", "n/a", "not
 * applicable", "to be determined"), or one that opens by saying there is none ("none yet", "no control").
 */
export function placeholder(value) {
  if (typeof value !== 'string') return true;
  const v = value.trim();
  return (
    v.length < 12 ||
    /\b(tbd|tba|todo|fixme|xxx|n\/a|not applicable|to be (determined|decided|confirmed)|see above)/i.test(v) ||
    /^(?:(?:none|nothing|unknown|pending|null|nil|same|n\/?a|no (?:control|alternative|explanation|reason)s?)\b|[-—?.\s]*$)/i.test(v)
  );
}

/** Source text with comments taken out, so a snippet quoted in a comment holds nothing. */
export function code(text) {
  return text.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Where a string literal sits in source text, as [start, end) pairs. Quoted strings stay on one line. */
function stringRanges(text) {
  return [...text.matchAll(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)].map((m) => [m.index, m.index + m[0].length]);
}
const DEAD = /(?:\b(?:false|null|undefined|0)|''|"")\s*&&\s*[({]?\s*$|\bif\s*\(\s*(?:false|null|undefined|0)\s*\)\s*\{?\s*$/;

/** Whether `snippet` is in live code: outside comments, not inside a string literal, not behind a literal `false &&`. */
export function live(text, snippet) {
  const src = code(text);
  const strings = stringRanges(src);
  for (let i = src.indexOf(snippet); i !== -1; i = src.indexOf(snippet, i + 1)) {
    if (strings.some(([a, b]) => a < i && i < b)) continue;
    if (DEAD.test(src.slice(Math.max(0, i - 60), i))) continue;
    return true;
  }
  return false;
}

/** A file that can hold proof: shipped source under apps/ or packages/, not a test. */
export const shipped = (file) => /^(apps|packages)\//.test(file) && !/(\.(test|spec)\.\w+$|\/__tests__\/|\/test\/)/.test(file);

/** A Next page file under apps/web/src/app. */
export const isPage = (file) => typeof file === 'string' && /^apps\/web\/src\/app\/(.*\/)?page\.(tsx|ts|jsx|js|mdx)$/.test(file);

/** The route a page file serves: route groups `(x)` dropped, `page.tsx` off. */
export function routeOf(file) {
  const parts = file.replace(/^apps\/web\/src\/app\/?/, '').split('/').slice(0, -1).filter((p) => !/^\(.*\)$/.test(p));
  return `/${parts.join('/')}`;
}

const fill = (s, surface) => s.replace(/\{(\w+)\}/g, (m, k) => (typeof surface[k] === 'string' ? surface[k] : m));

/**
 * Problems with a surface manifest. `read(file)` returns a file's text or null; `pages` lists every
 * page file under apps/web/src/app; `cards` lists every exported `*Card` component as `{ component, file }`.
 */
export function checkSurfaces(manifest, { read, pages, cards }) {
  const problems = [];
  const events = manifest.events ?? {};
  const surfaces = manifest.surfaces ?? [];
  const exempt = manifest.exempt ?? [];
  const has = (file, snippet, why) => {
    if (!shipped(file)) return problems.push(`${why}: ${file} is not shipped code (apps/ or packages/, no tests)`);
    const text = read(file);
    if (text === null) problems.push(`${why}: ${file} does not exist`);
    else if (!live(text, snippet)) problems.push(`${why}: "${snippet}" not found in live code in ${file}`);
  };
  const declares = (file, component) => {
    const text = read(file);
    return text !== null && new RegExp(`\\b(function|const|class)\\s+${component}\\b`).test(code(text));
  };

  for (const e of exempt) {
    if (placeholder(e.reason)) problems.push(`exemption ${e.component ?? e.file} gives no reason`);
    if (e.component && !declares(e.file, e.component)) problems.push(`exemption ${e.component}: ${e.file} declares no such component`);
  }
  const ids = new Set();
  for (const s of surfaces) {
    if (ids.has(s.id)) problems.push(`surface ${s.id} is listed twice`);
    ids.add(s.id);
    if (!Array.isArray(s.events) || s.events.length === 0) {
      problems.push(`surface ${s.id} emits no telemetry event`);
      continue;
    }
    if (isPage(s.file) !== (s.kind === 'page')) problems.push(`surface ${s.id}: a page file is kind "page" and a page is a page file (${s.kind}, ${s.file ?? 'no file'})`);
    if (s.kind === 'page' && s.file && routeOf(s.file) !== s.route) problems.push(`surface ${s.id}: ${s.file} serves ${routeOf(s.file)}, not ${s.route}`);
    if (s.component && s.file && !declares(s.file, s.component)) problems.push(`surface ${s.id}: ${s.file} declares no component ${s.component}`);
    let own = (s.evidence ?? []).length > 0;
    for (const name of s.events) {
      const e = events[name];
      if (!e) {
        problems.push(`surface ${s.id} names unknown event ${name}`);
        continue;
      }
      if ((e.per ?? []).length) own = true;
      for (const p of e.per ?? []) has(fill(p.file, s), fill(p.has, s), `surface ${s.id}, event ${name}`);
    }
    if (!own) problems.push(`surface ${s.id} has no proof of its own: name an event with a per-surface check or give its own evidence`);
    for (const p of s.evidence ?? []) has(p.file, p.has, `surface ${s.id}`);
  }
  for (const [name, e] of Object.entries(events)) {
    if (!(e.emit ?? []).length && !(e.per ?? []).length) problems.push(`event ${name} names no code that emits it`);
    for (const p of e.emit ?? []) has(p.file, p.has, `event ${name}`);
  }

  // A page is covered only by a page surface, so a page listed as a panel or email is not.
  const covered = (file, component) =>
    surfaces.some((s) => s.file === file && (component === undefined ? s.kind === 'page' : s.component === component)) ||
    exempt.some((e) => e.file === file && (component === undefined ? e.component === undefined : e.component === component));
  for (const file of pages) if (!covered(file)) problems.push(`page ${file} is in no surface and not exempt`);
  for (const c of cards) if (!covered(c.file, c.component)) problems.push(`card ${c.component} (${c.file}) is in no surface and not exempt`);
  return problems;
}

/** Problems with the leakage register. `read(path)` returns a repo file's text or null. */
export function checkLeakage(rows, { read }) {
  const problems = [];
  const seen = rows.map((r) => r.source);
  for (const s of SOURCES) if (!seen.includes(s)) problems.push(`leakage source "${s}" has no row`);
  for (const s of seen) if (!SOURCES.includes(s)) problems.push(`leakage source "${s}" is not one of the plan's 18`);
  if (new Set(seen).size !== seen.length) problems.push('a leakage source is listed twice');
  for (const r of rows) {
    for (const f of LEAK_FIELDS) if (placeholder(r[f])) problems.push(`leakage ${r.id ?? r.source}: ${f} is empty or a placeholder`);
    if (!GRADES.includes(r.grade)) problems.push(`leakage ${r.id ?? r.source}: grade "${r.grade}" is not E0-E5`);
    if (!LEAK_STATUS.includes(r.status)) problems.push(`leakage ${r.id ?? r.source}: status "${r.status}" is not one of ${LEAK_STATUS.join(', ')}`);
    for (const [, file, line] of String(r.evidence ?? '').matchAll(/\b((?:apps|packages|docs|scripts|deploy)\/[\w./()[\]-]+\.\w+)(?::(\d+))?/g)) {
      if (line) problems.push(`leakage ${r.id ?? r.source}: evidence ${file}:${line} cites a line number; give a snippet in "cites"`);
      else if (read(file) === null) problems.push(`leakage ${r.id ?? r.source}: evidence ${file} does not exist`);
    }
    // A citation is a snippet of the file as written, comments included: it anchors a claim, not telemetry.
    for (const c of r.cites ?? []) {
      const text = read(c.file);
      if (text === null || !text.includes(c.has)) problems.push(`leakage ${r.id ?? r.source}: cited "${c.has}" not found in ${c.file}`);
    }
  }
  return problems;
}

/** Problems with the opportunity register: every row names a control and an alternative explanation. */
export function checkOpportunities(rows, { leakIds = null } = {}) {
  const problems = [];
  if (rows.length === 0) problems.push('the opportunity register has no rows');
  const ids = new Set();
  for (const r of rows) {
    const id = r.id ?? '(no id)';
    if (ids.has(id)) problems.push(`opportunity ${id} is listed twice`);
    ids.add(id);
    for (const f of OPP_FIELDS) {
      if (f === 'grade' || f === 'status') continue;
      if (placeholder(r[f])) problems.push(`opportunity ${id}: ${f} is empty or a placeholder`);
    }
    if (!OPP_STATUS.includes(r.status)) problems.push(`opportunity ${id}: status "${r.status}" is not one of ${OPP_STATUS.join(', ')}`);
    if (!GRADES.includes(r.grade)) problems.push(`opportunity ${id}: grade "${r.grade}" is not E0-E5`);
    if (leakIds) for (const l of r.leaks ?? []) if (!leakIds.has(l)) problems.push(`opportunity ${id}: unknown leakage row ${l}`);
  }
  return problems;
}

/** Exported `*Card` components in a file, in any export form: function, async, default or const. */
export function cardsIn(text, file) {
  const re = /export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*|(?:const|let|var|class)\s+)([A-Z]\w*Card)\b/g;
  return [...code(text).matchAll(re)].map((m) => ({ component: m[1], file }));
}

/** Every page file and every exported `*Card` component under apps/web/src. */
function scan(root) {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const all = walk(path.join(root, 'apps/web/src')).filter((f) => /\.[jt]sx?$/.test(f) && !/\.test\.[jt]sx?$/.test(f));
  const pages = walk(path.join(root, 'apps/web/src/app')).map(rel).filter(isPage);
  return { pages, cards: all.flatMap((f) => cardsIn(readFileSync(f, 'utf8'), rel(f))) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const json = (f) => JSON.parse(readFileSync(path.join(root, 'docs/meta', f), 'utf8'));
  const read = (f) => (existsSync(path.join(root, f)) ? readFileSync(path.join(root, f), 'utf8') : null);
  const manifest = json('surfaces.json');
  const leakage = json('leakage.json').rows;
  const opportunities = json('opportunities.json').rows;
  const problems = [
    ...checkSurfaces(manifest, { read, ...scan(root) }),
    ...checkLeakage(leakage, { read }),
    ...checkOpportunities(opportunities, { leakIds: new Set(leakage.map((r) => r.id)) }),
  ];
  if (problems.length) {
    console.error(`check-meta: ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`check-meta: ${manifest.surfaces.length} surfaces (${manifest.exempt.length} exempt), ${Object.keys(manifest.events).length} events, ${leakage.length} leakage sources, ${opportunities.length} opportunities, all hold.`);
}
