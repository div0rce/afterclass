import { describe, expect, it } from 'vitest';
import { valentine } from '@quad/core';

import { outcomesOf } from './valentine.js';

const { ANCHORS, BOTH_MAX, CARD_SIZES, ENGINE_VERSION, FLOOR, GAME_DAYS, ROUNDS, SPLIT_MIN, bothLines, cardOf, cleanContact, compare, eligible, givenOf, isOption, mayAnswer, missingAnchors, pairUp, expired, phaseOf, readEntry, readHad, ready, roundOn, roundsBegun, roundsDone, seasonFrom, seasonOn, seasonYear, splitOf, turnsAt } = valentine;
type Entrant = valentine.Entrant;
type Gender = valentine.Gender;
type Goal = valentine.Goal;

const NY = 'America/New_York';
const ALL: readonly Gender[] = ['man', 'woman', 'nonbinary'];
const CARD_IDS = [...CARD_SIZES.keys()];
const ANCHOR_IDS = ANCHORS.map((c) => c.id);

/** Every card answered with the option `pick` names for it. */
const answers = (pick: (id: string, options: number) => number, ids: readonly string[] = CARD_IDS): Record<string, number> => Object.fromEntries(ids.map((id) => [id, pick(id, CARD_SIZES.get(id) as number)]));
const first = (): Record<string, number> => answers(() => 0);
const last = (): Record<string, number> => answers((_, n) => n - 1);

const person = (id: string, over: Partial<Omit<Entrant, 'id'>> = {}): Entrant => ({ id, gender: 'woman', into: ALL, goal: 'open', answers: first(), ...over });

