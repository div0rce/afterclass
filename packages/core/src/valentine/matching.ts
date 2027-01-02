// @quad/core — the Valentine pairing engine (docs/VALENTINE.md §4). Pure and deterministic: the same
// entrants give the same pairs in the same order, whatever order they arrive in.
//
// It began as the engine of one-knight-stand (src/lib/matching.ts, "v3-greedy-most-similar"): mutual
// interest, a goal that fits, and similarity over the answers two people share. Three things differ.
//
// 1. Best pair first. v2 sorted a person's candidates best first and then took the last one, so
//    everyone got their least similar match. v3 took the first, but still let whoever had the fewest
//    options choose first, so the two most compatible people could be split by a third who had only
//    one of them to pick. Here every eligible pair is scored, and the pairs are taken from the top:
//    the most compatible pair is always together, and no two people are left who would both have
//    done better with each other.
// 2. Evidence counts. Players answer different numbers of cards (someone who played all fourteen
//    days against someone who only took the short version), so a score is measured against chance and
//    pulled toward it when two people share little. A lucky run over a few cards never outranks the
//    same agreement over many.
// 3. A floor. A pair that agrees no better than chance is not a match. Someone left without one is
//    told so, and why.

export const ENGINE_VERSION = 'v4-best-pair-first';

export type Gender = 'man' | 'woman' | 'nonbinary';
export const GENDERS: readonly Gender[] = ['man', 'woman', 'nonbinary'];

/** What someone is looking for. `open` fits either of the others; `casual` and `serious` do not fit each other. */
export type Goal = 'casual' | 'serious' | 'open';
export const GOALS: readonly Goal[] = ['casual', 'serious', 'open'];

/** One person in the pool: who they are, who they are into, and the option they picked on each card. */
export interface Entrant {
  readonly id: string;
  readonly gender: Gender;
  readonly into: readonly Gender[];
  readonly goal: Goal;
  /** Card id to the index of the option picked. Cards the engine does not know are ignored. */
  readonly answers: Readonly<Record<string, number>>;
}

/** How many options each card has. The engine needs nothing else about a card. */
export type CardSizes = ReadonlyMap<string, number>;

export interface Pair {
  /** The two ids, the smaller first. */
  readonly a: string;
  readonly b: string;
  /** Cards both answered, and how many of those they picked the same option on. */
  readonly shared: number;
  readonly agreed: number;
  /** Agreement above chance, pulled toward zero when little is shared: 0 is a coin flip, 1 is everything. */
  readonly score: number;
}

/**
 * Why someone has no match. `nobody`: no one in the pool fits who they are into, both ways. `low`:
 * some do, but none agrees with them better than chance. `taken`: they had good candidates, and each
 * of those was a better pair with someone else.
 */
export type Unmatched = 'nobody' | 'low' | 'taken';

export interface Pairing {
  /** Best pair first. */
  readonly pairs: readonly Pair[];
  readonly unmatched: ReadonlyMap<string, Unmatched>;
}

/**
 * The evidence a score is shrunk by, in cards answered alike with certainty. Three is about six
 * two-way cards: fourteen shared cards keep most of their weight, three shared cards keep little.
 */
export const PRIOR = 3;

/** The lowest score that is a match. Zero is chance; this asks for clearly more. */
export const FLOOR = 0.1;

// Scores are kept as whole numbers over a common unit so two pairs compare exactly: a card with two,
// three or four options contributes twelfths.
const UNIT = 12;

const wants = (a: Entrant, b: Entrant): boolean => a.into.includes(b.gender);
const goalsFit = (a: Goal, b: Goal): boolean => a === b || a === 'open' || b === 'open';

/** Two people may be paired: each is into the other, and what they are looking for fits. */
export function eligible(a: Entrant, b: Entrant): boolean {
  return a.id !== b.id && wants(a, b) && wants(b, a) && goalsFit(a.goal, b.goal);
}

interface Tally {
  readonly shared: number;
  readonly agreed: number;
  /** Agreement above chance and the most it could have been, both in twelfths. */
  readonly above: number;
  readonly most: number;
}

