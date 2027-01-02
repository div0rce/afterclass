// Drunk Deadline's door and words (docs/DEADLINE.md §5, ADR-0050): who is let in, what each of the others is told,
// what every line on the page says, and the cover only the player's own arcade gets.
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deadline as dl, type platform, type runs } from '@quad/core';

const state = vi.hoisted(() => ({ player: undefined as unknown, home: undefined as unknown, asked: [] as (string | null)[] }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: state.player, refresh: () => Promise.resolve() }) }));
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    state.asked.push(path);
    return { data: path ? state.home : undefined, error: '', reload: () => undefined };
  },
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/deadline', useRouter: () => ({ push: () => undefined }) }));
import { DeadlineRoom } from './deadline';
import { chase, DeadlineGame, whyLate } from './deadline-game';
import { cueOf } from './deadline-hands';
import { nightWords } from './deadline-nights';
import DeadlineCover from './deadline-cover';
import { adultCovers } from './adult-covers';
import { ArcadeShelf, ShelfOf } from './arcade-shelf';

const GAME = /drunk|11:57|submit it/i;
const DRINK = /\b(beers?|wine|vodka|shots?|booze|alcohol|drinks?|drinking|bottles?|party|parties|keg|cups?|hangover|tipsy|wasted)\b/i;
const home = (more: Partial<runs.RunHome> = {}): runs.RunHome => ({ open: true, name: 'Drunk Deadline', best: null, today: null, color: null, words: null, top: [], ...more });
const draw = (open = true): string => renderToStaticMarkup(<DeadlineRoom open={open} />);

beforeEach(() => {
  state.player = { card: { handle: 'ana' }, details: { age: 'adult' } };
  state.home = home();
  state.asked = [];
});

describe('the door', () => {
  it('asks a visitor to sign in and the server nothing', () => {
    state.player = null;
    const html = draw();
    expect(html).toContain('18 and over');
    expect(html).toContain('Sign in');
    expect(html).not.toMatch(GAME);
    expect(state.asked).not.toContain('/api/v1/runs/deadline');
  });
  it('sends an account that is not past the 18 and over line to it, and asks no age', () => {
    state.home = home({ open: false, standing: 'age' });
    const html = draw();
    expect(html).toContain('18 and over');
    expect(html).toContain('href="/start?next=%2Fdeadline"');
    expect(html).not.toMatch(/<button|Under 18|older\?/);
    expect(html).not.toMatch(GAME);
  });
  it('turns away a player under 18, with a way on', () => {
    state.home = home({ open: false, standing: 'minor' });
    const html = draw();
    expect(html).toContain('The rest of the arcade is yours.');
    expect(html).toContain('href="/arcade"');
    expect(html).not.toMatch(GAME);
  });
  it('says nothing is open while the game is off', () => {
    for (const html of [draw(false), ((state.home = home({ open: false })), draw())]) {
      expect(html).toContain('Nothing is open here yet.');
      expect(html).not.toMatch(GAME);
    }
  });
  it('keeps the game in a file of its own, asked for only once the player is in', () => {
    const door = readFileSync(new URL('./deadline.tsx', import.meta.url), 'utf8');
    expect(door).toContain("import('./deadline-game')");
    expect(door).not.toMatch(/^import [^;]*from '\.\/deadline-(game|scene|cover)'/m);
  });
});

