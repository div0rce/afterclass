import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { character, party } from '@quad/core';
import { KitchenEnding, KitchenScreen, clock, flickWay, foodName, hintFor, newsFor, settle, stage, tapMove } from './kitchen';
import { FoodArt, ProblemArt, StationSign, StationTop } from './kitchen-art';
import { ENDINGS, Ended, GAME_NAMES, SCREENS, gameOrder, phaseFrom, startLabel } from './party';

const k = party.orderUp;
type View = party.orderUp.KitchenView;
type You = NonNullable<View['you']>;
type Food = party.orderUp.FoodView;

const food = (over: Partial<Food> = {}): Food => ({ id: 1, part: 'patty', state: 'raw', ...over });
const you = (over: Partial<You> = {}): You => ({ stations: ['grill'], edges: [{ way: 'left', handle: 'ben', stations: ['window'], dark: false }, { way: 'right', handle: 'cat', stations: ['board'], dark: false }], crates: ['lettuce'], counter: [], tool: [], plate: [], orders: [], fire: null, ...over });
const view = (over: Partial<View> = {}): View => ({ phase: 'cook', round: 1, endsAt: 100_000, problem: null, score: 0, served: 0, walkouts: 0, lightsUntil: 0, said: null, you: you(), ...over });
const room = (v: View): party.RoomView => ({
  code: 'BCDF', seq: 1, now: 10_000, you: { handle: 'ana', host: true, playing: v.you !== null },
  members: [{ handle: 'ana', card: { handle: 'ana', look: character.called('ana') }, host: true, here: true, playing: true }],
  room: 12, games: [], game: { id: 'kitchen', n: 1, deadline: null, view: v }, last: null,
});
const draw = (v: View): string => renderToStaticMarkup(<KitchenScreen room={room(v)} move={() => Promise.resolve('')} />);

describe('a flick', () => {
  const ring = ['up', 'right', 'left'] as const;
  it('goes to the edge it points at, long and slow or short and quick', () => {
    expect(flickWay(0, -60, 900, ring)).toBe('up');
    expect(flickWay(70, 12, 900, ring)).toBe('right');
    expect(flickWay(-24, 4, 120, ring)).toBe('left');
  });
  it('is not a flick when it is a nudge, or a short slow drag', () => {
    expect(flickWay(0, -19, 50, ring)).toBeNull();
    expect(flickWay(0, -55, 251, ring)).toBeNull();
    expect(flickWay(0, 0, 10, ring)).toBeNull();
  });
  it('at an edge with nobody past it goes nowhere, and never to somebody else', () => {
    expect(flickWay(0, 90, 100, ring)).toBeNull();
    expect(flickWay(90, 0, 100, ['up'])).toBeNull();
    expect(flickWay(0, -90, 100, [])).toBeNull();
  });
});

describe('the counter', () => {
  it('keeps every thing where it is until it leaves', () => {
    const none = [null, null, null, null, null];
    const three = settle(none, [7, 8, 9]);
    expect(three).toEqual([7, 8, 9, null, null]);
    const two = settle(three, [7, 9]);
    expect(two).toEqual([7, null, 9, null, null]);
    expect(settle(two, [7, 9, 12])).toEqual([7, 12, 9, null, null]);
  });
  it('is the same list when nothing changed, so the page does not draw for nothing', () => {
    const now = [7, null, 9, null, null];
    expect(settle(now, [9, 7])).toBe(now);
  });
});

describe('a tap on something on the counter', () => {
  it('starts it, plates it, or picks it up to be sent on', () => {
    expect(tapMove(you(), food()).t).toBe('put');
    expect(tapMove(you(), food({ state: 'ready' })).t).toBe('hold');
    expect(tapMove(you(), food({ part: 'lettuce' })).t).toBe('hold');
    expect(tapMove(you({ stations: ['window'] }), food({ state: 'ready' })).t).toBe('plate');
    expect(tapMove(you({ stations: ['window'] }), food({ state: 'burnt' })).t).toBe('hold');
  });
  it('picks it up when the station is full or on fire, and when the plate is full', () => {
    expect(tapMove(you({ tool: [food({ id: 2 }), food({ id: 3 })] }), food()).t).toBe('hold');
    expect(tapMove(you({ fire: 'grill' }), food()).t).toBe('hold');
    expect(tapMove(you({ stations: ['window'], plate: [food({ id: 2 }), food({ id: 3 }), food({ id: 4 })] }), food({ state: 'ready' })).t).toBe('hold');
  });
});

