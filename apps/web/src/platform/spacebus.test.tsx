// Space Bus's page (docs/SPACEBUS.md): where your bus is, the turns it sends, and the signs.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { party } from '@quad/core';
import { SEND_MS, SpacebusEnding, SpacebusScreen, keysTo, signsFor, turnLine, whereIs } from './spacebus';
import { fixed, short } from './spacebus-scene';

vi.mock('./player', () => ({ usePlayer: () => ({ player: { university: { slug: 'rutgers' } } }) }));

const { space } = party;
const NOW = 1_000_000;
const start = (ids: string[]): party.space.SpacebusState => party.GAMES['spacebus']!.start({ players: ids, seed: 'seed', at: NOW }) as party.space.SpacebusState;
const view = (ids: string[], viewer: string | null): party.space.SpacebusView => party.GAMES['spacebus']!.view(start(ids), viewer, (id) => id) as party.space.SpacebusView;
const draw = (v: party.space.SpacebusView): string => renderToStaticMarkup(<SpacebusScreen room={{ code: 'BCDF', seq: 1, now: NOW, you: { handle: 'ana', host: true, playing: v.you !== null }, members: [], room: 12, games: [], game: { id: 'spacebus', n: 1, deadline: null, view: v }, last: null }} move={() => Promise.resolve('')} />);

describe('where your bus is', () => {
  const { sky } = view(['ana', 'ben', 'cat', 'dee'], 'ana');
  const at = (x: number, y: number): party.space.Sky => ({ ...sky, buses: sky.buses.map((b, i) => (i ? b : { ...b, x, y })) });
  it('is the edge nearest it, or none while it is on your own phone', () => {
    expect(whereIs(at(500, 750), 0)).toBeNull();
    expect(whereIs(at(1_200, 750), 0)).toBe('right');
    expect(whereIs(at(500, 1_700), 0)).toBe('down');
    expect(whereIs({ ...sky, buses: sky.buses.map((b, i) => (i === 3 ? { ...b, x: 500, y: 2_250 } : b)) }, 3)).toBe('left');
  });
});

describe('the keys', () => {
  it('point eight ways and cancel out', () => {
    expect(keysTo(new Set(['ArrowRight']))).toBe(0);
    expect(keysTo(new Set(['s']))).toBe(space.HEADINGS / 4);
    expect(keysTo(new Set(['ArrowLeft', 'w']))).toBe((space.HEADINGS * 5) / 8);
    expect(keysTo(new Set(['a', 'd']))).toBeNull();
    expect(keysTo(new Set())).toBeNull();
  });
});

describe('the line of turns', () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());
  it('sends one at a time, no faster than the room takes them, and the newest only', async () => {
    const sent: unknown[] = [];
    let answer = (): void => undefined;
    const move = (m: unknown): Promise<string> => {
      sent.push(m);
      return new Promise((done) => {
        answer = () => done('');
      });
    };
    const line = turnLine();
    line.say(1, move);
    line.say(2, move);
    line.say(3, move);
    expect(sent).toEqual([{ t: 'steer', h: 1 }]);
    answer();
    await vi.advanceTimersByTimeAsync(SEND_MS - 1);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([{ t: 'steer', h: 1 }, { t: 'steer', h: 3 }]);
  });
  it('always tells the server about letting go', async () => {
    const sent: unknown[] = [];
    const move = (m: unknown): Promise<string> => Promise.resolve(void sent.push(m)).then(() => '');
    const line = turnLine();
    line.say(1, move);
    line.say(null, move);
    await vi.advanceTimersByTimeAsync(SEND_MS * 2);
    expect(sent).toEqual([{ t: 'steer', h: 1 }, { t: 'stop' }]);
  });
  it('keeps well inside the six hundred moves a minute a player has', () => {
    expect(60_000 / SEND_MS).toBeLessThan(600 * 0.8);
  });
});

describe('the signs', () => {
  it("are the campus's own routes, or numbers where there are none", () => {
    const ours = signsFor('rutgers', 8);
    expect(ours).toHaveLength(8);
    expect(ours.every((s) => /^[A-Z]{1,3}$/.test(s))).toBe(true);
    expect(signsFor('nowhere', 3)).toEqual(['1', '2', '3']);
    expect(signsFor(undefined, 2)).toEqual(['1', '2']);
  });
});

describe('the screen', () => {
  it('shows where every phone goes before take off, and your own', () => {
    const html = draw(view(['ana', 'ben', 'cat'], 'ana'));
    expect(html.match(/spb-phone/g)).toHaveLength(3);
    expect(html).toContain('>you<');
    expect(html).toContain('Put the phones in two rows.');
  });
  it('lets somebody who came late watch', () => {
    expect(draw(view(['ben', 'cat'], null))).toContain('You&#x27;re in the next one.');
  });
  it('draws the same sky on every phone, and a long name short', () => {
    expect(fixed(7)).toBe(fixed(7));
    expect(Array.from({ length: 200 }, (_, i) => fixed(i)).every((n) => n >= 0 && n < 1)).toBe(true);
    expect(short('twelveletter')).toBe('twelveletter');
    expect(short('W'.repeat(24))).toHaveLength(12);
  });
});

describe('the lobby afterwards', () => {
  const end = (points: [number, number]): string => renderToStaticMarkup(<SpacebusEnding last={{ gameId: 'spacebus', n: 1, results: [], ending: { points, pilots: [{ handle: 'ana', team: 0, knockouts: points[0] }, { handle: null, team: 1, knockouts: points[1] }] } }} />);
  it('names the winner by where they sat, and a Computer as one', () => {
    expect(end([3, 1])).toContain('Front row wins');
    expect(end([1, 3])).toContain('Back row wins');
    expect(end([2, 2])).toContain('A tie in space');
    expect(end([2, 2])).toContain('Computer');
  });
});
