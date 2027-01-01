// The seven pregame games' pages (docs/PARTY.md §6b): what each phone says and, more to the point, what it
// keeps to itself. The rules are tested beside the API (apps/api/src/platform/*-rules.test.ts).
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { party } from '@quad/core';
import { percent, wall } from './due';
import { FirealarmScreen, beepMs } from './firealarm';
import { BUZZ_SAYS, holdBuzzes } from './native';
import { dummy, stepAt, turnOf, verdict } from './noise';
import { lineFor as courtLine } from './ontrial';
import { ENDINGS, GAME_NAMES, SCREENS, startLabel } from './party';
import { Name } from './party-name';
import { aimAt, seconds, wonBy, type Room } from './pregame-kit';
import { lineAt, sideBySide } from './readroom';
import { nightName, onDesk, togo } from './snitch';
import { nameFor, nearness, placesOf } from './wrongstop';

vi.mock('./player', () => ({ usePlayer: () => ({ player: { university: { slug: 'rutgers' } } }) }));
vi.mock('next/navigation', () => ({ useParams: () => ({}), useRouter: () => ({}), usePathname: () => '/party' }));

const NOW = 1_800_000_000_000;
const IDS = ['ana', 'ben', 'cat', 'dee', 'eve', 'fay'];
const PREGAME = ['readroom', 'due', 'snitch', 'firealarm', 'ontrial', 'wrongstop', 'noise'];
const room = (id: string | null, view: unknown, you: string): Room => ({
  code: 'BCDF', seq: 1, now: NOW, you: { handle: you, host: true, playing: true }, members: [], room: 12, games: [], last: null,
  game: id ? { id, n: 1, deadline: null, view } : null,
});
const begin = (id: string, ids = IDS): unknown => party.GAMES[id]!.start({ players: ids, seed: 'seed', at: NOW });
const on = (id: string, state: unknown, who: string | null): string => {
  const Screen = SCREENS[id]!;
  return renderToStaticMarkup(<Screen room={room(id, party.GAMES[id]!.view(state, who, (x) => x), who ?? 'zed')} move={() => Promise.resolve('')} />);
};
/** The words a person reads, without the drawings. */
const words = (html: string): string => html.replaceAll(/<svg[\s\S]*?<\/svg>/g, '').replaceAll(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replaceAll(/\s+/g, ' ');

it('a long name is cut in the middle, so two that differ only at the end stay apart', () => {
  const html = (of: string): string => renderToStaticMarkup(<Name of={of} />);
  expect(html('@walkthrough')).toBe('<span class="pty-cut"><span>@walkthr</span><span>ough</span></span>');
  expect(html('@walkthrough2')).toBe('<span class="pty-cut"><span>@walkthro</span><span>ugh2</span></span>');
  expect(['you', '@ana', 'Computer'].map(html)).toEqual(['you', '@ana', 'Computer']);
  // The end is the part that never gives way.
  const css = readFileSync(new URL('./party.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.pty-cut > :last-child \{\s*flex: none;/);
  expect(css).toMatch(/\.pty-cut > :first-child \{\s*min-width: 0;\s*overflow: hidden;\s*text-overflow: ellipsis;/);
});

describe('every pregame game', () => {
  it.each(PREGAME)('%s has a screen, an ending and a name, and draws for a player and for somebody watching', (id) => {
    expect(ENDINGS[id]).toBeDefined();
    expect(GAME_NAMES[id]).toBeDefined();
    for (const who of ['ana', 'ben', null]) {
      const html = on(id, begin(id), who);
      expect(html).toContain('<h1');
      // Page copy has no long dashes (docs/DESIGN.md).
      expect(words(html)).not.toMatch(/[—–]/);
    }
  });
  it.each(PREGAME)('%s plays itself to an ending the lobby can draw', (id) => {
    const game = party.GAMES[id]!;
    let state = begin(id);
    if (id === 'snitch') state = game.move(state, 'ana', { t: 'night', minutes: 30 }, NOW);
    for (let i = 0; i < 2_000 && !game.results(state); i += 1) state = game.tick(state, game.deadline(state) as number);
    const results = game.results(state)!.map((r) => ({ handle: r.userId, score: r.score, place: r.place }));
    const Ending = ENDINGS[id]!;
    const html = renderToStaticMarkup(<Ending room={{ members: [] }} last={{ gameId: id, n: 1, together: game.together ?? false, results, ending: game.ending!(state, (x) => x) }} />);
    expect(html).toContain('<h2');
  });
  it('sets its frame where a game can always paint over it, whichever sheet a page loads first', () => {
    const css = readFileSync(new URL('./pregame-kit.css', import.meta.url), 'utf8');
    expect(css).toMatch(/^:where\(\.gk\) \{/m);
    expect(css).not.toMatch(/^\.gk \{/m);
  });
});

describe('the kit', () => {
  it('counts whole seconds and never below nothing', () => expect([seconds(1_001), seconds(1_000), seconds(-5)]).toEqual([2, 1, 0]));
  it('throws at whoever it is let go over, or the nearest one it points at, and never on a nudge', () => {
    const faces = [{ seat: 2, x: 50, y: 0, r: 30 }, { seat: 5, x: 250, y: 0, r: 30 }];
    expect(aimAt({ x: 150, y: 400 }, { x: 60, y: 10 }, faces)).toBe(2);
    expect(aimAt({ x: 150, y: 400 }, { x: 165, y: 340 }, faces)).toBe(5);
    expect(aimAt({ x: 150, y: 400 }, { x: 155, y: 395 }, faces)).toBeNull();
    expect(aimAt({ x: 150, y: 400 }, { x: 150, y: 600 }, faces)).toBeNull();
  });
  it('names a winner, a tie, or nobody at all', () => {
    expect(wonBy([{ handle: 'ana', score: 3 }, { handle: 'ben', score: 1 }])).toBe('@ana wins');
    expect(wonBy([{ handle: 'ana', score: 3 }, { handle: 'ben', score: 3 }])).toBe('2 way tie');
    expect(wonBy([{ handle: 'ana', score: 0 }, { handle: 'ben', score: 0 }])).toBe('Nobody won that');
  });
});

describe('Read the Room', () => {
  it('reads a finger as a place on the line, and never off it', () => {
    const box = { top: 100, height: 200 };
    expect([lineAt(100, box), lineAt(200, box), lineAt(400, box), lineAt(0, box)]).toEqual([0, 50, 100, 0]);
  });
  it('sets two guesses at one place side by side', () => {
    const lanes = sideBySide([50, 50, 51, 90]);
    expect(new Set(lanes.slice(0, 3)).size).toBe(3);
    expect(lanes[3]).toBe(0);
  });
});

describe('Due at 11:59', () => {
  it('has a clock that ends at 11:59, and a battery that is never 0% while it is on', () => {
    expect([wall(120_000), wall(61_000), wall(0), wall(-9)]).toEqual(['11:57:00', '11:57:59', '11:59:00', '11:59:00']);
    expect([percent(party.project.BATTERY_MS), percent(1)]).toEqual([9, 1]);
  });
});

describe('Snitch', () => {
  it('brings every note to the desk in turn, however many were passed on', () => {
    for (const all of [[], [1], [1, 2], [1, 2, 3], [1, 2, 3, 4, 5]]) {
      const turns = Math.max(1, Math.ceil(all.length / 2));
      expect(Array.from({ length: turns }, (_, turn) => onDesk(all, turn)).flat()).toEqual(all);
      expect(onDesk(all, turns)).toEqual(onDesk(all, 0));
    }
  });
  it('says how long is left the way a person would', () => {
    expect([togo(0), togo(59_000), togo(60 * 60_000), togo(95 * 60_000)]).toEqual(['Done', '1 min', '1 h', '1 h 35 min']);
    expect(party.secret.NIGHTS.map(nightName)).toEqual(['30 min', '1 hour', '2 hours', '4 hours']);
  });
  it('shows no mission on a phone nobody is holding', () => {
    const state = party.GAMES['snitch']!.move(begin('snitch'), 'ana', { t: 'night', minutes: 60 }, NOW);
    const html = words(on('snitch', state, 'ben'));
    expect(html).toContain('Hold a note to read it.');
    for (const m of party.secret.MISSIONS) expect(html).not.toContain(m);
  });
  afterEach(() => vi.unstubAllGlobals());
  it('hands the whole night to the phone at once, in words that give nothing away', async () => {
    const seen: unknown[] = [];
    vi.stubGlobal('window', { location: { pathname: '/party/BCDF' }, webkit: { messageHandlers: { afterclass: { postMessage: async (m: unknown) => (seen.push(m), true) } } } });
    expect(await holdBuzzes([NOW + 1, NOW + 2])).toBe(true);
    expect(await holdBuzzes([])).toBe(true);
    expect(seen).toEqual([{ do: 'buzzes', at: [NOW + 1, NOW + 2], ...BUZZ_SAYS, path: '/party/BCDF' }, { do: 'buzzes', at: [], ...BUZZ_SAYS, path: '/party/BCDF' }]);
    expect(JSON.stringify(BUZZ_SAYS)).not.toMatch(/mission|snitch|secret/i);
    vi.stubGlobal('window', { location: { pathname: '/party/BCDF' } });
    expect(await holdBuzzes([NOW + 1])).toBe(false);
  });
  it('asks for it with the message the iPhone app listens for', () => {
    expect(readFileSync(new URL('../../../ios/Afterclass/Native.swift', import.meta.url), 'utf8')).toContain('case "buzzes":');
    expect(readFileSync(new URL('../../../ios/Checks/main.swift', import.meta.url), 'utf8')).toMatch(/^buzzChecks\(\)$/m);
  });
});

describe('Fire Alarm', () => {
  it('only ever beeps faster', () => {
    const gaps = Array.from({ length: party.fire.HEATS + 1 }, (_, i) => beepMs(i));
    expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
    expect(new Set(gaps).size).toBe(gaps.length);
  });
  const view = (you: party.fire.FireView['you'], more: Partial<party.fire.FireView> = {}): string =>
    renderToStaticMarkup(<FirealarmScreen room={room('firealarm', { phase: 'live', round: 1, endsAt: 0, people: IDS.map((handle) => ({ handle, lives: 3, dark: false })), most: 3, heat: 4, on: 'ana', n: 1, last: null, you, ...more }, 'ana')} move={() => Promise.resolve('')} />);
  const you = { seat: 0, alarm: null, to: [], smokeUntil: 0, shot: false };
  it('is the alarm for whoever has it, and can be thrown only once the job is done', () => {
    const busy = view({ ...you, alarm: { job: 'cover', off: [], done: false }, to: [1, 2] });
    expect(busy).toContain('Cover the detector.');
    expect(busy).not.toContain('Throw it');
    expect(view({ ...you, alarm: { job: 'cover', off: [], done: true }, to: [1, 2] })).toContain('Throw it at @ben');
    expect(view(you, { on: 'ben' })).toContain('@ben has it.');
  });
  it('never flashes: no sheet of it changes color in an animation', () => {
    const css = readFileSync(new URL('./firealarm.css', import.meta.url), 'utf8');
    const frames = [...css.matchAll(/@keyframes[^{]+\{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('');
    expect(frames.length).toBeGreaterThan(50);
    expect(frames).not.toMatch(/background|color|filter/);
  });
});

describe('On Trial', () => {
  it('tells each phone what to do, and the jury nothing of the count', () => {
    const view: party.trial.TrialView = { phase: 'roast', endsAt: NOW, n: 1, cases: 6, accused: 'ana', roast: 'ben', defend: 'cat', charge: 0, you: { part: 'roast', vote: null, canSwap: false }, jury: 3, voted: 0, verdict: null };
    expect(courtLine(view, 'ben')).toBe('Stand up. Make it hurt.');
    expect(courtLine({ ...view, you: { part: 'jury', vote: null, canSwap: false } }, 'dee')).toBe('@ben says they did it.');
    expect(courtLine({ ...view, phase: 'vote', voted: 2, you: { part: 'jury', vote: true, canSwap: false } }, 'dee')).toBe('2 of 3 in.');
  });
});

describe('Wrong Stop', () => {
  it("goes by the campus's own name for it, and a plain one anywhere else", () => {
    expect([nameFor('rutgers'), nameFor('nowhere'), nameFor(undefined)]).toEqual(['RU Screw', 'Wrong Stop', 'Wrong Stop']);
    expect(startLabel({ last: null }, 'wrongstop', 'rutgers')).toBe('RU Screw');
    expect(startLabel({ last: null }, 'wrongstop')).toBe('Wrong Stop');
  });
  it('has something to say for every set of jobs a crew can be dealt', () => {
    for (const crew of Object.values(party.stops.CREWS)) for (const duties of crew) {
      const places = placesOf(duties);
      expect(places.length).toBeGreaterThan(0);
      expect(places.length).toBeLessThanOrEqual(3);
      expect(new Set(places.map((p) => p.name)).size).toBe(places.length);
    }
    expect(placesOf(['who', 'where'])).toEqual([{ name: 'The list', line: 'Say who gets off, and where.' }]);
    // Asked twice it says the same: nothing is written back into the list of places.
    expect(placesOf(['who'])).toEqual([{ name: 'The list', line: 'Say who gets off.' }]);
  });
  it('brings things down the road as they come, and not before', () => {
    expect(nearness(NOW + 7_000, NOW)).toBeNull();
    expect(nearness(NOW + 3_000, NOW)).toBe(0.5);
    expect(nearness(NOW, NOW)).toBe(1);
    expect(nearness(NOW - 400, NOW)).toBeNull();
  });
});

describe('Noise Complaint', () => {
  it('is on one step everywhere, counted from the downbeat', () => {
    expect([stepAt(NOW - 1, NOW, 300), stepAt(NOW, NOW, 300), stepAt(NOW + 899, NOW, 300)]).toEqual([null, 0, 2]);
  });
  it("draws the faker's drum as busy as anybody else's", () => {
    for (let taps = 3; taps <= 5; taps += 1) for (let round = 0; round < 10; round += 1) {
      const hits = dummy(taps, round);
      expect(hits[0]).toBe(0);
      expect(new Set(hits).size).toBe(taps);
      expect(hits.every((h) => h >= 0 && h < party.beat.STEPS)).toBe(true);
    }
  });
  it("turns every phone's drum its own way, so the faker's is not the odd one out", () => {
    for (let round = 0; round < 10; round += 1) expect(new Set(Array.from({ length: party.beat.STEPS }, (_, seat) => turnOf(seat, round))).size).toBe(party.beat.STEPS);
    for (let i = 0; i < 40; i += 1) {
      const state = party.GAMES['noise']!.start({ players: IDS, seed: `s${i}`, at: NOW });
      const real = IDS.filter((who) => !(party.GAMES['noise']!.view(state, who, (x) => x) as party.beat.NoiseView).you?.fake);
      const drawn = real.map((who) => [...on('noise', state, who).matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="15"/g)].map((m) => `${Math.round(Number(m[1]))},${Math.round(Number(m[2]))}`).sort().join(' '));
      expect(drawn[0]).not.toBe('');
      expect(new Set(drawn).size).toBeGreaterThan(1);
    }
  });
  it('makes no sound when a drum is hit: the table is the drum', () => {
    const src = readFileSync(new URL('./noise.tsx', import.meta.url), 'utf8');
    const hit = src.slice(src.indexOf('const hit ='), src.indexOf('const taps ='));
    expect(hit).toContain("buzz('thud')");
    expect(hit).not.toMatch(/play\(|feel\(/);
  });
  it('says what the vote came to', () => {
    const reveal = { beat: [0], votes: [], stole: null };
    expect(verdict({ phase: 'show', faker: 'ana', reveal }, 'ben')).toBe('It was @ana all along');
    expect(verdict({ phase: 'show', faker: 'ana', reveal }, 'ana')).toBe('You got away with it');
    expect(verdict({ phase: 'show', faker: 'ana', reveal: { ...reveal, stole: true } }, 'ben')).toBe('@ana knew the beat anyway');
  });
});
