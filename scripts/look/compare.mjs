// Afterclass — the look check's verdict (docs/TESTING.md §5.3). It sets the screens of a pull request
// beside the screens of the commit it started from (two folders written by scripts/look/capture.mjs)
// and fails when:
//
//   - a screen changed, or went away, and the pull request does not say it meant to (look/changes/*.txt);
//   - a screen will not hold still, so it cannot be compared;
//   - a page throws a script error, or shows a picture that did not load, and did not before;
//   - an email carries a picture a mail app cannot fetch.
//
//   node scripts/look/compare.mjs <base folder> <head folder> <report folder>
//   LOOK_BASE=<commit> counts only the look/changes files this pull request adds or edits; without it, all of them.
//
// The report folder gets index.html with every changed screen as before, after and difference.
/* global document, Image */
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { sharedNames } from '../pages.mjs';

const [baseDir, headDir, reportDir] = process.argv.slice(2);
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHANGES = path.join(REPO, 'look', 'changes');
/** A pixel differs when a channel is this far off; a screen differs when this many pixels do. Antialiasing noise stays under both. */
const CHANNEL = Number(process.env.LOOK_CHANNEL ?? 12);
const PIXELS = Number(process.env.LOOK_PIXELS ?? 12);

// ---- What this pull request says it changes ------------------------------------------------------------
/** One file per change: `#` lines say why (at least one must), the rest are page paths, `*` for any run of characters. */
export function readChange(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return { why: lines.filter((l) => l.startsWith('#')).map((l) => l.replace(/^#\s*/, '')).filter(Boolean), patterns: lines.filter((l) => !l.startsWith('#')) };
}
/** A screen the base had and this branch does not, with the change file that says so, if one does. */
export const goneRow = (name, was, change, id) => ({ name, now: was, kind: change ? 'gone, meant' : 'gone', change, id });

/** The change files that name no screen that changed or went away. */
export const unused = (changes, rows) => changes.filter((c) => !rows.some((r) => r.change === c));

/**
 * What can be done with one screen, from how it was before the change and how it is now: `shut` (it would not
 * open, or its flow stopped halfway, which fails whether or not it did before), `moves` (it will not
 * hold still, which fails whether or not it moved before), `new`, `steadied` (it moved before, so there is no
 * before to set it against) or `compare`.
 */
export function standing(was, now) {
  if (now.failed) return 'shut';
  if (!now.steady) return 'moves';
  if (!was || was.failed) return 'new';
  if (!was.steady) return 'steadied';
  return 'compare';
}

export function covers(pattern, screenPath) {
  const page = screenPath.split(': ')[0]; // a flow's screens are named "<path>: <step>"
  const exact = new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return exact.test(page) || exact.test(screenPath);
}
function declared() {
  if (!existsSync(CHANGES)) return [];
  let files = readdirSync(CHANGES).filter((f) => f.endsWith('.txt'));
  if (process.env.LOOK_BASE) {
    const touched = execFileSync('git', ['diff', '--name-only', '--diff-filter=AMR', process.env.LOOK_BASE, 'HEAD', '--', 'look/changes'], { cwd: REPO, encoding: 'utf8' });
    const mine = new Set(touched.split('\n').map((f) => path.basename(f)));
    files = files.filter((f) => mine.has(f));
  }
  return files.map((file) => ({ file, ...readChange(readFileSync(path.join(CHANGES, file), 'utf8')) }));
}

// ---- Two pictures, pixel by pixel (in the browser the suite already has, so no new dependency) --------
export async function differ(browser) {
  const page = await browser.newPage();
  return {
    close: () => page.close(),
    compare: (a, b) =>
      page.evaluate(
        async ({ a, b, channel }) => {
          const load = (src) => new Promise((done, fail) => { const img = new Image(); img.onload = () => done(img); img.onerror = () => fail(new Error('unreadable picture')); img.src = src; });
          const [one, two] = await Promise.all([load(a), load(b)]);
          const width = Math.max(one.width, two.width);
          const height = Math.max(one.height, two.height);
          const data = (img) => { const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, width, height); };
          const x = data(one);
          const y = data(two);
          const out = document.createElement('canvas');
          out.width = width;
          out.height = height;
          const g = out.getContext('2d');
          g.globalAlpha = 0.25;
          g.drawImage(two, 0, 0);
          g.globalAlpha = 1;
          const mark = g.getImageData(0, 0, width, height);
          let pixels = 0;
          for (let i = 0; i < x.data.length; i += 4) {
            if (Math.abs(x.data[i] - y.data[i]) > channel || Math.abs(x.data[i + 1] - y.data[i + 1]) > channel || Math.abs(x.data[i + 2] - y.data[i + 2]) > channel || Math.abs(x.data[i + 3] - y.data[i + 3]) > channel) {
              pixels += 1;
              mark.data[i] = 255; mark.data[i + 1] = 0; mark.data[i + 2] = 80; mark.data[i + 3] = 255;
            }
          }
          g.putImageData(mark, 0, 0);
          return { pixels, resized: one.width !== two.width || one.height !== two.height, was: `${one.width}x${one.height}`, now: `${two.width}x${two.height}`, picture: pixels > 0 ? out.toDataURL('image/png') : null };
        },
        { a: `data:image/png;base64,${a.toString('base64')}`, b: `data:image/png;base64,${b.toString('base64')}`, channel: CHANNEL },
      ),
  };
}

/**
 * Whether two pictures show the same thing: no pixel is further off than the verdict counts. Chromium rounds the soft edge
 * of a letter two ways when the words beside it are painted again, so the same page is not always the same bytes (Jan 1).
 */
export async function samePicture(pictures, a, b) {
  if (a.equals(b)) return true;
  const { pixels, resized } = await pictures.compare(a, b);
  return pixels === 0 && !resized;
}

const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

async function main() {
  if (!baseDir || !headDir || !reportDir) {
    console.error('usage: node scripts/look/compare.mjs <base folder> <head folder> <report folder>');
    process.exit(2);
  }
  const base = JSON.parse(readFileSync(path.join(baseDir, 'manifest.json'), 'utf8'));
  const head = JSON.parse(readFileSync(path.join(headDir, 'manifest.json'), 'utf8'));
  const before = new Map(base.screens.map((s) => [s.name, s]));
  const after = new Map(head.screens.map((s) => [s.name, s]));
  const changes = declared();
  const meant = (screenPath) => changes.find((c) => c.patterns.some((p) => covers(p, screenPath)));
  mkdirSync(reportDir, { recursive: true });

  const failures = [];
  const notes = [];
  const rows = [];
  for (const c of changes) if (c.why.length === 0) failures.push(`look/changes/${c.file} does not say why: add a line starting with # that says what changed and who asked for it.`);

  const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
  const pictures = await differ(browser);
  try {
    for (const [name, now] of after) {
      const was = before.get(name);
      const since = (list, old) => (list ?? []).filter((e) => !(old ?? []).includes(e));
      // Also when it would not open before this change: a flow that stops walking on both sides photographs nothing.
      if (standing(was, now) === 'shut') failures.push(`${name} would not open: ${now.failed}`);
      const errors = since(now.errors, was?.errors);
      if (errors.length) failures.push(`${name} throws a script error it did not before: ${errors[0]}`);
      const broken = since(now.broken, was?.broken);
      if (broken.length) failures.push(`${name} shows a picture that did not load: ${broken.join(', ')}`);
      for (const p of now.pictures ?? []) if (p.problem) failures.push(`${now.path}: the picture ${p.src} ${p.problem}.`);
      if (now.failed) continue;
      const stands = standing(was, now);
      if (stands === 'moves') {
        // Also when it moved before this change: a screen that cannot be compared is a hole anything can pass through.
        failures.push(`${name} will not hold still${was && !was.steady ? ' (it did not before this change either)' : ''}, so it cannot be compared. Make it the same on every load, or put data-look="live" on the part that moves.`);
        continue;
      }
      const id = name.replace(/[^a-z0-9]+/gi, '-');
      if (stands === 'new') {
        copyFileSync(path.join(headDir, now.file), path.join(reportDir, `${id}.after.png`));
        rows.push({ name, now, kind: 'new', id });
        continue;
      }
      if (stands === 'steadied') {
        notes.push(`${name} holds still now and did not before, so there was nothing to compare it with.`);
        continue;
      }
      const a = path.join(baseDir, was.file);
      const b = path.join(headDir, now.file);
      const [old, fresh] = [readFileSync(a), readFileSync(b)];
      if (old.equals(fresh)) continue;
      const diff = await pictures.compare(old, fresh);
      if (diff.pixels < PIXELS && !diff.resized) continue;
      const change = meant(now.path);
      copyFileSync(a, path.join(reportDir, `${id}.before.png`));
      copyFileSync(b, path.join(reportDir, `${id}.after.png`));
      if (diff.picture) writeFileSync(path.join(reportDir, `${id}.diff.png`), Buffer.from(diff.picture.split(',')[1], 'base64'));
      rows.push({ name, now, kind: change ? 'meant' : 'changed', change, diff, id });
      if (!change) failures.push(`${name} changed (${diff.resized ? `${diff.was} to ${diff.now}, ` : ''}${diff.pixels} pixels) and no file in look/changes names ${now.path}.`);
    }
    for (const [name, was] of before) {
      if (after.has(name) || was.failed) continue;
      const change = meant(was.path);
      const id = name.replace(/[^a-z0-9]+/gi, '-');
      if (was.file && existsSync(path.join(baseDir, was.file))) copyFileSync(path.join(baseDir, was.file), path.join(reportDir, `${id}.before.png`));
      rows.push(goneRow(name, was, change, was.file ? id : null));
      if (!change) failures.push(`${name} is gone and no file in look/changes names ${was.path}.`);
    }
  } finally {
    await pictures.close();
    await browser.close();
  }
  for (const name of sharedNames(head.screens.map((s) => s.name))) failures.push(`two screens are both called ${name}, so one was photographed over the other. Give one a name of its own (pictureName in scripts/pages.mjs).`);
  // The seed is this branch's on both sides: a step that fails here leaves its screens empty, whatever the base did.
  for (const line of head.seedFailures) failures.push(`the seed could not set up "${line}". Its screens were photographed without it: fix the step in scripts/look/seed.mjs.`);
  for (const c of unused(changes, rows)) notes.push(`look/changes/${c.file} names pages that did not change.`);

  // ---- The report ---------------------------------------------------------------------------------------
  const changed = rows.filter((r) => r.kind === 'changed' || r.kind === 'meant');
  const fresh = rows.filter((r) => r.kind === 'new');
  const gone = rows.filter((r) => r.kind.startsWith('gone'));
  const verdict = failures.length === 0 ? 'passed' : 'failed';
  const summary = `Look check ${verdict}: ${after.size} screens, ${changed.filter((r) => r.kind === 'meant').length} changed on purpose, ${changed.filter((r) => r.kind === 'changed').length} changed without saying so, ${fresh.length} new, ${gone.length} gone.`;
  const html = `<!doctype html><meta charset="utf-8"><title>Look check</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;background:#111;color:#eee}h1{font-size:22px}h2{font-size:17px;margin-top:32px}
.row{display:flex;gap:12px;align-items:flex-start;margin:8px 0 28px}.row figure{margin:0;flex:1;min-width:0}.row img{max-width:100%;border:1px solid #444;display:block}
figcaption{color:#aaa;font-size:13px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}.grid figure{margin:0}.grid img{max-width:100%;border:1px solid #444;display:block}.bad{color:#ff6b81}.ok{color:#7bd88f}li{margin:4px 0}code{background:#222;padding:1px 5px;border-radius:4px}</style>
<h1 class="${failures.length ? 'bad' : 'ok'}">${escape(summary)}</h1>
${failures.length ? `<h2 class="bad">What failed</h2><ul>${failures.map((f) => `<li>${escape(f)}</li>`).join('')}</ul><p>A change that was meant: add a file under <code>look/changes/</code> naming the pages, with a <code>#</code> line saying why. One that was not: fix it.</p>` : ''}
${notes.length ? `<h2>Notes</h2><ul>${notes.map((f) => `<li>${escape(f)}</li>`).join('')}</ul>` : ''}
${changed.map((r) => `<h2 class="${r.kind === 'meant' ? 'ok' : 'bad'}">${escape(r.name)} ${r.kind === 'meant' ? `(meant: ${escape(r.change.why[0] ?? r.change.file)})` : '(not declared)'}</h2>
<div class="row"><figure><img loading="lazy" src="${r.id}.before.png"><figcaption>before</figcaption></figure><figure><img loading="lazy" src="${r.id}.after.png"><figcaption>after</figcaption></figure><figure><img loading="lazy" src="${r.id}.diff.png"><figcaption>difference, ${r.diff.pixels} pixels</figcaption></figure></div>`).join('\n')}
${fresh.length ? `<h2>New screens</h2><div class="grid">${fresh.map((r) => `<figure><img loading="lazy" src="${r.id}.after.png"><figcaption>${escape(r.name)}</figcaption></figure>`).join('')}</div>` : ''}
${gone.length ? `<h2>Gone</h2><div class="grid">${gone.map((r) => `<figure>${r.id ? `<img loading="lazy" src="${r.id}.before.png">` : ''}<figcaption>${escape(r.name)} (${r.kind})</figcaption></figure>`).join('')}</div>` : ''}
`;
  writeFileSync(path.join(reportDir, 'index.html'), html);
  console.log(summary);
  for (const f of failures) console.log(`FAIL ${f}`);
  for (const n of notes) console.log(`note ${n}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${summary}\n\n${failures.slice(0, 60).map((f) => `- ${f}`).join('\n')}\n\n${failures.length ? 'Before, after and difference of every changed screen are in the `look-report` artifact of this run. A change that was meant: add a file under `look/changes/` naming the pages, with a `#` line saying why (docs/TESTING.md §5.3).\n' : ''}`);
  }
  process.exit(failures.length === 0 ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
