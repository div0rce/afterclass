// The playable moment contract (docs/MOMENTS.md) on the pure functions in @quad/core: what a game may
// hand over, which hook the numbers earn, that every line is true of the numbers it is given, where a
// match turned, and who holds what.
import { describe, expect, it } from 'vitest';
import { feed, moments, platform } from '@quad/core';
import { MOMENT_GAMES } from './moments-games.js';
import { beatOutcome } from './moments.js';

const NOW = new Date('2027-01-20T18:00:00.000Z');
const draft: moments.MomentDraft = { game: 'daily', type: 'beat', ownerId: 'u1', about: '2027-01-20', facts: { score: 340 }, play: { day: '2027-01-20' }, expiresAt: new Date(NOW.getTime() + 3_600_000) };
const none = moments.NO_TALLY;
const ana = { handle: 'ana' };
const card = (over: Partial<moments.MomentCard> = {}): moments.MomentCard => ({
  moment: 'm', game: 'daily', type: 'beat', owner: ana, facts: { score: 340 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {}, ...over,
});

describe('what a game may hand over', () => {
  it('takes a well-formed draft and names what is wrong with a bad one', () => {
    expect(moments.draftProblem(draft, NOW)).toBeNull();
    const bad: Array<[Partial<Record<keyof moments.MomentDraft, unknown>>, string]> = [
      [{ game: 'Not A Game' }, 'game'], [{ type: 'level' }, 'type'], [{ ownerId: '' }, 'owner'], [{ about: '' }, 'about'], [{ about: 'x'.repeat(121) }, 'about'],
      [{ facts: { score: -1 } }, 'facts'], [{ facts: { score: 1.5 } }, 'facts'], [{ play: { list: [1] } }, 'play'], [{ play: { text: 'x'.repeat(81) } }, 'play'],
      [{ expiresAt: NOW }, 'expiresAt'], [{ expiresAt: new Date(NOW.getTime() + 15 * 86_400_000) }, 'expiresAt'],
    ];
    for (const [over, what] of bad) expect(moments.draftProblem({ ...draft, ...over } as moments.MomentDraft, NOW), JSON.stringify(over)).toBe(what);
  });

  it('refuses a sentence sent as a fact: a game never writes the line', () => {
    expect(moments.isFacts({ hook: 'This is impossible' })).toBe(false);
    expect(moments.isFacts({ score: '340' })).toBe(false);
  });
});

describe('the hook the numbers earn', () => {
  it('puts the reader first, then the campus, then the player', () => {
    const facts = { score: 9, streak: 4, tries: 47, behind: 1, margin: 1 };
    const unbeaten = { tried: 9, beat: 0, friendsMissed: 3 };
    expect(moments.hookFor(facts, unbeaten, 'passed')).toEqual({ kind: 'passed' });
    expect(moments.hookFor(facts, unbeaten, 'friend')).toEqual({ kind: 'friends', n: 3 });
    expect(moments.hookFor(facts, { ...unbeaten, friendsMissed: 1 }, null)).toEqual({ kind: 'unbeaten', tried: 9 });
    expect(moments.hookFor(facts, { tried: 40, beat: 2, friendsMissed: 0 }, null)).toEqual({ kind: 'few', beat: 2, tried: 40 });
    expect(moments.hookFor(facts, none, null)).toEqual({ kind: 'streak', n: 4 });
    expect(moments.hookFor({ tries: 47 }, none, null)).toEqual({ kind: 'tries', n: 47 });
    expect(moments.hookFor({ behind: 1 }, none, null)).toEqual({ kind: 'comeback', behind: 1 });
    expect(moments.hookFor({ margin: 1 }, none, null)).toEqual({ kind: 'close', margin: 1 });
  });

  it('says nothing special when nothing special happened', () => {
    expect(moments.hookFor({ score: 340, streak: 2, tries: 4 }, { tried: 2, beat: 0, friendsMissed: 0 }, 'friend')).toEqual({ kind: 'plain' });
    // Two of nineteen is a small sample, not a rare feat; five of forty is not few.
    expect(moments.hookFor({}, { tried: 19, beat: 1, friendsMissed: 0 }, null)).toEqual({ kind: 'plain' });
    expect(moments.hookFor({}, { tried: 40, beat: 5, friendsMissed: 0 }, null)).toEqual({ kind: 'plain' });
    expect(moments.hookFor({ margin: 2 }, none, null)).toEqual({ kind: 'plain' });
    // A draw with no loss is not a close loss.
    expect(moments.hookFor({ margin: 0 }, none, null)).toEqual({ kind: 'plain' });
  });
});

describe('the words on a card', () => {
  const hooks: moments.Hook[] = [
    { kind: 'passed' }, { kind: 'friends', n: 3 }, { kind: 'unbeaten', tried: 9 }, { kind: 'few', beat: 2, tried: 40 }, { kind: 'streak', n: 4 },
    { kind: 'tries', n: 47 }, { kind: 'comeback', behind: 1 }, { kind: 'close', margin: 1 }, { kind: 'plain' },
  ];
  const games = Object.entries(moments.GAMES).flatMap(([game, types]) => Object.keys(types).map((type) => ({ game, type: type as moments.MomentType })));
  const every = (): string[] => [
    ...games.flatMap(({ game, type }) => [
      ...hooks.flatMap((hook) => { const l = moments.lines(card({ game, type, hook })); return [l.line, l.small ?? '']; }),
      ...(['beat', 'missed', 'level'] as const).map((o) => moments.outcomeLine({ game, type, owner: ana }, o)),
    ]),
    ...(['beat', 'missed', 'level'] as const).map((outcome) => moments.triedLine({ owner: ana, outcome })),
    moments.heldLine({ tried: 1, beat: 1, people: [ana] }), moments.heldLine({ tried: 5, beat: 2, people: [ana] }), moments.heldLine({ tried: 2, beat: 0, people: [] }),
  ];

  it("never guesses anybody's gender", () => {
    for (const text of every()) expect(text).not.toMatch(/\b(he|him|his|she|her|hers|guy|girl|man|woman|boy)\b/i);
  });

  it('carries the numbers it was given', () => {
    expect(moments.lines(card({ hook: { kind: 'tries', n: 47 } })).line).toBe('This took @ana 47 tries.');
    expect(moments.lines(card({ hook: { kind: 'few', beat: 2, tried: 1040 } })).line).toBe('Only 2 of the 1,040 who tried beat this.');
    expect(moments.lines(card({ hook: { kind: 'unbeaten', tried: 9 } }))).toEqual({ line: '9 tried this. Nobody beat it.', small: "Beat @ana's 340 today." });
    expect(moments.lines(card({ game: 'quick', type: 'ghost', hook: { kind: 'streak', n: 4 } }))).toEqual({ line: "End @ana's 4-win streak.", small: null });
    expect(moments.lines(card({ tally: { tried: 1, beat: 0 } }))).toEqual({ line: "Beat @ana's 340 today.", small: '1 player tried. 0 beat it.' });
  });

  it('says who a head-to-head win was against only when it was the computer', () => {
    const win = (score: number, computer: boolean) => moments.lines(card({ game: 'squirrels', facts: { score }, play: { computer } })).line;
    expect(win(14, true)).toBe('@ana beat the computer with 14 fries left. Win with more.');
    expect(win(1, false)).toBe('@ana won with 1 fry left. Win with more.');
  });

  it('tells a pass with no place, no day and no time', () => {
    expect(moments.lines(card({ hook: { kind: 'passed' } })).line).toBe('You passed @ana.');
  });

  it('names who beat it only when they are the whole story', () => {
    expect(moments.heldLine({ tried: 1, beat: 1, people: [ana] })).toBe('@ana beat yours.');
    // Somebody who may not be named did it: counted, not named.
    expect(moments.heldLine({ tried: 1, beat: 1, people: [] })).toBe('1 player went for yours. 1 beat it.');
    expect(moments.heldLine({ tried: 5, beat: 2, people: [ana] })).toBe('5 players went for yours. 2 beat it.');
    expect(moments.heldLine({ tried: 2, beat: 0, people: [] })).toBe('2 players went for yours. None beat it.');
  });
});

describe('the order a reader meets them in', () => {
  const m = (id: string, game: string, hook: moments.Hook, relation: moments.Relation = null, minutes = 0): moments.Ranked => ({ id, game, hook, relation, at: new Date(NOW.getTime() - minutes * 60_000) });
  it('goes by who, then the hook, then the newest, with the games taking turns', () => {
    const plain: moments.Hook = { kind: 'plain' };
    const out = moments.order([
      m('old', 'daily', plain, null, 60), m('new', 'daily', plain, null, 1), m('streak', 'quick', { kind: 'streak', n: 4 }), m('friend', 'daily', plain, 'friend', 90),
    ]).map((x) => x.id);
    expect(out).toEqual(['friend', 'streak', 'new', 'old']);
  });
  it('is the same whatever order they came in, and drops none', () => {
    const all = [m('a', 'daily', { kind: 'plain' }), m('b', 'daily', { kind: 'plain' }), m('c', 'rps', { kind: 'comeback', behind: 1 }), m('d', 'quad', { kind: 'plain' }), m('e', 'daily', { kind: 'plain' })];
    expect(moments.order([...all].reverse())).toEqual(moments.order(all));
    expect(moments.order(all)).toHaveLength(5);
  });
});

describe('the game a new player is shown first', () => {
  const m = (id: string, game: string) => ({ id, game });
  const ids = (list: ReadonlyArray<{ id: string; game: string }>) => moments.leadWith(list, (x) => x.game, 'quad').map((x) => x.id);
  it('has its first moment moved to the front, and the rest keep their order', () => {
    expect(ids([m('hand', 'quick'), m('five', 'daily'), m('turf', 'quad'), m('turf2', 'quad')])).toEqual(['turf', 'hand', 'five', 'turf2']);
  });
  it('changes nothing when that game has none, or is first already', () => {
    expect(ids([m('hand', 'quick'), m('five', 'daily')])).toEqual(['hand', 'five']);
    expect(ids([m('turf', 'quad'), m('hand', 'quick')])).toEqual(['turf', 'hand']);
    expect(ids([])).toEqual([]);
  });
});

describe('a win streak', () => {
  it('stops at the first match that was not a win', () => {
    expect(moments.winStreak(['won', 'won', 'drew', 'won'])).toBe(2);
    expect(moments.winStreak(['lost', 'won'])).toBe(0);
    expect(moments.winStreak([])).toBe(0);
  });
});

describe('where a match turned', () => {
  const round = (winner: 0 | 1 | null, a: string | null, b: string | null): moments.ReplayRound => ({ winner, moves: [a, b] });
  const comeback = [round(1, 'rock', 'paper'), round(0, 'rock', 'scissors'), round(null, 'rock', 'rock'), round(0, 'paper', 'rock')];

  it('is the last point the winner was behind and one round from out, with the real throws after it', () => {
    expect(moments.turningPoint(comeback, 0, 2)).toEqual({ from: 1, mine: 0, theirs: 1, need: 2, throws: ['scissors', 'rock', 'rock'] });
  });
  it('is nowhere when the winner was never in trouble, or a round after it was not played', () => {
    expect(moments.turningPoint([round(0, 'rock', 'scissors'), round(0, 'paper', 'rock')], 0, 2)).toBeNull();
    expect(moments.turningPoint([round(0, 'rock', 'scissors'), round(1, 'rock', 'paper'), round(0, 'paper', 'rock')], 0, 2)).toBeNull();
    expect(moments.turningPoint([round(1, 'rock', 'paper'), round(0, 'rock', null), round(0, 'paper', 'rock')], 0, 2)).toBeNull();
    expect(moments.turningPoint([], 0, 2)).toBeNull();
  });
  it('is played out against those throws, and stops when it is decided', () => {
    const point = moments.turningPoint(comeback, 0, 2) as moments.ReplayPoint;
    expect(moments.playReplay(point, ['rock', 'paper', 'paper'])).toEqual({ outcome: 'beat', mine: 2, theirs: 1, met: ['scissors', 'rock'] });
    expect(moments.playReplay(point, ['paper', 'paper', 'paper'])).toEqual({ outcome: 'missed', mine: 0, theirs: 2, met: ['scissors'] });
    expect(moments.playReplay(point, ['scissors', 'rock', 'paper'])).toEqual({ outcome: 'level', mine: 1, theirs: 1, met: ['scissors', 'rock', 'rock'] });
  });
  it('the throws the winner really made win it again', () => {
    const point = moments.turningPoint(comeback, 0, 2) as moments.ReplayPoint;
    expect(moments.playReplay(point, comeback.slice(point.from).map((r) => r.moves[0] as string)).outcome).toBe('beat');
  });
});

describe('who holds a ninth of the canvas', () => {
  it('is the player with the most cells there, when that is enough and nobody is level', () => {
    const cells = [
      { part: 0, ownerId: 'a', n: 9 }, { part: 0, ownerId: 'b', n: 4 }, { part: 4, ownerId: 'a', n: 7 }, { part: 4, ownerId: 'b', n: 7 }, { part: 8, ownerId: 'b', n: moments.TURF_MIN - 1 },
    ];
    expect(moments.holders(cells)).toEqual([{ part: 0, ownerId: 'a', held: 9 }]);
  });
  it("splits a canvas exactly as the feed's own names do", () => {
    for (const [w, h] of [[40, 30], [64, 64], [100, 100], [7, 5]] as const) {
      for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) expect(moments.PARTS[moments.partOf(x, y, w, h)]).toBe(feed.canvasPart([{ x, y }], w, h));
    }
  });
});

describe('the registry', () => {
  it('every game that is judged has words, and every game with words is judged', () => {
    const judged = MOMENT_GAMES.map((g) => `${g.game}:${g.type}`).sort();
    const worded = Object.entries(moments.GAMES).flatMap(([game, types]) => Object.keys(types).map((type) => `${game}:${type}`)).sort();
    expect(judged).toEqual(worded);
  });
  it('a try is something done in a visit', () => {
    expect(platform.didOf('POST', '/api/v1/moments/:id/try')).toEqual({ did: 'moment.try', surface: 'feed' });
  });
  it('a higher score beats, the same score is level', () => {
    expect([beatOutcome(5, 4), beatOutcome(4, 4), beatOutcome(3, 4)]).toEqual(['beat', 'level', 'missed']);
  });
});
