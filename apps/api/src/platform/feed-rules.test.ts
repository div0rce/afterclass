// The feed's rules (docs/FEED.md §3): closeness, freshness, folding and the cap, all pure.
import { describe, expect, it } from 'vitest';
import { feed } from '@quad/core';

const NOW = new Date('2027-01-20T18:00:00.000Z');
const ago = (hours: number): Date => new Date(NOW.getTime() - hours * 3_600_000);
let n = 0;
const event = (kind: feed.FeedKind, actorId: string, hours: number, over: Partial<feed.FeedEvent> = {}): feed.FeedEvent => ({ id: `e${String(++n).padStart(3, '0')}`, kind, at: ago(hours), actorId, subjectId: null, ref: 'r', ...over });
const ME: feed.Reader = { userId: 'me', friends: new Set(['fay']), crew: new Set(['cal']) };

describe('feed: how close an event is', () => {
  it('is the nearest person in it: you, a friend, your guild, then the campus', () => {
    expect(feed.closenessOf({ actorId: 'me', subjectId: null }, ME)).toBe('you');
    expect(feed.closenessOf({ actorId: 'zed', subjectId: 'me' }, ME)).toBe('you');
    expect(feed.closenessOf({ actorId: 'fay', subjectId: 'cal' }, ME)).toBe('friend');
    expect(feed.closenessOf({ actorId: 'cal', subjectId: null }, ME)).toBe('crew');
    expect(feed.closenessOf({ actorId: 'zed', subjectId: null }, ME)).toBe('campus');
    expect(feed.closenessOf({ actorId: 'fay', subjectId: null }, feed.STRANGER)).toBe('campus');
  });
});

describe('feed: the score', () => {
  it('halves every 12 hours and multiplies closeness by the kind of news', () => {
    expect(feed.score('knockout.rps', 'you', NOW, NOW)).toBe(4);
    expect(feed.score('knockout.rps', 'you', ago(12), NOW)).toBe(2);
    // A campus count weighs 0.5 (the plan's table): who finished, who won quick matches.
    expect(feed.score('daily.finished', 'friend', NOW, NOW)).toBeCloseTo(3 * 0.5);
    expect(feed.score('quick.won', 'campus', NOW, NOW)).toBeCloseTo(0.5);
    expect(feed.score('drop.claimed', 'campus', ago(24), NOW)).toBeCloseTo(0.7 / 4);
  });

  it('never rewards an event dated after now', () => {
    expect(feed.score('knockout.rps', 'campus', new Date(NOW.getTime() + 3_600_000), NOW)).toBe(1);
  });
});

describe('feed: the window', () => {
  it('starts at the last visit, and never more than 7 days back', () => {
    expect(feed.since(ago(5), NOW)).toEqual(ago(5));
    expect(feed.since(ago(24 * 30), NOW)).toEqual(ago(24 * 7));
    expect(feed.since(null, NOW)).toEqual(ago(24 * 7));
  });
});

describe('feed: the catch-up', () => {
  it('holds a claimed drop back for an hour, so a card never says where someone is now', () => {
    const early = event('drop.claimed', 'zed', 0.5, { ref: 'd1' });
    const late = event('drop.claimed', 'ann', 1, { ref: 'd1' });
    expect(feed.shownBy(early, NOW)).toBe(false);
    expect(feed.shownBy(late, NOW)).toBe(true);
    const cards = feed.catchUp([early, late], ME, NOW);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.events.map((e) => e.actorId)).toEqual(['ann']);
  });

  it('folds like events at the same closeness into one card, newest first, and keeps closeness apart', () => {
    const cards = feed.catchUp(
      [event('daily.finished', 'zed', 3, { ref: '2027-01-20' }), event('daily.finished', 'ann', 1, { ref: '2027-01-20' }), event('daily.finished', 'fay', 2, { ref: '2027-01-20' }), event('daily.finished', 'bob', 2, { ref: '2027-01-19' })],
      ME, NOW,
    );
    expect(cards.map((c) => [c.closeness, c.ref, c.events.map((e) => e.actorId)])).toEqual([
      ['friend', '2027-01-20', ['fay']],
      ['campus', '2027-01-20', ['ann', 'zed']],
      ['campus', '2027-01-19', ['bob']],
    ]);
    // A folded card is as fresh as its newest event.
    expect(cards[1]?.at).toEqual(ago(1));
  });

  it('never folds two knockouts: each match is its own card', () => {
    const cards = feed.catchUp([event('knockout.rps', 'ann', 1, { subjectId: 'bob', ref: 'm1' }), event('knockout.rps', 'zed', 1, { subjectId: 'kit', ref: 'm2' })], ME, NOW);
    expect(cards).toHaveLength(2);
  });

  it('puts your own news first whatever its age, then friends, and orders the rest by freshness', () => {
    const cards = feed.catchUp(
      [event('knockout.rps', 'zed', 0, { subjectId: 'kit', ref: 'm1' }), event('knockout.rps', 'fay', 6, { subjectId: 'kit', ref: 'm2' }), event('knockout.rps', 'zed', 60, { subjectId: 'me', ref: 'm3' }), event('knockout.rps', 'ann', 3, { subjectId: 'bob', ref: 'm4' })],
      ME, NOW,
    );
    expect(cards.map((c) => c.ref)).toEqual(['m3', 'm2', 'm1', 'm4']);
  });

  it('stops at 11 cards, which with the Today card is the 12 before "You\'re caught up"', () => {
    const many = Array.from({ length: 30 }, (_, i) => event('knockout.rps', `p${i}`, i, { subjectId: `q${i}`, ref: `m${i}` }));
    const cards = feed.catchUp(many, ME, NOW);
    expect(cards).toHaveLength(feed.CATCH_UP_MAX - 1);
    expect(cards[0]?.ref).toBe('m0');
  });

  it('gives no place to a fold that could name nobody, so one that can is not pushed out', () => {
    const quiet = event('drop.claimed', 'kid', 1, { ref: 'd1' });
    const loud = event('daily.finished', 'zed', 5, { ref: '2027-01-19' });
    expect(feed.catchUp([quiet, loud], ME, NOW, 1).map((f) => f.kind)).toEqual(['drop.claimed']);
    expect(feed.catchUp([quiet, loud], ME, NOW, 1, new Set(['kid'])).map((f) => f.kind)).toEqual(['daily.finished']);
    // Counted beside someone who can be named: the fold stays, with both events.
    const both = feed.catchUp([quiet, event('drop.claimed', 'zed', 2, { ref: 'd1' })], ME, NOW, 1, new Set(['kid']));
    expect(both.map((f) => f.events.length)).toEqual([2]);
  });

  it('gives the same order for the same events, whatever order they arrive in', () => {
    const events = [event('daily.finished', 'a', 2, { ref: 'x' }), event('daily.finished', 'b', 2, { ref: 'y' }), event('drop.claimed', 'c', 2, { ref: 'z' })];
    const order = (list: feed.FeedEvent[]) => feed.catchUp(list, ME, NOW).map((c) => `${c.kind}:${c.ref}`);
    expect(order([...events].reverse())).toEqual(order(events));
  });
});
