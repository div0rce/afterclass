import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let at = '/';
vi.mock('next/navigation', () => ({ usePathname: () => at }));
const { Bones, SHAPES, shapeOf } = await import('./bones');

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : []));
/** Every address the app has, route groups left out: `/guilds/[slug]`. */
const routes = files(path.join(SRC, 'app'))
  .filter((f) => path.basename(f) === 'page.tsx')
  .map((f) => `/${path.relative(path.join(SRC, 'app'), path.dirname(f)).split(path.sep).filter((p) => p && !/^\(.*\)$/.test(p)).join('/')}`);

/** Pages with nothing to wait for, or that draw their own waiting screen (the room's floor, the arcade's covers, Quad's board). */
const OWN = ['/', '/arcade', '/canvas', '/home/room', '/room', '/room/[handle]', '/wrapped', '/you', '/partners', '/partners/deal', '/partners/media-kit', '/policy', '/privacy', '/terms', '/signin', '/signin/confirm', '/unsubscribe', '/valentine', '/schools/confirm', '/schools/unsubscribe', '/archives/[term]', '/archives/[term]/replay'];

describe('the shapes of a page that is loading', () => {
  it('every page has its own, or is known to need none', () => {
    const without = routes.filter((r) => !OWN.includes(r) && !SHAPES[r] && !Object.keys(SHAPES).some((k) => k.endsWith('/') && r.startsWith(k)));
    expect(without, 'add the page to SHAPES in platform/bones.tsx').toEqual([]);
  });

  it('names no page that is gone', () => {
    expect(Object.keys(SHAPES).filter((k) => !routes.some((r) => (k.endsWith('/') ? r.startsWith(k) : r === k)))).toEqual([]);
  });

  it('finds the page itself before the pages under it', () => {
    expect(shapeOf('/guilds')).toBe(SHAPES['/guilds']);
    expect(shapeOf('/guilds/night-owls')).toBe(SHAPES['/guilds/']);
    expect(shapeOf('/partners/plan/abc')).toBe(SHAPES['/partners/plan/']);
    expect(shapeOf('/never-made')).toEqual(['title', 'rows 5 72']);
  });

  it('draws every shape it names, and says one word to a screen reader', () => {
    for (const [key, shape] of Object.entries(SHAPES)) {
      at = key;
      const html = renderToStaticMarkup(<Bones />);
      expect(html, key).toContain('role="status"');
      expect(html, key).toContain('aria-label="Loading"');
      expect(html, key).not.toMatch(/NaN|undefined/);
      expect(html.replace(/<[^>]+>/g, ''), key).toBe('');
      for (const one of shape) expect(['title', 'field', 'pills', 'rows', 'card', 'cols', 'strip', 'tiles', 'poster', 'profile'], one).toContain(one.split(' ')[0]);
      const rows = shape.filter((s) => s.startsWith('rows')).reduce((n, s) => n + Number(s.split(' ')[1]), 0);
      expect(html.match(/bn-row"/g)?.length ?? 0, key).toBe(rows);
    }
  });

  it('no screen waits with a word where its shape should be', () => {
    // A key that says it is busy ("Loading…" on "Load more") is a key, not a screen.
    const bad = files(SRC).flatMap((f) => {
      const text = readFileSync(f, 'utf8');
      return [...text.matchAll(/<(p|span|div)\b[^>]*>\s*(?:\{[^}<]*)?Loading(?:…|\.\.\.)/g)].map(() => path.relative(SRC, f));
    });
    expect(bad).toEqual([]);
  });
});
