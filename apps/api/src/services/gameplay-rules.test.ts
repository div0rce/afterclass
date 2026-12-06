// The pure rules in @quad/core (`gameplay`): no database, no clock, no dice of their own. They are
// tested here because the API is their first caller and already has a test runner.
import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import type { GameplayRepository } from '@quad/db';
import { rulesLoader } from './game-facts.js';

const R = gameplay.DEFAULT_RULES;
const MIN = 60_000;
const COOLDOWN = 5 * MIN;
const CANVAS = { width: 128, height: 128 };
/** Noon in New York on 3 December 2026: far from Power Hour and from the director's night. */
const NOON = Date.parse('2026-12-03T17:00:00.000Z');
const TZ = 'America/New_York';

type Facts = gameplay.PlayFacts;
const facts = (over: Partial<Facts> = {}): Facts => ({ now: NOON, state: null, rally: null, cooldownMs: COOLDOWN, canvas: CANVAS, events: [], shields: [], ...over });
const state = (over: Partial<gameplay.PlayerState> = {}): gameplay.PlayerState => ({ refills: [], spentAt: null, placements: 0, powerups: [], freeAt: null, supplyEventId: null, ...over });
/** `n` charges spent at `at`, each on its own way back. */
const spent = (n: number, at = NOON, refill = COOLDOWN): gameplay.Battery => ({ refills: Array.from({ length: n }, () => ({ from: at, until: at + refill })), spentAt: at });
const view = (f: Facts, rules = R): gameplay.PlayerView => gameplay.playerView(rules, f);
const place = (f: Facts, over: Partial<gameplay.PlaceRequest> = {}, rules = R) => gameplay.decidePlacement(rules, f, { at: { x: 10, y: 10 }, burst: false, rolls: [0, 0], ...over });
const accepted = (v: ReturnType<typeof place>): gameplay.PlaceAccepted => {
  if (!v.ok) throw new Error(`refused: ${v.reason}`);
  return v;
};
const event = (over: Partial<gameplay.GameEvent> & Pick<gameplay.GameEvent, 'kind'>): gameplay.GameEvent => ({ id: `e-${over.kind}`, source: 'admin', announcedAt: NOON - MIN, startsAt: NOON - MIN, endsAt: NOON + 4 * MIN, ...over });

describe('the rules config', () => {
  it('has the defaults the design names', () => {
    expect(R.battery.cap).toBe(3);
    expect(R.powerups).toMatchObject({ every: 10, holdMax: 2, secondWind: { weight: 50 }, burst: { weight: 30, size: 3 }, shield: { weight: 20, size: 8, durationSec: 600, relockSec: 1800, maxAreaPct: 5 } });
    expect(R.events.powerHour).toMatchObject({ startHour: 21, durationMin: 60, refillFactor: 0.5 });
    expect(R.events.finale).toMatchObject({ durationMin: 60, refillFactor: 0.5, frenzyMin: 10 });
    expect(R.events.frenzy).toMatchObject({ announceSec: 60, durationSec: 120, freeEverySec: 30 });
    expect(R.events.landRush).toEqual({ enabled: true, announceSec: 0, durationSec: 300, zoneSize: 32 }); // no pace and no count: it has no placement limit
    expect(Object.keys(gameplay.RULE_BOUNDS).filter((k) => k.startsWith('events.landRush.'))).toEqual(['events.landRush.announceSec', 'events.landRush.durationSec', 'events.landRush.zoneSize']);
    expect(R.events.supplyDrop.durationSec).toBe(300);
    expect(R.director).toMatchObject({ lowPct: 30, highPct: 50, quietFromHour: 1, quietUntilHour: 8, minGapMin: 90, jitterMin: 30, maxPerDay: 6 });
    expect(R.rally).toMatchObject({ capBonus: 1, refillFactor: 0.9 });
  });

  it('accepts a change inside the bounds and leaves everything else alone', () => {
    const applied = gameplay.applyRulesPatch(R, { battery: { cap: 4 }, events: { frenzy: { enabled: false } } });
    expect(applied.ok && applied.rules.battery.cap).toBe(4);
    expect(applied.ok && applied.rules.events.frenzy.enabled).toBe(false);
    expect(applied.ok && applied.rules.events.frenzy.durationSec).toBe(120);
  });

  it.each([
    ['unlimited capacity', { battery: { cap: 6 } }, 'battery.cap'],
    ['a zero cap', { battery: { cap: 0 } }, 'battery.cap'],
    ['a fractional cap', { battery: { cap: 2.5 } }, 'battery.cap'],
    ['a refill faster than the floor allows', { events: { powerHour: { refillFactor: 0.1 } } }, 'events.powerHour.refillFactor'],
    ['a Rally worth more than one charge', { rally: { capBonus: 2 } }, 'rally.capBonus'],
    ['a Rally refill below the bound', { rally: { refillFactor: 0.5 } }, 'rally.refillFactor'],
    ['a shield longer than half an hour', { powerups: { shield: { durationSec: 86_400 } } }, 'powerups.shield.durationSec'],
    ['a shield over most of the canvas', { powerups: { shield: { maxAreaPct: 50 } } }, 'powerups.shield.maxAreaPct'],
    ['a bigger Burst', { powerups: { burst: { size: 9 } } }, 'powerups.burst.size'],
    ['a rule that does not exist', { battery: { infinite: true } }, 'battery.infinite is not a rule'],
    ['a string where a number goes', { powerups: { every: '1' } }, 'powerups.every'],
    ['a number where a switch goes', { enabled: 1 }, 'enabled must be true or false'],
    ['something that is not an object', 7, 'rules must be an object'],
    ['a pace for Land Rush', { events: { landRush: { freeEverySec: 20 } } }, 'events.landRush.freeEverySec is not a rule'],
    ['a prototype key', JSON.parse('{"__proto__":{"cap":1},"constructor":{}}') as unknown, 'constructor is not a rule'],
  ])('refuses %s', (_name, patch, message) => {
    const applied = gameplay.applyRulesPatch(R, patch);
    expect(applied.ok).toBe(false);
    expect(!applied.ok && applied.errors.join('; ')).toContain(message);
  });

  it('never lets a block be re-shielded sooner than it was closed', () => {
    const applied = gameplay.applyRulesPatch(R, { powerups: { shield: { durationSec: 1800, relockSec: 600 } } });
    expect(!applied.ok && applied.errors).toEqual(['powerups.shield.relockSec must be at least powerups.shield.durationSec']);
  });

  it('merges a new change into stored overrides, the later one winning', () => {
    expect(gameplay.mergePatches({ battery: { cap: 4 }, enabled: false }, { battery: { minRefillSec: 90 }, enabled: true })).toEqual({ battery: { cap: 4, minRefillSec: 90 }, enabled: true });
  });

  it('reduces to the plain cooldown when the emergency switch is off', () => {
    const plain = gameplay.rulesInForce({ ...R, enabled: false });
    expect(plain.battery.cap).toBe(1);
    expect([plain.powerups.secondWind.enabled, plain.powerups.burst.enabled, plain.powerups.shield.enabled]).toEqual([false, false, false]);
    expect(Object.values(plain.events).map((e) => e.enabled)).toEqual([false, false, false, false, false]);
    expect([plain.director.enabled, plain.rally.enabled]).toEqual([false, false]);
    expect(gameplay.rulesInForce(R)).toBe(R);
  });

  it('reads a thrown emergency switch out of overrides without trusting the rest of them', () => {
    expect(gameplay.switchedOff({ enabled: false, battery: { cap: 99 } })).toBe(true);
    expect([gameplay.switchedOff({ enabled: true }), gameplay.switchedOff({}), gameplay.switchedOff(null), gameplay.switchedOff({ enabled: 0 })]).toEqual([false, false, false, false]);
  });

  it('falls back to the defaults on a stored row that is no longer valid, keeping a thrown emergency switch thrown', async () => {
    const stored = (overrides: unknown) => ({ rules: async () => ({ overrides }) }) as unknown as GameplayRepository;
    const warnings: string[] = [];
    const load = (overrides: unknown) => rulesLoader(stored(overrides), R, (m) => warnings.push(m))('ten_x');
    expect(await load({ battery: { cap: 99 } })).toBe(R);
    expect(await load({ enabled: false, battery: { cap: 99 } })).toEqual({ ...R, enabled: false });
    expect(warnings).toHaveLength(2);
    expect(await load({ battery: { cap: 4 } })).toMatchObject({ enabled: true, battery: { cap: 4 } });
  });
});

