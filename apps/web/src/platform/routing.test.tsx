import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlatformHost } from './host';
import { lineup, loadGames } from './games';
import { platformRedirect } from '../proxy';
import { fetchQuadLive } from './quad-live';

vi.mock('next/font/google', () => ({ Archivo: () => ({ variable: 'font-ui' }) }));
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
  it('sends other paths on the platform host back to the landing page', () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    expect(platformRedirect('afterclass.lol', '/canvas')).toBe(true);
    expect(platformRedirect('afterclass.lol', '/')).toBe(false);
    expect(platformRedirect('afterclass.lol', '/live/quad')).toBe(false);
  });

  it('leaves tenant hosts alone', () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    expect(platformRedirect('rutgers.localhost', '/canvas')).toBe(false);
    expect(platformRedirect('quad.afterclass.lol', '/signin')).toBe(false);
  });
});

describe('Landing', () => {
  const WEEK1 = Date.parse('2026-12-01T22:00:00Z');
  const games = loadGames({ ...env, AFTERCLASS_WEEK1_AT: '2026-12-01T22:00:00Z' });
  const render = (live: Parameters<typeof Landing>[0]['live']) =>
    renderToStaticMarkup(<Landing lineup={lineup(games, WEEK1 + 3600_000)} live={live} now={WEEK1 + 3600_000} />);

  it('features Week 01 Quad with PLAY NOW pointing at its subdomain', () => {
    const html = render(null);
    expect(html).toContain('COLLEGE HAS A MULTIPLAYER MODE.');
    expect(html).toContain('NEW GAME. EVERY WEEK.');
    expect(html).toContain('WEEK 01');
    expect(html).toContain('LIVE NOW');
    expect(html).toMatch(/<a href="https:\/\/quad\.afterclass\.lol" class="ac-play">PLAY NOW<\/a>/);
    expect(html).toContain('href="https://quad.afterclass.lol/signin"');
  });

  it('links only playable games; upcoming ones are COMING SOON with anticipated dates', () => {
    const html = render(null);
    const gameLinks = [...html.matchAll(/href="(https:\/\/[a-z]+\.afterclass\.lol)"/g)].map((m) => m[1]);
    expect(new Set(gameLinks)).toEqual(new Set(['https://quad.afterclass.lol']));
    expect(html.match(/COMING SOON/g)).toHaveLength(5);
    expect(html).toContain('Tue, Dec 8, 5:00 PM EST');
    expect(html.match(/Anticipated/g)?.length).toBeGreaterThanOrEqual(5);
  });

  it('shows no numbers when the live canvas is unavailable', () => {
    const html = render(null);
    expect(html).not.toContain('Pixels painted');
    expect(html).toContain('Live preview unavailable right now.');
  });

  it('shows real counts from the live canvas', () => {
    const html = render({ width: 100, height: 100, palette: 'default', painted: 2500, cells: [] });
    expect(html).toContain('2,500');
    expect(html).toContain('25%');
  });

  it('never rounds a real but tiny painted share down to zero', async () => {
    const { formatCoverage } = await import('./landing-client');
    expect(formatCoverage(17 / 655.36)).toBe('<0.1%');
    expect(formatCoverage(0)).toBe('0%');
    expect(formatCoverage(4.26)).toBe('4.3%');
    expect(formatCoverage(42.6)).toBe('43%');
  });

  it('marks unbuilt platform features as coming soon and has no dead links', () => {
    const html = render(null);
    expect(html).toMatch(/Shop <i>Soon<\/i>/);
    expect(html).toMatch(/Leaderboards <i>Soon<\/i>/);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    for (const href of hrefs) expect(href).toMatch(/^(\/|#games|https:\/\/quad\.afterclass\.lol(\/signin)?)$/);
  });
});

describe('fetchQuadLive', () => {
  it('returns null instead of throwing for an unusable API origin', async () => {
    await expect(fetchQuadLive('https://quad.afterclass.lol', { AFTERCLASS_API_ORIGIN: 'ftp://127.0.0.1:1' })).resolves.toBeNull();
    await expect(fetchQuadLive('https://quad.afterclass.lol', { AFTERCLASS_API_ORIGIN: 'not a url' })).resolves.toBeNull();
  });
});
