// Afterclass — the list of pages the web app has, for the look check (scripts/look/capture.mjs). Read
// from apps/web/src/app, so a new page is photographed the day it is added.
//
// What stands in for each `[part]` of a path is the layout suite's PARTS (scripts/e2e-layout.mjs), read
// out of that file so there is one list and both suites walk the same addresses. That script runs when
// it is imported, so its text is read instead.
import { readdirSync, readFileSync } from 'node:fs';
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
export const uncovered = (routes) => routes.filter((r) => r.includes('[') && !PARTS[r]);

/** The addresses to open for these pages, with `me` standing for the signed-in player's handle. */
export const addresses = (routes, me) => routes.flatMap((r) => (r.includes('[') ? PARTS[r].map((v) => r.replace(/\[[^\]]+\]/, v === 'me' ? me : v)) : [r]));