describe('the battery', () => {
  /** Place at each instant (ms after noon) under the cooldown in force at that instant. */
  const run = (steps: ReadonlyArray<readonly [after: number, cooldownMs: number]>, start: Facts = facts()): Facts =>
    steps.reduce((f, [after, cooldownMs]) => {
      const at = { ...f, now: NOON + after, cooldownMs };
      return { ...at, state: accepted(place(at)).state };
    }, start);

  it('starts full for a player with no row, and a placement gives the spent charge its own deadline', () => {
    const v = accepted(place(facts()));
    expect(v.state).toMatchObject({ refills: [{ from: NOON, until: NOON + COOLDOWN }], spentAt: NOON, placements: 1 });
    expect(view(facts())).toMatchObject({ charges: 3, cap: 3, refills: [], nextChargeAt: null, fullAt: null });
  });

  it('spends every banked charge back to back with no wait between them, and no fourth', () => {
    const f = run([[0, COOLDOWN], [1, COOLDOWN], [2, COOLDOWN]]);
    expect(view(f).charges).toBe(0);
    // Out of charges is the only thing that stops a placement; the first one back is the first one spent.
    expect(place(f)).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: COOLDOWN - 2 });
  });

  it('gives each charge the cooldown in force when it is spent: a busier canvas means a longer wait for the later ones', () => {
    const f = run([[0, 5 * MIN], [1000, 8 * MIN], [2000, 12 * MIN]]);
    expect(f.state?.refills).toEqual([
      { from: NOON, until: NOON + 5 * MIN },
      { from: NOON + 1000, until: NOON + 1000 + 8 * MIN },
      { from: NOON + 2000, until: NOON + 2000 + 12 * MIN },
    ]);
  });

  it('a quieter canvas later creates no charge early', () => {
    const f = run([[0, 20 * MIN], [0, 20 * MIN], [0, 20 * MIN]]);
    // Six minutes on the cooldown is down to five: under the old sums a charge would have appeared. It does not.
    const quiet = { ...f, now: NOON + 6 * MIN, cooldownMs: 5 * MIN };
    expect(view(quiet)).toMatchObject({ charges: 0, nextChargeAt: NOON + 20 * MIN });
    expect(place(quiet)).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: 14 * MIN });
  });

  it('a busier canvas later takes away no charge and moves no deadline', () => {
    const f = run([[0, 5 * MIN]]);
    const busy = { ...f, now: NOON + MIN, cooldownMs: 20 * MIN };
    // Two charges were banked before the canvas got busy: both are still there, and the one on its way back keeps its time.
    expect(view(busy)).toMatchObject({ charges: 2, refills: [{ from: NOON, until: NOON + 5 * MIN }] });
    const after = { ...busy, state: accepted(place(busy)).state };
    expect(after.state?.refills).toEqual([
      { from: NOON, until: NOON + 5 * MIN },
      { from: NOON + MIN, until: NOON + 21 * MIN },
    ]);
    expect(view({ ...after, now: NOON + 5 * MIN })).toMatchObject({ charges: 2, nextChargeAt: NOON + 21 * MIN });
  });

  it('brings charges back side by side, not one after the other', () => {
    const f = run([[0, COOLDOWN], [0, COOLDOWN], [0, COOLDOWN]]);
    expect(view({ ...f, now: NOON + COOLDOWN - 1 })).toMatchObject({ charges: 0, nextChargeAt: NOON + COOLDOWN, fullAt: NOON + COOLDOWN });
    expect(view({ ...f, now: NOON + COOLDOWN })).toMatchObject({ charges: 3, refills: [], nextChargeAt: null, fullAt: null });
    // Spent a minute apart, they return a minute apart: each on its own clock.
    const apart = run([[0, COOLDOWN], [MIN, COOLDOWN], [2 * MIN, COOLDOWN]]);
    expect([COOLDOWN, COOLDOWN + MIN, COOLDOWN + 2 * MIN].map((t) => view({ ...apart, now: NOON + t }).charges)).toEqual([1, 2, 3]);
  });

  it('never banks more than the cap, however long the player is away', () => {
    expect(view({ ...run([[0, COOLDOWN]]), now: NOON + 1000 * COOLDOWN }).charges).toBe(3);
  });

  it('refuses a placement on an empty battery and says when to come back', () => {
    expect(place(facts({ state: state(spent(3, NOON - MIN)) }))).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: COOLDOWN - MIN });
  });

  it('a refill event shortens the charges spent while it runs, and only those', () => {
    const hour = event({ kind: 'power_hour', startsAt: NOON, endsAt: NOON + 60 * MIN, refillFactor: 0.5 });
    const during = accepted(place(facts({ events: [hour] })));
    expect(during.state.refills).toEqual([{ from: NOON, until: NOON + COOLDOWN / 2 }]);
    // The event being cancelled a minute later moves nothing that was already set.
    expect(view(facts({ now: NOON + MIN, state: during.state })).nextChargeAt).toBe(NOON + COOLDOWN / 2);
    // A charge spent before it began keeps the time it was given then.
    expect(view(facts({ state: state(spent(1, NOON - MIN)), events: [hour] })).nextChargeAt).toBe(NOON - MIN + COOLDOWN);
  });

  it('does not stack overlapping refill events: the strongest one applies', () => {
    const hour = event({ kind: 'power_hour', startsAt: NOON, endsAt: NOON + 60 * MIN, refillFactor: 0.5 });
    expect(gameplay.refillMs(COOLDOWN, 120_000, [hour, { ...hour, id: 'finale', kind: 'finale', refillFactor: 0.75 }], NOON)).toBe(COOLDOWN / 2);
    expect(gameplay.refillMs(COOLDOWN, 120_000, [hour], NOON - 1)).toBe(COOLDOWN); // not running yet
  });

  it('holds refill events above the floor, and never lengthens a cooldown that is already shorter', () => {
    const quarter = event({ kind: 'power_hour', refillFactor: 0.25 });
    // 5 minutes at a quarter would be 75 s; the floor is 120 s.
    expect(gameplay.refillMs(COOLDOWN, R.battery.minRefillSec * 1000, [quarter], NOON)).toBe(120_000);
    expect(gameplay.refillMs(30_000, R.battery.minRefillSec * 1000, [quarter], NOON)).toBe(30_000);
  });

  it('with no cooldown at all is always full', () => {
    expect(view(run([[0, 0], [0, 0], [0, 0], [0, 0]]))).toMatchObject({ charges: 3, nextChargeAt: null });
  });

  it('a lowered cap leaves the stored deadlines alone', () => {
    const f = run([[0, COOLDOWN], [MIN, COOLDOWN], [2 * MIN, COOLDOWN]]);
    const two = { ...R, battery: { ...R.battery, cap: 2 } };
    // Three are on their way back and the cap is two: the first return only makes up the difference.
    expect(view({ ...f, now: NOON + 3 * MIN }, two)).toMatchObject({ charges: 0, cap: 2, nextChargeAt: NOON + COOLDOWN + MIN });
    expect(view({ ...f, now: NOON + COOLDOWN + MIN }, two).charges).toBe(1);
  });

  it('a raised cap is there at once, for a full battery too', () => {
    const five = { ...R, battery: { ...R.battery, cap: 5 } };
    expect(view(facts({ state: state() }), five)).toMatchObject({ charges: 5, cap: 5, nextChargeAt: null });
    expect(view(facts({ state: state(spent(3)) }), five).charges).toBe(2);
  });
});

