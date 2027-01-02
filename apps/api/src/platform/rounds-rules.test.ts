// The rounds played in the feed's card (docs/FEED.md §7.17): every one of them is short, ends by itself, is
// the same round for whoever gets the same seed, and is scored by the server from what was done. Then the
// order the feed puts them in, and the words one ends on.
import { describe, expect, it } from 'vitest';
import { deadline, exam, bus, feed, moments, rounds, runs, squirrels as sq } from '@quad/core';
import * as sandwich from '@quad/sandwich';
import { titleOf } from '@quad/config';
import { ROUND_RULES } from './rounds.js';
import { RUN_RULES } from './runs.js';

type Hand = (state: unknown) => readonly (readonly number[])[];
const one = (did: readonly number[] | null): readonly (readonly number[])[] => (did ? [did] : []);
/** A passable player of each, as a card at rest shows one. */
const HANDS: Readonly<Record<rounds.RoundGame, Hand>> = {
  bus: (s) => one(bus.bot(s as bus.State)),
  exam: (s) => one(exam.bot(s as exam.State)),
  deadline: (s) => deadline.bot(s as deadline.State),
  sandwich: (s) => one(sandwich.aimed(s as sandwich.State)),
  squirrels: (s) => {
    const lawn = s as rounds.Lawn;
    return sq.bot(lawn.g, 0, 0.75, lawn.g.at, rounds.lawnAt(lawn.ticks + 1)).flatMap((did) => (did.t === 'tap' ? [[did.id]] : []));
  },
};
function play(game: rounds.RoundGame, seed: number, hand: Hand = HANDS[game]): { score: number; seconds: number; log: runs.Log } {
  const rules = ROUND_RULES[game];
  const state = rules.start(seed, {});
  const log: number[][] = [];
  let ticks = 0;
  for (; !rules.over(state) && ticks < rules.maxTicks; ticks += 1) {
    for (const nums of hand(state)) if (rules.isTouch(nums) && rules.touch(state, nums)) log.push([ticks, ...nums]);
    rules.step(state);
  }
  expect(rules.over(state), `${game} ${seed} ended`).toBe(true);
  return { score: rules.score(state), seconds: ticks / runs.tpsOf(rules), log: log as unknown as runs.Log };
}
const median = (all: number[]): number => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] as number;
const SEEDS = [3, 41, 977, 12_345, 777_777, 2_000_003];

describe.each(rounds.ROUND_GAMES.map((g) => [g] as const))('a round of %s', (game) => {
  const rules = ROUND_RULES[game];
  const words = rounds.ROUND_WORDS[game];

  it('is over within half a minute or so, whoever plays and however badly', () => {
    for (const seed of SEEDS) {
      expect(play(game, seed).seconds, `seed ${seed}`).toBeLessThanOrEqual(36);
      expect(play(game, seed, () => []).seconds, `seed ${seed}, nobody playing`).toBeLessThanOrEqual(36);
    }
  });

  it('is worth playing: somebody who tries beats somebody who does not, and can leave one to beat', () => {
    const tried = SEEDS.map((seed) => play(game, seed).score);
    const idle = SEEDS.map((seed) => play(game, seed, () => []).score);
    expect(median(tried)).toBeGreaterThan(median(idle));
    expect(Math.max(...tried)).toBeGreaterThanOrEqual(words.good);
    expect(Math.max(...idle), 'doing nothing is never left for somebody else').toBeLessThan(words.good);
  });

  it('comes to the same score when the server plays it again', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const { score, log } = play(game, seed);
      expect(runs.replay(rules, seed, log)).toMatchObject({ score });
    }
  });

  it('plays by the version of its game, so that a changed game takes back the rounds made by the old one', () => {
    expect(rules.id).toBe(game);
    expect(rules.version).toBeGreaterThan(0);
    const whole = RUN_RULES[game];
    if (whole) expect(rules.maxTicks / runs.tpsOf(rules)).toBeLessThan(whole.maxTicks / runs.tpsOf(whole));
  });

  it('is taught in three words, and its words hold no dash, no shout and nothing made up', () => {
    expect(words.cue.split(' ').length).toBeLessThanOrEqual(3);
    for (const text of [words.cue, words.none, words.many]) expect(text).not.toMatch(/[—–!]/);
    expect(moments.wordsOf(game, 'ghost')).toMatchObject({ key: 'Beat it' });
  });
});

