// The brain's rules (ADR-0045, packages/core/src/platform/brain.ts), without a database: what it may
// never choose, what makes it change its mind, and that the same facts always give the same answer.
import { describe, expect, it } from 'vitest';
import { feed, platform as rules } from '@quad/core';
import { mergeRewards } from './rewards.js';
import { liveFromDay } from './brain.js';

const sponsor = { id: 'pl_1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/x' };
const facts = (over: Partial<rules.DecisionContext> = {}): rules.DecisionContext => ({ quadPlayable: true, playedToday: true, territoryChanged: 0, sponsor: null, ...over });
const ALL = facts({ sponsor, plus: true, store: true });
const player: rules.BrainPlayer = { here: 6, possible: 14, ignored: 0, paidLately: false };
const think = (ctx: rules.DecisionContext, over: Partial<rules.BrainInput> = {}): rules.BrainThought =>
  rules.think({ candidates: rules.generateCandidates(ctx), learned: rules.NOTHING_LEARNED, player, seed: 1, explore: false, ...over });
const count = (action: rules.NextAction, over: Partial<rules.BrainCount> = {}): rules.BrainCount => ({ situation: 'quiet', action, days: 1000, followed: 0, back: 400, payments: 0, cents: 0, ...over });
const learned = (...counts: rules.BrainCount[]): rules.BrainLearned => ({ counts, visitDays: 0, visitCents: 0 });
const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 3);

describe('what the brain may never choose', () => {
  // Counts that make every offer look like a gold mine.
  const rich = learned(...(['play', 'quiet'] as const).flatMap((situation) => rules.OFFER_ACTIONS.map((a) => count(a, { situation, payments: 900, cents: 900 * 100_000, back: 1000, followed: 1000 }))));

  it('never puts an offer above play, whatever the offer is worth, even when it explores', () => {
    for (const ctx of [facts({ ...ALL, playedToday: false }), facts({ ...ALL, territoryChanged: 4 })]) {
      for (const seed of SEEDS) {
        for (const explore of [false, true]) {
          const t = think(ctx, { learned: rich, seed, explore });
          expect(t.situation).toBe('play');
          expect(rules.isOfferAction(t.action)).toBe(false);
        }
      }
    }
  });

  it('never chooses an option that is not eligible, whatever it is worth', () => {
    for (const seed of SEEDS) expect(['store_offer', 'none']).toContain(think(facts({ store: true }), { learned: rich, seed, explore: true }).action);
  });

  it('shows nothing when nothing is eligible, and always may show nothing', () => {
    expect(think(facts())).toMatchObject({ action: 'none', choices: 1 });
    expect(think(ALL).moves.find((m) => m.action === 'none')?.dropped).toBeNull();
    // A screen that lists no options at all still gets an answer.
    expect(think(ALL, { candidates: [] })).toMatchObject({ action: 'none', choices: 1 });
  });

  it('rests offers for someone who passed them over on three days this week, or who paid this week', () => {
    expect(think(ALL, { learned: rich, player: { ...player, ignored: rules.BRAIN_REST_AFTER - 1 } }).action).not.toBe('none');
    for (const rested of [{ ...player, ignored: rules.BRAIN_REST_AFTER }, { ...player, paidLately: true }]) {
      for (const seed of SEEDS) expect(think(ALL, { learned: rich, player: rested, seed, explore: true })).toMatchObject({ action: 'none', choices: 1 });
    }
  });

  it('is told nothing about who the player is or what they have spent in all', () => {
    // A new field here is a new thing the brain knows about a person: ADR-0045 and PRIVACY.md change first.
    const known: Record<keyof rules.BrainPlayer, true> = { here: true, possible: true, ignored: true, paidLately: true };
    expect(Object.keys(player).sort()).toEqual(Object.keys(known).sort());
  });
});