describe('the plain cooldown (arcade rules off)', () => {
  const off = gameplay.rulesInForce({ ...R, enabled: false });

  it('is one placement, then the cooldown counted from that placement', () => {
    const first = accepted(place(facts(), {}, off));
    expect(first).toMatchObject({ free: false, earned: [], state: { spentAt: NOON } });
    expect(view(facts({ now: NOON + 1, state: first.state }), off)).toMatchObject({ charges: 0, cap: 1, nextChargeAt: NOON + COOLDOWN });
    expect(place(facts({ now: NOON + COOLDOWN - 1, state: first.state }), {}, off)).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: 1 });
    expect(place(facts({ now: NOON + COOLDOWN, state: first.state }), {}, off).ok).toBe(true);
  });

  it('follows the load as it always did: the cooldown in force now decides, whatever it was at the last placement', () => {
    const first = accepted(place(facts(), {}, off));
    expect(place(facts({ now: NOON + COOLDOWN, cooldownMs: 2 * COOLDOWN, state: first.state }), {}, off)).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: COOLDOWN });
    expect(place(facts({ now: NOON + MIN, cooldownMs: MIN, state: first.state }), {}, off).ok).toBe(true);
  });

  it('keeps one placement, not a bank, for a player who had charges under the arcade rules', () => {
    expect(view(facts({ state: state() }), off)).toMatchObject({ charges: 1, cap: 1 });
    // Emptied a minute ago under the arcade rules: the plain cooldown counts from that last spend.
    expect(view(facts({ state: state(spent(3, NOON - MIN)) }), off)).toMatchObject({ charges: 0, nextChargeAt: NOON - MIN + COOLDOWN });
  });

  it('gives no power-up, no free placement and no Rally', () => {
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30 });
    const tenth = accepted(place(facts({ state: state({ placements: 9 }), rally: { since: NOON - MIN }, events: gameplay.eventsInForce(off, [frenzy]) }), { rolls: [0, 0] }, off));
    expect(tenth).toMatchObject({ free: false, earned: [] });
    expect(view(facts({ rally: { since: NOON - MIN } }), off)).toMatchObject({ cap: 1, rally: false });
  });
});