describe('a timed job', () => {
  it('is early, right and late by the numbers the server judges by', () => {
    for (const part of ['patty', 'fries', 'soda'] as const) {
      const work = k.WORK[k.MADE_AT[part] as 'grill'];
      if (work.kind !== 'timed') throw new Error('timed');
      expect([stage(part, work.from - 1), stage(part, work.from), stage(part, work.to), stage(part, work.to + 1)]).toEqual(['early', 'now', 'now', 'late']);
    }
    expect(stage('lettuce', 0)).toBe('now');
  });
});

describe('the one short line', () => {
  const says = (v: Partial<View>): string | undefined => hintFor(view(v))?.text;
  it('teaches the job in hand in round one', () => {
    expect(says({ you: you({ orders: [{ id: 1, dish: 'burger', at: 0, until: 9 }] }) })).toBe('Only you see this. Shout it.');
    expect(says({ you: you({ counter: [food()] }) })).toBe('Tap it to start.');
    expect(says({ you: you({ tool: [food({ since: 1 })] }) })).toBe('Tap it in the green.');
    expect(says({ you: you({ counter: [food({ state: 'ready' })] }) })).toBe('Flick it to the window.');
    expect(says({ you: you({ counter: [food({ part: 'fries' })] }) })).toBe('Pass it on. The fryer needs it.');
  });
  it('is quiet after that, unless something is wrong', () => {
    expect(hintFor(view({ round: 2, you: you({ counter: [food()] }) }))).toBeNull();
    expect(says({ round: 4, you: you({ fire: 'grill' }) })).toBe('Tap it out!');
    expect(says({ round: 4, you: you({ counter: [1, 2, 3, 4, 5].map((id) => food({ id })) }) })).toBe('Full. Nothing can land.');
  });
  it('says nothing between rounds or to somebody watching', () => {
    expect(hintFor(view({ phase: 'rest' }))).toBeNull();
    expect(hintFor(view({ you: null }))).toBeNull();
  });
  it('fits a phone 320 wide: 34 characters at most', () => {
    const every = [...Object.keys(k.MADE_AT)].flatMap((part) => (['raw', 'ready', 'burnt'] as const).map((state) => says({ you: you({ counter: [food({ part: part as Food['part'], state })] }) }) ?? ''));
    for (const line of every) expect(line.length, line).toBeLessThanOrEqual(34);
  });
});

describe('the news', () => {
  it('is told from where you stand', () => {
    expect(newsFor(view({ said: { n: 1, kind: 'served', dish: 'melt', points: 150 } }), false)).toEqual({ text: 'melt +150', good: true });
    expect(newsFor(view({ said: { n: 1, kind: 'fire' }, you: you({ fire: 'grill' }) }), false)?.text).toBe('Your grill is on fire!');
    expect(newsFor(view({ said: { n: 1, kind: 'fire' } }), false)?.text).toBe('Fire!');
    expect(newsFor(view({ said: { n: 1, kind: 'swap' } }), true)?.text).toBe("You're on the grill now");
    expect(newsFor(view({ said: { n: 1, kind: 'swap' } }), false)?.text).toBe('Two stations traded');
    expect(newsFor(view(), false)).toBeNull();
  });
});

it('counts down in minutes and seconds and never below zero', () => {
  expect([clock(120_000), clock(61_001), clock(900), clock(-5)]).toEqual(['2:00', '1:02', '0:01', '0:00']);
});

describe('the drawings', () => {
  it('give every part three shapes of its own, and every station and problem a picture', () => {
    const all = k.PARTS.flatMap((part) => (['raw', 'ready'] as const).map((state) => renderToStaticMarkup(<FoodArt part={part} state={state} />)));
    expect(new Set(all).size).toBe(k.PARTS.length * 2);
    for (const part of ['patty', 'toast', 'fries', 'tenders', 'soda'] as const) expect(all).not.toContain(renderToStaticMarkup(<FoodArt part={part} state="burnt" />));
    expect(new Set(k.STATIONS.map((s) => renderToStaticMarkup(<StationSign station={s} />))).size).toBe(6);
    expect(new Set(k.STATIONS.map((s) => renderToStaticMarkup(<StationTop station={s} />))).size).toBe(6);
    expect(new Set(k.PROBLEMS.map((p) => renderToStaticMarkup(<ProblemArt problem={p} />))).size).toBe(4);
  });
});

