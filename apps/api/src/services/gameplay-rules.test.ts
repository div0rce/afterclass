// The pure rules in @quad/core (`gameplay`): no database, no clock, no dice of their own. They are
// tested here because the API is their first caller and already has a test runner.
import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';

const R = gameplay.DEFAULT_RULES;
const MIN = 60_000;
const COOLDOWN = 5 * MIN;
const CANVAS = { width: 128, height: 128 };
/** Noon in New York on 3 December 2026: far from Power Hour and from the director's night. */
const NOON = Date.parse('2026-12-03T17:00:00.000Z');
const TZ = 'America/New_York';

type Facts = gameplay.PlayFacts;
const facts = (over: Partial<Facts> = {}): Facts => ({ now: NOON, state: null, rally: null, cooldownMs: COOLDOWN, canvas: CANVAS, events: [], shields: [], ...over });
const state = (over: Partial<gameplay.PlayerState> = {}): gameplay.PlayerState => ({ charges: 3, refillStartedAt: null, placements: 0, powerups: [], freeAt: null, supplyEventId: null, ...over });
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
    expect(R.events.landRush).toMatchObject({ durationSec: 300, freeEverySec: 20, zoneSize: 32 });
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
});

describe('the battery', () => {
  const settle = (b: gameplay.Battery, after: number, windows: gameplay.RefillWindow[] = [], cap = 3, refill = COOLDOWN) =>
    gameplay.settleBattery(b, NOON + after, cap, refill, R.battery.minRefillSec * 1000, windows);

  it('starts full for a player with no row, and a placement starts the refill', () => {
    const v = accepted(place(facts()));
    expect(v.state).toMatchObject({ charges: 2, refillStartedAt: NOON, placements: 1 });
    expect(gameplay.playerView(R, facts())).toMatchObject({ charges: 3, cap: 3, nextChargeAt: null, fullAt: null });
  });

  it('refills one charge at a time, each taking the cooldown', () => {
    const empty = { charges: 0, refillStartedAt: NOON };
    expect(settle(empty, COOLDOWN - 1)).toMatchObject({ charges: 0, nextChargeAt: NOON + COOLDOWN, fullAt: NOON + 3 * COOLDOWN });
    expect(settle(empty, COOLDOWN)).toMatchObject({ charges: 1, refillStartedAt: NOON + COOLDOWN });
    expect(settle(empty, 2.5 * COOLDOWN)).toMatchObject({ charges: 2, refillStartedAt: NOON + 2 * COOLDOWN, nextChargeAt: NOON + 3 * COOLDOWN });
    expect(settle(empty, 10 * COOLDOWN)).toEqual({ charges: 3, refillStartedAt: null, nextChargeAt: null, fullAt: null });
  });

  it('never banks more than the cap, however long the player is away', () => {
    expect(settle({ charges: 1, refillStartedAt: NOON }, 1000 * COOLDOWN).charges).toBe(3);
  });

  it('refuses a placement on an empty battery and says when to come back', () => {
    const v = place(facts({ state: state({ charges: 0, refillStartedAt: NOON - MIN }) }));
    expect(v).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: COOLDOWN - MIN });
  });

  it('spends the three banked charges and no fourth', () => {
    let f = facts();
    for (let i = 0; i < 3; i += 1) f = { ...f, state: accepted(place(f)).state };
    expect(f.state?.charges).toBe(0);
    expect(place(f).ok).toBe(false);
  });

  it('counts a refill window for exactly its own stretch', () => {
    // Half speed for the first 2 minutes: they are worth 4, and the last minute runs at full length.
    const windows = [{ startsAt: NOON, endsAt: NOON + 2 * MIN, factor: 0.5 }];
    expect(settle({ charges: 0, refillStartedAt: NOON }, 0, windows).nextChargeAt).toBe(NOON + 3 * MIN);
    // A window that ended before the refill began changes nothing.
    expect(settle({ charges: 0, refillStartedAt: NOON }, 0, [{ startsAt: NOON - 10 * MIN, endsAt: NOON - MIN, factor: 0.5 }]).nextChargeAt).toBe(NOON + COOLDOWN);
  });

  it('does not stack overlapping windows: the strongest one applies', () => {
    const windows = [{ startsAt: NOON, endsAt: NOON + 60 * MIN, factor: 0.5 }, { startsAt: NOON, endsAt: NOON + 60 * MIN, factor: 0.5 }];
    expect(settle({ charges: 0, refillStartedAt: NOON }, 0, windows).nextChargeAt).toBe(NOON + COOLDOWN / 2);
  });

  it('holds every modifier above the floor, and never lengthens a cooldown that is already shorter', () => {
    const quarter = [{ startsAt: NOON, endsAt: NOON + 60 * MIN, factor: 0.25 }];
    // 5 minutes at a quarter would be 75 s; the floor is 120 s.
    expect(settle({ charges: 0, refillStartedAt: NOON }, 0, quarter).nextChargeAt).toBe(NOON + 120_000);
    expect(settle({ charges: 0, refillStartedAt: NOON }, 0, [], 3, 30_000).nextChargeAt).toBe(NOON + 30_000);
  });

  it('with no cooldown at all is always full', () => {
    expect(settle({ charges: 0, refillStartedAt: NOON }, 0, [], 3, 0)).toMatchObject({ charges: 3, nextChargeAt: null });
  });
});

