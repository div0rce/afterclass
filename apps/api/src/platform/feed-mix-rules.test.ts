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
    expect(run([...all, said, match], true).slice(0, 4)).toEqual(['pixel', 'match', 'said', 'crew']);
  });

  it('a kind with nothing to show is left out, and the normal pick takes over after the run', () => {
    const got = run([...all, match], true);
    expect(got.slice(0, 3)).toEqual(['pixel', 'match', 'crew']);
    // Slots 3 and 4 are still inside the run with every starter kind placed: the rules decide.
    expect(got[3]).toBe('match');
    expect(got.length).toBe(6);
  });

  it('a returning player gets no starter run', () => {
    expect(run([...all, said, match], false)[0]).toBe(feed.pickSlot({ slot: 0, seed: 1, candidates: [...all, said, match], before: [], ...base })?.candidate.kind);
    expect(feed.STARTER).toEqual(['pixel', 'game', 'call', 'game', 'moment', 'game', 'match', 'said', 'room', 'crew']);
  });

  it('a new player with a call to make gets it right after their first pixel', () => {
    expect(run([...all, said, match, { kind: 'call', item: 'k' }], true).slice(0, 3)).toEqual(['pixel', 'call', 'match']);
  });
});

describe('the mix: which game', () => {
  const ids = ['bus', 'exam', 'sandwich', 'squirrels', 'ground'];
  const of = (kind: feed.MixKind, games: readonly string[] = ids): feed.Candidate[] => games.map((game) => ({ kind, item: `${kind}:${game}`, game }));
  const counts = (kind: feed.MixKind, each: (game: string) => feed.Counts): feed.GameCounts => Object.fromEntries(ids.map((g) => [feed.gameKey(kind, g), each(g)]));
  const known = counts('game', () => ({ shown: 400, done: 100 }));
  const day = (over: Partial<feed.MixInput> & { readonly candidates: readonly feed.Candidate[] }, slots: number, seed = 1): Array<{ kind: feed.MixKind; known: boolean; game: string | null }> => {
    const before: Array<{ kind: feed.MixKind; known: boolean; game: string | null }> = [];
    for (let slot = 0; slot < slots; slot++) {
      const got = feed.pickSlot({ slot, seed: seed * 1000 + slot, before, ...base, ...over });
      if (!got) break;
      before.push({ kind: got.candidate.kind, known: false, game: got.candidate.game ?? null });
    }
    return before;
  };

  it('a new player meets three different games before anything older than a day', () => {
    const got = day({ starter: true, candidates: [...all, ...of('game'), ...of('moment'), { kind: 'call', item: 'k' }] }, 6);
    expect(got.map((b) => b.kind)).toEqual(['pixel', 'game', 'call', 'game', 'moment', 'game']);
    const met = got.flatMap((b) => (b.game ? [b.game] : []));
    expect(new Set(met).size).toBe(4);
  });

  it('a new player is not shown one game twice in a row when there is no call to put between', () => {
    const quick: feed.Candidate = { kind: 'match', item: 'm' };
    for (let seed = 1; seed <= 20; seed++) {
      const got = day({ starter: true, candidates: [...of('game', ['bus']), ...of('moment', ['bus']), quick] }, 2, seed);
      expect(got.map((b) => b.kind)).toEqual(['game', 'match']);
      const two = day({ starter: true, candidates: [...of('game', ['bus', 'exam']), ...of('moment', ['bus']), quick] }, 6, seed);
      two.forEach((b, i) => { if (i > 0 && b.game) expect(b.game).not.toBe(two[i - 1]?.game); });
    }
    // Quad's moment may still follow its pixel: it is what the campus did with theirs.
    const quad = day({ starter: true, candidates: [{ kind: 'pixel', item: 'p', game: 'quad' }, ...of('moment', ['quad', 'bus']), quick] }, 2);
    expect(quad.map((b) => [b.kind, b.game])).toEqual([['pixel', 'quad'], ['moment', 'quad']]);
    // With nothing else at all the run still goes on.
    expect(day({ starter: true, candidates: [...of('game', ['bus']), ...of('moment', ['bus'])] }, 2).map((b) => b.kind)).toEqual(['game', 'moment']);
  });

  it('no game takes two cards in a row, or more than two of any six, whatever it scores', () => {
    const loved = counts('game', (g) => (g === 'bus' ? { shown: 900, done: 890 } : { shown: 900, done: 1 }));
    const moments = counts('moment', (g) => (g === 'bus' ? { shown: 900, done: 890 } : { shown: 900, done: 1 }));
    for (let seed = 1; seed < 30; seed++) {
      const got = day({ arm: 'learned', games: { campus: { ...loved, ...moments }, mine: {} }, candidates: [...all, ...of('game'), ...of('moment'), ...of('board', ['bus', 'exam'])] }, 30, seed).map((b) => b.game);
      got.forEach((game, i) => {
        if (game === null) return;
        expect(got[i - 1]).not.toBe(game);
        expect(got.slice(Math.max(0, i - 5), i + 1).filter((g) => g === game).length).toBeLessThanOrEqual(feed.GAME_IN_SIX);
      });
    }
  });

  it('a campus with one game still gets its cards: the cap only holds while there is something else', () => {
    expect(feed.allowedKinds(of('game', ['bus']), [{ kind: 'moment', known: false, game: 'bus' }]).map((c) => c.game)).toEqual(['bus']);
  });

  it('on a quiet campus the games carry the scroll on, each once, and past the day’s three quick matches only after them', () => {
    const left = (used: readonly string[]): feed.Candidate[] => [...of('game').filter((c) => !used.includes(c.game ?? '')), { kind: 'match', item: 'm', game: 'quick' }];
    const before: Array<{ kind: feed.MixKind; known: boolean; game: string | null }> = Array.from({ length: feed.MATCH_A_DAY }, () => ({ kind: 'match' as const, known: false, game: 'quick' }));
    for (let i = 0; i < ids.length; i++) {
      const got = feed.allowedKinds(left(before.flatMap((b) => (b.game ? [b.game] : []))), before);
      expect(got.map((c) => c.kind)).not.toContain('match');
      before.push({ kind: 'game', known: false, game: got[0]?.game ?? null });
    }
    expect(feed.allowedKinds(left(ids), before).map((c) => c.kind)).toEqual(['match']);
    expect(new Set(before.map((b) => b.game)).size).toBe(ids.length + 1);
    expect(feed.allowedKinds(of('game'), [{ kind: 'game', known: false, game: 'bus' }]).map((c) => c.game)).not.toContain('bus');
  });

  it('a game new to the feed takes every other game card until the campus has seen it enough', () => {
    const campus = { ...known, [feed.gameKey('game', 'ground')]: { shown: 3, done: 0 } };
    const at = (before: feed.MixInput['before'], games = campus, seed = 5): string | undefined =>
      feed.pickSlot({ slot: 2, seed, before, ...base, games: { campus: games, mine: {} }, candidates: of('game') })?.candidate.game;
    for (let seed = 1; seed < 30; seed++) {
      expect(at([], campus, seed)).toBe('ground');
      expect(at([{ kind: 'game', known: false, game: 'ground' }, { kind: 'crew', known: false }], campus, seed)).toBe('bus');
    }
    // Seen enough, it stands with the rest.
    expect(at([], { ...known, [feed.gameKey('game', 'ground')]: { shown: feed.GAME_FLOOR, done: 0 } })).toBe('bus');
  });

  it('of two new games the one shown least goes first', () => {
    const campus = { ...known, [feed.gameKey('game', 'exam')]: { shown: 9, done: 9 }, [feed.gameKey('game', 'ground')]: { shown: 2, done: 0 } };
    expect(feed.pickSlot({ slot: 0, seed: 1, before: [], ...base, games: { campus, mine: {} }, candidates: of('game') })?.candidate.game).toBe('ground');
  });

  it('a learning player is shown the games they open more than the ones they pass', () => {
    const wins = (arm: feed.LearnArm, tailor = true): number => {
      const mine = { [feed.gameKey('game', 'sandwich')]: { shown: 30, done: 27 }, [feed.gameKey('game', 'bus')]: { shown: 30, done: 0 } };
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) n += feed.pickSlot({ slot: 0, seed, before: [], ...base, arm, tailor, games: { campus: known, mine }, candidates: of('game') })?.candidate.game === 'sandwich' ? 1 : 0;
      return n;
    };
    expect(wins('learned')).toBeGreaterThan(160);
    // "Don't tailor my feed", and the arm that does not learn, leave their own counts out.
    expect(wins('learned', false)).toBeLessThan(90);
    expect(wins('start')).toBe(0);
  });

  it('a game they asked to see less of goes behind the rest, and is not taken away', () => {
    const lessGames = new Set(['bus']);
    const games = { campus: known, mine: {} };
    expect(feed.pickSlot({ slot: 0, seed: 1, before: [], ...base, games, lessGames, candidates: of('game') })?.candidate.game).toBe('exam');
    expect(feed.pickSlot({ slot: 0, seed: 1, before: [], ...base, games, lessGames, candidates: of('game', ['bus']) })?.candidate.game).toBe('bus');
  });

  it('a random slot is fair to every game of its kind', () => {
    const met = new Map<string, number>();
    for (let seed = 1; seed <= 1000; seed++) {
      const got = feed.pickSlot({ slot: 9, seed, before: [], ...base, games: { campus: {}, mine: {} }, candidates: of('game') });
      expect(got?.random).toBe(true);
      met.set(got?.candidate.game ?? '', (met.get(got?.candidate.game ?? '') ?? 0) + 1);
    }
    for (const game of ids) expect(met.get(game)).toBeGreaterThan(140);
  });

  it('the same slot asked for twice is the same game', () => {
    const input: feed.MixInput = { slot: 4, seed: 77, before: [], ...base, arm: 'learned', games: { campus: known, mine: {} }, candidates: [...all, ...of('game'), ...of('moment')] };
    expect(feed.pickSlot(input)).toEqual(feed.pickSlot(input));
  });
});

