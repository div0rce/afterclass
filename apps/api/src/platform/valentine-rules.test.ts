import { describe, expect, it } from 'vitest';
import { valentine } from '@quad/core';

const { ANCHORS, CARD_SIZES, ENGINE_VERSION, FLOOR, GAME_DAYS, ROUNDS, cleanContact, compare, eligible, isOption, missingAnchors, pairUp, phaseOf, ready, roundOn, roundsDone, seasonFor, seasonYear } = valentine;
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

/** A campus-like pool: mixed genders, interests and goals; some people played every day, some only took the survey. */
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
        expect(c.options.length).toBe({ flag: 2, either: 2, text: 3, date: 4 }[r.kind]);
        expect(new Set(c.options).size).toBe(c.options.length);
      }
    }
  });

  it('keeps every line short enough for a phone card and free of dashes used as punctuation', () => {
    for (const r of ROUNDS) {
      expect(r.name.length).toBeLessThanOrEqual(16);
      for (const c of r.cards) {
        expect(c.prompt.length).toBeLessThanOrEqual(64);
        expect(r.kind === 'either' ? c.prompt : c.prompt.length > 0).toBe(r.kind === 'either' ? '' : true);
        for (const o of c.options) {
          expect(o.length).toBeGreaterThan(0);
          expect(o.length).toBeLessThanOrEqual(38);
        }
        expect([c.prompt, ...c.options].join(' ')).not.toMatch(/[\u2013\u2014]/);
      }
    }
  });

  it('knows an option from anything else', () => {
    expect(isOption('fast-reply', 0)).toBe(true);
    expect(isOption('fast-reply', 1)).toBe(true);
    expect(isOption('fast-reply', 2)).toBe(false);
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
});

describe('the season', () => {
  const season = seasonFor(2027, NY);
  const noon = (day: string): number => Date.parse(`${day}T17:00:00Z`);
  const phase = (day: string, at = noon(day)): string => phaseOf(seasonFor(seasonYear(day), NY), day, at);

  it('is the fourteen days before February 14, with matches that morning', () => {
    expect(season).toEqual({ year: 2027, firstDay: '2027-01-31', lastDay: '2027-02-13', revealAt: '2027-02-14T15:00:00.000Z', endsDay: '2027-02-28' });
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
    const early = seasonFor(2027, NY, { firstDay: '2027-01-29', revealAt: '2027-02-12T22:00:00Z' });
    expect(early).toEqual({ year: 2027, firstDay: '2027-01-29', lastDay: '2027-02-11', revealAt: '2027-02-12T22:00:00.000Z', endsDay: '2027-02-26' });
    // A reveal while the games are still on is not kept: it falls back to the morning after the last game day.
    expect(seasonFor(2027, NY, { firstDay: '2027-01-29', revealAt: '2027-02-10T22:00:00Z' }).revealAt).toBe('2027-02-12T15:00:00.000Z');
    // A first day in another year, or one the calendar does not have, is not kept either.
    expect(seasonFor(2027, NY, { firstDay: '2028-01-29' }).firstDay).toBe('2027-01-31');
    expect(seasonFor(2027, NY, { firstDay: '2027-02-30' }).firstDay).toBe('2027-01-31');
    expect(seasonFor(2027, NY, { revealAt: 'soon' }).revealAt).toBe('2027-02-14T15:00:00.000Z');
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
    expect(seen.alike).toContain('fast-reply');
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
    const three = ['fast-reply', 'night', 'twenty'];
    const lucky = compare(person('a', { answers: answers(() => 0, three) }), person('b'), CARD_SIZES);
    const earned = compare(person('c'), person('d', { answers: answers((id, n) => (CARD_IDS.indexOf(id) % 5 === 0 ? n - 1 : 0)) }), CARD_SIZES);
    expect(lucky.agreed / lucky.shared).toBe(1);
    expect(earned.agreed / earned.shared).toBeLessThan(0.85);
    expect(earned.score).toBeGreaterThan(lucky.score);
  });

  it('counts a rarer agreement for more: four options beat two', () => {
    const base = person('a', { answers: {} });
    const flagOnly = compare({ ...base, answers: { 'fast-reply': 0 } }, { ...base, id: 'b', answers: { 'fast-reply': 0 } }, CARD_SIZES);
    const dateOnly = compare({ ...base, answers: { twenty: 0 } }, { ...base, id: 'b', answers: { twenty: 0 } }, CARD_SIZES);
    expect(dateOnly.score).toBeGreaterThan(flagOnly.score);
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
    // One fixed pool, one fixed answer: a change to scoring, order or tie-breaks shows up here.
    expect(together(pool(7, 24))).toMatchInlineSnapshot(`
      [
        "u001+u023",
        "u009+u013",
        "u016+u021",
        "u007+u017",
        "u003+u015",
        "u004+u012",
        "u006+u018",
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
