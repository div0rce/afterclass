// Afterclass — Cherry Null gate (docs/adr/0025-cherry-null-review.md, docs/META.md §7). Each review is a
// dated file, docs/meta/null/YYYY-MM-DD.json, that decides build, test, defer, reuse, remove or
// do_nothing for every live feature and integration. The latest review is checked against the code:
//
//   complete     every live source is covered by an item: each surface in docs/meta/surfaces.json, each
//                route module registered in apps/api/src/app.ts, each env var any app reads, each app
//                under apps/, each Next metadata route (link previews, icons) in apps/web/src/app, each
//                portfolio repo (div0rce/<name>) the code names, and each switchable Quad rule in
//                DEFAULT_RULES. A key an item names that is no longer live fails too (stale review),
//                except under a remove that is done, whose keys must be gone.
//   justified    every item has a decision and at least one evidence pointer that resolves (a file that
//                exists, a snippet in it, or an EXPERIMENTS.md id). A keep says "because" in real text;
//                a remove says what was removed, or the plan, in real text.
//   integrations each names its experiments and its baseline, and an item covering a portfolio repo is one.
//   experiments  an item lists every experiment its evidence cites. An item whose experiment has had two
//                read dates pass without being met is marked remove, or CI fails: every integration, and
//                any feature whose experiment has a threshold (the register's Metric cell does not say
//                "No threshold").
//   recurring    the latest review is at most 31 days old, and no experiment read date has passed more
//                than 7 days before today without a review dated on or after it.
//
// ponytail: sources are found by regex over the source text (as check-meta does), not by importing the
// app. A module registered some other way, or an env var read through a helper, is missed; add a source
// here if that ever lands.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { placeholder } from './check-meta.mjs';

export const DECISIONS = ['build', 'test', 'defer', 'reuse', 'remove', 'do_nothing'];
export const KINDS = ['feature', 'integration'];
export const SOURCE_KINDS = ['surfaces', 'modules', 'env', 'apps', 'metadata', 'repos', 'rules'];
export const MAX_AGE_DAYS = 31;
export const READ_GRACE_DAYS = 7;
const DAY = 86_400_000;
const ISO = /\b(\d{4}-\d{2}-\d{2})\b/g;