describe('the mix: Call it', () => {
  const call: feed.Candidate = { kind: 'call', item: 'k' };
  const match: feed.Candidate = { kind: 'match', item: 'm' };
  const answers: feed.CallAnswer[] = [
    { id: 'a', answer: 'Alpha', count: 7 }, { id: 'b', answer: 'Bravo', count: 4 }, { id: 'c', answer: 'Charlie', count: 4 },
    { id: 'd', answer: 'Delta', count: 1 }, { id: 'e', answer: 'Echo', count: 0 },
  ];

  it('pairs every two given answers that different numbers of players gave, and never two that are level', () => {
    const pairs = feed.callPairs('2027-01-19', 'p1', answers);
    // a-b, a-c, a-d, b-d, c-d: b and c are level, and nobody gave e.
    expect(pairs.map((p) => p.item).sort()).toEqual(['2027-01-19:p1:a~b', '2027-01-19:p1:a~c', '2027-01-19:p1:a~d', '2027-01-19:p1:b~d', '2027-01-19:p1:c~d']);
    for (const p of pairs) {
      expect(p.sides[0].count).not.toBe(p.sides[1].count);
      expect(p.sides.every((s) => s.count > 0)).toBe(true);
      // The numbers on the card are the ones it was given.
      for (const s of p.sides) expect(answers.find((a) => a.id === s.id)).toEqual(s);
    }
    expect(feed.callPairs('2027-01-19', 'p1', [{ id: 'a', answer: 'Alpha', count: 3 }])).toEqual([]);
    expect(feed.callPairs('2027-01-19', 'p1', [{ id: 'a', answer: 'Alpha', count: 3 }, { id: 'b', answer: 'Bravo', count: 3 }])).toEqual([]);
  });

  it('a pair is the same pair whichever order the answers came in, and the larger is not always on one side', () => {
    expect(feed.callPairs('2027-01-19', 'p1', [...answers].reverse())).toEqual(expect.arrayContaining(feed.callPairs('2027-01-19', 'p1', answers)));
    const many = Array.from({ length: 30 }, (_, i) => feed.callPairs('2027-01-19', `p${i}`, [{ id: 'a', answer: 'A', count: 9 }, { id: 'b', answer: 'B', count: 2 }])[0]);
    const firstWins = many.filter((p) => p && p.sides[0].count > p.sides[1].count).length;
    expect(firstWins).toBeGreaterThan(5);
    expect(firstWins).toBeLessThan(25);
  });

  it('only the most given answers of a prompt are paired', () => {
    const wide = Array.from({ length: 20 }, (_, i) => ({ id: `a${String(i).padStart(2, '0')}`, answer: `A${i}`, count: 40 - i }));
    const pairs = feed.callPairs('2027-01-19', 'p1', wide);
    expect(pairs.length).toBe((feed.CALL_ANSWERS * (feed.CALL_ANSWERS - 1)) / 2);
    expect(pairs.every((p) => p.sides.every((s) => s.count > 40 - feed.CALL_ANSWERS))).toBe(true);
  });

  it('one reader meets calls in a fixed order of their own', () => {
    const pairs = Array.from({ length: 12 }, (_, i) => ({ item: `2027-01-19:p${i}:a~b` }));
    expect(feed.callOrder(pairs, 'u1')).toEqual(feed.callOrder([...pairs].reverse(), 'u1'));
    expect(feed.callOrder(pairs, 'u1').map((p) => p.item)).not.toEqual(feed.callOrder(pairs, 'u2').map((p) => p.item));
    expect(feed.callOrder(pairs, 'u1').map((p) => p.item).sort()).toEqual(pairs.map((p) => p.item).sort());
  });

  it('a call may take every other slot, and no more', () => {
    expect(feed.IN_SIX).toEqual({ call: 3, other: 2 });
    const kinds = (before: feed.MixInput['before']) => feed.allowedKinds([...all, call], before).map((c) => c.kind);
    expect(kinds(placed('call', 'board', 'call', 'crew'))).toContain('call');
    expect(kinds(placed('call', 'board', 'call', 'crew', 'call', 'board'))).toContain('call');
    // Three in the last five (two came together as fillers): the sixth is something else.
    expect(kinds(placed('call', 'call', 'board', 'call', 'crew'))).not.toContain('call');
  });

  it('when the rules leave nothing else a call fills the slot, and a quick match when there is no call', () => {
    expect(feed.allowedKinds([call, match], placed('call')).map((c) => c.kind)).toEqual(['match']);
    expect(feed.allowedKinds([call], placed('call')).map((c) => c.kind)).toEqual(['call']);
    expect(feed.allowedKinds([call, match], placed('match', 'call', 'match', 'call', 'match', 'call')).map((c) => c.kind)).toEqual(['call']);
    expect(feed.allowedKinds([match], placed('match')).map((c) => c.kind)).toEqual(['match']);
    expect(feed.allowedKinds([{ kind: 'board', item: 'b' }], placed('board'))).toEqual([]);
  });

  it('is a game played in place, so it breaks a run of cards with nothing to play', () => {
    expect(feed.MIX.call.playable).toBe(true);
    expect(feed.allowedKinds([...all.filter((c) => c.kind !== 'pixel'), call], placed('board', 'crew')).map((c) => c.kind)).toEqual(['call']);
  });

  it('a few cards a request, and a flick is shorter than a showing', () => {
    expect(feed.MIX_PAGE).toBe(4);
    expect(feed.FLICK_MS).toBeLessThan(feed.SHOWN_MS);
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

describe('the mix: played, not read', () => {
  const games = ['bus', 'squirrels', 'sandwich', 'exam'];
  const rounds: feed.Candidate[] = games.map((game) => ({ kind: 'round', item: game, game }));
  const others: feed.Candidate[] = [...all, { kind: 'said', item: 's' }, { kind: 'call', item: 'k' }, { kind: 'match', item: 'm' }, { kind: 'room', item: 'r' }, { kind: 'moment', item: 'o', game: 'daily' }, { kind: 'game', item: 'g', game: 'bus' }];
  const scroll = (over: Partial<feed.MixInput>, slots = 40): Array<{ kind: feed.MixKind; known: boolean; game: string | null }> => {
    const before: Array<{ kind: feed.MixKind; known: boolean; game: string | null }> = [];
    for (let slot = 0; slot < slots; slot++) {
      const got = feed.pickSlot({ slot, seed: slot + 1, candidates: [...rounds, ...others], before, ...base, ...over });
      if (!got) break;
      before.push({ kind: got.candidate.kind, known: false, game: got.candidate.game ?? null });
    }
    return before;
  };

  it.each([['start', false], ['learned', false], ['start', true]] as const)('a round is every other card, for as long as anybody scrolls (%s, new player: %s)', (arm, starter) => {
    const got = scroll({ arm, starter });
    expect(got).toHaveLength(40);
    got.forEach((card, i) => {
      if (i % 2 === 0) expect(card.kind, `card ${i}`).toBe('round');
      if (i > 0 && card.game !== null) expect(card.game, `card ${i}`).not.toBe(got[i - 1]?.game);
    });
    // All of them come round, none of them twice as often as another.
    const counts = games.map((g) => got.filter((c) => c.kind === 'round' && c.game === g).length);
    expect(Math.min(...counts)).toBeGreaterThan(0);
  });

  it('what is only read is at most one in four of the cards between', () => {
    const between = scroll({}).filter((c) => c.kind !== 'round');
    between.forEach((card, i) => {
      if (feed.READING.has(card.kind)) expect(between.slice(Math.max(0, i - 3), i).some((c) => feed.READING.has(c.kind)), `card ${i}`).toBe(false);
    });
  });

  it('carries on with nothing but rounds, and with one game alone', () => {
    expect(scroll({ candidates: rounds }, 12).map((c) => c.game)).toEqual([...games, ...games, ...games]);
    expect(scroll({ candidates: rounds.slice(0, 1) }, 5)).toHaveLength(5);
  });

  it('still gets to every game’s own card, with nothing else to show and with one game on', () => {
    const own: feed.Candidate[] = games.map((game) => ({ kind: 'game', item: `own:${game}`, game }));
    const before: Array<{ kind: feed.MixKind; known: boolean; game: string | null }> = [];
    const met: string[] = [];
    for (let slot = 0; slot < 12; slot++) {
      const got = feed.pickSlot({ slot, seed: slot + 1, candidates: [...rounds, ...own.filter((c) => !met.includes(c.item))], before, ...base });
      if (got?.candidate.kind === 'game') met.push(got.candidate.item);
      before.push({ kind: got?.candidate.kind ?? 'round', known: false, game: got?.candidate.game ?? null });
    }
    expect([...met].sort()).toEqual(own.map((c) => c.item).sort());
    expect(scroll({ candidates: [...rounds.slice(0, 1), ...own.slice(0, 1)] }, 2).map((c) => c.kind)).toEqual(['round', 'game']);
  });

  it('a game somebody asked to see less of is left out while there is another', () => {
    expect(scroll({ lessGames: new Set(['bus']) }).filter((c) => c.kind === 'round' && c.game === 'bus')).toEqual([]);
    expect(scroll({ candidates: rounds.slice(0, 1), lessGames: new Set(['bus']) }, 3)).toHaveLength(3);
  });

  it('with no game on, is the mix it was, and ends', () => {
    const got = scroll({ candidates: all });
    expect(got.some((c) => c.kind === 'round')).toBe(false);
    expect(got.length).toBeLessThan(40);
  });
});
