// A player's own next step in every game (docs/FEED.md §7.15). The first block is the check that fails when a
// game is added to the registry and some way of offering it is forgotten.
import { describe, expect, it } from 'vitest';
import { GAMES, type GameSeed } from '@quad/config';
import { moments, squirrels, turns } from '@quad/core';
import { RUN_RULES } from './runs.js';
import { ELSEWHERE, afterRound, roomOnly, takesTurns, worthACard, type PlayerTurn, type Way } from './turns.js';

const game = (id: string): GameSeed => GAMES.find((g) => g.id === id) as GameSeed;
const of = (id: string, turn: turns.Turn, today = false): PlayerTurn => ({ game: id, name: id, tagline: game(id).tagline, path: game(id).path ?? '/', turn, today });
const says = (id: string, turn: turns.Turn, name = 'Last Bus'): turns.TurnWords => turns.wordsOf({ game: id, name, tagline: game(id).tagline, path: game(id).path ?? '/', turn }, 'America/New_York');

describe('every game in the registry is offered', () => {
  const ways: Readonly<Record<Way, (g: GameSeed) => boolean>> = {
    mix: takesTurns,
    next: takesTurns,
    moment: (g) => Object.hasOwn(moments.GAMES, g.id),
  };

  it.each(Object.keys(ways) as Way[])('by the %s, or a reason is written down', (way) => {
    const forgotten = GAMES.filter((g) => !roomOnly(g) && !ways[way](g) && !ELSEWHERE[g.id]?.[way]);
    expect(forgotten.map((g) => g.id)).toEqual([]);
  });

  it('a reason is only kept while it is true, and only for a game there is', () => {
    for (const [id, reasons] of Object.entries(ELSEWHERE)) {
      const g = GAMES.find((x) => x.id === id);
      expect(g, id).toBeDefined();
      for (const way of Object.keys(reasons) as Way[]) expect(ways[way](g as GameSeed), `${id} is offered by the ${way} and a reason says it is not`).toBe(false);
    }
  });

  it('the games reworked for January are on the list', () => {
    expect(GAMES.filter(takesTurns).map((g) => g.id).sort()).toEqual(['bus', 'deadline', 'exam', 'ground', 'list', 'party', 'sandwich', 'squirrels']);
  });

  it('a game of runs with upgrades has words for every one of them, at every level', () => {
    for (const [id, rules] of Object.entries(RUN_RULES)) {
      for (const item of rules.shop?.items ?? []) {
        item.costs.forEach((_, level) => {
          const words = turns.gearWords(id, item.id, level);
          expect(words, `${id} ${item.id} ${level}`).not.toBeNull();
          expect(says(id, { kind: 'buy', item: item.id, level }).line).toBe(`You have the ${id === 'exam' ? 'credits' : 'coins'} for ${words?.name}.`);
        });
      }
    }
  });
});

describe('the words of a next step', () => {
  it('say only what the number behind them says', () => {
    expect(says('bus', { kind: 'save', item: 'shoes', level: 0, more: 1 }).line).toMatch(/^1 coin to /);
    expect(says('bus', { kind: 'save', item: 'shoes', level: 0, more: 1240 }).line).toMatch(/^1,240 coins to /);
    expect(says('ground', { kind: 'rest', days: 1 }, 'Common Ground').line).toBe('1 day and still standing.');
    expect(says('deadline', { kind: 'night', night: 0, done: 2, of: 5 }, 'Deadline').sub).toBe('2 of 5 nights handed in this month.');
  });

  it('a partner is said to have moved only when one has', () => {
    expect(says('ground', { kind: 'camp', day: 4, waited: true }, 'Common Ground').line).toBe('Your partner took their turn.');
    expect(says('ground', { kind: 'camp', day: 4, waited: false }, 'Common Ground').line).not.toMatch(/partner/i);
  });

  it("a season's end is the real date, on the campus's own clock", () => {
    // Midnight on March 1 in New Jersey is still February 28 further west, and is written as March 1 here.
    expect(says('squirrels', { kind: 'twist', twist: squirrels.twistOn(20_000), ends: '2027-03-01T05:00:00.000Z' }, 'Squirrels').sub).toBe('Ranks start over on Mar 1.');
  });

  it('every kind of step has a line, a key and a page of ours, and no line sells', () => {
    const all: turns.Turn[] = [
      { kind: 'new' }, { kind: 'today' }, { kind: 'cook', rung: 0, special: null }, { kind: 'night', night: 1, done: 0, of: 5 }, { kind: 'twist', twist: squirrels.twistOn(1), ends: '2027-03-01T05:00:00.000Z' },
      { kind: 'camp', day: 1, waited: false }, { kind: 'rest', days: 2 }, { kind: 'plain' }, { kind: 'buy', item: 'nothing we know', level: 0 },
    ];
    for (const g of GAMES.filter(takesTurns)) {
      for (const turn of all) {
        const w = says(g.id, turn, g.name);
        expect(w.line.length).toBeGreaterThan(0);
        expect(w.key.length).toBeGreaterThan(0);
        expect(w.href.startsWith(g.path as string)).toBe(true);
        expect([w.line, w.sub ?? '', w.key].join(' ')).not.toMatch(/\$|undefined|null|NaN|hurry|last chance|only \d/i);
      }
    }
  });
});