describe('what a round says', () => {
  const at = (more: Partial<dl.State>): dl.State => Object.assign(dl.start(7), more);

  it('has one short line for every step', () => {
    const said = (['lid', 'write', 'tabs', 'file', 'submit'] as const).map((step) => cueOf(at({ step })));
    expect(said).toEqual(['Hold the corner down', 'Slap any eight keys', 'Find History 101', 'Drag the file into the box', 'Press Submit']);
    expect(cueOf(at({ step: 'write', typed: 6 }))).toBe('2 more');
    expect(cueOf(at({ step: 'write', asleep: true, nudges: 0 }))).toBe('Tap your head. Wake up');
    expect(cueOf(at({ phase: 'email', caught: [] }))).toBe('Email the professor: grab five nice words');
  });
  it('says what the cat and the phone want of you', () => {
    expect(cueOf(at({ step: 'write', trouble: 'cat' }))).toBe('Slap eight keys around the cat');
    expect(cueOf(at({ step: 'write', trouble: 'phone', ring: 20 }))).toBe('Slap the phone quiet');
    // Waking up comes first.
    expect(cueOf(at({ step: 'write', trouble: 'phone', ring: 20, asleep: true }))).toBe('Tap your head. Wake up');
    expect(cueOf(at({ step: 'write', practice: true, typed: 1 }))).toBe('3 more');
  });
  it('counts to the next player ahead from the board, and makes up nobody', () => {
    const row = (handle: string, score: number, you = false): runs.RunRow => ({ place: 1, player: { handle } as platform.PlayerCard, score, you });
    expect(chase([row('ana', 900), row('bo', 840), row('me', 828, true)])).toBe('12 behind @bo');
    expect(chase([row('ana', 900), row('me', 900, true)])).toBe('Level with @ana');
    for (const top of [[], [row('me', 900, true), row('ana', 1)], [row('ana', 900)]]) expect(chase(top)).toBe('');
  });
  it('shows tonight, and the nights handed in this month, as the server has them', () => {
    const html = renderToStaticMarkup(<DeadlineGame home={home({ nights: { tonight: 2, beaten: [0, 2] } })} reload={() => undefined} />);
    expect(html).toContain('Tonight: the fan is on high');
    expect(html.match(/handed in this month/g)).toHaveLength(2);
    expect(html.match(/not yet/g)).toHaveLength(3);
    expect(html.match(/data-tonight/g)).toHaveLength(1);
    expect(nightWords(5)).toBe(nightWords(0));
    // Nothing is said of a night the server did not name.
    expect(renderToStaticMarkup(<DeadlineGame home={home()} reload={() => undefined} />)).not.toContain('Tonight');
  });
  it('says what got you, for every way to miss it', () => {
    expect(whyLate(at({ step: 'lid' }))).toBe('The laptop never opened.');
    expect(whyLate(at({ step: 'write', typed: 7 }))).toBe('You were 1 key short.');
    expect(whyLate(at({ step: 'write', typed: 6 }))).toBe('You were 2 keys short.');
    expect(whyLate(at({ step: 'tabs' }))).toBe('You never found the class page.');
    expect(whyLate(at({ step: 'file' }))).toBe('The file never landed in the box.');
    expect(whyLate(at({ step: 'submit' }))).toBe('You were one button away.');
    expect(whyLate(at({ step: 'submit', faces: 4 }))).toBe('You slept on the keyboard 4 times.');
  });
  it('never names a drink, a bottle or a party, in what it says or what it draws', () => {
    for (const file of ['deadline', 'deadline-game', 'deadline-nights', 'deadline-scene', 'deadline-cover']) {
      const source = readFileSync(new URL(`./${file}.tsx`.replace('scene.tsx', 'scene.ts'), import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); // the comments say what it keeps out
      expect(DRINK.exec(source)?.[0], file).toBeUndefined();
    }
    for (const word of dl.WORDS) expect(word.text).not.toMatch(DRINK);
  });
});

// The site keeps the owner's name for it; the App Store does not take drinking games, so the app has another (ADR-0062).
describe('in the iPhone app', () => {
  it('is called what the server says, on its page and on its cover', () => {
    const page = (name: string): string => renderToStaticMarkup(<DeadlineGame home={home({ name })} reload={() => undefined} />);
    expect(page('Drunk Deadline')).toContain('<h1>Drunk Deadline</h1>');
    expect(page('Deadline')).toContain('<h1>Deadline</h1>');
    expect(page('Deadline')).toContain('<title>Deadline · Afterclass</title>');
    expect(page('Deadline')).not.toMatch(/drunk/i);
    const words = (name: string): string[] => [...renderToStaticMarkup(<DeadlineCover name={name} />).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1] as string);
    expect(words('DRUNK DEADLINE').slice(0, 2)).toEqual(['DRUNK', 'DEADLINE']);
    expect(words('DEADLINE')).toEqual(['DEADLINE', '11:59', 'SUBMIT']);
  });
  it('has nothing in it that says drunk: not in Swift, a drawing, or a file the game is drawn by', () => {
    const app = new URL('../../../ios/', import.meta.url);
    const files = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(swift|json|plist|strings|xcstrings)$/.test(f));
    expect(files.length).toBeGreaterThan(100);
    const said = (text: string): string | undefined => /\bdrunk\w*/i.exec(text)?.[0];
    for (const file of files) expect(said(readFileSync(new URL(file, app), 'utf8')), file).toBeUndefined();
    for (const file of ['deadline-game.tsx', 'deadline-nights.tsx', 'deadline-lesson.ts', 'deadline-scene.ts', 'deadline-cover.tsx', '../app/(platform)/privacy/page.tsx']) expect(said(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), file).toBeUndefined();
  });
});

describe('the cover', () => {
  const shelf: platform.ArcadeAdultsResponse['shelf'] = [{ key: 'deadline', cover: 'deadline', name: 'DRUNK DEADLINE', tagline: 'It’s 11:57. Submit it.', when: 'Play anytime', url: '/deadline' }];

  it('opens the game', () => {
    const html = renderToStaticMarkup(<>{adultCovers(shelf)}</>);
    expect(html).toContain('href="/deadline"');
    expect(html).toContain('Play DRUNK DEADLINE');
  });
  it('is asked for only by a player who said 18 or over', () => {
    state.home = { shelf };
    const page = <ArcadeShelf season={[]} later={[]} shown="" />;
    for (const player of [null, { details: { age: null } }, { details: { age: 'minor' } }]) {
      state.player = player;
      expect(renderToStaticMarkup(page)).not.toContain('<li');
    }
    expect(state.asked.filter(Boolean)).toEqual([]);
    state.player = { details: { age: 'adult' } };
    expect(renderToStaticMarkup(page)).toContain('/deadline');
  });
  it('joins the shelf without leaving a row short, however many games are on', () => {
    const css = readFileSync(new URL('./arcade.css', import.meta.url), 'utf8'); // four is its default
    const some = (name: string, n: number) => Array.from({ length: n }, (_, i) => <li key={`${name}-${i}`} />);
    for (let season = 4; season <= 16; season += 1) {
      const rows = renderToStaticMarkup(<ShelfOf season={some('season', season)} later={some('later', 4)} shown="" adults={adultCovers(shelf)} />).split('<ol ').slice(1);
      const [first = 0, more = 0] = rows.map((r) => r.split('<li').length - 1);
      // The page's columns follow the shelf as it stands now, not as the server first counted it.
      const beside = Number(/data-across="(\d)"/.exec(rows[0] ?? '')?.[1]);
      expect(beside * 2, `${season} covers`).toBe(first);
      if (beside !== 4) expect(css, `${season} covers`).toContain(`.ar-page:has(> [data-across='${beside}']) {\n  --shelf: ${beside};`);
      const across = Number(/--shelf:(\d+)/.exec(rows[1] ?? '')?.[1] ?? 1) * 2;
      expect([first % 2, more % across], `${season} covers`).toEqual([0, 0]);
      expect(first, `${season} covers`).toBeLessThanOrEqual(8);
      expect(first + more, `${season} covers`).toBeGreaterThan(season);
    }
  });
});