describe('Rally', () => {
  it('raises the cap by one and brings a charge back in nine tenths of the time', () => {
    expect(gameplay.playerLimits(R, true)).toEqual({ cap: 4, refillFactor: 0.9 });
    expect(gameplay.playerLimits(R, false)).toEqual({ cap: 3, refillFactor: 1 });
    const f = facts({ rally: { since: NOON - 60 * MIN } });
    expect(view(f)).toMatchObject({ cap: 4, charges: 4, rally: true });
    expect(accepted(place(f)).state.refills).toEqual([{ from: NOON, until: NOON + COOLDOWN * 0.9 }]);
  });

  it('the fourth charge is there as soon as the buff is', () => {
    expect(view(facts({ rally: { since: NOON }, state: state() }))).toMatchObject({ charges: 4, cap: 4, nextChargeAt: null });
    expect(view(facts({ rally: { since: NOON }, state: state(spent(3)) }))).toMatchObject({ charges: 1, cap: 4 });
  });

  it('is ignored when Rally is switched off', () => {
    const off = { ...R, rally: { ...R.rally, enabled: false } };
    expect(view(facts({ rally: { since: NOON - 60 * MIN } }), off)).toMatchObject({ cap: 3, rally: false });
  });

  it('drops back to the base cap when the buff is gone', () => {
    expect(view(facts({ state: state() }))).toMatchObject({ cap: 3, charges: 3, nextChargeAt: null });
    expect(view(facts({ state: state(spent(4)) }))).toMatchObject({ cap: 3, charges: 0 });
  });

  it('always applies, whatever the floor for refill events is set to', () => {
    const high = { ...R, battery: { ...R.battery, minRefillSec: 600 } };
    expect(accepted(place(facts({ rally: { since: NOON - MIN } }), {}, high)).state.refills[0]?.until).toBe(NOON + COOLDOWN * 0.9);
    // And a refill event on top of it stops at the player's own (Rallied) cooldown, never below the floor.
    const hour = event({ kind: 'power_hour', refillFactor: 0.5 });
    expect(accepted(place(facts({ rally: { since: NOON - MIN }, events: [hour] }), {}, high)).state.refills[0]?.until).toBe(NOON + COOLDOWN * 0.9);
    expect(accepted(place(facts({ rally: { since: NOON - MIN }, events: [hour] }))).state.refills[0]?.until).toBe(NOON + COOLDOWN * 0.45);
  });
});

describe('power-ups', () => {
  it('picks by weight among the kinds that are switched on', () => {
    expect([0, 0.49, 0.5, 0.79, 0.8, 0.999].map((roll) => gameplay.rollPowerup(R, roll))).toEqual(['second_wind', 'second_wind', 'burst', 'burst', 'shield', 'shield']);
    const noBurst = { ...R, powerups: { ...R.powerups, burst: { ...R.powerups.burst, enabled: false } } };
    expect(gameplay.rollPowerup(noBurst, 0.75)).toBe('shield');
    expect(gameplay.rollPowerup(gameplay.PLAIN_RULES, 0.3)).toBeNull();
    expect(gameplay.rollPowerup(R, 1)).toBe('shield'); // a roll of exactly 1 is still a pick
  });

  it('grants one on every tenth placement, and only then', () => {
    expect(accepted(place(facts({ state: state({ placements: 8 }) }))).earned).toEqual([]);
    expect(accepted(place(facts({ state: state({ placements: 9 }) }), { rolls: [0.6, 0] }))).toMatchObject({ earned: ['burst'], state: { powerups: ['burst'], placements: 10 } });
    expect(gameplay.playerView(R, facts({ state: state({ placements: 17 }) })).progress).toBe(7);
  });

  it('holds two at most: one earned beyond that is lost', () => {
    const v = accepted(place(facts({ state: state({ placements: 9, powerups: ['burst', 'shield'] }) }), { rolls: [0.1, 0] }));
    expect(v).toMatchObject({ earned: [], lost: ['second_wind'], state: { powerups: ['burst', 'shield'] } });
  });

  it('Second Wind gives one charge back at once, only below the cap, and touches no other deadline', () => {
    const soon = { from: NOON - 4 * MIN, until: NOON + MIN };
    const late = { from: NOON - MIN, until: NOON + 4 * MIN };
    const v = gameplay.decideSecondWind(R, facts({ state: state({ refills: [late, soon], spentAt: NOON - MIN, powerups: ['second_wind', 'burst'] }) }));
    // The charge furthest from coming back is the one returned; the other keeps its time.
    expect(v).toMatchObject({ ok: true, state: { refills: [soon], spentAt: NOON - MIN, powerups: ['burst'] } });
    expect(gameplay.decideSecondWind(R, facts({ state: state({ powerups: ['second_wind'] }) }))).toEqual({ ok: false, reason: 'full' });
    expect(gameplay.decideSecondWind(R, facts({ state: state(spent(3)) }))).toEqual({ ok: false, reason: 'no_powerup' });
    // The last missing charge: the battery is full and nothing is left on its way back.
    const last = gameplay.decideSecondWind(R, facts({ state: state({ ...spent(1, NOON - MIN), powerups: ['second_wind'] }) }));
    expect(last).toMatchObject({ ok: true, state: { refills: [] } });
    expect(last.ok && view(facts({ state: last.state }))).toMatchObject({ charges: 3, nextChargeAt: null });
  });

  it('Burst paints the 3x3 block for one charge and is spent', () => {
    const v = accepted(place(facts({ state: state({ powerups: ['burst'] }) }), { burst: true }));
    expect(v.cells).toHaveLength(9);
    expect(v.cells[0]).toEqual({ x: 9, y: 9 });
    expect(v.cells[8]).toEqual({ x: 11, y: 11 });
    expect(v.state).toMatchObject({ refills: [{ from: NOON, until: NOON + COOLDOWN }], powerups: [], placements: 1 }); // one charge for the nine cells
  });

  it('Burst is clipped to the canvas', () => {
    expect(gameplay.burstCells({ x: 0, y: 0 }, 3, 128, 128, [])).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]);
    expect(gameplay.burstCells({ x: 127, y: 60 }, 3, 128, 128, [])).toHaveLength(6);
  });

  it('Burst skips shielded cells, and is refused (and kept) when every cell is shielded', () => {
    const shield = { id: 's', x: 10, y: 0, w: 8, h: 128, startsAt: NOON - MIN, endsAt: NOON + MIN };
    const held = facts({ state: state({ powerups: ['burst'] }), shields: [shield] });
    expect(accepted(place(held, { burst: true })).cells).toEqual([{ x: 9, y: 9 }, { x: 9, y: 10 }, { x: 9, y: 11 }]);
    expect(place(held, { burst: true, at: { x: 13, y: 50 } })).toEqual({ ok: false, reason: 'nothing_to_paint' });
  });

  it('Burst needs a held Burst and a charge, and is never free', () => {
    expect(place(facts(), { burst: true })).toEqual({ ok: false, reason: 'no_powerup' });
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30 });
    const empty = facts({ state: state({ ...spent(3), powerups: ['burst'] }), events: [frenzy] });
    expect(place(empty, { burst: true })).toMatchObject({ ok: false, reason: 'cooldown' });
    const v = accepted(place(facts({ state: state({ powerups: ['burst'] }), events: [frenzy] }), { burst: true }));
    expect(v).toMatchObject({ free: false, state: { freeAt: null } });
    expect(v.state.refills).toHaveLength(1);
  });

  it('a switched-off power-up cannot be used even if held', () => {
    const off = gameplay.rulesInForce({ ...R, enabled: false });
    const held = facts({ state: state({ powerups: ['burst', 'second_wind', 'shield'] }) });
    expect(place(held, { burst: true }, off)).toEqual({ ok: false, reason: 'no_powerup' });
    expect(gameplay.decideSecondWind(off, { ...held, state: state({ ...spent(3), powerups: ['second_wind'] }) })).toEqual({ ok: false, reason: 'no_powerup' });
    expect(gameplay.decideShield(off, held, { x: 5, y: 5 })).toEqual({ ok: false, reason: 'no_powerup' });
  });
});

