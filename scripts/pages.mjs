// Afterclass — the list of pages the web app has, for the look check (scripts/look/capture.mjs). Read
// from apps/web/src/app, so a new page is photographed the day it is added.
//
// What stands in for each `[part]` of a path is the layout suite's PARTS (scripts/e2e-layout.mjs), read
// out of that file so there is one list and both suites walk the same addresses. That script runs when
// it is imported, so its text is read instead.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The object written as `const PARTS = { ... };` in the layout suite. */
export function readParts(source) {
  const written = /\nconst PARTS = (\{\n[\s\S]*?\n\});/.exec(source);
  if (!written) throw new Error('scripts/e2e-layout.mjs no longer has `const PARTS = { ... };` for scripts/pages.mjs to read.');
  const parts = new Function(`return ${written[1]};`)();
  for (const [route, values] of Object.entries(parts)) {
    if (!route.startsWith('/') || !Array.isArray(values) || values.some((v) => typeof v !== 'string')) throw new Error(`PARTS in scripts/e2e-layout.mjs: ${route} is not a path with a list of values.`);
  }
  return parts;
}
export const PARTS = readParts(readFileSync(path.join(HERE, 'e2e-layout.mjs'), 'utf8'));

/**
 * PARTS for an app folder that may belong to another checkout (the commit a pull request started from). This
 * checkout's values win, so both sides open the same addresses; the other checkout's own list fills in the pages
 * this one no longer has, or a pull request that removes a `[part]` page could never be compared.
 */
export function partsFor(appDir) {
  if (!appDir) return PARTS;
  const theirs = path.join(appDir, '..', '..', '..', '..', 'scripts', 'e2e-layout.mjs');
  if (!existsSync(theirs)) return PARTS;
  let old = {};
  try {
    old = readParts(readFileSync(theirs, 'utf8'));
  } catch {
    // An older commit that kept the list elsewhere: this checkout's list is all there is.
  }
  return { ...old, ...PARTS };
}

/** Every page path under an app folder (this checkout's by default): route groups `(x)` drop out, `[part]` stays for PARTS. */
export function pages(appDir) {
  const app = appDir ?? path.join(HERE, '..', 'apps', 'web', 'src', 'app');
  const found = [];
  const walk = (dir, route) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === 'page.tsx') found.push(route || '/');
    }
  };
  walk(app, '');
  return found.sort();
}

/** Pages with a `[part]` that PARTS does not cover: they would go unwalked. */
export const uncovered = (routes, parts = PARTS) => routes.filter((r) => r.includes('[') && !parts[r]);

/**
 * The addresses to open for these pages, with `me` standing for the signed-in player's handle. `more` adds
 * values to a `[part]` page (a record a seed just made), after the ones in PARTS.
 */
export const addresses = (routes, me, parts = PARTS, more = {}) => routes.flatMap((r) => (r.includes('[') ? [...new Set([...parts[r], ...(more[r] ?? [])])].map((v) => r.replace(/\[[^\]]+\]/, v === 'me' ? me : v)) : [r]));

/**
 * What the look check calls a page's picture, and a step's after it. The front page has no letters of its own, so
 * it gets a name no page here has: called "home", it was photographed over by the page at `/home` and never compared.
 */
export const pictureName = (at) => at.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'front-page';

/** Names given to more than one picture: the last one taken is the only one kept, so the others go unseen. */
export const sharedNames = (names) => [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];

/** Staff pages whose numbers move as people use the site. */
const COUNTS = ['/admin/growth', '/admin/visits', '/admin/board'];

/** Splits staff pages into the ones that count what players do and the rest, each in the order given. */
export function countsFirst(urls) {
  return { counts: urls.filter((u) => COUNTS.includes(u)), rest: urls.filter((u) => !COUNTS.includes(u)) };
}
