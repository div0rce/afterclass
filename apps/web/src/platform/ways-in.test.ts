// Every page has a way in (docs/FRONTEND.md §9c, "The way in"): a player gets to it by pressing, from where
// Afterclass opens, on the site and in the iPhone app. The list is scripts/ways-in.mjs; this file holds each
// row of it to the code, fails for a page with no row, and writes the list out for reading (docs/WAYS_IN.md).
// After changing a way in, run `npx vitest run src/platform/ways-in.test.ts -u` in apps/web.
// scripts/e2e-layout.mjs presses the site's ways in a browser.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAMES } from '@quad/config';
import { describe, expect, it } from 'vitest';
import { WAYS_IN, isPage, routeOf, tapsOf, walkTo, wayOn } from '../../../../scripts/ways-in.mjs';
import { ROOM_DOORS } from './room-doors';
import { COUNTERS } from './shop-counters';
import { ROOMS } from './rooms';
import { parentOf } from './ways-back';

type At = readonly (readonly [string, string])[];
interface Way {
  readonly from?: string;
  readonly by?: string;
  readonly taps?: number;
  readonly when?: string;
  readonly who?: 'visitor' | 'staff';
  readonly press?: string;
  readonly at?: At;
  readonly start?: string;
  readonly link?: string;
  readonly sent?: At;
}
interface Row {
  readonly page: string;
  readonly site: Way;
  readonly app?: Way & { readonly never?: string };
  readonly back?: string;
}
type Step = Way & { readonly page: string };
type Side = 'site' | 'app';

const rows = WAYS_IN as readonly Row[];
const walk = walkTo as (side: Side, route: string, rows?: readonly Row[]) => Step[];
const on = wayOn as (side: Side, row: Row) => Way | null;
const taps = tapsOf as (steps: readonly Step[]) => number;

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** Every page path the app directory has, on either address: route groups `(x)` drop out. */
function pages(): string[] {
  const found: string[] = [];
  const look = (dir: string, route: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) look(path.join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === 'page.tsx') found.push(route || '/');
    }
  };
  look(path.join(ROOT, 'apps/web/src/app'), '');
  return found.sort();
}