// A small seeded generator (mulberry32) so the generated pools are the same on every run.
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A campus-like pool: mixed genders, interests and goals; some people played every day, some only played the short version. */
function pool(seed: number, size: number): Entrant[] {
  const next = rng(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  return Array.from({ length: size }, (_, i): Entrant => {
    const played = next() < 0.5 ? CARD_IDS : next() < 0.5 ? ANCHOR_IDS : CARD_IDS.filter((id) => ANCHOR_IDS.includes(id) || next() < 0.5);
    return {
      id: `u${String(i).padStart(3, '0')}`,
      gender: pick(ALL),
      into: ALL.filter((g) => next() < (g === 'nonbinary' ? 0.4 : 0.65)),
      goal: pick<Goal>(['casual', 'serious', 'open']),
      answers: answers((_, n) => Math.floor(next() * n), played),
    };
  });
}

function shuffled<T>(items: readonly T[], seed: number): T[] {
  const next = rng(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const run = (people: readonly Entrant[], blocked?: (a: string, b: string) => boolean) => pairUp(people, CARD_SIZES, blocked);
const together = (people: readonly Entrant[]): string[] => run(people).pairs.map((p) => `${p.a}+${p.b}`);

// The two engines this one replaced, as their selection rule was written, kept here only to show what
// each got wrong. Both walk people fewest-candidates-first and let each choose from who is left.
function older(people: readonly Entrant[], choose: (ranked: string[]) => string | undefined): string[] {
  const by = new Map(people.map((p) => [p.id, p]));
  const options = new Map(people.map((p) => [p.id, people.filter((q) => eligible(p, q)).map((q) => q.id)]));
  const count = (id: string): number => options.get(id)?.length ?? 0;
  const order = people.map((p) => p.id).sort((x, y) => count(x) - count(y) || x.localeCompare(y));
  const free = new Set(order);
  const out: string[] = [];
  for (const id of order) {
    if (!free.has(id)) continue;
    const me = by.get(id) as Entrant;
    const ranked = (options.get(id) ?? [])
      .filter((c) => free.has(c))
      .sort((x, y) => compare(me, by.get(y) as Entrant, CARD_SIZES).score - compare(me, by.get(x) as Entrant, CARD_SIZES).score || count(x) - count(y) || x.localeCompare(y));
    const partner = choose(ranked);
    if (!partner) continue;
    free.delete(id);
    free.delete(partner);
    out.push([id, partner].sort().join('+'));
  }
  return out;
}
const v2 = (people: readonly Entrant[]): string[] => older(people, (ranked) => ranked.at(-1));
const v3 = (people: readonly Entrant[]): string[] => older(people, (ranked) => ranked.at(0));

describe('the bank', () => {
  it('is fourteen rounds, one a day, each led by its anchor', () => {
    expect(GAME_DAYS).toBe(14);
    expect(ROUNDS.map((r) => r.day)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(ANCHORS).toHaveLength(14);
    expect(ANCHORS.map((c) => c.id)).toEqual(ROUNDS.map((r) => r.cards[0]?.id));
  });

  it('gives every card its own id and two to four options', () => {
    const ids = ROUNDS.flatMap((r) => r.cards.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(CARD_IDS);
    for (const r of ROUNDS) {
      for (const c of r.cards) {
        expect(c.id).toMatch(/^[a-z][a-z-]{2,23}$/);
        expect([2, 3, 4]).toContain(c.options.length);
        expect(new Set(c.options).size).toBe(c.options.length);
      }
    }
  });

  it('keeps every line short enough for a phone card and free of dashes used as punctuation', () => {
    for (const r of ROUNDS) {
      expect(r.name.length).toBeLessThanOrEqual(18);
      for (const c of r.cards) {
        expect(c.prompt.length).toBeLessThanOrEqual(64);
        expect(c.prompt.length).toBeGreaterThan(0);
        for (const o of c.options) {
          expect(o.length).toBeGreaterThan(0);
          expect(o.length).toBeLessThanOrEqual(38);
        }
        expect([c.prompt, ...c.options].join(' ')).not.toMatch(/[\u2013\u2014]/);
      }
    }
  });

  it('knows an option from anything else', () => {
    expect(isOption('pace', 0)).toBe(true);
    expect(isOption('pace', 1)).toBe(true);
    expect(isOption('pace', 2)).toBe(false);
    expect(isOption('twenty', 3)).toBe(true);
    expect(isOption('twenty', 1.5)).toBe(false);
    expect(isOption('twenty', '1')).toBe(false);
    expect(isOption('not-a-card', 0)).toBe(false);
  });

  it('calls a player matchable once every anchor is answered, however few other cards are', () => {
    expect(ready({})).toBe(false);
    expect(missingAnchors({}).map((c) => c.id)).toEqual(ANCHOR_IDS);
    const survey = answers(() => 0, ANCHOR_IDS);
    expect(ready(survey)).toBe(true);
    const rest = Object.fromEntries(Object.entries(survey).filter(([id]) => id !== 'night'));
    expect(ready(rest)).toBe(false);
    expect(missingAnchors(rest).map((c) => c.id)).toEqual(['night']);
    expect(ready({ ...rest, night: 7 })).toBe(false);
  });

  it('counts a round as done only when every card of it is answered', () => {
    expect(roundsDone({})).toEqual([]);
    expect(roundsDone(answers(() => 0, ANCHOR_IDS))).toEqual([]);
    expect(roundsDone(answers(() => 1, (ROUNDS[1] as valentine.Round).cards.map((c) => c.id)))).toEqual([2]);
    expect(roundsDone(first())).toEqual(ROUNDS.map((r) => r.day));
  });

  it('counts a day as begun once its first card, the one the short version asks, is answered', () => {
    expect(roundsBegun({})).toEqual([]);
    expect(roundsBegun(answers(() => 0, ANCHOR_IDS))).toEqual(ROUNDS.map((r) => r.day));
    expect(roundsBegun({ [ANCHOR_IDS[4] as string]: 1 })).toEqual([5]);
    // A later card of a day does not begin it, and an answer that is not an option does not count.
    const second = (ROUNDS[1] as valentine.Round).cards[1] as valentine.Card;
    expect(roundsBegun({ [second.id]: 0 })).toEqual([]);
    expect(roundsBegun({ [ANCHOR_IDS[0] as string]: 99 })).toEqual([]);
  });
});

describe('the season', () => {
  const season = seasonOn('2027-01-01', NY);
  const noon = (day: string): number => Date.parse(`${day}T17:00:00Z`);
  const phase = (day: string, at = noon(day), pins: valentine.SeasonPins = {}): string => phaseOf(seasonOn(day, NY, pins), day, at);

  it('is the fourteen days before February 14, with matches that morning', () => {
    expect(season).toEqual({ id: 20270131, firstDay: '2027-01-31', lastDay: '2027-02-13', revealAt: '2027-02-14T15:00:00.000Z', endsDay: '2027-02-28' });
    expect(seasonFrom('2027-01-31', NY)).toEqual(season);
    // From December on, a day belongs to next February's season; from January to November, to that year's.
    expect(seasonYear('2026-11-30')).toBe(2026);
    expect(seasonYear('2026-12-01')).toBe(2027);
    expect(seasonOn('2026-12-24', NY)).toEqual(season);
    expect(seasonOn('2027-11-30', NY)).toEqual(season);
    expect(seasonOn('2027-12-01', NY).id).toBe(20280131);
  });

  it('moves through its phases on the campus calendar', () => {
    expect(phase('2026-11-30')).toBe('away');
    expect(phase('2026-12-01')).toBe('soon');
    expect(phase('2026-12-24')).toBe('soon');
    expect(phase('2027-01-30')).toBe('soon');
    expect(phase('2027-01-31')).toBe('open');
    expect(phase('2027-02-13')).toBe('open');
    expect(phase('2027-02-14', Date.parse('2027-02-14T14:59:59Z'))).toBe('matching');
    expect(phase('2027-02-14', Date.parse('2027-02-14T15:00:00Z'))).toBe('revealed');
    expect(phase('2027-02-28')).toBe('revealed');
    expect(phase('2027-03-01')).toBe('away');
    expect(phase('2027-07-04')).toBe('away');
    expect(phase('2027-12-01')).toBe('soon');
  });

  it('plays round one on the first day and round fourteen on the last', () => {
    expect(roundOn(season, '2027-01-30')).toBe(0);
    expect(roundOn(season, '2027-01-31')).toBe(1);
    expect(roundOn(season, '2027-02-06')).toBe(7);
    expect(roundOn(season, '2027-02-13')).toBe(14);
    expect(roundOn(season, '2027-02-14')).toBe(0);
  });

  it('lets an operator pin the first day and the reveal, and ignores a pin that cannot work', () => {
    const early = seasonOn('2027-01-10', NY, { firstDay: '2027-01-29', revealAt: '2027-02-12T22:00:00Z' });
    expect(early).toEqual({ id: 20270129, firstDay: '2027-01-29', lastDay: '2027-02-11', revealAt: '2027-02-12T22:00:00.000Z', endsDay: '2027-02-26' });
    // A reveal while the games are still on is not kept: it falls back to the morning after the last game day.
    expect(seasonOn('2027-01-10', NY, { firstDay: '2027-01-29', revealAt: '2027-02-10T22:00:00Z' }).revealAt).toBe('2027-02-12T15:00:00.000Z');
    // A first day the calendar does not have is not kept either, and a reveal that is not a moment is the calendar's.
    expect(seasonOn('2027-01-10', NY, { firstDay: '2027-02-30' }).firstDay).toBe('2027-01-31');
    expect(seasonOn('2027-01-10', NY, { firstDay: 'soon' }).firstDay).toBe('2027-01-31');
    expect(seasonOn('2027-01-10', NY, { revealAt: 'soon' }).revealAt).toBe('2027-02-14T15:00:00.000Z');
  });

  it('runs a pinned season on any dates, under its own name, and goes back to the calendar once it has ended', () => {
    // A test site plays the whole season in December: announced before it, open for fourteen days, matches the morning after.
    const pins = { firstDay: '2026-12-10' };
    const trial = seasonOn('2026-12-10', NY, pins);
    expect(trial).toEqual({ id: 20261210, firstDay: '2026-12-10', lastDay: '2026-12-23', revealAt: '2026-12-24T15:00:00.000Z', endsDay: '2027-01-07' });
    expect(phase('2026-10-09', undefined, pins)).toBe('away');
    expect(phase('2026-10-10', undefined, pins)).toBe('soon');
    expect(phase('2026-12-09', undefined, pins)).toBe('soon');
    expect(phase('2026-12-10', undefined, pins)).toBe('open');
    expect(phase('2026-12-23', undefined, pins)).toBe('open');
    expect(phase('2026-12-24', Date.parse('2026-12-24T14:59:59Z'), pins)).toBe('matching');
    expect(phase('2026-12-24', Date.parse('2026-12-24T15:00:00Z'), pins)).toBe('revealed');
    expect(phase('2027-01-07', undefined, pins)).toBe('revealed');
    // The day after it ends the pin is spent: the calendar's season is announced, under another name.
    expect(seasonOn('2027-01-08', NY, pins)).toEqual(season);
    expect(phase('2027-01-08', undefined, pins)).toBe('soon');
    expect(phase('2027-01-31', undefined, pins)).toBe('open');
    expect(trial.id).not.toBe(season.id);
  });

  it('says when what a stored season holds is due to go', () => {
    // The season a campus is in: the day after its last day, and not before.
    expect(expired(season.id, season, '2027-02-28', NY)).toBe(false);
    expect(expired(season.id, season, '2027-03-01', NY)).toBe(true);
    // A reveal pinned later keeps the season, and what it holds, that much longer.
    const late = seasonOn('2027-02-01', NY, { revealAt: '2027-03-05T15:00:00Z' });
    expect(late.endsDay).toBe('2027-03-19');
    expect(expired(late.id, late, '2027-03-01', NY)).toBe(false);
    expect(expired(late.id, late, '2027-03-20', NY)).toBe(true);
    // Last year's, seen from this year's: long over.
    const next = seasonOn('2027-12-05', NY);
    expect(expired(season.id, next, '2027-12-05', NY)).toBe(true);
    // An operator moved the pin while a season was running: it is not the campus's season any more, but
    // it is still inside its own days, so nothing is deleted on that account.
    const moved = seasonOn('2027-02-05', NY, { firstDay: '2027-02-20' });
    expect(moved.id).toBe(20270220);
    expect(expired(season.id, moved, '2027-02-05', NY)).toBe(false);
    expect(expired(season.id, moved, '2027-03-01', NY)).toBe(true);
    // It was paired late: its matches stay their two weeks from that day.
    expect(expired(season.id, moved, '2027-03-01', NY, new Date('2027-02-20T15:00:00Z'))).toBe(false);
    expect(expired(season.id, moved, '2027-03-07', NY, new Date('2027-02-20T15:00:00Z'))).toBe(true);
    // A name that is not a day holds nothing worth keeping.
    expect(expired(2027, season, '2027-02-01', NY)).toBe(true);
    expect(expired(20271340, season, '2027-02-01', NY)).toBe(true);
  });
});

describe('who can be paired', () => {
  const man = (id: string, into: readonly Gender[], goal: Goal = 'open'): Entrant => person(id, { gender: 'man', into, goal });
  const woman = (id: string, into: readonly Gender[], goal: Goal = 'open'): Entrant => person(id, { gender: 'woman', into, goal });

  it('pairs two people who are each into the other', () => {
    expect(together([man('m', ['woman']), woman('w', ['man'])])).toEqual(['m+w']);
  });

  it('does not pair when the interest runs one way', () => {
    const pairing = run([man('m', ['woman']), woman('w', ['woman'])]);
    expect(pairing.pairs).toEqual([]);
    expect([...pairing.unmatched]).toEqual([['m', 'nobody'], ['w', 'nobody']]);
  });

  it('honors the nonbinary interest both ways', () => {
    const nb = person('n', { gender: 'nonbinary', into: ['woman'] });
    expect(together([nb, woman('w', ['nonbinary'])])).toEqual(['n+w']);
    expect(together([nb, woman('w', ['man'])])).toEqual([]);
  });

  it('never pairs someone who is into no one', () => {
    expect(together([person('a', { into: [] }), person('b')])).toEqual([]);
  });

  it('fits a goal with itself and with open, and never casual with serious', () => {
    const fits = (x: Goal, y: Goal): boolean => together([person('a', { goal: x }), person('b', { goal: y })]).length === 1;
    expect(fits('casual', 'casual')).toBe(true);
    expect(fits('serious', 'serious')).toBe(true);
    expect(fits('open', 'casual')).toBe(true);
    expect(fits('serious', 'open')).toBe(true);
    expect(fits('casual', 'serious')).toBe(false);
    expect(fits('serious', 'casual')).toBe(false);
  });

  it('never pairs two people when either blocked the other', () => {
    const people = [person('a'), person('b')];
    expect(run(people, (x, y) => x === 'a' && y === 'b').pairs).toEqual([]);
    expect(run(people, (x, y) => x === 'b' && y === 'a').pairs).toEqual([]);
    expect([...run(people, () => true).unmatched.values()]).toEqual(['nobody', 'nobody']);
  });

  it('pairs only eligible people on every generated pool', () => {
    for (const seed of SEEDS) {
      const people = pool(seed, 60);
      const by = new Map(people.map((p) => [p.id, p]));
      const { pairs } = run(people);
      expect(pairs.length).toBeGreaterThan(0);
      for (const p of pairs) expect(eligible(by.get(p.a) as Entrant, by.get(p.b) as Entrant)).toBe(true);
    }
  });
});

describe('who is paired with whom', () => {
  // one-knight-stand v2 ranked a person's candidates best first and then took the last one.
  it('gives a person their most similar candidate, not their least (the v2 bug)', () => {
    // b agrees with a on two cards in three, c on every one. Both are real candidates.
    const people = [person('a'), person('b', { answers: answers((id, n) => (CARD_IDS.indexOf(id) % 3 === 0 ? n - 1 : 0)) }), person('c')];
    expect(together(people)).toEqual(['a+c']);
    expect(v2(people)).toEqual(['a+b']);
    expect(v3(people)).toEqual(['a+c']);
  });

  // v3 fixed that, but whoever had the fewest options still chose first.
  it('keeps the most compatible pair together when a third person can only have one of them (the v3 gap)', () => {
    const straightMan = person('m', { gender: 'man', into: ['woman'] });
    const hisBest = person('w', { gender: 'woman', into: ['man', 'woman'] });
    // z can only be paired with m, and agrees with him on two cards in three: a fair match, not his best.
    const z = person('z', { gender: 'woman', into: ['man'], answers: answers((id, n) => (CARD_IDS.indexOf(id) % 3 === 0 ? n - 1 : 0)) });
    const other = person('o', { gender: 'woman', into: ['woman'], answers: last() });
    const people = [straightMan, hisBest, z, other];
    expect(v3(people)).toContain('m+z');
    const pairing = run(people);
    expect(pairing.pairs[0]).toMatchObject({ a: 'm', b: 'w', agreed: CARD_IDS.length, shared: CARD_IDS.length });
    expect(pairing.unmatched.get('z')).toBe('taken');
  });

  it('puts the highest-scoring eligible pair of every generated pool together, first', () => {
    for (const seed of SEEDS) {
      const people = pool(seed, 60);
      let best = { score: -Infinity, key: '' };
      for (const a of people) {
        for (const b of people) {
          if (a.id >= b.id || !eligible(a, b)) continue;
          const { score } = compare(a, b, CARD_SIZES);
          if (score > best.score) best = { score, key: `${a.id}+${b.id}` };
        }
      }
      const { pairs } = run(people);
      expect((pairs[0] as valentine.Pair).score).toBe(best.score);
      expect(pairs.map((p) => p.score)).toEqual([...pairs.map((p) => p.score)].sort((x, y) => y - x));
    }
  });

  it('leaves no two people who would both have done better with each other', () => {
    for (const seed of SEEDS) {
      const people = pool(seed, 60);
      const { pairs } = run(people);
      const got = new Map<string, number>(pairs.flatMap((p) => [[p.a, p.score], [p.b, p.score]] as const));
      for (const a of people) {
        for (const b of people) {
          if (a.id >= b.id || !eligible(a, b)) continue;
          const { score } = compare(a, b, CARD_SIZES);
          if (score < FLOOR) continue;
          const settled = (got.get(a.id) ?? -Infinity) >= score || (got.get(b.id) ?? -Infinity) >= score;
          expect(settled).toBe(true);
        }
      }
    }
  });

  it('on equal scores takes the pair with the least to fall back on, then the smaller ids', () => {
    // a, b and c agree on everything. c can only be paired with a, so a+c goes before a+b.
    const a = person('a', { gender: 'man', into: ['man', 'woman'] });
    const b = person('b', { gender: 'man', into: ['man'] });
    const c = person('c', { gender: 'woman', into: ['man'] });
    const d = person('d', { gender: 'man', into: ['man'] });
    expect(together([a, b, c, d])).toEqual(['a+c', 'b+d']);
    expect(together([person('c'), person('b'), person('a')])).toEqual(['a+b']);
  });
});

describe('the shape of a pairing', () => {
  it('returns nothing for nobody or for one person', () => {
    expect(run([]).pairs).toEqual([]);
    const alone = run([person('a')]);
    expect(alone.pairs).toEqual([]);
    expect([...alone.unmatched]).toEqual([['a', 'nobody']]);
  });

  it('pairs each person at most once, never with themselves, and only people who were given', () => {
    for (const seed of SEEDS) {
      const people = pool(seed, 60);
      const { pairs, unmatched } = run(people);
      const ids = pairs.flatMap((p) => [p.a, p.b]);
      expect(new Set(ids).size).toBe(ids.length);
      for (const p of pairs) expect(p.a < p.b).toBe(true);
      expect(new Set([...ids, ...unmatched.keys()])).toEqual(new Set(people.map((p) => p.id)));
      expect(ids.length + unmatched.size).toBe(people.length);
    }
  });

  it('counts someone entered twice once', () => {
    const pairing = run([person('a'), person('a'), person('b')]);
    expect(pairing.pairs.map((p) => `${p.a}+${p.b}`)).toEqual(['a+b']);
    expect(pairing.unmatched.size).toBe(0);
  });

  it('gives the same pairs in the same order whatever order people arrive in', () => {
    for (const seed of SEEDS) {
      const people = pool(seed, 60);
      const expected = run(people);
      expect(run([...people].reverse())).toEqual(expected);
      for (const s of [11, 22, 33]) expect(run(shuffled(people, s))).toEqual(expected);
    }
  });

  it('does not change what it was given', () => {
    const people = pool(42, 30);
    const before = structuredClone(people);
    run(people);
    expect(people).toEqual(before);
  });

  it('leaves one out when an odd number all fit each other', () => {
    const pairing = run(['a', 'b', 'c', 'd', 'e'].map((id) => person(id)));
    expect(pairing.pairs).toHaveLength(2);
    expect([...pairing.unmatched.values()]).toEqual(['taken']);
  });
});

describe('a score', () => {
  it('counts what two people share and what they agree on', () => {
    const a = person('a');
    const b = person('b', { answers: { ...first(), night: 1, twenty: 3 } });
    const seen = compare(a, b, CARD_SIZES);
    expect(seen.shared).toBe(CARD_IDS.length);
    expect(seen.agreed).toBe(CARD_IDS.length - 2);
    expect(seen.alike).not.toContain('night');
    expect(seen.alike).toContain('pace');
    expect(seen.alike.length).toBe(seen.agreed);
  });

  it('is zero at chance, negative below it and highest when everything matches', () => {
    const a = person('a');
    expect(compare(a, person('b', { answers: last() }), CARD_SIZES).score).toBeLessThan(0);
    expect(compare(a, person('b'), CARD_SIZES).score).toBeGreaterThan(0.85);
    expect(compare(a, person('b', { answers: {} }), CARD_SIZES)).toEqual({ shared: 0, agreed: 0, score: 0, alike: [] });
  });

  it('compares only the cards both answered, so playing more never costs a player', () => {
    const survey = person('s', { answers: answers(() => 0, ANCHOR_IDS) });
    const daily = person('d');
    const dailyWhoDiffersElsewhere = person('e', { answers: answers((id) => (ANCHOR_IDS.includes(id) ? 0 : 1)) });
    expect(compare(survey, daily, CARD_SIZES)).toEqual(compare(survey, dailyWhoDiffersElsewhere, CARD_SIZES));
    expect(compare(survey, daily, CARD_SIZES).shared).toBe(14);
  });

  it('weighs the same agreement more when more cards stand behind it', () => {
    // Both pairs agree on every card they share. One shares the fourteen anchors, the other the whole bank.
    const fewShared = compare(person('a', { answers: answers(() => 0, ANCHOR_IDS) }), person('b'), CARD_SIZES);
    const manyShared = compare(person('c'), person('d'), CARD_SIZES);
    expect(fewShared.agreed).toBe(fewShared.shared);
    expect(manyShared.score).toBeGreaterThan(fewShared.score);
    expect(fewShared.score).toBeGreaterThan(0.6);
  });

  it('does not let a lucky run over three cards outrank the same agreement over the whole bank', () => {
    const three = ['pace', 'night', 'twenty'];
    const lucky = compare(person('a', { answers: answers(() => 0, three) }), person('b'), CARD_SIZES);
    const earned = compare(person('c'), person('d', { answers: answers((id, n) => (CARD_IDS.indexOf(id) % 5 === 0 ? n - 1 : 0)) }), CARD_SIZES);
    expect(lucky.agreed / lucky.shared).toBe(1);
    expect(earned.agreed / earned.shared).toBeLessThan(0.85);
    expect(earned.score).toBeGreaterThan(lucky.score);
  });

  it('counts a rarer agreement for more: four options beat two', () => {
    const base = person('a', { answers: {} });
    const twoOnly = compare({ ...base, answers: { 'pace': 0 } }, { ...base, id: 'b', answers: { 'pace': 0 } }, CARD_SIZES);
    const fourOnly = compare({ ...base, answers: { twenty: 0 } }, { ...base, id: 'b', answers: { twenty: 0 } }, CARD_SIZES);
    expect(fourOnly.score).toBeGreaterThan(twoOnly.score);
  });

  it('ignores cards it does not know and options a card does not have', () => {
    const a = person('a', { answers: { ...first(), 'not-a-card': 0, night: 9 } });
    const b = person('b', { answers: { ...first(), 'not-a-card': 0, night: 9 } });
    expect(compare(a, b, CARD_SIZES).shared).toBe(CARD_IDS.length - 1);
  });
});

describe('someone without a match', () => {
  it('is not handed a pair that agrees no better than chance', () => {
    const pairing = run([person('a'), person('b', { answers: last() })]);
    expect(pairing.pairs).toEqual([]);
    expect([...pairing.unmatched]).toEqual([['a', 'low'], ['b', 'low']]);
  });

  it('is told which it was: nobody fits, nobody close, or their candidates went elsewhere', () => {
    const pairing = run([
      person('a'),
      person('b'),
      person('c'),
      person('nobody', { gender: 'man', into: [] }),
      person('opposite', { gender: 'man', into: ['man'], answers: last() }),
      person('his-only', { gender: 'man', into: ['man'] }),
    ]);
    expect(pairing.pairs.map((p) => `${p.a}+${p.b}`)).toEqual(['a+b']);
    expect(Object.fromEntries(pairing.unmatched)).toEqual({ c: 'taken', nobody: 'nobody', opposite: 'low', 'his-only': 'low' });
  });

  it('matches two survey-only players who fit', () => {
    const survey = (id: string): Entrant => person(id, { answers: answers(() => 0, ANCHOR_IDS) });
    expect(together([survey('a'), survey('b')])).toEqual(['a+b']);
  });

  it('can be run with a different floor', () => {
    const people = [person('a'), person('b', { answers: answers((id, n) => (CARD_IDS.indexOf(id) % 2 === 0 ? 0 : n - 1)) })];
    const { score } = compare(people[0] as Entrant, people[1] as Entrant, CARD_SIZES);
    expect(pairUp(people, CARD_SIZES, undefined, score).pairs).toHaveLength(1);
    expect(pairUp(people, CARD_SIZES, undefined, score + 0.01).pairs).toHaveLength(0);
  });
});

describe('the engine version', () => {
  it('is pinned, so a change in who gets whom has to change it on purpose', () => {
    expect(ENGINE_VERSION).toBe('v4-best-pair-first');
    expect(FLOOR).toBe(0.1);
    // (Redone for bank 3, the story: the pool draws an answer for every card there is.)
    // One fixed pool, one fixed answer: a change to scoring, order or tie-breaks shows up here.
    expect(together(pool(7, 24))).toMatchInlineSnapshot(`
      [
        "u017+u022",
        "u001+u010",
        "u009+u019",
        "u004+u007",
        "u005+u012",
        "u008+u023",
        "u003+u015",
        "u002+u013",
        "u016+u020",
      ]
    `);
  });
});

describe('what a match is given', () => {
  it('keeps a handle lowercase and without its @', () => {
    expect(cleanContact('instagram', ' @Some.Handle_1 ')).toEqual({ kind: 'instagram', value: 'some.handle_1' });
    expect(cleanContact('instagram', 'https://instagram.com/x')).toBeNull();
    expect(cleanContact('snapchat', '@Night-Owl.22')).toEqual({ kind: 'snapchat', value: 'night-owl.22' });
    expect(cleanContact('snapchat', '9lives')).toBeNull();
    expect(cleanContact('snapchat', 'ab')).toBeNull();
    expect(cleanContact('snapchat', 'ends-with-')).toBeNull();
  });

  it('keeps a phone number as digits, reading ten digits as a US number', () => {
    expect(cleanContact('phone', '(732) 555-0142')).toEqual({ kind: 'phone', value: '+17325550142' });
    expect(cleanContact('phone', '1 732 555 0142')).toEqual({ kind: 'phone', value: '+17325550142' });
    expect(cleanContact('phone', '+44 20 7946 0958')).toEqual({ kind: 'phone', value: '+442079460958' });
    expect(cleanContact('phone', '555-0142')).toBeNull();
    expect(cleanContact('phone', 'call me')).toBeNull();
    expect(cleanContact('phone', '732555014299999999')).toBeNull();
  });

  it('takes nothing else', () => {
    expect(cleanContact('email', 'a@b.edu')).toBeNull();
    expect(cleanContact('instagram', 42)).toBeNull();
    expect(cleanContact(undefined, 'x')).toBeNull();
  });
});

describe('which cards a day takes', () => {
  it('never takes a moment on its own: a scene is stored whole or not at all', () => {
    const rest = ROUNDS.flatMap((r) => r.cards.slice(1));
    expect(rest).toHaveLength(71 - 14);
    for (const c of rest) for (let round = 0; round <= GAME_DAYS + 1; round++) expect(mayAnswer(c.id, round), c.id).toBe(false);
  });

  it('takes a key moment from the first day, for the short version, and nothing outside the fourteen days', () => {
    for (const c of ANCHORS) {
      expect(mayAnswer(c.id, 1), c.id).toBe(true);
      expect(mayAnswer(c.id, 0), c.id).toBe(false);
      expect(mayAnswer(c.id, GAME_DAYS + 1), c.id).toBe(false);
    }
    expect(mayAnswer('no-such-card', 5)).toBe(false);
  });
});

describe('the story', () => {
  const { CAST, HEARTS, NUMBER_AT, SEATS, STORY, TOGETHER_AT, VOICES, WHO, castFor, castOf, endOf, heartsOf, isScene, isWho, mayPlay, momentOf, nextScene, opening, optionOf, otherSeat, read, sceneAnswers, sceneOnly, seatOf } = valentine;
  const [bus, last] = [STORY[0] as valentine.Scene, STORY[13] as valentine.Scene];
  const MOMENTS = STORY.flatMap((s) => s.moments);
  /** A scene by what each choice means, as a player on either side would make it. */
  const play = (scene: valentine.Scene, ...means: string[]): number[] => means.map((m, i) => optionOf(scene.moments[i] as valentine.Moment, m));
  const warm = ['calm', 'close', 'talk', 'fall', 'sweet'];
  const cold = ['away', 'stay', 'quiet', 'hold', 'quiet'];

  it('is one person and fourteen days, six moments on the first and five on the rest, on the bus at both ends', () => {
    expect(STORY.map((s) => s.day)).toEqual(Array.from({ length: GAME_DAYS }, (_, i) => i + 1));
    expect(STORY.map((s) => s.moments.length)).toEqual([6, ...Array.from({ length: 13 }, () => 5)]);
    expect([bus.place, last.place]).toEqual(['bus', 'lastbus']);
    expect(ROUNDS).toEqual(STORY.map((s) => ({ day: s.day, name: s.name, cards: s.moments.map((m) => ({ id: m.card, prompt: m.told, options: m.choices.map((c) => c.told) })) })));
  });

  it('pins what each choice means to its place, since a stored answer is only the place', () => {
    expect(MOMENTS.map((m) => [m.card, ...m.choices.map((c) => c.means)].join(' '))).toMatchInlineSnapshot(`
      [
        "tempo calm loud away",
        "ride-seat close stay",
        "ride-music talk share quiet",
        "ride-turn hold fall",
        "ride-drop sweet tease quiet",
        "ride-last number together wave past",
        "text-first now wait joke",
        "text-name plain bus heart",
        "text-voice call voice type",
        "text-pic real face ceiling",
        "text-end night never plan",
        "crowd join two later",
        "lunch-fries share guard trade",
        "lunch-ask true major joke",
        "lunch-friend own dumb ask",
        "lunch-go walk skip bye",
        "study-for work talk snacks",
        "study-note draw never shh",
        "study-stuck help rest alone",
        "study-sleep coat tease home",
        "study-bet dinner secret none",
        "twenty diner cook walk show",
        "date-order order wait half",
        "date-phone away check photo",
        "date-deep real silly first",
        "date-bill pay split race",
        "space stay alone crowd",
        "room-mate charm excuse out",
        "room-look ask close joke",
        "room-hoodie take ask blanket",
        "room-lights laugh talk home",
        "rain run walk wait",
        "rain-umbrella share give bags",
        "rain-bus miss minute get",
        "rain-kiss lean ask wait",
        "rain-tell chat them nobody",
        "ex-texted read trust block",
        "ex-friend yes no depends",
        "jealous say joke quiet",
        "posts post close private",
        "location on bus no",
        "after-fight now sleep write",
        "honesty straight soft joke",
        "sorry hug talk time",
        "fight-rule same food cool",
        "fight-after eat stay home",
        "rough-day go talk dumb",
        "rough-cry hold tissue minute",
        "rough-fix plan listen later",
        "rough-song sing dance still",
        "rough-thanks say note shrug",
        "sick care door sleep",
        "sick-soup honest lie order",
        "sick-watch bad old calm",
        "sick-mom hi hide recipe",
        "sick-both worth blame share",
        "night out in hour",
        "party-intro with name bus",
        "party-dance dance slow watch",
        "party-leave go song split",
        "party-word say this ask",
        "would-move go stay figure",
        "plan-far call visit loose",
        "five-year-plan list trains idk",
        "hard-truth say wrap none",
        "plan-keep wear note none",
        "pace slow all",
        "last-first true joke look",
        "volume loud quiet show",
        "after friends clean wont",
        "last-ask official tomorrow loop friends",
      ]
    `);
  });

  it('gives both sides the same choices, and something that comes of each', () => {
    for (const scene of STORY) {
      for (const [i, moment] of scene.moments.entries()) {
        const means = moment.choices.map((c) => c.means);
        expect(new Set(means).size, moment.card).toBe(means.length);
        expect(momentOf(moment.card)).toEqual({ scene, moment });
        // The first and last day end on their last choice; everywhere else it is answered.
        const ends = i === scene.moments.length - 1 && !scene.ends;
        for (const [option, choice] of moment.choices.entries()) {
          expect(optionOf(moment, choice.means)).toBe(option);
          for (const seat of SEATS) {
            expect(read(choice.say, seat, 'Mina'), `${moment.card} ${choice.means} ${seat}`).not.toBe('');
            expect(read(choice.then, seat, 'Mina') === '', `${moment.card} ${choice.means} ${seat}`).toBe(ends);
          }
        }
      }
    }
  });

  it('is short enough for a phone, and calls nobody he or she', () => {
    const inVoice = (text: string): void => expect(text, text).not.toMatch(/[\u2013\u2014]|\b(he|she|him|her|his|hers)\b/i);
    for (const s of STORY) {
      for (const m of s.moments) {
        for (const seat of SEATS) {
          const say = (l: valentine.Line): string => read(l, seat, 'Talia');
          const says = m.choices.map((c) => say(c.say));
          const lines = [say(m.at), ...Object.values(m.after?.says ?? {}).map(say), ...m.choices.map((c) => say(c.then))];
          for (const l of lines) expect(l.length, l).toBeLessThanOrEqual(56);
          for (const k of says) expect(k.length, k).toBeLessThanOrEqual(26);
          expect(new Set(says).size, m.card).toBe(says.length);
          [...lines, ...says].forEach(inVoice);
        }
      }
      for (const voice of VOICES) {
        expect(s.text[voice].length, s.text[voice]).toBeLessThanOrEqual(52);
        inVoice(s.text[voice]);
      }
      for (const line of s.ends ?? []) {
        expect(line.length, line).toBeLessThanOrEqual(40);
        inVoice(line);
      }
    }
  });

  it('lets a player reach out or hold back in every moment, but for where the twenty dollars go', () => {
    for (const m of MOMENTS.filter((each) => each.card !== 'twenty')) expect(new Set(m.choices.map((c) => c.warm)), m.card).toEqual(new Set([0, 1]));
  });

  it('remembers what was done earlier, in a moment that says so, and opens in its own words otherwise', () => {
    const calls = MOMENTS.filter((m) => m.after);
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const m of calls) {
      const before = momentOf(m.after?.card ?? '');
      expect(before, m.card).toBeDefined();
      expect(before!.scene.day, m.card).toBeLessThan(momentOf(m.card)!.scene.day);
      expect(opening(m, {})).toBe(m.at);
      for (const [means, line] of Object.entries(m.after!.says)) {
        const option = optionOf(before!.moment, means);
        expect(option, `${m.card} ${means}`).toBeGreaterThanOrEqual(0);
        expect(opening(m, { [m.after!.card]: option })).toBe(line);
      }
    }
  });

  it('ends the first day one of four ways: by what was asked for, and by how the ride went before it', () => {
    const end = (...means: string[]): string | null | undefined => endOf(bus, play(bus, ...means), {})?.ending;
    expect([NUMBER_AT, TOGETHER_AT]).toEqual([2, 4]);
    expect(end(...warm, 'together')).toBe('together');
    expect(end(...warm, 'number')).toBe('number');
    for (const before of [warm, cold]) {
      expect(end(...before, 'wave')).toBe('wave');
      expect(end(...before, 'past')).toBe('missed');
    }
    let rides: number[][] = [[]];
    for (const m of bus.moments) rides = rides.flatMap((r) => m.choices.map((_, option) => [...r, option]));
    const wrong = rides.filter((r) => {
      const asked = bus.moments[5]?.choices[r[5] as number]?.means;
      const reached = r.slice(0, 5).filter((option, i) => bus.moments[i]?.choices[option]?.warm === 1).length;
      const want = asked === 'past' ? 'missed' : asked === 'wave' || reached < NUMBER_AT ? 'wave' : asked === 'together' && reached >= TOGETHER_AT ? 'together' : 'number';
      return endOf(bus, r, {})?.ending !== want;
    });
    expect(wrong).toEqual([]);
  });

  it('ends every day in words, whatever was done, and the last one by all of it', () => {
    for (const s of STORY) for (const option of [0, 1]) expect(endOf(s, s.moments.map(() => option), {})?.line, s.name).toBeTruthy();
    const day = STORY[4] as valentine.Scene;
    expect(endOf(day, day.moments.map((m) => m.choices.findIndex((c) => c.warm === 1)), {})?.line).toBe(day.ends![0]);
    expect(endOf(day, day.moments.map((m) => Math.max(0, m.choices.findIndex((c) => c.warm === 0))), {})?.line).toBe(day.ends![1]);
    expect(endOf(day, [0, 0], {})).toBeNull();
    const asked = (means: string, answers: Record<string, number>): string | null | undefined => endOf(last, [0, 0, 0, 0, optionOf(last.moments[4]!, means)], answers)?.ending;
    const close = Object.fromEntries(MOMENTS.map((m) => [m.card, m.choices.findIndex((c) => c.warm === 1)]));
    const far = Object.fromEntries(MOMENTS.map((m) => [m.card, Math.max(0, m.choices.findIndex((c) => c.warm === 0))]));
    expect(['official', 'tomorrow', 'loop', 'friends'].map((m) => asked(m, close))).toEqual(['official', 'tomorrow', 'loop', 'friends']);
    expect(asked('official', far)).toBe('tomorrow');
  });

  it('fills the hearts as the story reaches out: the first warm thing is the first heart, and they never go down', () => {
    expect(heartsOf({})).toBe(0);
    const answers: Record<string, number> = {};
    let before = 0;
    for (const m of MOMENTS) {
      answers[m.card] = m.choices.findIndex((c) => c.warm === 1);
      expect(heartsOf(answers)).toBeGreaterThanOrEqual(Math.max(1, before));
      before = heartsOf(answers);
    }
    expect(before).toBe(HEARTS);
    expect(heartsOf(Object.fromEntries(MOMENTS.filter((m) => m.card !== 'twenty').map((m) => [m.card, Math.max(0, m.choices.findIndex((c) => c.warm === 0))])))).toBe(0);
  });

  it('takes a whole scene and nothing else', () => {
    const whole = play(bus, ...warm, 'number');
    expect(isScene(bus, whole)).toBe(true);
    for (const bad of [null, 'scene', {}, [], whole.slice(0, 5), [...whole, 0], [...whole.slice(0, 5), 4], [...whole.slice(0, 5), -1], [...whole.slice(0, 5), 1.5], [...whole.slice(0, 5), '1'], [...whole.slice(0, 5), null]]) {
      expect(isScene(bus, bad), JSON.stringify(bad)).toBe(false);
    }
    expect(Object.keys(sceneAnswers(bus, whole))).toEqual(bus.moments.map((m) => m.card));
    // Everything but the key moment, which the short version may have asked already.
    expect(sceneOnly(bus)).toEqual(bus.moments.slice(1).map((m) => m.card));
  });

  it('opens a scene on its day and keeps it open until the days end, and is up to the first one not finished', () => {
    expect([0, 1, 4, 5, 14, 15].map((round) => mayPlay(5, round))).toEqual([false, false, false, true, true, false]);
    expect([mayPlay(0, 5), mayPlay(15, 14)]).toEqual([false, false]);
    expect(nextScene({}, 3)).toBe(1);
    expect(nextScene(sceneAnswers(bus, play(bus, ...warm, 'wave')), 3)).toBe(2);
    expect(nextScene(sceneAnswers(bus, play(bus, ...warm, 'wave')), 1)).toBeNull();
    expect(nextScene(first(), 14)).toBeNull();
    // The short version's moment alone does not finish a day.
    expect(nextScene(answers(() => 0, ANCHOR_IDS), 14)).toBe(1);
  });

  it('has three people for each answer to who a player is into, one for each way of texting, and keeps the pick off the cards', () => {
    for (const gender of ALL) {
      expect(castFor([gender]).map((c) => c.gender)).toEqual([gender, gender, gender]);
      expect(castFor([gender]).map((c) => c.voice).sort()).toEqual([...VOICES].sort());
    }
    expect(castFor(ALL)).toHaveLength(9);
    // The stored pick is a place in the list, so the list only ever grows at its end.
    expect(CAST.map((c) => c.id)).toEqual(['lena', 'mina', 'talia', 'cole', 'dre', 'arjun', 'ari', 'remy', 'juno']);
    for (const c of CAST) expect(c.hint.length, c.hint).toBeLessThanOrEqual(32);
    expect([0, 8].map(isWho)).toEqual([true, true]);
    for (const bad of [-1, 9, 0.5, '0', null, undefined]) expect(isWho(bad)).toBe(false);
    expect(castOf({ [WHO]: 1 })?.name).toBe('Mina');
    expect(castOf({})).toBeNull();
    expect(cardOf(WHO)).toBeUndefined();
    const two = (whos: readonly [number, number]): ReturnType<typeof compare> => compare(person('a', { answers: { ...first(), [WHO]: whos[0] } }), person('b', { answers: { ...first(), [WHO]: whos[1] } }), CARD_SIZES);
    expect(two([0, 8])).toEqual(two([3, 3]));
    expect(bothLines([WHO], { [WHO]: 3 })).toEqual([]);
  });

  it('puts about half the players on each side, the same each time, and the other side next', () => {
    const seats = Array.from({ length: 2000 }, (_, i) => seatOf(`player-${i}`, 20270131));
    expect(seatOf('player-7', 20270131)).toBe(seats[7]);
    const on = seats.filter((s) => s === 'on').length;
    expect(on).toBeGreaterThan(900);
    expect(on).toBeLessThan(1100);
    expect(SEATS.map(otherSeat)).toEqual(['sat', 'on']);
  });
});

describe('what a page and the server tell each other', () => {
  it('names the moment the campus day turns, whatever the clocks do that night', () => {
    expect(turnsAt('2027-02-13', NY)).toBe('2027-02-14T05:00:00.000Z');
    // The clocks move on this one: the next day starts on summer time.
    expect(turnsAt('2027-03-14', NY)).toBe('2027-03-15T04:00:00.000Z');
    expect(turnsAt('2026-12-31', 'America/Los_Angeles')).toBe('2027-01-01T08:00:00.000Z');
  });

  it('counts what a player has given, and reads that count back without trusting it', () => {
    const entry = { gender: 'woman', into: ['man'], goal: 'open', contact: { kind: 'instagram', value: 'night.owl' } } as const;
    expect(givenOf({}, null)).toBe(0);
    expect(givenOf({ a: 0, b: 1 }, null)).toBe(2);
    expect(givenOf({ a: 0 }, entry)).toBe(2);
    expect(readHad(3)).toBe(3);
    for (const junk of [undefined, null, '3', -1, 1.5, Number.NaN, {}]) expect(readHad(junk)).toBe(0);
  });
});

describe('how a campus split a card', () => {
  it('is hidden until enough players answered that a share points at nobody', () => {
    expect(SPLIT_MIN).toBe(10);
    expect(splitOf([0, 0])).toBeNull();
    expect(splitOf([9, 0])).toBeNull();
    expect(splitOf([5, 4])).toBeNull();
    expect(splitOf([5, 5])).toEqual([50, 50]);
    expect(splitOf([10, 0])).toEqual([100, 0]);
  });

  it('is whole percents that always add to 100, the leftover going to whoever lost most to rounding', () => {
    expect(splitOf([1, 1, 1].map((n) => n * 4))).toEqual([34, 33, 33]);
    expect(splitOf([7, 3])).toEqual([70, 30]);
    expect(splitOf([2, 9])).toEqual([18, 82]);
    expect(splitOf([1, 1, 1, 8])).toEqual([9, 9, 9, 73]);
    const next = rng(11);
    for (let i = 0; i < 300; i++) {
      const counts = Array.from({ length: 2 + Math.floor(next() * 3) }, () => Math.floor(next() * 400));
      const split = splitOf(counts);
      const total = counts.reduce((a, b) => a + b, 0);
      if (total < SPLIT_MIN) {
        expect(split).toBeNull();
        continue;
      }
      expect(split?.reduce((a, b) => a + b, 0), counts.join(',')).toBe(100);
      // No share is more than one percent away from the exact one, and an option nobody picked reads 0.
      split?.forEach((share, k) => {
        expect(Math.abs(share - (100 * (counts[k] as number)) / total), counts.join(',')).toBeLessThan(1);
        if (counts[k] === 0) expect(share).toBe(0);
      });
    }
  });
});

describe('what a player joins with', () => {
  const good = { gender: 'woman', into: ['man', 'woman'], goal: 'serious', contact: { kind: 'instagram', value: '@Some.One' } };

  it('reads who they are, who they are into, what they want and one cleaned contact', () => {
    expect(readEntry(good)).toEqual({ gender: 'woman', into: ['man', 'woman'], goal: 'serious', contact: { kind: 'instagram', value: 'some.one' } });
    // Who they are into is stored once each, in the bank's order, whatever order it was sent in.
    expect(readEntry({ ...good, into: ['nonbinary', 'man', 'man'] })).toMatchObject({ into: ['man', 'nonbinary'] });
  });

  it('says what is wrong instead of guessing', () => {
    expect(readEntry({ ...good, gender: undefined })).toMatch(/who you are/);
    expect(readEntry({ ...good, gender: 'Woman' })).toMatch(/who you are/);
    expect(readEntry({ ...good, into: [] })).toMatch(/who you are into/);
    expect(readEntry({ ...good, into: ['man', 'everyone'] })).toMatch(/who you are into/);
    expect(readEntry({ ...good, into: 'man' })).toMatch(/who you are into/);
    expect(readEntry({ ...good, goal: 'anything' })).toMatch(/looking for/);
    expect(readEntry({ ...good, contact: null })).toMatch(/one way to reach you/);
    expect(readEntry({ ...good, contact: { kind: 'instagram', value: 'two words' } })).toMatch(/one way to reach you/);
    expect(readEntry({ ...good, contact: { kind: 'email', value: 'a@b.edu' } })).toMatch(/one way to reach you/);
    expect(readEntry({})).toMatch(/who you are/);
  });
});

describe('what two matched players are told they share', () => {
  it('is read from their stored answers, the cards with more options first, three at most', () => {
    const mine = first();
    const lines = bothLines(CARD_IDS, mine);
    expect(lines).toHaveLength(BOTH_MAX);
    const widest = Math.max(...CARD_SIZES.values());
    const expected = CARD_IDS.filter((id) => CARD_SIZES.get(id) === widest).slice(0, BOTH_MAX);
    expect(lines).toEqual(expected.map((id) => ({ prompt: cardOf(id)?.card.prompt, answer: cardOf(id)?.card.options[0] })));
  });

  it('says nothing about a card they did not both pick the same on, and nothing it cannot read', () => {
    const [narrow, wide] = [CARD_IDS.find((id) => CARD_SIZES.get(id) === 2) as string, CARD_IDS.find((id) => CARD_SIZES.get(id) === 4) as string];
    expect(bothLines([], first())).toEqual([]);
    expect(bothLines([narrow], first())).toEqual([{ prompt: cardOf(narrow)?.card.prompt, answer: cardOf(narrow)?.card.options[0] }]);
    expect(bothLines([wide], { [wide]: 3 })).toEqual([{ prompt: cardOf(wide)?.card.prompt, answer: cardOf(wide)?.card.options[3] }]);
    expect(bothLines(['no-such-card', wide], {})).toEqual([]);
    expect(bothLines([wide], { [wide]: 9 })).toEqual([]);
  });
});

describe('what a pairing stores', () => {
  const survey = (pick: (i: number) => number): Record<string, number> => Object.fromEntries(ANCHOR_IDS.map((id, i) => [id, pick(i)]));
  const none = (): boolean => false;

  it('gives each player of a pair the other, the same counts and the cards they agree on', () => {
    const a = person('a', { gender: 'woman', into: ['man'], answers: survey(() => 0) });
    const b = person('b', { gender: 'man', into: ['woman'], answers: survey((i) => (i < 12 ? 0 : 1)) });
    const out = outcomesOf([a, b], none);
    expect(out).toEqual([
      { userId: 'a', partnerUserId: 'b', reason: null, shared: 14, agreed: 12, alike: ANCHOR_IDS.slice(0, 12) },
      { userId: 'b', partnerUserId: 'a', reason: null, shared: 14, agreed: 12, alike: ANCHOR_IDS.slice(0, 12) },
    ]);
    expect(out[0]?.alike).toEqual(compare(a, b, CARD_SIZES).alike);
  });

  it('leaves a player who did not finish the short version out of the pool, with no line at all', () => {
    const a = person('a', { gender: 'woman', into: ['man'], answers: survey(() => 0) });
    const partial = Object.fromEntries(ANCHOR_IDS.slice(0, 13).map((id) => [id, 0]));
    const b = person('b', { gender: 'man', into: ['woman'], answers: partial });
    expect(outcomesOf([a, b], none)).toEqual([{ userId: 'a', partnerUserId: null, reason: 'nobody', shared: 0, agreed: 0, alike: [] }]);
  });

  it('writes one line for every player of the pool, a pair being two players who name each other', () => {
    const next = rng(5);
    const pool = Array.from({ length: 41 }, (_, i) =>
      person(`p${String(i).padStart(2, '0')}`, {
        gender: ALL[Math.floor(next() * 3)] as Gender,
        into: ALL.filter(() => next() < 0.6),
        answers: answers((_, n) => Math.floor(next() * n), next() < 0.5 ? CARD_IDS : ANCHOR_IDS),
      }),
    );
    const blocked = (x: string, y: string): boolean => (x === 'p00' && y === 'p01') || (x === 'p01' && y === 'p00');
    const out = outcomesOf(pool, blocked);
    expect(out.map((o) => o.userId).sort()).toEqual(pool.map((p) => p.id));
    const by = new Map(out.map((o) => [o.userId, o]));
    for (const o of out) {
      if (o.partnerUserId === null) {
        expect(o.reason).not.toBeNull();
        continue;
      }
      expect(o.reason).toBeNull();
      expect(by.get(o.partnerUserId)?.partnerUserId).toBe(o.userId);
      expect(blocked(o.userId, o.partnerUserId)).toBe(false);
      expect(o.agreed).toBe(o.alike.length);
    }
  });
});