const offer = (game: rounds.RoundGame): rounds.RoundOffer => ({ game, name: titleOf(game, false) });
const ALL = rounds.ROUND_GAMES.map(offer);

describe('the feed is played', () => {
  it('opens on a round and puts one before every card, never the same game twice running', () => {
    const stops = feed.withRounds(['a', 'b', 'c', 'd', 'e', 'f'], ALL);
    expect(stops).toHaveLength(12);
    expect('round' in (stops[0] as object)).toBe(true);
    expect(stops.flatMap((s) => ('card' in s ? [s.card] : []))).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    const games = stops.flatMap((s) => ('round' in s ? [s.round.game] : []));
    expect(games).toEqual(['bus', 'squirrels', 'sandwich', 'exam', 'deadline', 'bus']);
  });

  it('is the cards alone where no game is on', () => {
    expect(feed.withRounds(['a', 'b'], [])).toEqual([{ card: 'a' }, { card: 'b' }]);
  });

  it('deals each player their own order, the same all day, and somebody new the order that teaches', () => {
    expect(feed.roundOrder(ALL, null, '2027-01-02')).toEqual(ALL);
    const orders = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map((u) => feed.roundOrder(ALL, u, '2027-01-02').map((r) => r.game).join());
    expect(new Set(orders).size).toBeGreaterThan(1);
    expect(feed.roundOrder(ALL, 'u1', '2027-01-02')).toEqual(feed.roundOrder(ALL, 'u1', '2027-01-02'));
    expect([...feed.roundOrder(ALL, 'u1', '2027-01-03')].sort((a, b) => a.game.localeCompare(b.game))).toEqual([...ALL].sort((a, b) => a.game.localeCompare(b.game)));
  });
});

describe('what a round ends on', () => {
  const done = (over: Partial<runs.RunDone> = {}): runs.RunDone => ({ score: 24, before: null, place: null, of: 0, round: { left: false }, ...over });
  it('is the number, and a line that does not say it again', () => {
    expect(feed.roundSaid('squirrels', 24, null)).toMatchObject({ number: '24', unit: 'squirrels', line: 'Beat that.', sub: null, mood: 'right' });
    expect(feed.roundSaid('squirrels', 24, done({ before: 30 })).line).toBe('Your best is 30.');
    expect(feed.roundSaid('squirrels', 24, done({ before: 20 })).line).toBe('Your best yet.');
    expect(feed.roundSaid('squirrels', 1, null)).toMatchObject({ number: '1', unit: 'squirrel' });
    expect(feed.roundSaid('deadline', 1204, null).number).toBe('1,204');
  });
  it('says what to do after a round that came to nothing', () => {
    expect(feed.roundSaid('exam', 0, null)).toMatchObject({ number: '', unit: 'Caught', line: 'Hold to peek.', mood: 'wrong' });
  });
  it('says it was left for somebody to beat only when it was', () => {
    expect(feed.roundSaid('bus', 200, done({ round: { left: true } })).sub).toContain('in the feed');
    expect(feed.roundSaid('bus', 200, done()).sub).toBeNull();
  });
  it('is told against the player it was played against', () => {
    const met = (outcome: 'beat' | 'level' | 'missed') => feed.roundSaid('bus', 200, done({ round: { left: false, against: { handle: 'ana', outcome, score: 180, tried: 5, beat: 2 } } }));
    expect(met('beat')).toMatchObject({ mood: 'right', sub: '5 players tried. 2 beat it.' });
    expect(met('beat').line).toContain('@ana');
    expect(met('level').mood).toBe('level');
    expect(met('missed').mood).toBe('wrong');
  });
});

describe('a round left in the feed', () => {
  it('names the round it was: its seed and its rules', () => {
    expect(moments.readRound(moments.roundAbout(977, 3))).toEqual({ seed: 977, version: 3 });
    for (const bad of ['', 'round:', 'round:1', 'round:x:1', 'day:2027-01-02', 'round:1:1:1', 'round:-4:1']) expect(moments.readRound(bad), bad).toBeNull();
  });
  it('says who, how many, and that it is the same go', () => {
    const line = moments.lines({ game: 'squirrels', type: 'ghost', owner: { handle: 'ana' }, facts: { score: 24 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {} } as unknown as Parameters<typeof moments.lines>[0]).line;
    expect(line).toBe('@ana got 24 squirrels. Same go, your turn.');
  });
});
