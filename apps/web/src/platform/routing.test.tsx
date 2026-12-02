import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlatformHost } from './host';
import { COVERS } from './covers';
import { lineup, loadGames, type GameDefinition } from './games';
import { platformRedirect } from '../proxy';

vi.mock('next/font/google', () => ({
  Dela_Gothic_One: () => ({ variable: 'font-display' }),
  Figtree: () => ({ variable: 'font-text' }),
  League_Gothic: () => ({ variable: 'font-poster' }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
const { Landing } = await import('./landing');

const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isPlatformHost', () => {
  it('recognizes the configured root host, with or without a port or trailing dot', () => {
    expect(isPlatformHost('afterclass.lol', env)).toBe(true);
    expect(isPlatformHost('AfterClass.lol:443', env)).toBe(true);
    expect(isPlatformHost('afterclass.lol.', env)).toBe(true);
    expect(isPlatformHost('afterclass.localhost:3002', env)).toBe(true);
  });

  it('never treats a game or university tenant host as the platform', () => {
    expect(isPlatformHost('quad.afterclass.lol', env)).toBe(false);
    expect(isPlatformHost('rutgers.localhost', { AFTERCLASS_PLATFORM_HOST: 'rutgers.localhost' })).toBe(false);
  });

  it('is fail-closed when nothing is configured', () => {
    expect(isPlatformHost('afterclass.lol', {})).toBe(false);
    expect(isPlatformHost('', env)).toBe(false);
    expect(isPlatformHost(null, env)).toBe(false);
  });
});

describe('platform proxy', () => {
  it('sends every other path on the platform host back to the homepage', () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    expect(platformRedirect('afterclass.lol', '/canvas')).toBe(true);
    expect(platformRedirect('afterclass.lol', '/signin')).toBe(true);
    expect(platformRedirect('afterclass.lol', '/')).toBe(false);
  });

  it('leaves tenant hosts alone', () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    expect(platformRedirect('rutgers.localhost', '/canvas')).toBe(false);
    expect(platformRedirect('quad.afterclass.lol', '/signin')).toBe(false);
  });
});

describe('Landing', () => {
  const WEEK1 = Date.parse('2026-12-01T22:00:00Z');
  const DAY = 86_400_000;
  const games = loadGames({ ...env, AFTERCLASS_WEEK1_AT: '2026-12-01T22:00:00Z' });
  const render = (now: number, list: readonly GameDefinition[] = games) => renderToStaticMarkup(<Landing lineup={lineup(list, now)} now={now} />);
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  const escaped = (text: string) => text.replaceAll("'", '&#x27;');

  it('opens with the name and the promise', () => {
    const html = render(WEEK1 + 3600_000);
    expect(html).toContain('<h1 class="ac-wordmark">Afterclass</h1>');
    expect(html).toContain('New game every week.');
  });

  it('features live Quad with PLAY NOW pointing at its subdomain', () => {
    const html = render(WEEK1 + 3600_000);
    expect(html).toContain('<a href="https://quad.afterclass.lol" class="ac-play">Play now</a>');
    expect(html).toContain('<canvas'); // Quad's own living canvas is its artwork
  });

  it('shows every game with its cover and tagline', () => {
    const html = render(WEEK1 + 3600_000);
    for (const g of games) {
      expect(COVERS[g.id]).toBeDefined();
      expect(html).toContain(escaped(g.tagline));
    }
    expect(html.match(/class="ac-art"/g)).toHaveLength(games.length);
  });

  it('links only playable games; upcoming ones show release dates a week apart', () => {
    const html = render(WEEK1 + 3600_000);
    expect(new Set(hrefs(html))).toEqual(new Set(['https://quad.afterclass.lol']));
    expect(html.match(/Out now/g)).toHaveLength(1);
    for (const date of ['Dec 8', 'Dec 15', 'Dec 22', 'Dec 29', 'Jan 5']) expect(html).toContain(`>${date}</time>`);
  });

  it('counts down to the next release only', () => {
    const html = render(WEEK1 + 3600_000);
    expect(html.match(/class="ac-count"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="RPS is out in 6 days 23 hours 0 minutes"');
  });

  it('before launch, counts down to Quad and links nowhere', () => {
    const html = render(WEEK1 - 2 * DAY);
    expect(html).toContain('Starts in');
    expect(html).toContain('aria-label="QUAD starts in 2 days 0 hours 0 minutes"');
    expect(html.match(/class="ac-count"/g)).toHaveLength(1);
    expect(hrefs(html)).toEqual([]);
  });

  it('features the next game with its cover once it is enabled and released', () => {
    const html = render(WEEK1 + 7 * DAY + 1, games.map((g) => (g.id === 'rps' ? { ...g, enabled: true } : g)));
    expect(html).toContain('<a href="https://rps.afterclass.lol" class="ac-play">Play now</a>');
    expect(html).not.toContain('<canvas');
    expect(new Set(hrefs(html))).toEqual(new Set(['https://quad.afterclass.lol', 'https://rps.afterclass.lol']));
  });

  it('sets dark type on a featured game whose color is light', () => {
    const allOut = render(WEEK1 + 35 * DAY + 1, games.map((g) => ({ ...g, enabled: true }))); // THE BUTTON's week
    expect(allOut).toMatch(/class="ac-hero"[^>]*style="--game:#ffcc00;--game-ink:#0b0d1c"/);
    expect(render(WEEK1 + 1)).toMatch(/class="ac-hero"[^>]*style="--game:#cc0033;--game-ink:#fff"/);
  });

  it('shows "Soon" instead of a date that has passed for a game that is not out yet', () => {
    const html = render(WEEK1 + 8 * DAY); // Dec 9: RPS was due Dec 8 but is still disabled
    expect(html).toContain('Soon');
    expect(html).not.toContain('Dec 8');
  });
});