describe('Rally', () => {
  it('raises the cap by one and refills in nine tenths of the time', () => {
    expect(gameplay.playerLimits(R, true)).toEqual({ cap: 4, refillFactor: 0.9 });
    expect(gameplay.playerLimits(R, false)).toEqual({ cap: 3, refillFactor: 1 });
    const f = facts({ rally: { since: NOON - 60 * MIN }, state: state({ charges: 0, refillStartedAt: NOON }) });
    expect(gameplay.playerView(R, f)).toMatchObject({ cap: 4, rally: true, nextChargeAt: NOON + COOLDOWN * 0.9, fullAt: NOON + 4 * COOLDOWN * 0.9 });
  });

  it('starts the fourth charge refilling when the buff begins, not full at once', () => {
    const since = NOON - MIN;
    const full = state({ charges: 3, refillStartedAt: null });
    expect(gameplay.playerView(R, facts({ rally: { since }, state: full }))).toMatchObject({ charges: 3, cap: 4, nextChargeAt: since + COOLDOWN * 0.9 });
    expect(gameplay.playerView(R, facts({ now: since + COOLDOWN, rally: { since }, state: full })).charges).toBe(4);
  });

  it('is ignored when Rally is switched off', () => {
    const off = { ...R, rally: { ...R.rally, enabled: false } };
    expect(gameplay.playerView(off, facts({ rally: { since: NOON - 60 * MIN } }))).toMatchObject({ cap: 3, rally: false });
  });

  it('drops back to the base cap when the buff is gone, keeping no extra charge to refill', () => {
    const v = gameplay.playerView(R, facts({ state: state({ charges: 4 }) }));
    expect(v).toMatchObject({ cap: 3, nextChargeAt: null });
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

  it('Second Wind gives one charge back, only below the cap', () => {
    const f = facts({ state: state({ charges: 1, refillStartedAt: NOON - MIN, powerups: ['second_wind', 'burst'] }) });
    const v = gameplay.decideSecondWind(R, f);
    expect(v).toMatchObject({ ok: true, state: { charges: 2, refillStartedAt: NOON - MIN, powerups: ['burst'] } });
    expect(gameplay.decideSecondWind(R, facts({ state: state({ powerups: ['second_wind'] }) }))).toEqual({ ok: false, reason: 'full' });
    expect(gameplay.decideSecondWind(R, facts({ state: state({ charges: 0, refillStartedAt: NOON }) }))).toEqual({ ok: false, reason: 'no_powerup' });
    // The last missing charge: the battery is full and nothing is left refilling.
    expect(gameplay.decideSecondWind(R, facts({ state: state({ charges: 2, refillStartedAt: NOON - MIN, powerups: ['second_wind'] }) }))).toMatchObject({ ok: true, state: { charges: 3, refillStartedAt: null } });
  });

  it('Burst paints the 3x3 block for one charge and is spent', () => {
    const v = accepted(place(facts({ state: state({ powerups: ['burst'] }) }), { burst: true }));
    expect(v.cells).toHaveLength(9);
    expect(v.cells[0]).toEqual({ x: 9, y: 9 });
    expect(v.cells[8]).toEqual({ x: 11, y: 11 });
    expect(v.state).toMatchObject({ charges: 2, powerups: [], placements: 1 });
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
    const empty = facts({ state: state({ charges: 0, refillStartedAt: NOON, powerups: ['burst'] }), events: [frenzy] });
    expect(place(empty, { burst: true })).toMatchObject({ ok: false, reason: 'cooldown' });
    const v = accepted(place(facts({ state: state({ powerups: ['burst'] }), events: [frenzy] }), { burst: true }));
    expect(v).toMatchObject({ free: false, state: { charges: 2, freeAt: null } });
  });

  it('a switched-off power-up cannot be used even if held', () => {
    const off = gameplay.rulesInForce({ ...R, enabled: false });
    const held = facts({ state: state({ charges: 1, powerups: ['burst', 'second_wind', 'shield'] }) });
    expect(place(held, { burst: true }, off)).toEqual({ ok: false, reason: 'no_powerup' });
    expect(gameplay.decideSecondWind(off, { ...held, state: state({ charges: 0, refillStartedAt: NOON, powerups: ['second_wind'] }) })).toEqual({ ok: false, reason: 'no_powerup' });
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

  it('halves the refill during Power Hour', () => {
    const hour = event({ kind: 'power_hour', startsAt: NOON, endsAt: NOON + 60 * MIN, refillFactor: 0.5 });
    const f = facts({ state: state({ charges: 0, refillStartedAt: NOON }), events: [hour] });
    expect(gameplay.playerView(R, f)).toMatchObject({ nextChargeAt: NOON + COOLDOWN / 2, fullAt: NOON + 1.5 * COOLDOWN });
  });

  it('a Frenzy gives each player one free placement every 30 seconds, on their own clock', () => {
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30, startsAt: NOON - MIN, endsAt: NOON + MIN });
    const empty = state({ charges: 0, refillStartedAt: NOON - MIN });
    const first = accepted(place(facts({ state: empty, events: [frenzy] })));
    expect(first).toMatchObject({ free: true, state: { charges: 0, freeAt: NOON } });
    // 29 seconds later: not yet. 30: again. The battery kept refilling meanwhile and was not touched.
    expect(place(facts({ now: NOON + 29_000, state: first.state, events: [frenzy] }))).toEqual({ ok: false, reason: 'cooldown', retryAfterMs: 1000 });
    expect(accepted(place(facts({ now: NOON + 30_000, state: first.state, events: [frenzy] }))).free).toBe(true);
    expect(first.state.refillStartedAt).toBe(NOON - MIN);
    // Another player's clock is their own.
    expect(accepted(place(facts({ now: NOON + 1000, state: empty, events: [frenzy] }))).free).toBe(true);
  });

  it('a free placement is used before a charge, and a charge covers the wait between free ones', () => {
    const frenzy = event({ kind: 'frenzy', freeEverySec: 30 });
    const first = accepted(place(facts({ events: [frenzy] })));
    expect(first).toMatchObject({ free: true, state: { charges: 3 } });
    expect(accepted(place(facts({ now: NOON + 1000, state: first.state, events: [frenzy] })))).toMatchObject({ free: false, state: { charges: 2 } });
  });

  it('gives nothing free before a Frenzy starts or after it ends', () => {
    const empty = state({ charges: 0, refillStartedAt: NOON });
    const later = event({ kind: 'frenzy', freeEverySec: 30, announcedAt: NOON - MIN, startsAt: NOON + MIN, endsAt: NOON + 3 * MIN });
    expect(place(facts({ state: empty, events: [later] })).ok).toBe(false);
    expect(place(facts({ now: NOON + 3 * MIN, state: empty, events: [later] })).ok).toBe(false);
    expect(gameplay.playerView(R, facts({ state: empty, events: [later] })).freeAt).toBeNull();
  });

  it('a Land Rush is free only inside its zone', () => {
    const rush = event({ kind: 'land_rush', freeEverySec: 20, zone: { x: 32, y: 0, w: 32, h: 32 } });
    const empty = state({ charges: 0, refillStartedAt: NOON });
    expect(accepted(place(facts({ state: empty, events: [rush] }), { at: { x: 40, y: 5 } })).free).toBe(true);
    expect(place(facts({ state: empty, events: [rush] }), { at: { x: 10, y: 5 } }).ok).toBe(false);
    // Outside the zone a banked charge is spent as usual.
    expect(accepted(place(facts({ events: [rush] }), { at: { x: 10, y: 5 } }))).toMatchObject({ free: false, state: { charges: 2 } });
    // No zone yet (it has not been picked): nothing is free anywhere.
    expect(place(facts({ state: empty, events: [{ ...rush, zone: null }] }), { at: { x: 40, y: 5 } }).ok).toBe(false);
  });

  it('a Land Rush goes to the emptiest aligned zone, looking at nothing but emptiness', () => {
    const painted = new Map([['0,0', 900], ['1,0', 10], ['0,1', 400], ['1,1', 11]]);
    expect(gameplay.emptiestZone(64, 64, 32, painted, 'any')).toEqual({ x: 32, y: 0, w: 32, h: 32 });
    // A zone cut short by the canvas edge has fewer cells, so fewer empty ones.
    expect(gameplay.emptiestZone(48, 32, 32, new Map(), 'any')).toEqual({ x: 0, y: 0, w: 32, h: 32 });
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