describe('shields', () => {
  const live = (x: number, y: number, over: Partial<gameplay.Shield> = {}): gameplay.Shield => ({ id: `s${x},${y}`, x, y, w: 8, h: 8, startsAt: NOON - MIN, endsAt: NOON + 9 * MIN, ...over });
  const holder = (shields: gameplay.Shield[] = [], canvas = CANVAS) => facts({ state: state({ powerups: ['shield'] }), shields, canvas });

  it('covers the 8x8 block around the cell for ten minutes, moved to stay on the canvas', () => {
    expect(gameplay.decideShield(R, holder(), { x: 20, y: 20 })).toMatchObject({ ok: true, rect: { x: 16, y: 16, w: 8, h: 8 }, endsAt: NOON + 600_000, state: { powerups: [] } });
    expect(gameplay.shieldRect({ x: 0, y: 127 }, 8, 128, 128)).toEqual({ x: 0, y: 120, w: 8, h: 8 });
  });

  it('closes its block to everyone, the owner included, until it ends', () => {
    const shields = [live(16, 16)];
    expect(place(facts({ shields }), { at: { x: 16, y: 23 } })).toEqual({ ok: false, reason: 'shielded', until: NOON + 9 * MIN });
    expect(place(facts({ shields }), { at: { x: 24, y: 16 } }).ok).toBe(true);
    expect(place(facts({ now: NOON + 9 * MIN, shields }), { at: { x: 16, y: 16 } }).ok).toBe(true);
  });

  it('cannot overlap a shield that is up', () => {
    expect(gameplay.decideShield(R, holder([live(16, 16)]), { x: 27, y: 20 })).toEqual({ ok: false, reason: 'overlap' });
    expect(gameplay.decideShield(R, holder([live(16, 16)]), { x: 28, y: 20 }).ok).toBe(true);
  });

  it('cannot go back up on any cell of a block for 30 minutes after its shield ends', () => {
    const ended = live(16, 16, { startsAt: NOON - 20 * MIN, endsAt: NOON - 10 * MIN });
    expect(gameplay.decideShield(R, holder([ended]), { x: 20, y: 20 })).toEqual({ ok: false, reason: 'relock' });
    expect(gameplay.decideShield(R, holder([ended]), { x: 27, y: 27 })).toEqual({ ok: false, reason: 'relock' }); // one shared corner cell is enough
    expect(gameplay.decideShield(R, { ...holder([ended]), now: ended.endsAt + 30 * MIN }, { x: 20, y: 20 }).ok).toBe(true);
  });

  it('never covers more than 5% of the canvas at once', () => {
    // 128x128 = 16,384 cells; 5% is 819; twelve shields are 768 and a thirteenth would be 832.
    const twelve = Array.from({ length: 12 }, (_, i) => live(i * 8, 100));
    expect(gameplay.decideShield(R, holder(twelve.slice(0, 11)), { x: 4, y: 4 }).ok).toBe(true);
    expect(gameplay.decideShield(R, holder(twelve), { x: 4, y: 4 })).toEqual({ ok: false, reason: 'area' });
    // Ended shields do not count against the area.
    expect(gameplay.decideShield(R, holder(twelve.map((s) => ({ ...s, endsAt: NOON - 31 * MIN, startsAt: NOON - 41 * MIN }))), { x: 4, y: 4 }).ok).toBe(true);
  });

  it('is refused on a canvas too small for one shield to stay under the area limit', () => {
    expect(gameplay.decideShield(R, holder([], { width: 20, height: 20 }), { x: 5, y: 5 })).toEqual({ ok: false, reason: 'area' });
  });

  it('a refused shield stays in the hand', () => {
    const v = gameplay.decideShield(R, holder([live(16, 16)]), { x: 20, y: 20 });
    expect(v.ok).toBe(false); // nothing to save: the caller writes no state for a refusal
  });
});