describe('what the brain chooses', () => {
  it('starts out choosing what the rules choose, before a campus has any counts', () => {
    for (const seed of SEEDS) {
      expect(think(facts({ ...ALL, playedToday: false }), { seed }).action).toBe('play_quad');
      expect(think(facts({ ...ALL, playedToday: false, territoryChanged: 2 }), { seed }).action).toBe('territory');
      expect(rules.isOfferAction(think(ALL, { seed }).action)).toBe(true);
      expect(think(facts({ sponsor }), { seed }).action).toBe('sponsor_offer');
    }
  });

  it('moves to the offer that earns more, in cents and not in taps', () => {
    // The store is followed ten times as often; Afterclass+ is paid for.
    const l = learned(count('store_offer', { followed: 500, payments: 2, cents: 598 }), count('plus_offer', { followed: 50, payments: 20, cents: 9980 }));
    for (const seed of SEEDS) expect(think(ALL, { learned: l, seed }).action).toBe('plus_offer');
    const other = learned(count('store_offer', { payments: 40, cents: 11_960 }), count('plus_offer', { payments: 2, cents: 998 }));
    for (const seed of SEEDS) expect(think(ALL, { learned: other, seed }).action).toBe('store_offer');
  });

  it('gives up an offer that sells but drives players away', () => {
    const l = learned(...rules.OFFER_ACTIONS.map((a) => count(a, { payments: 5, cents: 2495, back: 150 })), count('none', { back: 500 }));
    const t = think(ALL, { learned: l });
    expect(t.action).toBe('none');
    const by = (a: string) => t.moves.find((m) => m.action === a) as rules.BrainMove;
    expect(by('plus_offer').today).toBeGreaterThan(by('none').today);
    expect(by('plus_offer').later).toBeLessThan(by('none').later);
  });

  it('charges for not being sure: of two moves worth the same, the steadier one wins', () => {
    const t = think(ALL);
    for (const m of t.moves.filter((x) => x.dropped === null)) expect(m.score).toBeCloseTo(m.today + m.later - rules.BRAIN_RISK * m.spread, 2);
    const wide = t.moves.find((m) => m.action === 'none') as rules.BrainMove;
    const narrow = think(ALL, { learned: learned(count('none')) }).moves.find((m) => m.action === 'none') as rules.BrainMove;
    expect(narrow.spread).toBeLessThan(wide.spread / 2);
  });

  it('learns each situation apart: what happens when there is a game to play says nothing about when there is not', () => {
    const base = think(ALL).moves;
    expect(think(ALL, { learned: learned(count('plus_offer', { situation: 'play', payments: 900, cents: 900_000 })) }).moves).toEqual(base);
  });

  it('turns with the dials: with a visit worth nothing it takes the money', () => {
    const l = learned(count('plus_offer', { payments: 5, cents: 2495, back: 150 }), count('none', { back: 500 }));
    const ctx = facts({ plus: true });
    expect(think(ctx, { learned: l }).action).toBe('none');
    expect(think(ctx, { learned: l, dials: { now: 1, later: 0, visit: 0, shop: 10 } }).action).toBe('plus_offer');
  });
});