/** `alike`, when given, collects the cards they picked the same option on, in the order the bank lists them. */
function tally(a: Entrant, b: Entrant, sizes: CardSizes, alike?: string[]): Tally {
  let shared = 0;
  let agreed = 0;
  let above = 0;
  let most = 0;
  for (const [card, options] of sizes) {
    const x = a.answers[card];
    const y = b.answers[card];
    if (!picked(x, options) || !picked(y, options)) continue;
    const chance = UNIT / options;
    shared += 1;
    most += UNIT - chance;
    if (x === y) {
      agreed += 1;
      above += UNIT - chance;
      alike?.push(card);
    } else {
      above -= chance;
    }
  }
  return { shared, agreed, above, most };
}

const picked = (value: number | undefined, options: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < options && options >= 2;

const scoreOf = (t: Pick<Tally, 'above' | 'most'>): number => t.above / (t.most + PRIOR * UNIT);

/** Positive when `x` scores higher than `y`, compared exactly. */
const higher = (x: Pick<Tally, 'above' | 'most'>, y: Pick<Tally, 'above' | 'most'>): number => x.above * (y.most + PRIOR * UNIT) - y.above * (x.most + PRIOR * UNIT);

/** What two people share: the counts a match page shows, the score that ranks them, and the cards they agreed on. */
export function compare(a: Entrant, b: Entrant, sizes: CardSizes): { readonly shared: number; readonly agreed: number; readonly score: number; readonly alike: readonly string[] } {
  const alike: string[] = [];
  const t = tally(a, b, sizes, alike);
  return { shared: t.shared, agreed: t.agreed, score: scoreOf(t), alike };
}

/** One pair that could be made. A big pool holds one for every such pair at once, so it carries numbers and no list. */
interface Edge extends Tally {
  readonly a: string;
  readonly b: string;
}

/**
 * Pair the pool. Every eligible pair at or above the floor is ranked by score, and pairs are taken
 * from the top while both people are still free. Among equal scores the pair whose people have the
 * fewest other good candidates goes first (they have the least to fall back on), then the smaller ids.
 *
 * `blocked(a, b)` is true when the two must never meet (either blocked the other). An id that appears
 * twice is counted once, the first time.
 */
export function pairUp(entrants: readonly Entrant[], sizes: CardSizes, blocked: (a: string, b: string) => boolean = () => false, floor: number = FLOOR): Pairing {
  const seen = new Set<string>();
  const people = [...entrants].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)).filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  const candidates = new Map<string, number>(people.map((p) => [p.id, 0]));
  const good = new Map<string, number>(people.map((p) => [p.id, 0]));
  const bump = (count: Map<string, number>, id: string): void => void count.set(id, (count.get(id) ?? 0) + 1);

  const edges: Edge[] = [];
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i] as Entrant;
      const b = people[j] as Entrant;
      if (!eligible(a, b) || blocked(a.id, b.id) || blocked(b.id, a.id)) continue;
      bump(candidates, a.id);
      bump(candidates, b.id);
      const t = tally(a, b, sizes);
      if (scoreOf(t) < floor) continue;
      bump(good, a.id);
      bump(good, b.id);
      edges.push({ ...t, a: a.id, b: b.id });
    }
  }

  const options = (id: string): number => good.get(id) ?? 0;
  edges.sort((x, y) => {
    const byScore = higher(y, x);
    if (byScore !== 0) return byScore;
    const scarce = Math.min(options(x.a), options(x.b)) - Math.min(options(y.a), options(y.b));
    if (scarce !== 0) return scarce;
    const total = options(x.a) + options(x.b) - (options(y.a) + options(y.b));
    if (total !== 0) return total;
    return x.a !== y.a ? (x.a < y.a ? -1 : 1) : x.b < y.b ? -1 : x.b > y.b ? 1 : 0;
  });

  const free = new Set(people.map((p) => p.id));
  const pairs: Pair[] = [];
  for (const e of edges) {
    if (!free.has(e.a) || !free.has(e.b)) continue;
    free.delete(e.a);
    free.delete(e.b);
    pairs.push({ a: e.a, b: e.b, shared: e.shared, agreed: e.agreed, score: scoreOf(e) });
  }

  const unmatched = new Map<string, Unmatched>();
  for (const p of people) {
    if (!free.has(p.id)) continue;
    unmatched.set(p.id, (candidates.get(p.id) ?? 0) === 0 ? 'nobody' : options(p.id) === 0 ? 'low' : 'taken');
  }
  return { pairs, unmatched };
}