/** The pages the iPhone app draws in Swift (Screens.swift): a tab's front, a path of its own, a name under one, and Quad. */
function drawnInSwift(): string[] {
  const screens = read('apps/ios/Afterclass/Screens.swift');
  const list = (name: string): string[] => [...(new RegExp(`static let ${name}: \\[String\\] = \\[([^\\]]*)\\]`).exec(screens)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  const named = list('named').map((under) => rows.find((r) => r.page.startsWith(`${under}/[`) && r.page.split('/').length === 3)?.page ?? `${under}/[?]`);
  return ['/feed', '/arcade', '/room', '/canvas', ...list('paths'), ...named];
}

const LINKED = rows.filter((r) => r.site.link !== undefined);
const reached = rows.filter((r) => r.site.link === undefined);

describe('the list of ways in', () => {
  it('has one row for every page, and none for a page that is gone', () => {
    const all = pages();
    expect(all.length).toBeGreaterThan(70);
    const listed = rows.map((r) => r.page);
    expect(all.filter((p) => !listed.includes(p)), 'pages with no way in written down: give each a row in scripts/ways-in.mjs (and a key on a page a player can reach)').toEqual([]);
    expect(listed.filter((p) => !all.includes(p)), 'rows for pages that are gone').toEqual([]);
    expect(new Set(listed).size, 'a page listed twice').toBe(listed.length);
  });

  it('covers every page the surface register names', () => {
    const register = JSON.parse(read('docs/meta/surfaces.json')) as { surfaces: { kind: string; route?: string }[] };
    const named = register.surfaces.filter((s) => s.kind === 'page').map((s) => s.route!);
    expect(named.filter((route) => !rows.some((r) => r.page === route))).toEqual([]);
  });

  it('says what is pressed, in a few words, and how many times', () => {
    for (const row of rows) {
      for (const way of [row.site, row.app?.never ? null : (row.app ?? null)]) {
        if (!way) continue;
        if (way.by !== undefined) expect(way.by.length, `${row.page}: "${way.by}"`).toBeLessThanOrEqual(40);
        if (way.taps !== undefined) expect([1, 2], `${row.page} taps`).toContain(way.taps);
      }
      const kinds = [row.site.start, row.site.link, row.site.from].filter((k) => k !== undefined);
      expect(kinds.length, `${row.page} is a start, a link or a way from a page: one of them`).toBe(1);
      if (row.site.from !== undefined) expect(row.site.by, `${row.page} says what is pressed`).toBeTruthy();
    }
  });
});

describe('every way in is in the code', () => {
  const held = (row: Row, what: string, at: At | undefined): void => {
    expect(at?.length ?? 0, `${row.page}: ${what} names where the code is`).toBeGreaterThan(0);
    for (const [file, text] of at ?? []) {
      expect(existsSync(path.join(ROOT, file)), `${row.page}: ${file} is gone`).toBe(true);
      expect(read(file).includes(text), `${row.page}: ${file} no longer holds\n  ${text}\nThe way in to ${row.page} was there. Put it back, or give the page another and say so in scripts/ways-in.mjs.`).toBe(true);
    }
  };

  it('on the site', () => {
    for (const row of rows) held(row, 'the site', row.site.link === undefined ? row.site.at : row.site.sent);
  });

  it('in the iPhone app, wherever the page a way stands on is drawn in Swift', () => {
    const swift = drawnInSwift();
    expect(swift.length).toBeGreaterThan(15);
    for (const row of reached) {
      if (row.app?.never) continue;
      const way = on('app', row)!;
      // A way that stands on one of the site's own pages is that page's link, in the app as anywhere.
      const needs = way.start !== undefined || way.from === '*' || swift.includes(way.from!);
      if (needs) held(row, `the app (its way in stands on ${way.from ?? 'the start'}, which is Swift there)`, row.app?.at);
      else if (row.app?.at) held(row, 'the app', row.app.at);
    }
  });

  it('never points the app at a screen of the site that Swift has taken over', () => {
    // A row with no `app` says "the site's link does it". That is only true while the page it stands on is the site's.
    const swift = drawnInSwift();
    const leaning = reached.filter((row) => !row.app && swift.includes(row.site.from ?? ''));
    expect(leaning.map((r) => `${r.page} (from ${r.site.from})`)).toEqual([]);
  });
});

describe('every page can be walked to', () => {
  const far = (side: Side): [string, number][] => reached.filter((row) => !(side === 'app' && row.app?.never)).map((row) => [row.page, taps(walk(side, row.page))]);

  it('from where Afterclass opens, on the site and in the app', () => {
    for (const side of ['site', 'app'] as const) {
      for (const [page, n] of far(side)) {
        expect(n, `${page} on the ${side}`).toBeGreaterThanOrEqual(0);
        const steps = walk(side, page);
        expect(steps[0]!.start !== undefined || steps[0]!.from === '*', `${page} on the ${side} begins at a start or a key of the bar`).toBe(true);
      }
    }
  });

  it('in no more presses than today: a page buried deeper is a decision, not an accident', () => {
    const deepest = (side: Side): number => Math.max(...far(side).map(([, n]) => n));
    // Five is a replay in Quad's archive, an event on the staff desk, and in the app a page under a shop's pitch.
    expect({ site: deepest('site'), app: deepest('app') }).toEqual({ site: 5, app: 5 });
  });

  it('keeps what a player opens every week within three presses: a game, a door of the dorm, a counter of the shop', () => {
    const weekly = [...GAMES.flatMap((g) => (g.path ? [g.path] : [])), ...ROOM_DOORS.map((d) => d.href), ...COUNTERS.map((c) => ROOMS[c.room].href), '/canvas', '/settings'];
    for (const side of ['site', 'app'] as const) for (const page of new Set(weekly)) expect(taps(walk(side, page)), `${page} on the ${side}`).toBeLessThanOrEqual(3);
  });

  it('refuses a page with no row, a circle, and a way that hangs from a link', () => {
    const made = (page: string, from: string): Row => ({ page, site: { from, by: 'a key', at: [] } });
    expect(() => walk('site', '/nowhere')).toThrow(/no row/);
    expect(() => walk('site', '/a', [made('/a', '/b'), made('/b', '/a')])).toThrow(/circle/);
    expect(() => walk('site', '/a', [made('/a', '/a')])).toThrow(/circle/);
    expect(() => walk('site', '/a', [made('/a', '/mail'), { page: '/mail', site: { link: 'a mail', sent: [] } }])).toThrow(/only from a link/);
    expect(() => walk('app', '/a', [made('/a', '/'), { page: '/', site: { start: 'the door', at: [] }, app: { never: 'not in the app' } }])).toThrow(/never shown in the app/);
  });
});

describe('pages that open only from a link', () => {
  it('are these seven, each with its reason and the code that sends the link', () => {
    expect(LINKED.map((r) => r.page).sort()).toEqual(['/d/[code]', '/feed/round/[game]', '/partners/plan/[token]', '/schools/confirm', '/schools/unsubscribe', '/signin/confirm', '/unsubscribe']);
    for (const row of LINKED) {
      expect(row.site.link!.length, row.page).toBeGreaterThan(20);
      expect(row.site.sent!.length, `${row.page}: what sends the link`).toBeGreaterThan(0);
    }
  });

  it('lead nowhere a player has to be: nothing hangs from one', () => {
    for (const row of reached) expect(LINKED.map((l) => l.page), `${row.page} hangs from a link`).not.toContain(row.site.from);
  });
});

describe('the lists a way in is drawn from', () => {
  it('has a row for every door of the dorm, at the thing the door is at', () => {
    for (const d of ROOM_DOORS) {
      const row = rows.find((r) => r.page === d.href)!;
      expect(row, d.href).toBeDefined();
      // A page with a key of its own in the bar is nearer than its door.
      if (row.site.from !== '/room') expect(['*'], `${d.href} has a nearer way than the dorm`).toContain(row.site.from);
      else if (d.place !== 'post') expect(row.site.at!.some(([, text]) => text.includes(`place: '${d.place}'`)) || ROOM_DOORS.some((o) => o.href === d.href && o.id !== d.id), `${d.href} at the ${d.place}`).toBe(true);
    }
  });

  it('has a row for every counter of the shop and every game with a page', () => {
    for (const c of COUNTERS) expect(rows.some((r) => r.page === ROOMS[c.room].href), c.id).toBe(true);
    for (const g of GAMES) if (g.path) expect(rows.some((r) => r.page === g.path), g.id).toBe(true);
  });
});

describe('reading an address', () => {
  it('knows a page by its route', () => {
    expect(isPage('/guilds/[slug]', '/guilds/night-owls')).toBe(true);
    expect(isPage('/guilds/[slug]', '/guilds')).toBe(false);
    expect(isPage('/guilds/[slug]', '/guilds/')).toBe(false);
    expect(isPage('/guilds', '/guilds/')).toBe(true);
    expect(isPage('/', '/')).toBe(true);
    expect(isPage('/archives/[term]/replay', '/archives/f26/replay')).toBe(true);
  });

  it('takes the route with a name of its own before one with a part', () => {
    expect(routeOf('/schools/confirm')).toBe('/schools/confirm');
    expect(routeOf('/schools/rutgers')).toBe('/schools/[slug]');
    expect(routeOf('/admin/events')).toBe('/admin/events');
    expect(routeOf('/admin/plus')).toBe('/admin/[section]');
    expect(routeOf('/nowhere/at/all')).toBeNull();
  });
});

describe('docs/WAYS_IN.md', () => {
  const said = (side: Side, row: Row): string => {
    if (row.site.link !== undefined) return `Only from a link. ${row.site.link}`;
    if (side === 'app' && row.app?.never) return `Not shown. ${row.app.never}`;
    const steps = walk(side, row.page);
    const words = steps.map((s) => (s.start !== undefined ? (steps.length === 1 ? s.start : `\`${s.page}\``) : s.by!)).join(' › ');
    const only = steps.map((s) => s.when).filter(Boolean).join(', and ');
    return `${words}${only ? `. Only while ${only}` : ''}`;
  };
  const count = (side: Side, row: Row): string => (row.site.link !== undefined || (side === 'app' && row.app?.never) ? '' : String(taps(walk(side, row.page))));
  const back = (row: Row): string => {
    if (row.back) return row.back;
    const up = parentOf(row.page.replace(/\[[^\]]+\]/g, 'x'));
    return up === null ? 'No key: a tab, or a screen with its own way on' : `\`${up}\``;
  };
  const cell = (text: string): string => text.replace(/\|/g, '\\|');

  it('is the list as written, a row a page', async () => {
    const lines = [
      '# Ways in',
      '',
      'How a player gets to every page without typing its address: what is pressed from where Afterclass opens, how many presses that is, and where the back key leads. Written from `scripts/ways-in.mjs` by `apps/web/src/platform/ways-in.test.ts`. Do not edit: change the list there, then run that test with `-u`. The rule, and what holds it, is in [FRONTEND.md](FRONTEND.md) §9c.',
      '',
      'A press on a tab or on a key of the bar counts as one; a page where Afterclass opens counts as none. "The same" in the app column means the iPhone app takes the same way.',
      '',
      '| Page | The way in | Presses | In the iPhone app | Presses | Back |',
      '| --- | --- | --- | --- | --- | --- |',
      ...rows.map((row) => {
        const site = said('site', row);
        const app = said('app', row);
        return `| \`${row.page}\` | ${cell(site)} | ${count('site', row)} | ${app === site ? 'The same' : cell(app)} | ${app === site ? '' : count('app', row)} | ${cell(back(row))} |`;
      }),
      '',
    ];
    await expect(lines.join('\n')).toMatchFileSnapshot('../../../../docs/WAYS_IN.md');
  });
});
