import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

// The decision contract's pure policy lives in @quad/core (ADR-0021); its tests stay here, beside the route.
const { NO_ACTION, NEXT_ACTIONS, cardFor, decide, evaluate, generateCandidates } = platform;
type DecisionContext = platform.DecisionContext;

const offer = { id: 'p1', sponsor: 'Hansel n Griddle', text: 'Pancakes after class.', href: '/api/v1/slots/go/p1' };
const NOTHING: DecisionContext = { quadPlayable: false, playedToday: false, territoryChanged: 0, sponsor: null };
const ALL: DecisionContext = { quadPlayable: true, playedToday: false, territoryChanged: 4, sponsor: offer };

/** Every combination of the facts the baseline reads. */
const contexts: DecisionContext[] = [];
for (const quadPlayable of [false, true])
  for (const playedToday of [false, true])
    for (const territoryChanged of [0, 1, 7])
      for (const sponsor of [null, offer]) contexts.push({ quadPlayable, playedToday, territoryChanged, sponsor });

describe('the candidates', () => {
  it('always include NO_ACTION, eligible, whatever the context', () => {
    for (const ctx of contexts) {
      const none = generateCandidates(ctx).filter((c) => c.action === NO_ACTION);
      expect(none).toHaveLength(1);
      expect(none[0]?.eligible).toBe(true);
      expect(decide(ctx).candidates.some((c) => c.action === NO_ACTION && c.eligible)).toBe(true);
    }
  });

  it('name every action once, each with a reason', () => {
    for (const ctx of contexts) {
      const candidates = generateCandidates(ctx);
      expect(candidates.map((c) => c.action).sort()).toEqual([...NEXT_ACTIONS].sort());
      for (const c of candidates) expect(c.why.length).toBeGreaterThan(0);
    }
  });
});

describe('the baseline policy', () => {
  it('chooses NO_ACTION when every other candidate is ineligible', () => {
    expect(decide(NOTHING).action).toBe(NO_ACTION);
    expect(decide({ ...NOTHING, quadPlayable: true, playedToday: true }).action).toBe(NO_ACTION);
    // Territory without a playable Quad is not eligible either: there is nowhere to send the player.
    expect(decide({ ...NOTHING, territoryChanged: 5 }).action).toBe(NO_ACTION);
    const ineligible = generateCandidates(ALL).map((c) => ({ ...c, eligible: false }));
    expect(evaluate(ALL, ineligible)).toBe(NO_ACTION);
    expect(evaluate(ALL, [])).toBe(NO_ACTION);
  });

  it('cannot be made to drop NO_ACTION or to pick an ineligible candidate', () => {
    const withoutNone = generateCandidates(ALL).filter((c) => c.action !== NO_ACTION).map((c) => ({ ...c, eligible: false }));
    expect(evaluate(ALL, withoutNone)).toBe(NO_ACTION);
    // A NO_ACTION marked ineligible still stands.
    expect(evaluate(NOTHING, [{ action: NO_ACTION, eligible: false, score: 0, why: 'x' }])).toBe(NO_ACTION);
    const big = [{ action: 'sponsor_offer' as const, eligible: false, score: 100, why: 'gate closed' }];
    expect(evaluate(ALL, big)).toBe(NO_ACTION);
  });

  it('orders territory, then play Quad, then the sponsor offer, then nothing', () => {
    expect(decide(ALL).action).toBe('territory');
    expect(decide({ ...ALL, territoryChanged: 0 }).action).toBe('play_quad');
    expect(decide({ ...ALL, territoryChanged: 0, playedToday: true }).action).toBe('sponsor_offer');
    expect(decide({ ...ALL, territoryChanged: 0, playedToday: true, sponsor: null }).action).toBe(NO_ACTION);
    // A sponsor offer stands even when Quad is not playable.
    expect(decide({ ...NOTHING, sponsor: offer }).action).toBe('sponsor_offer');
  });

  it('breaks a tie by the fixed action order, not by input order', () => {
    const tied = [
      { action: 'sponsor_offer' as const, eligible: true, score: 5, why: 'a' },
      { action: 'play_quad' as const, eligible: true, score: 5, why: 'b' },
    ];
    expect(evaluate(ALL, tied)).toBe('play_quad');
    expect(evaluate(ALL, [...tied].reverse())).toBe('play_quad');
  });

  it('is deterministic: the same context gives the same candidates and choice every time', () => {
    for (const ctx of contexts) {
      const first = decide(ctx);
      for (let i = 0; i < 5; i++) expect(decide({ ...ctx })).toEqual(first);
    }
  });

  it('shows a card for every action but NO_ACTION, which renders as nothing', () => {
    expect(cardFor(NO_ACTION, ALL)).toBeNull();
    expect(cardFor('play_quad', ALL)).toEqual({ kind: 'play_quad' });
    expect(cardFor('territory', ALL)).toEqual({ kind: 'territory', cells: 4 });
    expect(cardFor('sponsor_offer', ALL)).toEqual({ kind: 'sponsor_offer', ...offer });
  });
});
