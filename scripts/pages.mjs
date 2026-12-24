// Afterclass — the list of pages the web app has, shared by the suites that walk every page
// (scripts/e2e-layout.mjs for fit, scripts/look/capture.mjs for look). Read from apps/web/src/app, so a
// new page is walked the day it is added.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * What stands in for each `[part]` of a page's path. A value that names nothing real still walks the
 * page: its "not found" state is a screen a player can land on, and has to fit like any other.
 * `me` is replaced by the signed-in player's handle.
 */
export const PARTS = {
  '/u/[handle]': ['me'],
  '/d/[code]': ['n0tadr0p0000'],
  '/partners/plan/[token]': ['not-a-plan'],
  '/room/[handle]': ['me', 'no_such_player'],
  '/admin/[section]': ['plus', 'growth', 'reports'],
  '/admin/events/[slug]': ['no-such-event'],
  '/events/[slug]': ['no-such-event'],
  '/guilds/[slug]': ['no-such-guild'],
  '/schools/[slug]': ['no-such-school'],
  '/rps/[id]': ['no-such-bracket'],
  '/ambassadors/certificate/[term]': ['f26'],
  '/archives/[term]': ['f26'],
  '/archives/[term]/replay': ['f26'],
};

/** Every page path under apps/web/src/app: route groups `(x)` drop out, `[part]` stays for PARTS. */
export function pages(appDir) {
  const app = appDir ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'src', 'app');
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