describe('events', () => {
  it('Power Hour is 21:00 to 22:00 on the campus clock, every day, through a daylight-saving change', () => {
    const winter = gameplay.scheduledEvents(R, TZ, null, NOON, NOON + 36 * 60 * MIN).filter((e) => e.kind === 'power_hour');
    expect(winter.map((e) => new Date(e.startsAt).toISOString())).toEqual(['2026-12-04T02:00:00.000Z', '2026-12-05T02:00:00.000Z']);
    expect(winter[0]).toMatchObject({ source: 'schedule', refillFactor: 0.5, endsAt: Date.parse('2026-12-04T03:00:00.000Z') });
    // Clocks go forward on 8 March 2026 in New York: 21:00 is one UTC hour earlier from then on.
    const spring = gameplay.scheduledEvents(R, TZ, null, Date.parse('2026-03-07T12:00:00.000Z'), Date.parse('2026-03-09T12:00:00.000Z'));
    expect(spring.map((e) => new Date(e.startsAt).toISOString())).toEqual(['2026-03-08T02:00:00.000Z', '2026-03-09T01:00:00.000Z']);
  });

  it('includes a Power Hour that is already running', () => {
    const during = Date.parse('2026-12-04T02:30:00.000Z');
    expect(gameplay.scheduledEvents(R, TZ, null, during, during + MIN).map((e) => e.kind)).toEqual(['power_hour']);
  });

  it('the Finale is the last hour of a canvas with an end, closing with a ten-minute Frenzy', () => {
    const endsAt = NOON + 3 * 60 * MIN;
    const all = gameplay.scheduledEvents({ ...R, events: { ...R.events, powerHour: { ...R.events.powerHour, enabled: false } } }, TZ, endsAt, NOON, endsAt + MIN);
    expect(all).toEqual([
      { id: `finale:${endsAt}`, kind: 'finale', source: 'schedule', announcedAt: endsAt - 61 * MIN, startsAt: endsAt - 60 * MIN, endsAt, refillFactor: 0.5, major: true },
      { id: `finale_frenzy:${endsAt}`, kind: 'frenzy', source: 'schedule', announcedAt: endsAt - 11 * MIN, startsAt: endsAt - 10 * MIN, endsAt, freeEverySec: 30 },
    ]);
    expect(gameplay.scheduledEvents(R, TZ, null, NOON, NOON + MIN)).toEqual([]);
  });

  it('halves the refill of a charge spent during Power Hour', () => {
    const hour = event({ kind: 'power_hour', startsAt: NOON, endsAt: NOON + 60 * MIN, refillFactor: 0.5 });
    expect(accepted(place(facts({ events: [hour] }))).state.refills).toEqual([{ from: NOON, until: NOON + COOLDOWN / 2 }]);
  });

  it('a Frenzy gives each player one free placement every 30 seconds, on their own clock', () => {
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30, startsAt: NOON - MIN, endsAt: NOON + MIN });
    const empty = state(spent(3, NOON - MIN));
    const first = accepted(place(facts({ state: empty, events: [frenzy] })));
    expect(first).toMatchObject({ free: true, state: { freeAt: NOON } });
    // 29 seconds later: not yet. 30: again. The battery was not touched: same charges, same deadlines.
    expect(place(facts({ now: NOON + 29_000, state: first.state, events: [frenzy] }))).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: 1000 });
    expect(accepted(place(facts({ now: NOON + 30_000, state: first.state, events: [frenzy] }))).free).toBe(true);
    expect([first.state.refills, first.state.spentAt]).toEqual([empty.refills, empty.spentAt]);
    // Another player's clock is their own.
    expect(accepted(place(facts({ now: NOON + 1000, state: empty, events: [frenzy] }))).free).toBe(true);
  });

  it('a free placement is used before a charge, and a charge covers the wait between free ones', () => {
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30 });
    const first = accepted(place(facts({ events: [frenzy] })));
    expect(first).toMatchObject({ free: true, state: { refills: [] } });
    const second = accepted(place(facts({ now: NOON + 1000, state: first.state, events: [frenzy] })));
    expect(second.free).toBe(false);
    expect(second.state.refills).toHaveLength(1);
  });

  it('gives nothing free before a Frenzy starts or after it ends', () => {
    const empty = state(spent(3));
    const later = event({ kind: 'frenzy', freeEverySec: 30, announcedAt: NOON - MIN, startsAt: NOON + MIN, endsAt: NOON + 3 * MIN });
    expect(place(facts({ state: empty, events: [later] })).ok).toBe(false);
    expect(place(facts({ now: NOON + 3 * MIN, state: empty, events: [later] })).ok).toBe(false);
    expect(gameplay.playerView(R, facts({ state: empty, events: [later] })).freeAt).toBeNull();
  });

  const rush = event({ kind: 'land_rush', zone: { x: 32, y: 0, w: 32, h: 32 } });

  it('a Land Rush is free only inside its zone', () => {
    const empty = state(spent(3));
    expect(accepted(place(facts({ state: empty, events: [rush] }), { at: { x: 40, y: 5 } })).free).toBe(true);
    expect(place(facts({ state: empty, events: [rush] }), { at: { x: 10, y: 5 } }).ok).toBe(false);
    // Outside the zone a banked charge is spent as usual.
    const outside = accepted(place(facts({ events: [rush] }), { at: { x: 10, y: 5 } }));
    expect(outside.free).toBe(false);
    expect(outside.state.refills).toHaveLength(1);
    // No zone yet (it has not been picked): nothing is free anywhere.
    expect(place(facts({ state: empty, events: [{ ...rush, zone: null }] }), { at: { x: 40, y: 5 } }).ok).toBe(false);
  });

  it('a Land Rush has no placement limit and no pace, and leaves the battery exactly as it was', () => {
    const before = state({ ...spent(2, NOON - MIN), placements: 7, powerups: ['shield'], freeAt: NOON - 5000 });
    let now = state(before);
    // 500 placements in half a second by one player, over painted and unpainted cells alike.
    for (let i = 0; i < 500; i += 1) {
      const v = accepted(place(facts({ now: NOON + i, state: now, events: [rush] }), { at: { x: 32 + (i % 32), y: Math.floor(i / 32) % 32 }, rolls: [0, 0] }));
      expect(v).toMatchObject({ free: true, earned: [], lost: [] });
      now = v.state;
    }
    // Same charges, same deadlines, same Frenzy clock, and no step toward a power-up: 500 free placements farm nothing.
    expect(now).toEqual(before);
  });

  it('normal rules are back the instant a Land Rush ends', () => {
    const empty = state(spent(3));
    expect(place(facts({ now: rush.endsAt - 1, state: empty, events: [rush] }), { at: { x: 40, y: 5 } }).ok).toBe(true);
    expect(place(facts({ now: rush.endsAt, state: empty, events: [rush] }), { at: { x: 40, y: 5 } })).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: COOLDOWN - 4 * MIN });
    // With a charge banked, the first placement after it spends that charge.
    expect(accepted(place(facts({ now: rush.endsAt, events: [rush] }), { at: { x: 40, y: 5 } }))).toMatchObject({ free: false, state: { spentAt: rush.endsAt } });
  });

  it('a Land Rush opens no shield and makes no Burst free', () => {
    const shields = [{ id: 's', x: 32, y: 0, w: 8, h: 8, startsAt: NOON - MIN, endsAt: NOON + MIN }];
    expect(place(facts({ events: [rush], shields }), { at: { x: 33, y: 1 } })).toEqual({ ok: false, reason: 'shielded', until: NOON + MIN });
    const burst = accepted(place(facts({ state: state({ powerups: ['burst'] }), events: [rush] }), { at: { x: 50, y: 20 }, burst: true }));
    expect(burst.free).toBe(false);
    expect(burst.state.refills).toHaveLength(1);
  });

  it.each([
    ['empty', 0],
    ['partially occupied', 300],
    ['nearly full', 1023],
    ['completely full', 1024],
  ])('a Land Rush gets its zone, and free placements in it, on a canvas that is %s', (_name, perZone) => {
    const painted = new Map(Array.from({ length: 16 }, (_, i): [string, number] => [`${i % 4},${Math.floor(i / 4)}`, perZone]).filter(([, n]) => n > 0));
    const zone = gameplay.emptiestZone(128, 128, 32, painted, 'event-1');
    expect(zone).toMatchObject({ w: 32, h: 32 });
    expect([zone.x % 32, zone.y % 32, zone.x < 128, zone.y < 128]).toEqual([0, 0, true, true]);
    const here = event({ kind: 'land_rush', zone });
    expect(accepted(place(facts({ state: state(spent(3)), events: [here] }), { at: { x: zone.x + 31, y: zone.y + 31 } })).free).toBe(true);
  });

  it('a Land Rush goes to the emptiest aligned zone, looking at nothing but emptiness', () => {
    const painted = new Map([['0,0', 900], ['1,0', 10], ['0,1', 400], ['1,1', 11]]);
    expect(gameplay.emptiestZone(64, 64, 32, painted, 'any')).toEqual({ x: 32, y: 0, w: 32, h: 32 });
    // A zone cut short by the canvas edge does not compete, even when it alone has empty cells left.
    expect(gameplay.emptiestZone(48, 32, 32, new Map([['0,0', 1024]]), 'any')).toEqual({ x: 0, y: 0, w: 32, h: 32 });
    // A canvas smaller than one zone is one zone.
    expect(gameplay.emptiestZone(20, 20, 32, new Map(), 'any')).toEqual({ x: 0, y: 0, w: 20, h: 20 });
  });

  it('breaks a tie the same way for the same seed, and not always the same way', () => {
    const picks = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(gameplay.emptiestZone(128, 128, 32, new Map(), `event-${i}`))));
    expect(picks.size).toBeGreaterThan(4);
    expect(gameplay.emptiestZone(128, 128, 32, new Map(), 'event-7')).toEqual(gameplay.emptiestZone(128, 128, 32, new Map(), 'event-7'));
  });

  it('a Supply Drop gives each player who places during it one power-up, once', () => {
    const drop = event({ kind: 'supply_drop' });
    const first = accepted(place(facts({ events: [drop] }), { rolls: [0, 0.9] }));
    expect(first).toMatchObject({ earned: ['shield'], state: { supplyEventId: drop.id } });
    expect(accepted(place(facts({ state: first.state, events: [drop] }), { rolls: [0, 0.9] })).earned).toEqual([]);
    // The next Supply Drop is a different event.
    expect(accepted(place(facts({ state: first.state, events: [{ ...drop, id: 'another' }] }), { rolls: [0, 0.6] })).earned).toEqual(['burst']);
    // A tenth placement during a drop earns both, and holding two already loses the second.
    const both = accepted(place(facts({ state: state({ placements: 9, powerups: ['burst'] }), events: [drop] }), { rolls: [0.1, 0.9] }));
    expect(both).toMatchObject({ earned: ['second_wind'], lost: ['shield'] });
  });

  it('an event of a kind that is switched off is not in force', () => {
    const off = { ...R, events: { ...R.events, frenzy: { ...R.events.frenzy, enabled: false } } };
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30 });
    expect(gameplay.eventsInForce(off, [frenzy, event({ kind: 'supply_drop' })]).map((e) => e.kind)).toEqual(['supply_drop']);
  });
});

