import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlatformHost } from './host';
import { COVERS } from './covers';
import { lineup, loadGames, type GameDefinition } from './games';

vi.mock('next/font/google', () => ({
  Dela_Gothic_One: () => ({ variable: 'font-display' }),
  Figtree: () => ({ variable: 'font-text' }),
  League_Gothic: () => ({ variable: 'font-poster' }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }), usePathname: () => '/' }));
const { Landing } = await import('./landing');
const { Shell } = await import('./shell');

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

describe('Landing', () => {
  const WEEK1 = Date.parse('2026-12-01T22:00:00Z');
  const DAY = 86_400_000;
  const games = loadGames({ ...env, AFTERCLASS_WEEK1_AT: '2026-12-01T22:00:00Z' });
  // As the app renders it: inside the Afterclass shell, which brings the bar and the tab bar.
  const render = (now: number, list: readonly GameDefinition[] = games) =>
    renderToStaticMarkup(
      <Shell fonts="">
        <Landing lineup={lineup(list, now)} now={now} />
      </Shell>,
    );
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  /** Links inside the games themselves (the hero and the shelf), not the bars around them. */
  const gameHrefs = (html: string) => hrefs(html.slice(html.indexOf('<main'), html.indexOf('</main>')));
  const escaped = (text: string) => text.replaceAll("'", '&#x27;');

  it('links to the daily game only while it is on, and never puts it among the weekly games', () => {
    const now = WEEK1 + 3600_000;
    const off = render(now);
    expect(hrefs(off)).not.toContain('/daily');
    const on = renderToStaticMarkup(
      <Shell fonts="">
        <Landing lineup={lineup(games, now)} now={now} daily />
      </Shell>,
    );
    expect(hrefs(on)).toContain('/daily');
    expect(gameHrefs(on)).toEqual(gameHrefs(off));
    expect(games.map((g) => g.id)).not.toContain('daily');
  });

  it('opens with the name and the promise', () => {
    const html = render(WEEK1 + 3600_000);
    expect(html).toMatch(/<h1 class="ac-bar-name"><a class="ac-bar-mark" href="\/">Afterclass<\/a><\/h1>/);
    expect(html).toContain('New game every week.');
  });

  it('carries the same three tabs as every other page, for visitors too, and You as a button in the bar', () => {
    const html = render(WEEK1 + 3600_000);
    const bar = html.slice(html.indexOf('<nav class="ac-nav"'), html.indexOf('</nav>'));
    expect(bar).toContain('href="/feed"');
    for (const room of ['/shop', '/scores', '/friends', '/guilds', '/events']) expect(bar).not.toContain(`href="${room}"`);
    expect(bar).toContain('aria-current="page"'); // the arcade is lit on the homepage
    const tabs = html.slice(html.indexOf('<nav class="ac-tabs"'));
    for (const label of ['Feed', 'Arcade', 'Room']) expect(tabs).toContain(label);
    for (const label of ['Shop', 'Scores', 'Friends', 'You']) expect(tabs).not.toContain(label);
    expect(tabs).not.toContain('href="/you"');
    // The You button comes with the player, once the page knows who is reading (scripts/e2e-platform.mjs).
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

  it('links only playable games; upcoming ones show release dates a week apart, winter break skipped', () => {
    const html = render(WEEK1 + 3600_000);
    expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol']));
    expect(html.match(/Out now/g)).toHaveLength(1);
    for (const date of ['Dec 8', 'Dec 15', 'Dec 22', 'Jan 19', 'Jan 26']) expect(html).toContain(`>${date}</time>`);
  });

  it('offers students elsewhere one way to ask for their school, apart from the games', () => {
    const html = render(WEEK1 + 3600_000);
    expect(html.match(/href="\/schools"/g)).toHaveLength(1);
    expect(html).toContain('Don&#x27;t see your school?');
    expect(html).toContain('>Bring Afterclass to your campus</a>');
    // It comes after the games, never ahead of them, and is not a game link.
    expect(html.indexOf('href="/schools"')).toBeGreaterThan(html.indexOf('</main>'));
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
    expect(gameHrefs(html)).toEqual([]);
  });

  it('features the next game with its cover once it is enabled and released', () => {
    const html = render(WEEK1 + 7 * DAY + 1, games.map((g) => (g.id === 'rps' ? { ...g, enabled: true } : g)));
    expect(html).toContain('<a href="https://afterclass.lol/rps" class="ac-play">Play now</a>');
    expect(html).not.toContain('<canvas');
    expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol', 'https://afterclass.lol/rps']));
  });

  it('sets dark type on a featured game whose color is light', () => {
    const allOut = render(Date.parse('2027-01-26T22:00:00Z') + 1, games.map((g) => ({ ...g, enabled: true }))); // THE BUTTON's week, after winter break
    expect(allOut).toMatch(/class="ac-hero"[^>]*style="--game:#ffcc00;--game-ink:#0b0d1c"/);
    expect(render(WEEK1 + 1)).toMatch(/class="ac-hero"[^>]*style="--game:#cc0033;--game-ink:#fff"/);
  });

  it('shows "Soon" instead of a date that has passed for a game that is not out yet', () => {
    const html = render(WEEK1 + 8 * DAY); // Dec 9: RPS was due Dec 8 but is still disabled
    expect(html).toContain('Soon');
    expect(html).not.toContain('Dec 8');
  });

  describe('before launch is set', () => {
    const unset = loadGames(env);
    const html = render(WEEK1 + 3600_000, unset);

    it('shows no "Out now", no date and no countdown', () => {
      expect(html).not.toContain('Out now');
      expect(html).not.toContain('<time');
      expect(html).not.toContain('class="ac-count"');
      expect(html).not.toContain('Starts in');
    });

    it('labels Quad early access and the rest by their week', () => {
      expect(html.match(/class="ac-when">Early access</g)).toHaveLength(1);
      for (const week of [2, 3, 4, 5, 6]) expect(html).toContain(`class="ac-when">Week ${week}<`);
    });

    it('keeps Quad playable from the homepage', () => {
      expect(html).toContain('<a href="https://quad.afterclass.lol" class="ac-play">Play now</a>');
      expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol']));
    });
  });
});
