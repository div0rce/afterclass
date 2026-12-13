import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

// Offers on the homepage card (ADR-0023): rotation, the bandit ported from AdaptiveMobs, and O-01's arms.
// The policy is pure, in @quad/core; its tests stay here beside the route, as the decision contract's do.
const { BANDIT_EXPLORATION, NO_ACTION, OFFER_ACTIONS, banditPick, decide, enrolledArm, offerArm, rotate, rotationTurn, seeded } = platform;
type DecisionContext = platform.DecisionContext;
type OfferArmStat = platform.OfferArmStat;

const sponsor = { id: 'p1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/api/v1/slots/go/p1' };
/** Played today, nothing changed: only offers (or nothing) can stand. */
const QUIET: DecisionContext = { quadPlayable: true, playedToday: true, territoryChanged: 0, sponsor, plus: true, store: true };
const ids = Array.from({ length: 2000 }, (_, i) => `user-${i}`);
const stats = (s: Partial<Record<platform.OfferAction, [number, number]>>): OfferArmStat[] =>
  Object.entries(s).map(([action, [closed, acted]]) => ({ action: action as platform.OfferAction, closed, acted }));

describe('the bandit', () => {
  it('picks the same offer for the same seed, every time', () => {
    const s = stats({ plus_offer: [10, 3], store_offer: [10, 1] });
    for (let seed = 0; seed < 200; seed++) {
      const first = banditPick(['sponsor_offer', 'plus_offer', 'store_offer'], s, seed);
      for (let i = 0; i < 3; i++) expect(banditPick(['store_offer', 'plus_offer', 'sponsor_offer'], s, seed)).toBe(first);
    }
  });

  it('exploits the highest followed share, acted over closed, an unseen offer counting as 0', () => {
    const s = stats({ sponsor_offer: [100, 5], plus_offer: [10, 2], store_offer: [3, 0] });
    // No exploration: the mean decides. plus 0.2 beats sponsor 0.05 beats store 0.
    expect(banditPick(['sponsor_offer', 'plus_offer', 'store_offer'], s, 1, 0)).toBe('plus_offer');
    expect(banditPick(['sponsor_offer', 'store_offer'], s, 1, 0)).toBe('sponsor_offer');
    // Unseen and never-followed tie at 0: the first in sorted order, as AdaptiveMobs breaks ties.
    expect(banditPick(['store_offer', 'sponsor_offer'], [], 1, 0)).toBe('sponsor_offer');
    expect(banditPick(['store_offer', 'plus_offer'], stats({ store_offer: [5, 0] }), 1, 0)).toBe('plus_offer');
    // More samples at the same share change nothing; a higher share with fewer samples still wins.
    expect(banditPick(['plus_offer', 'store_offer'], stats({ plus_offer: [1000, 100], store_offer: [4, 1] }), 1, 0)).toBe('store_offer');
  });

  it('explores at random about BANDIT_EXPLORATION of the time, only among eligible offers', () => {
    const s = stats({ plus_offer: [100, 50] });
    const picks = Array.from({ length: 20_000 }, (_, seed) => banditPick(['plus_offer', 'store_offer'], s, seed));
    const strays = picks.filter((p) => p === 'store_offer').length / picks.length;
    // Explore 10% of the time, half of which lands on plus again: about 5% store.
    expect(strays).toBeGreaterThan(BANDIT_EXPLORATION / 2 - 0.01);
    expect(strays).toBeLessThan(BANDIT_EXPLORATION / 2 + 0.01);
    expect(picks.every((p) => p === 'plus_offer' || p === 'store_offer')).toBe(true);
    expect(banditPick([], s, 7)).toBeNull();
  });

  it('draws from a seeded generator in [0, 1)', () => {
    const a = seeded(42);
    const b = seeded(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('fixed rotation', () => {
  it('cycles the eligible offers in a fixed order, one per turn', () => {
    expect([0, 1, 2, 3].map((t) => rotate(OFFER_ACTIONS, t))).toEqual(['sponsor_offer', 'plus_offer', 'store_offer', 'sponsor_offer']);
    expect([0, 1, 2].map((t) => rotate(['store_offer', 'sponsor_offer'], t))).toEqual(['sponsor_offer', 'store_offer', 'sponsor_offer']);
    expect(rotate([], 3)).toBeNull();
  });

  it('moves one offer a campus day for a player, whatever their history', () => {
    const t1 = rotationTurn('2026-12-10', 'ana');
    expect(rotationTurn('2026-12-11', 'ana')).toBe(t1 + 1);
    expect(rotationTurn('2026-12-10', 'ana')).toBe(t1);
  });
});

describe('who gets the bandit', () => {
  it('never enrolls a player under 18 or of unknown age: rotation only, whatever their arm', () => {
    for (const id of ids) expect(enrolledArm(id, false)).toBeNull();
    // Even a player whose hash would put them in the bandit arm.
    const banditIds = ids.filter((id) => offerArm(id) === 'bandit');
    expect(banditIds.length).toBeGreaterThan(0);
    for (const id of banditIds) {
      const arm = enrolledArm(id, false);
      const turn = rotationTurn('2026-12-10', id);
      const d = decide({ ...QUIET, offers: { arm, turn } });
      expect(d.policy).toBe('baseline-1+rotation');
      expect(d.action).toBe(rotate(OFFER_ACTIONS, turn));
    }
  });

  it('assigns an enrolled player the same arm every time, from their id and the experiment id alone, about half each', () => {
    for (const id of ids.slice(0, 200)) expect(enrolledArm(id, true)).toBe(offerArm(id));
    const bandit = ids.filter((id) => offerArm(id) === 'bandit').length / ids.length;
    expect(bandit).toBeGreaterThan(0.45);
    expect(bandit).toBeLessThan(0.55);
  });
});

describe('offers in the decision contract', () => {
  it('makes an offer ineligible while its money gate is closed, and never picks it, even when the bandit favours it', () => {
    const favoured = stats({ plus_offer: [10, 10] });
    for (let seed = 0; seed < 500; seed++) {
      const d = decide({ ...QUIET, plus: false, offers: { arm: 'bandit', seed, stats: favoured } });
      expect(d.candidates.find((c) => c.action === 'plus_offer')?.eligible).toBe(false);
      expect(d.action).not.toBe('plus_offer');
    }
    // Every gate closed (no sponsor line served, plus and store closed): NO_ACTION.
    const closed = decide({ ...QUIET, sponsor: null, plus: false, store: false, offers: { arm: 'bandit', seed: 1, stats: favoured } });
    expect(closed.action).toBe(NO_ACTION);
    expect(closed.policy).toBe('baseline-1');
  });

  it('keeps NO_ACTION among the candidates, eligible, under either offer policy', () => {
    for (const offers of [{ arm: 'bandit' as const, seed: 3, stats: [] }, { arm: 'rotation' as const, turn: 2 }, { arm: null, turn: 0 }]) {
      for (const ctx of [QUIET, { ...QUIET, sponsor: null, plus: false, store: false }]) {
        const d = decide({ ...ctx, offers });
        expect(d.candidates.filter((c) => c.action === NO_ACTION && c.eligible)).toHaveLength(1);
      }
    }
  });

  it('never lets an offer outrank territory or play Quad', () => {
    const offers = { arm: 'bandit' as const, seed: 9, stats: stats({ store_offer: [5, 5] }) };
    expect(decide({ ...QUIET, territoryChanged: 2, offers }).action).toBe('territory');
    expect(decide({ ...QUIET, playedToday: false, offers }).action).toBe('play_quad');
    expect(decide({ ...QUIET, offers }).action).toBe(banditPick(['sponsor_offer', 'plus_offer', 'store_offer'], offers.stats, 9));
  });

  it("names the arm's policy on a decision that shows an offer, and only then", () => {
    expect(decide({ ...QUIET, offers: { arm: 'bandit', seed: 1, stats: [] } }).policy).toBe('baseline-1+o01-bandit');
    expect(decide({ ...QUIET, offers: { arm: 'rotation', turn: 1 } }).policy).toBe('baseline-1+o01-rotation');
    expect(decide({ ...QUIET, territoryChanged: 1, offers: { arm: 'bandit', seed: 1, stats: [] } }).policy).toBe('baseline-1');
  });
});