describe('the game director', () => {
  const inputs = (over: Partial<gameplay.DirectorInputs> = {}): gameplay.DirectorInputs => ({ now: NOON, timeZone: TZ, last10: 10, last60: 60, players: 1, events: [], firedToday: 0, notBefore: null, pick: 0, ...over });
  const decide = (over: Partial<gameplay.DirectorInputs> = {}, rules = R) => gameplay.directorDecision(rules, inputs(over));

  it('leaves a steady canvas alone', () => {
    expect(decide()).toEqual({ fire: null, reason: 'steady' });
    expect(decide({ last10: 7, last60: 60 })).toEqual({ fire: null, reason: 'steady' }); // exactly 30% below is not "more than"
    expect(decide({ last10: 15, last60: 60 })).toEqual({ fire: null, reason: 'steady' }); // exactly 50% above
  });

  it('answers a quiet canvas with a Frenzy or a Supply Drop, an even chance each', () => {
    expect(decide({ last10: 6, last60: 60, pick: 0.49 })).toEqual({ fire: 'frenzy', reason: 'quiet' });
    expect(decide({ last10: 6, last60: 60, pick: 0.5 })).toEqual({ fire: 'supply_drop', reason: 'quiet' });
    // Nobody has placed for an hour, and somebody is watching.
    expect(decide({ last10: 0, last60: 0, pick: 0.2 })).toEqual({ fire: 'frenzy', reason: 'quiet' });
  });

  it('answers a busy canvas with a Land Rush', () => {
    expect(decide({ last10: 16, last60: 60 })).toEqual({ fire: 'land_rush', reason: 'busy' });
  });

  it('works the same at 5 players and at 5,000: it compares rates, not sizes', () => {
    expect(decide({ last10: 1, last60: 12 })).toEqual({ fire: 'frenzy', reason: 'quiet' });
    expect(decide({ last10: 1000, last60: 12_000 })).toEqual({ fire: 'frenzy', reason: 'quiet' });
    expect(decide({ last10: 3200, last60: 12_000 })).toEqual({ fire: 'land_rush', reason: 'busy' });
  });

  const quiet = { last10: 0, last60: 60 };

  it('stays out of the night, 01:00 to 08:00 on the campus clock', () => {
    const at = (iso: string) => decide({ ...quiet, now: Date.parse(iso) }).reason;
    expect(at('2026-12-03T06:00:00.000Z')).toBe('night'); // 01:00
    expect(at('2026-12-03T12:59:00.000Z')).toBe('night'); // 07:59
    expect(at('2026-12-03T13:00:00.000Z')).toBe('quiet'); // 08:00
    expect(at('2026-12-03T05:59:00.000Z')).toBe('quiet'); // 00:59
  });

  it('handles night hours that wrap past midnight', () => {
    const wrap = { ...R, director: { ...R.director, quietFromHour: 23, quietUntilHour: 7 } };
    expect(decide({ ...quiet, now: Date.parse('2026-12-03T04:30:00.000Z') }, wrap).reason).toBe('night'); // 23:30
    expect(decide({ ...quiet, now: Date.parse('2026-12-03T17:00:00.000Z') }, wrap).reason).toBe('quiet');
  });

  it('does nothing when no player is connected', () => {
    expect(decide({ ...quiet, players: 0 })).toEqual({ fire: null, reason: 'no_player' });
  });

  it('waits out the gap and its jitter after the last event', () => {
    expect(decide({ ...quiet, notBefore: NOON + 1 })).toEqual({ fire: null, reason: 'gap' });
    expect(decide({ ...quiet, notBefore: NOON }).fire).toBe('frenzy');
  });

  it('stops at six a day', () => {
    expect(decide({ ...quiet, firedToday: 6 })).toEqual({ fire: null, reason: 'daily_limit' });
    expect(decide({ ...quiet, firedToday: 5 }).fire).toBe('frenzy');
  });

  it('never acts in the Finale hour', () => {
    const finale = event({ kind: 'finale', source: 'schedule', startsAt: NOON - MIN, endsAt: NOON + 59 * MIN, refillFactor: 0.5 });
    expect(decide({ ...quiet, events: [finale] })).toEqual({ fire: null, reason: 'finale' });
  });

  it('never acts while another event is announced or running, or about to begin', () => {
    expect(decide({ ...quiet, events: [event({ kind: 'power_hour', source: 'schedule', refillFactor: 0.5 })] }).reason).toBe('event_running');
    expect(decide({ ...quiet, events: [event({ kind: 'frenzy', announcedAt: NOON - 1000, startsAt: NOON + 59_000, endsAt: NOON + 3 * MIN })] }).reason).toBe('event_running');
    // Power Hour begins in four minutes: an event started now could still be running then.
    const soon = event({ kind: 'power_hour', source: 'schedule', announcedAt: NOON + 4 * MIN, startsAt: NOON + 4 * MIN, endsAt: NOON + 64 * MIN });
    expect(decide({ ...quiet, events: [soon] }).reason).toBe('event_running');
    // One that ended, and one far enough off, do not hold it back.
    const over = event({ kind: 'supply_drop', startsAt: NOON - 10 * MIN, announcedAt: NOON - 10 * MIN, endsAt: NOON });
    const far = event({ kind: 'power_hour', source: 'schedule', announcedAt: NOON + 30 * MIN, startsAt: NOON + 30 * MIN, endsAt: NOON + 90 * MIN });
    expect(decide({ ...quiet, events: [over, far] }).fire).toBe('frenzy');
  });

  it('is off with the director switch, and with the emergency switch', () => {
    expect(decide(quiet, { ...R, director: { ...R.director, enabled: false } })).toEqual({ fire: null, reason: 'disabled' });
    expect(decide(quiet, gameplay.rulesInForce({ ...R, enabled: false }))).toEqual({ fire: null, reason: 'disabled' });
  });

  it('only starts kinds that are switched on', () => {
    const noFrenzy = { ...R, events: { ...R.events, frenzy: { ...R.events.frenzy, enabled: false } } };
    expect(decide({ ...quiet, pick: 0 }, noFrenzy)).toEqual({ fire: 'supply_drop', reason: 'quiet' });
    const neither = { ...noFrenzy, events: { ...noFrenzy.events, supplyDrop: { ...R.events.supplyDrop, enabled: false } } };
    expect(decide(quiet, neither)).toEqual({ fire: null, reason: 'kind_disabled' });
    const noRush = { ...R, events: { ...R.events, landRush: { ...R.events.landRush, enabled: false } } };
    expect(decide({ last10: 30, last60: 60 }, noRush)).toEqual({ fire: null, reason: 'kind_disabled' });
  });

  it('checks the guards in a fixed order, so the stored reason is the first one that said no', () => {
    const night = Date.parse('2026-12-03T08:00:00.000Z'); // 03:00
    const finale = event({ kind: 'finale', source: 'schedule', announcedAt: night - MIN, startsAt: night - MIN, endsAt: night + MIN, refillFactor: 0.5 });
    expect(decide({ ...quiet, events: [finale], now: night, players: 0, firedToday: 9, notBefore: night + MIN }).reason).toBe('finale');
    expect(decide({ ...quiet, events: [{ ...finale, kind: 'power_hour' }], now: night, players: 0, firedToday: 9, notBefore: night + MIN }).reason).toBe('event_running');
    expect(decide({ ...quiet, now: night, players: 0, firedToday: 9, notBefore: night + MIN }).reason).toBe('night');
    expect(decide({ ...quiet, players: 0, firedToday: 9, notBefore: NOON + MIN }).reason).toBe('no_player');
    expect(decide({ ...quiet, firedToday: 9, notBefore: NOON + MIN }).reason).toBe('daily_limit');
  });
});