describe('the screen', () => {
  it('names every key for somebody who cannot see it, and has one heading', () => {
    const html = draw(view({ you: you({ counter: [food({ state: 'ready' })], tool: [food({ id: 2, since: 0 })] }) }));
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain(`aria-label="${foodName({ part: 'patty', state: 'ready' })}"`);
    expect(html).toContain('aria-label="Next to you: @ben, window"');
    expect(html).toContain('aria-label="Your counter"');
  });
  it('tells somebody watching when they play, and shows them no order and no key', () => {
    const html = draw(view({ you: null }));
    expect(html).toContain('You&#x27;re in the next one.');
    expect(html).not.toContain('kt-ticket');
    expect(html).not.toContain('<button');
  });
  it('marks a phone that is asleep on the edge it is past', () => {
    expect(draw(view({ you: you({ edges: [{ way: 'up', handle: 'ben', stations: ['window'], dark: true }] }) }))).toContain('data-asleep="true"');
  });
  it('carries no color countdown over the whole phone and no way to a shop', () => {
    const src = ['kitchen.tsx', 'kitchen-art.tsx'].map((f) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), f), 'utf8')).join('');
    expect(src).not.toMatch(/\/shop|\/plus|href=/);
    expect(src).not.toMatch(/rutgers/i);
  });
  it('stands still for a player who asked for less motion', () => {
    const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'kitchen.css'), 'utf8');
    const calm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(calm).toMatch(/animation: none !important/);
    expect(calm).toMatch(/transition: none !important/);
  });
});

describe('the lobby after a night', () => {
  const last = (over: Partial<party.orderUp.KitchenEnding>): NonNullable<party.RoomView['last']> => ({ gameId: 'kitchen', n: 1, together: true, results: [{ handle: 'ana', score: 450, place: 1 }, { handle: 'ben', score: 450, place: 1 }], ending: { round: 3, served: 4, walked: [], closed: false, ...over } });
  it('says what got you: the three orders that walked out', () => {
    const html = renderToStaticMarkup(<KitchenEnding last={last({ closed: true, walked: ['burger', 'float', 'dip'] })} />);
    expect(html).toContain('450');
    expect(html).toContain('Closed in round 3. 3 walked out.');
    for (const dish of ['burger', 'float', 'dip']) expect(html).toContain(`<b>${dish}</b>`);
  });
  it('says so when the kitchen made it', () => {
    expect(renderToStaticMarkup(<KitchenEnding last={last({ round: 5, served: 21 })} />)).toContain('All 5 rounds. 21 served.');
  });
  it('lists who came where only for a game without an ending of its own', () => {
    expect(renderToStaticMarkup(<Ended last={last({})} />)).not.toContain('pty-results');
    expect(renderToStaticMarkup(<Ended last={{ ...last({}), together: false }} />)).not.toContain('pty-results');
    expect(renderToStaticMarkup(<Ended last={{ ...last({}), together: false, gameId: 'plain' }} />)).toContain('pty-results');
  });
  it('offers the same game again, after the ones not just played', () => {
    const games = [{ id: 'kitchen', minPlayers: 2, maxPlayers: 8 }, { id: 'other', minPlayers: 2, maxPlayers: 8 }];
    expect(gameOrder({ last: last({}), games }).map((g) => g.id)).toEqual(['other', 'kitchen']);
    expect(gameOrder({ last: null, games }).map((g) => g.id)).toEqual(['kitchen', 'other']);
    expect(startLabel({ last: last({}) }, 'kitchen')).toBe('Order Up again');
    expect(startLabel({ last: null }, 'kitchen')).toBe('Order Up');
  });
});

it('a busy server or a dropped line never takes a game off the phone of somebody in the room', () => {
  const busy = { ok: false, status: 429, data: null, details: undefined, message: 'Slow down.' } as unknown as Parameters<typeof phaseFrom>[0];
  expect(phaseFrom(busy, true)).toBeNull();
  expect(phaseFrom({ ...busy, status: 0 }, true)).toBeNull();
  expect(phaseFrom(busy, false)).toEqual({ at: 'error', message: 'Slow down.' });
  expect(phaseFrom({ ...busy, status: 404 }, true)).toEqual({ at: 'gone', why: 'none' });
});

it('every game the server can start has a screen and a name here', () => {
  for (const id of Object.keys(party.GAMES)) {
    expect(SCREENS[id], id).toBeDefined();
    expect(GAME_NAMES[id], id).toBeDefined();
    if (party.GAMES[id]?.ending) expect(ENDINGS[id], id).toBeDefined();
  }
});
