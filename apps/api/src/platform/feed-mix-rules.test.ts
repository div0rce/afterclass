// The endless mix's rules (docs/FEED.md §7), on the pure functions in @quad/core.
import { describe, expect, it } from 'vitest';
import { feed, platform } from '@quad/core';
import { mergeRewards } from './rewards.js';

const all: feed.Candidate[] = [
  { kind: 'pixel', item: 'p' }, { kind: 'board', item: 'b' }, { kind: 'earlier', item: 'e' }, { kind: 'crew', item: 'c' },
];
const base = { campus: {}, mine: {}, missedToday: {}, less: new Set<feed.MixKind>(), arm: 'start' as const, tailor: true };
const placed = (...kinds: feed.MixKind[]): feed.MixInput['before'] => kinds.map((kind) => ({ kind, known: false }));
const pick = (over: Partial<feed.MixInput>): feed.MixPick | null => feed.pickSlot({ slot: 0, seed: 1, candidates: all, before: [], ...base, ...over });

describe('the mix: which kind takes a slot', () => {
  it('the same player, day and slot always give the same card', () => {
    const input = { slot: 3, seed: feed.slotSeed('u1', '2027-01-19', 3), candidates: all, before: placed('pixel'), ...base, arm: 'learned' as const };
    expect(feed.pickSlot(input)).toEqual(feed.pickSlot({ ...input, candidates: [...all].reverse() }));
    expect(feed.slotSeed('u1', '2027-01-19', 3)).not.toBe(feed.slotSeed('u1', '2027-01-19', 4));
  });

  it('on the starting table the best rate times worth wins', () => {
    expect(pick({})?.candidate.kind).toBe('pixel');
    expect(pick({ candidates: all.filter((c) => c.kind !== 'pixel') })?.candidate.kind).toBe('board');
  });

  it('two cards of one kind never sit together', () => {
    for (let slot = 0; slot < 50; slot++) {
      expect(pick({ slot, seed: slot, before: placed('board'), arm: 'learned' })?.candidate.kind).not.toBe('board');
    }
  });

  it('at most two cards of one kind in any six', () => {
    const before = placed('board', 'crew', 'board', 'crew', 'earlier');
    const kinds = feed.allowedKinds(all, before).map((c) => c.kind);
    expect(kinds).not.toContain('board');
    expect(kinds).not.toContain('crew');
  });

  it('a pixel card takes at most one slot in ten', () => {
    const nine = placed('pixel', 'board', 'crew', 'earlier', 'board', 'crew', 'earlier', 'board', 'crew');
    expect(feed.allowedKinds(all, nine).map((c) => c.kind)).not.toContain('pixel');
    expect(feed.allowedKinds(all, [...nine, ...placed('earlier')]).map((c) => c.kind)).toContain('pixel');
  });

  it('a quick match takes three slots a day, and after that only one nothing else can take', () => {
    const match = { kind: 'match' as const, item: 'm' };
    const three = placed('match', 'board', 'match', 'crew', 'earlier', 'match', 'board', 'crew', 'earlier');
    expect(feed.allowedKinds([...all, match], placed('match', 'board', 'crew', 'earlier')).map((c) => c.kind)).toContain('match');
    expect(feed.allowedKinds([...all, match], three).map((c) => c.kind)).not.toContain('match');
    // The filler: with nothing else to show, the match carries the scroll on.
    expect(feed.allowedKinds([match], three).map((c) => c.kind)).toEqual(['match']);
    expect(feed.MATCH_A_DAY).toBe(3);
  });

  it('after two cards with nothing to play, the next is a game when one may be shown', () => {
    const before = placed('board', 'crew');
    expect(feed.allowedKinds(all, before).map((c) => c.kind)).toEqual(['pixel']);
    // With no game to show, the rule lets the others through.
    expect(feed.allowedKinds(all.filter((c) => c.kind !== 'pixel'), before).map((c) => c.kind)).toEqual(['board', 'earlier']);
  });

  it('one card in five is about someone the reader knows, when there is one', () => {
    const before = placed('pixel', 'board', 'crew', 'pixel');
    const known = [...all.filter((c) => c.kind !== 'earlier' && c.kind !== 'pixel'), { kind: 'earlier' as const, item: 'e', known: true }];
    expect(feed.allowedKinds(known, before).map((c) => c.kind)).toEqual(['earlier']);
  });

  it('every tenth slot is random and says so', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const p = pick({ slot: 9, seed });
      expect(p?.random).toBe(true);
      seen.add(p?.candidate.kind ?? '');
    }
    expect([...seen].sort()).toEqual(['board', 'crew', 'earlier', 'pixel']);
    expect(pick({ slot: 8 })?.random).toBe(false);
  });

  it('nothing allowed gives no card', () => {
    expect(pick({ candidates: [] })).toBeNull();
    expect(pick({ candidates: [{ kind: 'board', item: 'b' }], before: placed('board') })).toBeNull();
  });
});