describe('which step is met first', () => {
  const list = [of('list', { kind: 'plain' }), of('exam', { kind: 'save', item: 'glasses', level: 0, more: 4 }), of('bus', { kind: 'today' }), of('sandwich', { kind: 'cook', rung: 1, special: null }), of('ground', { kind: 'camp', day: 2, waited: true })];
  const names = (xs: readonly { game: string }[]): string[] => xs.map((x) => x.game);

  it('somebody waiting, then what can be done today, then what is left', () => {
    for (const user of ['u1', 'u2', 'u3']) {
      const got = names(turns.order(list, user, '2027-01-20'));
      expect(got[0]).toBe('ground');
      expect(got.slice(1, 3).sort()).toEqual(['bus', 'sandwich']);
      expect(got.slice(3)).toEqual(['exam', 'list']);
    }
  });

  it('no game is first for everybody because of where it stands in the registry', () => {
    const fresh = ['bus', 'exam', 'sandwich', 'squirrels'].map((id) => of(id, { kind: 'new' }));
    const first = new Set(Array.from({ length: 100 }, (_, i) => turns.order(fresh, `u${i}`, '2027-01-20')[0]?.game));
    expect(first.size).toBe(4);
    expect(turns.order(fresh, 'u1', '2027-01-20')).toEqual(turns.order([...fresh].reverse(), 'u1', '2027-01-20'));
  });

  it('after a round: never the same game, and one not played today before one that was', () => {
    expect(afterRound([of('bus', { kind: 'save', item: 'shoes', level: 0, more: 2 }, true), of('exam', { kind: 'today' }, true), of('list', { kind: 'plain' })], 'bus')?.game).toBe('list');
    expect(afterRound(list, 'ground')?.game).not.toBe('ground');
    expect(afterRound(list, 'bus')?.game).toBe('ground');
    expect(afterRound([of('bus', { kind: 'today' })], 'bus')).toBeNull();
    expect(afterRound([], null)).toBeNull();
  });

  it('a game played today with nothing new to say has no card', () => {
    expect(worthACard(of('list', { kind: 'plain' }, true))).toBe(false);
    expect(worthACard(of('list', { kind: 'plain' }))).toBe(true);
    expect(worthACard(of('bus', { kind: 'save', item: 'shoes', level: 0, more: 2 }, true))).toBe(true);
  });
});

describe('a game passed by rests', () => {
  const on = (day: string, done = false): { day: string; shown: boolean; done: boolean } => ({ day, shown: true, done });
  it('after three days shown and never opened, until the week has gone by', () => {
    const three = [on('2027-01-10'), on('2027-01-11'), on('2027-01-12')];
    expect(turns.resting(three.slice(1), '2027-01-13')).toBe(false);
    expect(turns.resting(three, '2027-01-13')).toBe(true);
    expect(turns.resting([...three.slice(0, 2), on('2027-01-12', true)], '2027-01-13')).toBe(false);
    expect(turns.resting(three, '2027-01-18')).toBe(false);
    // Three cards in one day are one day, and today's own card is not a day gone by.
    expect(turns.resting([on('2027-01-12'), on('2027-01-12'), on('2027-01-12')], '2027-01-13')).toBe(false);
    expect(turns.resting(three, '2027-01-12')).toBe(false);
  });
});
