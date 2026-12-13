// Afterclass — Cherry Meta gate (docs/adr/0024-cherry-meta-v0.md, docs/META.md). Three files under
// docs/meta/ are checked against the code:
//
//   surfaces.json       every page under apps/web/src/app and every exported `*Card` component is a
//                       surface or is exempt with a reason, and every surface names at least one
//                       telemetry event whose emitting code is still there (each event's `emit` and
//                       `per` snippets, and a surface's own `evidence`, must appear in the named file).
//   leakage.json        the 18 leakage sources of the plan, each with where value leaks, evidence, a
//                       FIRST evidence grade, an owner and a status.
//   opportunities.json  each row has a finding, hypothesis, alternative explanation, intervention,
//                       control, negative effects, status and grade; none of them empty or a placeholder.
//
// ponytail: snippets are plain substrings of the source with comments removed, not an AST walk. A
// renamed call or a deleted mount fails; a call kept but never reached does not. Tests hold that part.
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

/** A value that says nothing: empty, too short, or a stand-in like "none", "TBD" or "n/a". */
export function placeholder(value) {
  if (typeof value !== 'string') return true;
  const v = value.trim().replace(/[.!]+$/, '');
  return v.length < 12 || /^(none|n\/?a|tbd|tba|todo|unknown|pending|null|nil|-+|—|\?+|\.\.\.|same|see above|no control|nothing)$/i.test(v);
}

/** Source text with comments taken out, so a snippet quoted in a comment holds nothing. */
export function code(text) {
  return text.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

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
    const text = read(file);
    if (text === null) problems.push(`${why}: ${file} does not exist`);
    else if (!code(text).includes(snippet)) problems.push(`${why}: "${snippet}" not found in ${file}`);
  };

  for (const e of exempt) if (placeholder(e.reason)) problems.push(`exemption ${e.component ?? e.file} gives no reason`);
  const ids = new Set();
  for (const s of surfaces) {
    if (ids.has(s.id)) problems.push(`surface ${s.id} is listed twice`);
    ids.add(s.id);
    if (!Array.isArray(s.events) || s.events.length === 0) {
      problems.push(`surface ${s.id} emits no telemetry event`);
      continue;
    }
    if (s.kind === 'page' && s.file && routeOf(s.file) !== s.route) problems.push(`surface ${s.id}: ${s.file} serves ${routeOf(s.file)}, not ${s.route}`);
    for (const name of s.events) {
      const e = events[name];
      if (!e) {
        problems.push(`surface ${s.id} names unknown event ${name}`);
        continue;
      }
      for (const p of e.per ?? []) has(fill(p.file, s), fill(p.has, s), `surface ${s.id}, event ${name}`);
    }
    for (const p of s.evidence ?? []) has(p.file, p.has, `surface ${s.id}`);
  }
  for (const [name, e] of Object.entries(events)) {
    if (!(e.emit ?? []).length && !(e.per ?? []).length) problems.push(`event ${name} names no code that emits it`);
    for (const p of e.emit ?? []) has(p.file, p.has, `event ${name}`);
  }

  const covered = (file, component) =>
    surfaces.some((s) => s.file === file && (component === undefined || s.component === component)) ||
    exempt.some((e) => e.file === file && (component === undefined ? e.component === undefined : e.component === component));
  for (const file of pages) if (!covered(file)) problems.push(`page ${file} is in no surface and not exempt`);
  for (const c of cards) if (!covered(c.file, c.component)) problems.push(`card ${c.component} (${c.file}) is in no surface and not exempt`);
  return problems;
}

/** Problems with the leakage register. `exists(path)` says whether a repo path is there. */
export function checkLeakage(rows, { exists }) {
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
      if (!exists(file, line ? Number(line) : 0)) problems.push(`leakage ${r.id ?? r.source}: evidence ${file}${line ? `:${line}` : ''} does not exist`);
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

/** Every page file and every exported `*Card` component under apps/web/src. */
function scan(root) {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const all = walk(path.join(root, 'apps/web/src')).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  const pages = all.filter((f) => f.startsWith(path.join(root, 'apps/web/src/app')) && path.basename(f) === 'page.tsx').map(rel);
  const cards = all.flatMap((f) => [...code(readFileSync(f, 'utf8')).matchAll(/export function ([A-Z]\w*Card)\b/g)].map((m) => ({ component: m[1], file: rel(f) })));
  return { pages, cards };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const json = (f) => JSON.parse(readFileSync(path.join(root, 'docs/meta', f), 'utf8'));
  const read = (f) => (existsSync(path.join(root, f)) ? readFileSync(path.join(root, f), 'utf8') : null);
  const exists = (f, line) => existsSync(path.join(root, f)) && (line === 0 || readFileSync(path.join(root, f), 'utf8').split('\n').length >= line);
  const manifest = json('surfaces.json');
  const leakage = json('leakage.json').rows;
  const opportunities = json('opportunities.json').rows;
  const problems = [
    ...checkSurfaces(manifest, { read, ...scan(root) }),
    ...checkLeakage(leakage, { exists }),
    ...checkOpportunities(opportunities, { leakIds: new Set(leakage.map((r) => r.id)) }),
  ];
  if (problems.length) {
    console.error(`check-meta: ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`check-meta: ${manifest.surfaces.length} surfaces (${manifest.exempt.length} exempt), ${Object.keys(manifest.events).length} events, ${leakage.length} leakage sources, ${opportunities.length} opportunities, all hold.`);
}