describe('the mix: the starter run', () => {
  const said: feed.Candidate = { kind: 'said', item: 's' };
  const match: feed.Candidate = { kind: 'match', item: 'm' };
  const run = (candidates: feed.Candidate[], starter: boolean): feed.MixKind[] => {
    const before: Array<{ kind: feed.MixKind; known: boolean }> = [];
    for (let slot = 0; slot < 6; slot++) {
      const got = feed.pickSlot({ slot, seed: slot + 1, candidates, before, ...base, starter });
      if (!got) break;
      before.push({ kind: got.candidate.kind, known: false });
    }
    return before.map((b) => b.kind);
  };

  it('a new player gets one of each kind first, in the starter order', () => {
    expect(run([...all, said, match], true).slice(0, 4)).toEqual(['said', 'match', 'pixel', 'crew']);
  });

  it('a kind with nothing to show is left out, and the normal pick takes over after the run', () => {
    const got = run([...all, match], true);
    expect(got.slice(0, 3)).toEqual(['match', 'pixel', 'crew']);
    // Slots 3 and 4 are still inside the run with every starter kind placed: the rules decide.
    expect(got[3]).toBe('match');
    expect(got.length).toBe(6);
  });

  it('a returning player gets no starter run', () => {
    expect(run([...all, said, match], false)[0]).toBe(feed.pickSlot({ slot: 0, seed: 1, candidates: [...all, said, match], before: [], ...base })?.candidate.kind);
    expect(feed.STARTER).toEqual(['said', 'match', 'pixel', 'room', 'crew']);
  });
});

describe('the mix: which split is voted on first', () => {
  it('measures how evenly a campus answered, from 0 to 1', () => {
    expect(feed.evenness([5, 5, 5, 5])).toBeCloseTo(1);
    expect(feed.evenness([10])).toBe(0);
    expect(feed.evenness([])).toBe(0);
    expect(feed.evenness([9, 1])).toBeLessThan(feed.evenness([6, 4]));
    expect(feed.evenness([6, 4, 0])).toBeCloseTo(feed.evenness([6, 4]));
  });
});

describe('the mix: rates', () => {
  it('a campus starts at the table and moves to its own counts', () => {
    expect(feed.campusRate('board')).toBeCloseTo(0.15);
    expect(feed.campusRate('board', { shown: 950, done: 500 })).toBeCloseTo((0.15 * 50 + 500) / 1000);
  });

  it('a new player is the campus; after many showings they are mostly themselves', () => {
    const none = feed.playerSpread('board');
    expect(none.a / (none.a + none.b)).toBeCloseTo(0.15);
    const keen = feed.playerSpread('board', undefined, { shown: 80, done: 60 });
    expect(keen.a / (keen.a + keen.b)).toBeGreaterThan(0.6);
  });

  it('a draw stays between 0 and 1 and centers on the rate', () => {
    const random = platform.seeded(7);
    let sum = 0;
    for (let i = 0; i < 4000; i++) {
      const x = feed.drawBeta(6, 14, random);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      sum += x;
    }
    expect(sum / 4000).toBeCloseTo(0.3, 1);
  });

  it('a kind shown today and not done counts less each time, and "show less" halves it', () => {
    const random = (): number => 0.5;
    const fresh = feed.scoreOf('board', base, random);
    expect(feed.scoreOf('board', { ...base, missedToday: { board: 2 } }, random)).toBeCloseTo(fresh * 0.49);
    expect(feed.scoreOf('board', { ...base, less: new Set(['board']) }, random)).toBeCloseTo(fresh * 0.5);
  });

  it('a learning player who does a kind sees it win more often than one who never does', () => {
    const wins = (mine: feed.KindCounts): number => {
      let n = 0;
      for (let seed = 0; seed < 400; seed++) {
        if (pick({ slot: 1, seed, arm: 'learned', mine, candidates: all.filter((c) => c.kind !== 'pixel') })?.candidate.kind === 'crew') n++;
      }
      return n;
    };
    expect(wins({ crew: { shown: 60, done: 50 } })).toBeGreaterThan(wins({ crew: { shown: 60, done: 0 } }) + 100);
  });

  it('"Don\'t tailor my feed" leaves the player\'s own counts out', () => {
    const mine = { crew: { shown: 60, done: 60 } };
    const input = { slot: 1, seed: 5, candidates: all, before: [], ...base, arm: 'learned' as const };
    expect(feed.pickSlot({ ...input, mine, tailor: false })).toEqual(feed.pickSlot({ ...input, mine: {}, tailor: false }));
  });
});

describe('the mix: who learns, and when', () => {
  it('before the day learning starts everyone is on the starting table', () => {
    expect(feed.learnArm('u1', '2027-01-31', '2027-02-01')).toBe('start');
    expect(feed.learnArm('u1', '2027-02-01', null)).toBe('start');
  });

  it('from that day about half of players learn, and a player keeps their arm', () => {
    let learned = 0;
    for (let i = 0; i < 1000; i++) if (feed.learnArm(`user-${i}`, '2027-02-01', '2027-02-01') === 'learned') learned++;
    expect(learned).toBeGreaterThan(420);
    expect(learned).toBeLessThan(580);
    expect(feed.learnArm('user-1', '2027-02-01', '2027-02-01')).toBe(feed.learnArm('user-1', '2027-03-09', '2027-02-01'));
  });

  it('counts are kept apart by time of day and by how new the player is', () => {
    expect(feed.situationOf(14, 2)).toBe('day-new');
    expect(feed.situationOf(23, 30)).toBe('night-old');
    expect(feed.situationOf(5, 7)).toBe('night-old');
    expect(feed.situationOf(6, 0)).toBe('day-new');
  });
});

describe('the mix: the day learning starts is a setting', () => {
  it('takes a real day written YYYYMMDD, or 0 for never', () => {
    expect(mergeRewards({}).feed.learnFrom).toBe(20270201);
    expect(mergeRewards({ feed: { learnFrom: 20270301 } }).feed.learnFrom).toBe(20270301);
    expect(mergeRewards({ feed: { learnFrom: 0 } }).feed.learnFrom).toBe(0);
  });

  it('keeps the default for anything that is not a day', () => {
    for (const bad of [20270231, 20271301, 2027, -1, 1.5, '20270301', null]) {
      expect(mergeRewards({ feed: { learnFrom: bad } }).feed.learnFrom).toBe(20270201);
    }
  });
});