const day = (s) => Date.parse(`${s}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
/** A deploy date as written, or null when it is missing or not YYYY-MM-DD. */
const dated = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

/** Live source keys, by kind, from the repo text. `read(file)` returns text or null; `files` lists repo files. */
export function sources({ read, files }) {
  const manifest = JSON.parse(read('docs/meta/surfaces.json') ?? '{"surfaces":[]}');
  const app = read('apps/api/src/app.ts') ?? '';
  const src = files.filter((f) => /^apps\/[^/]+\/src\/.*\.m?[jt]sx?$/.test(f) && !/(\.test\.[jt]sx?$|\/__tests__\/)/.test(f));
  const env = new Set();
  for (const f of src) for (const m of (read(f) ?? '').matchAll(/\benv(?:\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\]|\.([A-Z][A-Z0-9_]+))/g)) env.add(m[1] ?? m[2]);
  const repos = new Set();
  for (const f of files.filter((f) => /^(apps|packages|scripts|deploy)\//.test(f) && !/node_modules|\/dist\//.test(f))) {
    for (const m of (read(f) ?? '').matchAll(/\bdiv0rce\/([A-Za-z0-9_.-]*[A-Za-z0-9_])/g)) repos.add(m[1]);
  }
  const rulesText = read('packages/core/src/gameplay/rules.ts') ?? '';
  const block = /export const DEFAULT_RULES[^=]*=\s*\{([\s\S]*?)\n\};/.exec(rulesText)?.[1] ?? '';
  return {
    surfaces: new Set((manifest.surfaces ?? []).map((s) => s.id)),
    modules: new Set([...app.matchAll(/app\.register\(\s*(make\w+Routes)\(/g)].map((m) => m[1])),
    env,
    apps: new Set(files.map((f) => /^apps\/([^/]+)\/package\.json$/.exec(f)?.[1]).filter(Boolean)),
    metadata: new Set(
      files
        .map((f) => /^apps\/web\/src\/app\/((?:.*\/)?(?:opengraph-image|twitter-image|icon|apple-icon|manifest|sitemap|robots)\.[jt]sx?)$/.exec(f)?.[1])
        .filter(Boolean),
    ),
    repos,
    rules: new Set([...block.matchAll(/(\w+):\s*\{\s*enabled:/g)].map((m) => m[1])),
  };
}

/**
 * The register in EXPERIMENTS.md: id → { read, status, threshold, registered }. `read` is the Read cell,
 * `status` the Status cell, `threshold` false when the Metric cell says "No threshold" (a baseline, nothing
 * to beat), `registered` the date of the first Decisions heading that names the id.
 */
export function experiments(text) {
  const out = new Map();
  const register = text.split(/^## Register\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  for (const line of register.split('\n')) {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length !== 7 || !/^[A-Z]+-\d+$/.test(cells[0])) continue;
    out.set(cells[0], { read: cells[4], status: cells[5], threshold: !/\bno threshold\b/i.test(cells[2]), registered: null });
  }
  for (const m of text.matchAll(/^### (\d{4}-\d{2}-\d{2}): (.*)$/gm)) {
    for (const [id, e] of out) if (e.registered === null && new RegExp(`\\b${id}\\b`).test(m[2])) e.registered = m[1];
  }
  return out;
}

/**
 * Met on its read: the Status cell is "met" or "kept", alone or with a parenthesised note such as the read
 * date. "not met", "met? no" and "kept running" are not.
 */
export const beaten = (e) => /^(met|kept)(\s*\([^()]*\))?\.?$/i.test(e.status.trim());

/**
 * Read dates of one experiment up to `today` (and the next one after it), as ISO days. Absolute dates in
 * the Read cell count as written; "N weeks after deploy" and "at N weeks" count from `deployed`; "then
 * every N weeks" repeats after the last. Without `deployed`, relative dates are unknown (`relative: true`).
 */
export function readDates(cell, deployed, today) {
  const dates = [...cell.matchAll(ISO)].map((m) => day(m[1]));
  const offsets = [...cell.matchAll(/(\d+) weeks? after (?:the )?deploy\b|\bat (\d+) weeks\b/g)].map((m) => Number(m[1] ?? m[2]) * 7 * DAY);
  if (deployed) for (const o of offsets) dates.push(day(deployed) + o);
  dates.sort((a, b) => a - b);
  const every = /then every (\d+) weeks/.exec(cell);
  if (every && dates.length) {
    const step = Number(every[1]) * 7 * DAY;
    for (let d = dates.at(-1) + step; d <= day(today) + step; d += step) dates.push(d);
  }
  return { dates: dates.map(iso), relative: offsets.length > 0 && !deployed, offsets };
}

/** Problems with one evidence pointer: `{ file, has? }` or `{ experiment }`. */
function evidenceProblems(ev, { read, exps }) {
  if (ev && typeof ev.experiment === 'string') return exps.has(ev.experiment) ? [] : [`experiment ${ev.experiment} is not in EXPERIMENTS.md`];
  if (!ev || typeof ev.file !== 'string') return ['an evidence pointer is neither { file } nor { experiment }'];
  if (/:\d+$/.test(ev.file)) return [`evidence ${ev.file} cites a line number; give a snippet in "has"`];
  if (path.isAbsolute(ev.file) || ev.file.split(/[\\/]/).includes('..')) return [`evidence ${ev.file} is outside the repo`];
  if (ev.has !== undefined && (typeof ev.has !== 'string' || ev.has.trim() === '')) return [`evidence ${ev.file} has an empty snippet`];
  const text = read(ev.file);
  if (text === null) return [`evidence ${ev.file} does not exist`];
  if (ev.has !== undefined && !text.includes(ev.has)) return [`evidence "${ev.has}" not found in ${ev.file}`];
  return [];
}

/**
 * Problems with one review against the live sources and the experiment register, on `today` (ISO day).
 * `reviewDates` are the dates of every review on file (history), for the cadence rule.
 */
export function checkReview(review, { read, live, exps, today, reviewDates = [review.date] }) {
  const problems = [];
  const items = review.items ?? [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(review.date ?? '')) problems.push(`review date "${review.date}" is not YYYY-MM-DD`);
  if (items.length === 0) problems.push('the review has no items');

  const ids = new Set();
  const claimed = Object.fromEntries(SOURCE_KINDS.map((k) => [k, new Set()]));
  for (const it of items) {
    const id = it.id ?? '(no id)';
    if (ids.has(id)) problems.push(`item ${id} is listed twice`);
    ids.add(id);
    if (!KINDS.includes(it.kind)) problems.push(`item ${id}: kind "${it.kind}" is not one of ${KINDS.join(', ')}`);
    if (!DECISIONS.includes(it.decision)) {
      problems.push(`item ${id}: decision "${it.decision}" is not one of ${DECISIONS.join(', ')}`);
      continue;
    }
    const evidence = it.evidence ?? [];
    if (evidence.length === 0) problems.push(`item ${id}: no evidence`);
    else if (!evidence.some((ev) => typeof ev?.experiment === 'string' || (typeof ev?.has === 'string' && ev.has.trim()))) {
      problems.push(`item ${id}: no evidence pointer says what it shows (a "has" snippet or an experiment)`);
    }
    for (const ev of evidence) for (const p of evidenceProblems(ev, { read, exps })) problems.push(`item ${id}: ${p}`);

    const removedDone = it.decision === 'remove' && it.status === 'removed';
    if (it.decision === 'remove') {
      if (placeholder(it.removal)) problems.push(`item ${id}: a remove says what was removed or the plan for it, in real text`);
      if (!['removed', 'pending'].includes(it.status)) problems.push(`item ${id}: a remove is "removed" (done in this review) or "pending" (with a plan), not "${it.status}"`);
    } else if (placeholder(it.because)) {
      problems.push(`item ${id}: kept with no real "because"`);
    }

    for (const k of Object.keys(it.covers ?? {})) if (!SOURCE_KINDS.includes(k)) problems.push(`item ${id}: covers unknown source kind "${k}"`);
    for (const k of SOURCE_KINDS) {
      for (const key of it.covers?.[k] ?? []) {
        if (removedDone) {
          if (live[k].has(key)) problems.push(`item ${id} is removed, but ${k} ${key} is still live`);
        } else {
          if (!live[k].has(key)) problems.push(`item ${id}: ${k} ${key} is not live any more (stale review)`);
          claimed[k].add(key);
        }
      }
    }

    if (it.kind === 'integration') {
      if (!Array.isArray(it.experiments)) problems.push(`integration ${id}: no experiments list (an empty list is allowed, with a baseline that says why)`);
      if (placeholder(it.baseline)) problems.push(`integration ${id}: no real baseline`);
    } else if ((it.covers?.repos ?? []).length) {
      problems.push(`item ${id} covers a portfolio repo, so it is an integration, not a ${it.kind}`);
    }
    if (it.experiments !== undefined && !Array.isArray(it.experiments)) problems.push(`item ${id}: experiments is not a list`);
    const listed = Array.isArray(it.experiments) ? it.experiments : [];
    for (const ev of evidence) {
      if (typeof ev?.experiment === 'string' && !listed.includes(ev.experiment)) problems.push(`item ${id}: evidence cites ${ev.experiment}, so its experiments list names it`);
    }
    if (it.deployed != null) {
      if (!dated(it.deployed)) problems.push(`item ${id}: deployed "${it.deployed}" is not YYYY-MM-DD`);
      else if (it.deployed > review.date) problems.push(`item ${id}: deployed ${it.deployed} is after the review date ${review.date}`);
    }
    for (const x of listed) {
      const e = exps.get(x);
      if (!e) {
        problems.push(`item ${id}: experiment ${x} is not in EXPERIMENTS.md`);
        continue;
      }
      if (dated(it.deployed) && e.registered && it.deployed < e.registered) problems.push(`item ${id}: deployed ${it.deployed} is before ${x} was registered (${e.registered})`);
      const { dates, relative, offsets } = readDates(e.read, dated(it.deployed), today);
      const past = dates.filter((d) => d <= today);
      if (relative) {
        // Deploy is on or after registration, so the earliest the first read can fall is registration + offset.
        if (!e.registered) problems.push(`item ${id}: ${x} reads relative to deploy, and neither a deploy date nor a registration entry dates it`);
        else if (iso(day(e.registered) + Math.min(...offsets)) <= today) problems.push(`item ${id}: ${x}'s first read may be due (registered ${e.registered}); record "deployed" in the review`);
      }
      // The null rule: every integration, and any feature whose experiment has something to beat.
      if ((it.kind === 'integration' || e.threshold) && past.length >= 2 && !beaten(e) && it.decision !== 'remove') {
        problems.push(`item ${id}: ${x} has had ${past.length} read dates (${past.join(', ')}) without beating its baseline; the null policy removes it`);
      }
    }
  }

  for (const k of SOURCE_KINDS) for (const key of live[k]) if (!claimed[k].has(key)) problems.push(`${k} ${key} is live and in no item of the review`);
  const removals = items.filter((it) => it.decision === 'remove').length;
  const keeps = items.filter((it) => it.decision !== 'remove' && !placeholder(it.because)).length;
  if (items.length && removals === 0 && keeps < items.length) problems.push('the review has no removal and not every item has a "keep, because"');

  // Recurring: the latest review is fresh, and no read date passed unreviewed.
  const latest = [...reviewDates].sort().at(-1);
  if (latest > today) problems.push(`the latest review (${latest}) is dated after today (${today})`);
  else if ((day(today) - day(latest)) / DAY > MAX_AGE_DAYS) problems.push(`the latest review (${latest}) is more than ${MAX_AGE_DAYS} days old: run the Cherry Null review`);
  for (const [x, e] of exps) {
    const owners = items.filter((it) => Array.isArray(it.experiments) && it.experiments.includes(x));
    const dates = new Set((owners.length ? owners : [{}]).flatMap((it) => readDates(e.read, dated(it.deployed), today).dates));
    for (const d of [...dates].sort()) {
      if (d > latest && (day(today) - day(d)) / DAY > READ_GRACE_DAYS) problems.push(`${x} had a read date on ${d} and no review since: run the Cherry Null review`);
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const read = (f) => (existsSync(path.join(root, f)) ? readFileSync(path.join(root, f), 'utf8') : null);
  const skip = new Set(['node_modules', '.git', 'dist', '.next', '.turbo', 'coverage']);
  const walk = (dir) =>
    readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) =>
      skip.has(d.name) ? [] : d.isDirectory() ? walk(path.posix.join(dir, d.name)) : [path.posix.join(dir, d.name)],
    );
  const files = ['apps', 'packages', 'scripts', 'deploy'].flatMap(walk).filter((f) => /\.(m?[jt]sx?|cpp|json|md|sh)$/.test(f));
  const dir = 'docs/meta/null';
  const names = readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.json')).sort();
  const problems = [];
  for (const n of names) {
    const r = JSON.parse(read(`${dir}/${n}`));
    if (`${r.date}.json` !== n) problems.push(`${dir}/${n}: file name and date "${r.date}" differ`);
  }
  if (names.length === 0) problems.push(`no review in ${dir}`);
  else {
    const review = JSON.parse(read(`${dir}/${names.at(-1)}`));
    const today = new Date().toISOString().slice(0, 10);
    const exps = experiments(read('docs/EXPERIMENTS.md') ?? '');
    problems.push(...checkReview(review, { read, live: sources({ read, files }), exps, today, reviewDates: names.map((n) => n.slice(0, 10)) }));
    if (!problems.length) {
      const by = Object.fromEntries(DECISIONS.map((d) => [d, review.items.filter((i) => i.decision === d).length]));
      console.log(`check-null: review ${review.date}, ${review.items.length} items (${DECISIONS.map((d) => `${by[d]} ${d}`).join(', ')}), every live source covered, all hold.`);
    }
  }
  if (problems.length) {
    console.error(`check-null: ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
}
