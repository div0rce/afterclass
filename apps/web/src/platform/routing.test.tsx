import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGame } from '@quad/config';
import { isPlatformHost } from './host';
import { COVERS } from './covers';
import { announced, laterCount, lineup, loadGames, loadWeeks, type GameDefinition, type WeekSlot } from './games';

vi.mock('next/font/google', () => ({
  Dela_Gothic_One: () => ({ variable: 'font-display' }),
  Figtree: () => ({ variable: 'font-text' }),
  League_Gothic: () => ({ variable: 'font-poster' }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }), usePathname: () => '/' }));
const { Landing } = await import('./landing');
const { dailyAskAgainIn, dailyKeyLabel } = await import('./landing-client');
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
  /** The shelf's covers, one string each, in the order they stand. */
  const covers = (html: string) => html.slice(html.indexOf('class="ac-shelf"'), html.indexOf('</main>')).split('<li ').slice(1);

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
    // Today's game has a band of its own; the weekly games are the same with it or without.
    expect(gameHrefs(on).filter((href) => href !== '/daily')).toEqual(gameHrefs(off));
    expect(gameHrefs(on).filter((href) => href === '/daily')).toHaveLength(1);
    expect(games.map((g) => g.id)).not.toContain('daily');
    // With no account to ask about, the band's key says Play.
    expect(on).toMatch(/class="ac-daily-play"[^>]*>Play</);
  });

  it('says what the daily band\'s key can truly offer today', () => {
    expect(dailyKeyLabel(undefined, 0)).toEqual({ text: 'Play', key: true }); // not asked yet, or a visitor
    expect(dailyKeyLabel('ready', 200)).toEqual({ text: 'Play', key: true });
    expect(dailyKeyLabel('playing', 200)).toEqual({ text: 'Play', key: true });
    expect(dailyKeyLabel('done', 200)).toEqual({ text: 'Results', key: true });
    // Nothing to play: plain words, nothing that looks like a key.
    expect(dailyKeyLabel('closed', 200)).toEqual({ text: 'Back tomorrow', key: false });
    expect(dailyKeyLabel(undefined, 404)).toEqual({ text: 'Not here yet', key: false });
  });

  it('asks about the daily again a moment after today\'s game closes, and not when there is nothing to wait for', () => {
    const now = Date.parse('2027-01-20T23:00:00.000Z');
    // An hour to the campus's midnight: the page left open overnight asks for tomorrow's answer then.
    expect(dailyAskAgainIn('2027-01-21T00:00:00.000Z', now)).toBe(3600_000 + 1000);
    // No game today, a close already past, or a date that is not one: no timer is set.
    expect(dailyAskAgainIn(undefined, now)).toBeNull();
    expect(dailyAskAgainIn('2027-01-20T22:00:00.000Z', now)).toBeNull();
    expect(dailyAskAgainIn('soon', now)).toBeNull();
    // A browser timer cannot run longer than this.
    expect(dailyAskAgainIn('2028-01-21T00:00:00.000Z', now)).toBe(2 ** 31 - 1);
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

  it('puts this week\'s game on top, the game slot\'s line under it, then today\'s game, then the shelf', () => {
    const now = WEEK1 + 3600_000;
    const html = renderToStaticMarkup(
      <Shell fonts="">
        <Landing lineup={lineup(games, now, weeks)} now={now} daily />
      </Shell>,
    );
    const order = ['class="ac-motto"', 'class="ac-hero"', 'class="ar-slot"', 'class="ac-daily"', 'class="ac-shelf"'].map((part) => html.indexOf(part));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // One shelf, with no headings over it: every cover says where its game stands.
    expect(html.match(/class="ac-shelf"/g)).toHaveLength(1);
    expect(html).not.toMatch(/id="ar-(next|later|past)-h"/);
  });

  it('stands the game\'s art above its card, and only Quad\'s mural behind it', () => {
    const quad = render(WEEK1 + 3600_000);
    expect(quad).toMatch(/class="ac-hero"[^>]*data-art="mural"/);
    const rps = render(Date.parse('2026-12-07T05:00:00Z') + 1, games.map((g) => (g.id === 'rps' ? { ...g, enabled: true } : g)));
    expect(rps).toMatch(/class="ac-hero"[^>]*data-art="stage"/);
    // The scene comes first and closes before the card opens: the card is never inside the art.
    const art = rps.indexOf('class="ac-hero-art"');
    const scene = rps.indexOf('class="ac-stage"');
    const card = rps.indexOf('class="ac-hero-card"');
    expect(scene).toBeGreaterThan(art);
    expect(rps.indexOf('</svg></div>', scene)).toBeLessThan(card);
  });

  it('keeps the shelf to two full rows whatever the week', () => {
    const on = games.map((g) => ({ ...g, enabled: true }));
    for (const day of ['2026-11-29T12:00:00Z', '2026-12-02T12:00:00Z', '2026-12-08T12:00:00Z', '2026-12-15T12:00:00Z', '2026-12-22T12:00:00Z', '2027-01-26T12:00:00Z', '2027-02-10T12:00:00Z']) {
      const html = render(Date.parse(day), on);
      const count = covers(html).length;
      expect(count, day).toBeGreaterThanOrEqual(4);
      expect(count % 2, day).toBe(0);
      // The page tells the styles how many covers are half of them.
      expect(html, day).toContain(`class="ar-page" style="--shelf:${count / 2}"`);
    }
  });

  it('stands Valentine on the shelf while it is announced: one more cover that says "Coming soon", never a link', () => {
    const on = games.map((g) => ({ ...g, enabled: true }));
    const withSoon = (now: number, list: readonly GameDefinition[] = games) =>
      renderToStaticMarkup(
        <Shell fonts="">
          <Landing lineup={lineup(list, now, weeks, announced(now, launched))} now={now} />
        </Shell>,
      );
    const html = withSoon(WEEK1 + 3600_000);
    const all = covers(html);
    // Four weeks ahead, Valentine, then three of the games for later: eight, in two full rows.
    expect(all).toHaveLength(8);
    const cover = all[4]!;
    expect(cover).toContain('>VALENTINE</h3>');
    expect(cover).toContain('class="ac-art"');
    expect(cover).toContain('class="ac-when">Coming soon<');
    expect(cover).toContain(getGame('valentine')!.tagline);
    expect(cover).not.toMatch(/<time|<a |ac-next|href/);
    expect(all.slice(5).map((c) => /<h3[^>]*>([^<]*)</.exec(c)?.[1])).toEqual(['SIX DEGREES', 'OUTBREAK', 'HITMAN']);
    expect(html).not.toContain('/valentine');
    // Whatever the week, the shelf with it on is still two full rows, and it is there once.
    for (const day of ['2026-12-02T12:00:00Z', '2026-12-08T12:00:00Z', '2026-12-15T12:00:00Z', '2026-12-22T12:00:00Z', '2027-01-26T12:00:00Z', '2027-02-10T12:00:00Z']) {
      const page = withSoon(Date.parse(day), on);
      const count = covers(page).length;
      expect(count % 2, day).toBe(0);
      expect(page, day).toContain(`class="ar-page" style="--shelf:${count / 2}"`);
      expect(page.match(/>VALENTINE<\/h3>/g), day).toHaveLength(1);
    }
    // Out of season it is not on the shelf at all.
    for (const day of ['2026-11-29T12:00:00Z', '2027-02-14T12:00:00Z', '2027-04-01T12:00:00Z']) expect(withSoon(Date.parse(day), on), day).not.toContain('VALENTINE');
  });

  it("opens Valentine's cover into its room once the game is on and its days have come: one link, and the line says so", () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ac-'));
    const file = path.join(dir, 'games.json');
    writeFileSync(file, JSON.stringify({ valentine: { enabled: true } }));
    const on = { ...launched, AFTERCLASS_GAMES_FILE: file };
    const page = (iso: string): string =>
      renderToStaticMarkup(
        <Shell fonts="">
          <Landing lineup={lineup(games, Date.parse(iso), weeks, announced(Date.parse(iso), on))} now={Date.parse(iso)} />
        </Shell>,
      );
    const cover = (html: string): string => covers(html).find((c) => c.includes('>VALENTINE</h3>')) ?? '';
    // Switched on and still weeks away: announced, nothing to press.
    const before = cover(page('2026-12-24T12:00:00Z'));
    expect(before).toContain('class="ac-when">Coming soon<');
    expect(before).not.toMatch(/<a |href/);
    const open = page('2027-02-01T12:00:00Z');
    expect(cover(open)).toContain('<a href="/valentine" class="ac-cover" aria-label="Play VALENTINE">');
    expect(cover(open)).toContain('class="ac-when">Out now<');
    expect(cover(open)).not.toContain('Coming soon');
    expect(open.match(/>VALENTINE<\/h3>/g)).toHaveLength(1);
    expect(covers(open).length % 2).toBe(0);
    expect(cover(page('2027-02-14T12:00:00Z'))).toContain('class="ac-when">Matches soon<');
    expect(cover(page('2027-02-20T12:00:00Z'))).toContain('class="ac-when">Matches are out<');
    expect(page('2027-03-02T12:00:00Z')).not.toContain('VALENTINE');
  });

  it('stands a head-to-head game on the shelf as "1v1" and opens it, only while it is on', () => {
    const now = WEEK1 + 3600_000;
    const { id, name, tagline, path } = getGame('squirrels')!;
    const all = covers(
      renderToStaticMarkup(
        <Shell fonts="">
          <Landing lineup={lineup(games, now, weeks, announced(now, launched), [{ id, name, tagline, path: path! }])} now={now} />
        </Shell>,
      ),
    );
    // The duel, four weeks ahead, Valentine, then two of the games for later: eight, in two full rows.
    expect(all).toHaveLength(8);
    expect(all[0]).toContain('href="/squirrels"');
    expect(all[0]).toContain('class="ac-when">1v1<');
    expect(all[0]).toContain('class="ac-art"');
    expect(render(now)).not.toContain('/squirrels');
  });

  it('fills the shelf to eight with the games for later, and drops one sooner than leave a row short', () => {
    expect(laterCount(4, 4)).toBe(4); // 8
    expect(laterCount(3, 4)).toBe(3); // 6, not 7
    expect(laterCount(5, 4)).toBe(3); // 8
    expect(laterCount(7, 4)).toBe(1); // 8
    expect(laterCount(8, 4)).toBe(0);
    expect(laterCount(0, 4)).toBe(4);
    expect(laterCount(1, 4)).toBe(3); // 4, not 5
    expect(laterCount(9, 4)).toBe(3); // 12: six beside the stage, six under it
  });

  it('shows the weeks ahead with their covers and the day each opens, the re-run week included', () => {
    const html = render(WEEK1 + 3600_000);
    for (const g of games) expect(COVERS[g.id]).toBeDefined();
    for (const id of ['rps', 'bracket']) expect(html).toContain(escaped(games.find((g) => g.id === id)!.tagline));
    // The Hunt is staged, so it is not in the weekly lineup: its registry entry names it in its planned week.
    expect(html).toContain(escaped(getGame('hunt')!.tagline));
    // Quad is the hero on its own canvas; RPS, the bracket, the re-run week and the hunt are ahead,
    // first on the shelf and in that order.
    const ahead = covers(html).slice(0, 4);
    expect(ahead.map((cover) => /<time[^>]*>([^<]*)<\/time>/.exec(cover)?.[1])).toEqual(['Dec 7', 'Dec 14', 'Dec 21', 'Jan 25']);
    for (const cover of ahead) expect(cover).toContain('class="ac-art"');
    expect(html).toContain('One of these comes back.');
  });

  it('ends the shelf with the games for later: a cover that says "Later", with no day, no countdown and no link', () => {
    const html = render(WEEK1 + 3600_000);
    const later = covers(html).slice(4);
    expect(later).toHaveLength(4);
    ['SIX DEGREES', 'OUTBREAK', 'HITMAN', 'THE BUTTON'].forEach((name, i) => expect(later[i]).toContain(`>${name}</h3>`));
    for (const cover of later) {
      expect(cover).toContain('class="ac-art"');
      expect(cover).toContain('class="ac-when">Later<');
      expect(cover).not.toMatch(/<time|<a |ac-next/);
    }
  });

  it('links only playable games, and lists nothing as played while the first week is still on', () => {
    const html = render(WEEK1 + 3600_000);
    expect(new Set(gameHrefs(html))).toEqual(new Set(['https://quad.afterclass.lol']));
    expect(html).not.toContain('Still open');
  });

  it('stands the games whose week is over first on the shelf, in the order they ran, each still open to play', () => {
    const on = games.map((g) => (g.id === 'hunt' ? g : { ...g, enabled: true }));
    const html = render(Date.parse('2026-12-15T12:00:00Z'), on); // Tuesday of the bracket's week
    expect(html).toContain('<a href="https://afterclass.lol/bracket" class="ac-play">Play now</a>');
    const [first, second, ...rest] = covers(html);
    expect(first).toContain('aria-label="Play QUAD"');
    expect(second).toContain('aria-label="Play RPS"');
    for (const cover of [first, second]) expect(cover).toContain('class="ac-when">Still open<');
    // The week's own game is on top and nowhere on the shelf; nothing after the played games is a link.
    expect(rest.join('')).not.toMatch(/<a |Still open|bracket/);
  });

  it('says a game that was put away after its week has ended, and links nowhere', () => {
    const shut = games.map((g) => (g.id === 'rps' ? { ...g, enabled: true } : g.id === 'quad' ? { ...g, status: 'archived' as const } : g));
    const html = render(Date.parse('2026-12-08T12:00:00Z'), shut); // Tuesday of RPS's week, Quad archived
    const [first] = covers(html);
    expect(first).toContain('>QUAD</h3>');
    expect(first).toContain('class="ac-when">Ended<');
    expect(first).not.toContain('<a ');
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
