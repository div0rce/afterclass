import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGame } from '@quad/config';
import { isPlatformHost } from './host';
import { COVERS } from './covers';
import { lineup, loadGames, loadWeeks, type GameDefinition, type WeekSlot } from './games';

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
  const launched = { ...env, AFTERCLASS_WEEK1_AT: '2026-12-01T22:00:00Z' };
  const games = loadGames(launched);
  const weeks = loadWeeks(launched);
  // As the app renders it: inside the Afterclass shell, which brings the bar and the tab bar.
  const render = (now: number, list: readonly GameDefinition[] = games, slots: readonly WeekSlot[] = weeks) =>
    renderToStaticMarkup(
      <Shell fonts="">
        <Landing lineup={lineup(list, now, slots)} now={now} />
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
        <Landing lineup={lineup(games, now, weeks)} now={now} daily />
      </Shell>,
    );
    expect(hrefs(on)).toContain('/daily');
    // Today's game sits above the week's game; the weekly games are the same with it or without.
    expect(gameHrefs(on)).toEqual(['/daily', ...gameHrefs(off)]);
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

  it('puts today\'s game and this week\'s game on top, in that order, ahead of everything else', () => {
    const now = WEEK1 + 3600_000;
    const html = renderToStaticMarkup(
      <Shell fonts="">
        <Landing lineup={lineup(games, now, weeks)} now={now} daily />
      </Shell>,
    );
    const daily = html.indexOf('class="ac-daily"');
    const hero = html.indexOf('class="ac-hero"');
    expect(daily).toBeGreaterThan(-1);
    expect(hero).toBeGreaterThan(daily);
    expect(html.indexOf('id="ar-next-h"')).toBeGreaterThan(hero);
  });

  it('shows the weeks ahead with their covers and the day each opens, the re-run week included', () => {
    const html = render(WEEK1 + 3600_000);
    for (const g of games) expect(COVERS[g.id]).toBeDefined();
    for (const id of ['rps', 'bracket']) expect(html).toContain(escaped(games.find((g) => g.id === id)!.tagline));
    // The Hunt is staged, so it is not in the weekly lineup: its registry entry names it in its planned week.
    expect(html).toContain(escaped(getGame('hunt')!.tagline));
    // Quad is the hero on its own canvas; RPS, the bracket, the re-run week and the hunt are ahead.
    const next = html.slice(html.indexOf('id="ar-next-h"'), html.indexOf('id="ar-later-h"'));
    expect(next.match(/class="ac-art"/g)).toHaveLength(4);
    for (const date of ['Dec 7', 'Dec 14', 'Dec 21', 'Jan 25']) expect(html).toContain(`>${date}</time>`);
    expect(html).toContain('One of these comes back.');
  });

  it('lists the games for later by their covers, with no day, no countdown and no link', () => {
    const html = render(WEEK1 + 3600_000);
    const later = html.slice(html.indexOf('id="ar-later-h"'), html.indexOf('</main>'));
    expect(later.match(/class="ac-art"/g)).toHaveLength(4);
    for (const name of ['SIX DEGREES', 'OUTBREAK', 'HITMAN', 'THE BUTTON']) expect(later).toContain(`>${name}</h3>`);
    expect(later).not.toMatch(/<time|<a |ac-when|ac-next/);
  });

  it('links only playable games, and lists nothing as played while the first week is still on', () => {
    const html = render(WEEK1 + 3600_000);
    expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol']));
    expect(html).not.toContain('id="ar-past-h"');
  });

  it('lists the games whose week is over below, the latest first, each still open to play', () => {
    const on = games.map((g) => (g.id === 'hunt' ? g : { ...g, enabled: true }));
    const html = render(Date.parse('2026-12-15T12:00:00Z'), on); // Tuesday of the bracket's week
    const past = html.slice(html.indexOf('id="ar-past-h"'), html.indexOf('</main>'));
    expect(html).toContain('<a href="https://afterclass.lol/bracket" class="ac-play">Play now</a>');
    expect(past.indexOf('Play RPS')).toBeGreaterThan(-1);
    expect(past.indexOf('Play QUAD')).toBeGreaterThan(past.indexOf('Play RPS'));
    // Each carries the day its week opened.
    expect(past).toContain('>Dec 7</time>');
    expect(past).toContain('>Dec 1</time>');
    expect(past).not.toContain('bracket');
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
    // Week 2 opens Monday Dec 7 at campus midnight, 5 days and 6 hours after this Tuesday 6 pm.
    expect(html).toContain('aria-label="RPS is out in 5 days 6 hours 0 minutes"');
  });

  it('before launch, counts down to Quad and links nowhere', () => {
    const html = render(WEEK1 - 2 * DAY);
    expect(html).toContain('Starts in');
    expect(html).toContain('aria-label="QUAD starts in 2 days 0 hours 0 minutes"');
    expect(html.match(/class="ac-count"/g)).toHaveLength(1);
    expect(gameHrefs(html)).toEqual([]);
  });

  it('features the next game with its cover once it is enabled and released', () => {
    const html = render(Date.parse('2026-12-07T05:00:00Z') + 1, games.map((g) => (g.id === 'rps' ? { ...g, enabled: true } : g)));
    expect(html).toContain('<a href="https://afterclass.lol/rps" class="ac-play">Play now</a>');
    expect(html).not.toContain('<canvas');
    expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol', 'https://afterclass.lol/rps']));
  });

  it('sets dark type on a featured game whose color is light', () => {
    const allOut = render(Date.parse('2026-12-15T12:00:00Z'), games.map((g) => ({ ...g, enabled: true }))); // the bracket's week
    expect(allOut).toMatch(/class="ac-hero"[^>]*style="--game:#ffd635;--game-ink:#0b0d1c"/);
    expect(render(WEEK1 + 1)).toMatch(/class="ac-hero"[^>]*style="--game:#cc0033;--game-ink:#fff"/);
  });

  it('names a re-run week by the game that comes back once an operator has chosen it', () => {
    const slots = weeks.map((w) => (w.week === 4 ? { ...w, gameId: 'rps' } : w));
    const html = render(WEEK1 + 3600_000, games, slots);
    expect(html).toContain('RPS is back.');
    expect(html).not.toContain('One of these comes back.');
  });

  describe('before launch is set', () => {
    const unset = loadGames(env);
    const html = render(WEEK1 + 3600_000, unset, loadWeeks(env));

    it('shows no "Out now", no date and no countdown', () => {
      expect(html).not.toContain('Out now');
      expect(html).not.toContain('<time');
      expect(html).not.toContain('class="ac-count"');
      expect(html).not.toContain('Starts in');
    });

    it('labels Quad early access and the rest by their week', () => {
      expect(html.match(/class="ar-early">Early access</g)).toHaveLength(1);
      for (const week of [2, 3, 4, 5]) expect(html).toContain(`class="ac-when">Week ${week}<`);
    });

    it('keeps Quad playable from the homepage', () => {
      expect(html).toContain('<a href="https://quad.afterclass.lol" class="ac-play">Play now</a>');
      expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol']));
    });
  });
});