describe('the same facts give the same answer', () => {
  it('does not change with the order the options or the counts came in, or when asked again', () => {
    const l = learned(count('plus_offer', { payments: 9, cents: 4491 }), count('store_offer', { payments: 3, cents: 897 }), count('none'));
    const first = think(ALL, { learned: l, explore: true });
    expect(think(ALL, { learned: l, explore: true })).toEqual(first);
    expect(think(ALL, { learned: { ...l, counts: [...l.counts].reverse() }, candidates: [...rules.generateCandidates(ALL)].reverse(), explore: true })).toEqual(first);
  });

  it('explores only when asked to, on about one day in ten, among the moves allowed, and says so', () => {
    const seeds = Array.from({ length: 1000 }, (_, i) => rules.brainSeed(`user-${i}`, '2027-02-01'));
    const thoughts = seeds.map((seed) => rules.think({ candidates: rules.generateCandidates(facts({ store: true })), learned: rules.NOTHING_LEARNED, player, seed, explore: true }));
    const tried = thoughts.filter((t) => t.explored);
    expect(tried.length).toBeGreaterThan(65);
    expect(tried.length).toBeLessThan(135);
    expect(new Set(tried.map((t) => t.action))).toEqual(new Set(['store_offer', 'none']));
    expect(tried.every((t) => t.policy === rules.BRAIN_EXPLORE_POLICY) && thoughts.filter((t) => !t.explored).every((t) => t.policy === rules.BRAIN_POLICY)).toBe(true);
    expect(seeds.slice(0, 50).some((seed) => think(ALL, { seed }).explored)).toBe(false);
  });

  it('splits players into two even halves that never change', () => {
    const arms = Array.from({ length: 2000 }, (_, i) => rules.brainArm(`user-${i}`));
    const share = arms.filter((a) => a === 'brain').length / arms.length;
    expect(share).toBeGreaterThan(0.45);
    expect(share).toBeLessThan(0.55);
    // Its halves cut across every other test a player can be in, so no other test's arm decides this one's.
    const others: Record<string, (userId: string) => boolean> = {
      'O-01': (u) => rules.offerArm(u) === 'bandit',
      'P-01': (u) => rules.pulseArm(u) === 'pulse',
      'M-01': (u) => feed.learnArm(u, '2027-03-01', '2027-02-01') === 'learned',
    };
    for (const [name, on] of Object.entries(others)) {
      const both = arms.filter((a, i) => a === 'brain' && on(`user-${i}`)).length / arms.length;
      expect(both, name).toBeGreaterThan(0.2);
      expect(both, name).toBeLessThan(0.3);
    }
  });

  it('answers as brain-2 always has: a change to its scoring needs a new policy name', () => {
    // Frozen answers (Cherry's engine freeze). If this fails and you meant to change the brain, give
    // BRAIN_POLICY a new name and take new numbers; readings under one name must share one set of rules.
    expect(rules.BRAIN_POLICY).toBe('brain-2');
    const l: rules.BrainLearned = { counts: [count('plus_offer', { days: 300, back: 110, payments: 4, cents: 1996 }), count('store_offer', { days: 250, back: 100, payments: 6, cents: 1794 }), count('sponsor_offer', { days: 200, back: 90, followed: 30 }), count('none', { days: 60, back: 25 })], visitDays: 900, visitCents: 3790 };
    const t = think(ALL, { learned: l, seed: 42 });
    expect({ action: t.action, moves: t.moves.map((m) => [m.action, m.today, m.later, m.spread, m.score]) }).toMatchInlineSnapshot(`
      {
        "action": "store_offer",
        "moves": [
          [
            "territory",
            0,
            0,
            0,
            0,
          ],
          [
            "play_quad",
            0,
            0,
            0,
            0,
          ],
          [
            "play_game",
            0,
            0,
            0,
            0,
          ],
          [
            "sponsor_offer",
            1.297,
            102.883,
            1.324,
            104.047,
          ],
          [
            "plus_offer",
            4.928,
            99.878,
            2.464,
            104.56,
          ],
          [
            "store_offer",
            4.594,
            101.124,
            2.112,
            105.507,
          ],
          [
            "none",
            0,
            101.538,
            2.007,
            101.338,
          ],
        ],
      }
    `);
  });
});

describe('the days it runs over', () => {
  it('counts a steady player\'s visits exactly, and a nudge fades instead of lasting', () => {
    expect(rules.visitsAhead(0.4, 0.4)).toBeCloseTo(0.4 * (rules.BRAIN_DAYS - 1), 9);
    const gained = rules.visitsAhead(0.5, 0.4) - rules.visitsAhead(0.4, 0.4);
    expect(gained).toBeGreaterThan(0.1);
    expect(gained).toBeLessThan(0.1 / (1 - rules.BRAIN_CARRY) + 1e-9);
  });
});

describe('the switch', () => {
  it('is off unless a real day is given: the brain only watches', () => {
    expect(mergeRewards({}).brain.liveFrom).toBe(0);
    expect(liveFromDay(0)).toBeNull();
    for (const bad of [1, '20270401', 20270231, -1, 2.5, null]) expect(mergeRewards({ brain: { liveFrom: bad } }).brain.liveFrom).toBe(0);
    expect(liveFromDay(mergeRewards({ brain: { liveFrom: 20270401 } }).brain.liveFrom)).toBe('2027-04-01');
  });
});
