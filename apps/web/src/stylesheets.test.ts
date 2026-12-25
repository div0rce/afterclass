import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Every stylesheet the app loads ends up on the same page: Next keeps a sheet once a player has visited
// the page that imports it, and the streak flame in the top bar loads its sheet everywhere. So a class
// named in two sheets is one class with two sets of rules. That is how "Pick your name" lost its
// heading: the streak card and first run both styled `.st-head`, and the streak's grid won.

const SRC = path.dirname(fileURLToPath(import.meta.url));

/**
 * Classes two sheets style today, on purpose or not yet untangled. This list may only shrink: give a new
 * sheet its own prefix (see FRONTEND.md) instead of adding to it.
 */
const KNOWN = new Set(['ac-bar', 'ac-foot', 'ac-marquee', 'ac-page', 'ac-root', 'ac-section-head', 'ac-tabs', 'quad-hud-btn', 'quad-swatch']);

function sheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sheets(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

/** Class name to the sheets that give it rules of its own (`.name { … }`, alone or in a list). */
function owners(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const file of sheets(SRC)) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of css.matchAll(/(?:^|[{}])\s*([^{}@]+?)\s*\{/g)) {
      for (const selector of (rule[1] ?? '').split(',')) {
        const name = /^\.([\w-]+)$/.exec(selector.trim())?.[1];
        if (!name) continue;
        const set = found.get(name) ?? new Set<string>();
        set.add(path.relative(SRC, file));
        found.set(name, set);
      }
    }
  }
  return found;
}

describe('stylesheets', () => {
  const shared = [...owners()].filter(([, files]) => files.size > 1);

  it('finds the sheets', () => {
    expect(sheets(SRC).length).toBeGreaterThan(10);
  });

  it('never styles one class from two sheets', () => {
    const fresh = shared.filter(([name]) => !KNOWN.has(name)).map(([name, files]) => `.${name} is styled in ${[...files].sort().join(' and ')}`);
    expect(fresh).toEqual([]);
  });

  it('keeps the known list honest', () => {
    const live = new Set(shared.map(([name]) => name));
    expect([...KNOWN].filter((name) => !live.has(name))).toEqual([]);
  });
});