describe('what a player is shown', () => {
  it('hides a held power-up while its kind is switched off, and keeps it for when it is back', () => {
    const held = facts({ state: state({ powerups: ['shield', 'burst'] }) });
    expect(gameplay.playerView(R, held).powerups).toEqual(['shield', 'burst']);
    const noShield = { ...R, powerups: { ...R.powerups, shield: { ...R.powerups.shield, enabled: false } } };
    expect(gameplay.playerView(noShield, held).powerups).toEqual(['burst']);
    expect(gameplay.playerView(gameplay.rulesInForce({ ...R, enabled: false }), held).powerups).toEqual([]); // the emergency switch
    expect(gameplay.decideShield(noShield, held, { x: 20, y: 20 })).toEqual({ ok: false, reason: 'no_powerup' });
  });
});

describe('campus time', () => {
  it('reads the wall clock of a zone', () => {
    expect(gameplay.localParts(NOON, TZ)).toEqual({ year: 2026, month: 12, day: 3, hour: 12, minute: 0 });
    expect(gameplay.localParts(NOON, 'UTC').hour).toBe(17);
  });

  it('finds the local midnight a day began at', () => {
    expect(new Date(gameplay.localDayStart(NOON, TZ)).toISOString()).toBe('2026-12-03T05:00:00.000Z');
    expect(new Date(gameplay.localDayStart(Date.parse('2026-12-03T04:59:00.000Z'), TZ)).toISOString()).toBe('2026-12-02T05:00:00.000Z');
  });
});
