// @quad/core — Quad's arcade rules as data: every number of the battery, the power-ups, the events,
// the director and Rally lives in ONE typed object (docs/GAMEPLAY.md, ADR-0012). The defaults are
// below; an admin overrides them per tenant, and every override passes `applyRulesPatch`, whose
// bounds are the owner's hard limits (no unlimited bank of charges, no permanent shield, no runaway
// modifier). The one thing with no count is a Land Rush, by the owner's decision: it is bounded by
// its own clock. Handlers never hard-code a rule number: they read it from here.

export type PowerupKind = 'second_wind' | 'burst' | 'shield';
export const POWERUP_KINDS: readonly PowerupKind[] = ['second_wind', 'burst', 'shield'];

export type EventKind = 'power_hour' | 'finale' | 'frenzy' | 'land_rush' | 'supply_drop';
/** Events an admin can start or schedule, and (the last three) the director can start. */
export const TRIGGERABLE_EVENTS: readonly EventKind[] = ['power_hour', 'frenzy', 'land_rush', 'supply_drop'];

export interface Rules {
  /** The emergency switch. Off: every modifier is ignored and placement is the plain cooldown. */
  readonly enabled: boolean;
  readonly battery: {
    /** Placements a player can bank. */
    readonly cap: number;
    /** Refill events never bring one charge's refill below this, or below the player's own cooldown when that is shorter. Rally is not an event: it always applies. */
    readonly minRefillSec: number;
  };
  readonly powerups: {
    /** A power-up is granted on every N-th placement by a player. */
    readonly every: number;
    /** Most a player holds; one earned beyond this is lost. */
    readonly holdMax: number;
    readonly secondWind: { readonly enabled: boolean; readonly weight: number };
    readonly burst: { readonly enabled: boolean; readonly weight: number; readonly size: number };
    readonly shield: {
      readonly enabled: boolean;
      readonly weight: number;
      /** Side of the protected block, in cells. */
      readonly size: number;
      readonly durationSec: number;
      /** After a shield ends, no cell of its block can be shielded again for this long. */
      readonly relockSec: number;
      /** Most of the canvas that may be shielded at once, in percent of its area. */
      readonly maxAreaPct: number;
    };
  };
  readonly events: {
    readonly powerHour: { readonly enabled: boolean; readonly startHour: number; readonly durationMin: number; readonly refillFactor: number };
    readonly finale: { readonly enabled: boolean; readonly durationMin: number; readonly refillFactor: number; readonly frenzyMin: number };
    readonly frenzy: { readonly enabled: boolean; readonly announceSec: number; readonly durationSec: number; readonly freeEverySec: number };
    /** Inside its zone every placement is free for as long as it runs: there is no count and no pace to set. */
    readonly landRush: { readonly enabled: boolean; readonly announceSec: number; readonly durationSec: number; readonly zoneSize: number };
    readonly supplyDrop: { readonly enabled: boolean; readonly announceSec: number; readonly durationSec: number };
  };
  readonly director: {
    readonly enabled: boolean;
    /** Last 10 minutes this far below the hour's average (percent): a Frenzy or a Supply Drop. */
    readonly lowPct: number;
    /** This far above it: a Land Rush. */
    readonly highPct: number;
    /** No director event from this local hour... */
    readonly quietFromHour: number;
    /** ...up to this one. */
    readonly quietUntilHour: number;
    readonly minGapMin: number;
    /** A random 0..jitterMin minutes on top of the gap, so events are not on a clock. */
    readonly jitterMin: number;
    readonly maxPerDay: number;
  };
  readonly rally: { readonly enabled: boolean; readonly capBonus: number; readonly refillFactor: number };
}

export const DEFAULT_RULES: Rules = {
  enabled: true,
  battery: { cap: 3, minRefillSec: 120 },
  powerups: {
    every: 10,
    holdMax: 2,
    secondWind: { enabled: true, weight: 50 },
    burst: { enabled: true, weight: 30, size: 3 },
    shield: { enabled: true, weight: 20, size: 8, durationSec: 600, relockSec: 1800, maxAreaPct: 5 },
  },
  events: {
    powerHour: { enabled: true, startHour: 21, durationMin: 60, refillFactor: 0.5 },
    finale: { enabled: true, durationMin: 60, refillFactor: 0.5, frenzyMin: 10 },
    frenzy: { enabled: true, announceSec: 60, durationSec: 120, freeEverySec: 30 },
    landRush: { enabled: true, announceSec: 0, durationSec: 300, zoneSize: 32 },
    supplyDrop: { enabled: true, announceSec: 0, durationSec: 300 },
  },
  director: { enabled: true, lowPct: 30, highPct: 50, quietFromHour: 1, quietUntilHour: 8, minGapMin: 90, jitterMin: 30, maxPerDay: 6 },
  rally: { enabled: true, capBonus: 1, refillFactor: 0.9 },
};

/** `[min, max]` of every number an admin may change; `'x'` marks one that need not be whole. */
export const RULE_BOUNDS: Readonly<Record<string, readonly [number, number, 'x'?]>> = {
  'battery.cap': [1, 5],
  'battery.minRefillSec': [60, 600],
  'powerups.every': [5, 50],
  'powerups.holdMax': [1, 3],
  'powerups.secondWind.weight': [0, 100],
  'powerups.burst.weight': [0, 100],
  'powerups.burst.size': [3, 3],
  'powerups.shield.weight': [0, 100],
  'powerups.shield.size': [4, 16],
  'powerups.shield.durationSec': [60, 1800],
  'powerups.shield.relockSec': [600, 86_400],
  'powerups.shield.maxAreaPct': [1, 10, 'x'],
  'events.powerHour.startHour': [0, 23],
  'events.powerHour.durationMin': [15, 120],
  'events.powerHour.refillFactor': [0.25, 1, 'x'],
  'events.finale.durationMin': [15, 180],
  'events.finale.refillFactor': [0.25, 1, 'x'],
  'events.finale.frenzyMin': [0, 30],
  'events.frenzy.announceSec': [0, 600],
  'events.frenzy.durationSec': [30, 600],
  'events.frenzy.freeEverySec': [10, 300],
  'events.landRush.announceSec': [0, 600],
  'events.landRush.durationSec': [60, 900],
  'events.landRush.zoneSize': [8, 64],
  'events.supplyDrop.announceSec': [0, 600],
  'events.supplyDrop.durationSec': [60, 900],
  'director.lowPct': [10, 90],
  'director.highPct': [10, 400],
  'director.quietFromHour': [0, 23],
  'director.quietUntilHour': [0, 23],
  'director.minGapMin': [30, 720],
  'director.jitterMin': [0, 120],
  'director.maxPerDay': [0, 12],
  'rally.capBonus': [0, 1],
  'rally.refillFactor': [0.75, 1, 'x'],
};

export type RulesPatchResult = { readonly ok: true; readonly rules: Rules } | { readonly ok: false; readonly errors: readonly string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function overlay(base: Record<string, unknown>, patch: unknown, path: string, errors: string[]): Record<string, unknown> {
  if (!isRecord(patch)) {
    errors.push(`${path || 'rules'} must be an object`);
    return base;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [key, next] of Object.entries(patch)) {
    const at = path ? `${path}.${key}` : key;
    const current = Object.hasOwn(base, key) ? base[key] : undefined;
    if (current === undefined) errors.push(`${at} is not a rule`);
    else if (typeof current === 'boolean') {
      if (typeof next === 'boolean') out[key] = next;
      else errors.push(`${at} must be true or false`);
    } else if (typeof current === 'number') {
      const bounds = RULE_BOUNDS[at];
      if (!bounds) errors.push(`${at} cannot be changed`);
      else if (typeof next !== 'number' || !Number.isFinite(next) || next < bounds[0] || next > bounds[1] || (bounds[2] !== 'x' && !Number.isInteger(next))) {
        errors.push(`${at} must be ${bounds[2] === 'x' ? 'a number' : 'a whole number'} from ${bounds[0]} to ${bounds[1]}`);
      } else out[key] = next;
    } else out[key] = overlay(current as Record<string, unknown>, next, at, errors);
  }
  return out;
}

/**
 * Lay a partial set of rules over `base`. The trust boundary for admin changes and stored overrides:
 * unknown keys, wrong types and anything outside `RULE_BOUNDS` are refused, never clamped silently.
 */
export function applyRulesPatch(base: Rules, patch: unknown): RulesPatchResult {
  const errors: string[] = [];
  const rules = overlay(base as unknown as Record<string, unknown>, patch, '', errors) as unknown as Rules;
  const shield = rules.powerups.shield;
  // A block is open at least as long as it was closed: a shield can never be made permanent by re-raising it.
  if (shield.relockSec < shield.durationSec) errors.push('powerups.shield.relockSec must be at least powerups.shield.durationSec');
  if (rules.events.finale.frenzyMin > rules.events.finale.durationMin) errors.push('events.finale.frenzyMin must fit inside events.finale.durationMin');
  return errors.length > 0 ? { ok: false, errors } : { ok: true, rules };
}

/** Whether stored overrides have the emergency switch thrown, read without trusting anything else in them. */
export const switchedOff = (overrides: unknown): boolean => isRecord(overrides) && overrides['enabled'] === false;

/** The same shape with every key optional: what an admin sends and what a tenant stores. */
export type RulesPatch = DeepPartial<Rules>;
type DeepPartial<T> = { readonly [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Deep-merge two patches (the later one wins). Validation happens when the result is applied. */
export function mergePatches(a: unknown, b: unknown): unknown {
  if (!isRecord(a) || !isRecord(b)) return b;
  const out: Record<string, unknown> = { ...a };
  for (const [key, value] of Object.entries(b)) out[key] = mergePatches(a[key], value);
  return out;
}

/**
 * The rules that are actually enforced. With the emergency switch off this is the plain cooldown:
 * one placement banked, no power-ups, no events, no director, no Rally; shields stop protecting.
 */
export function rulesInForce(rules: Rules): Rules {
  if (rules.enabled) return rules;
  const off = <T extends { readonly enabled: boolean }>(x: T): T => ({ ...x, enabled: false });
  return {
    ...rules,
    battery: { ...rules.battery, cap: 1 },
    powerups: { ...rules.powerups, secondWind: off(rules.powerups.secondWind), burst: off(rules.powerups.burst), shield: off(rules.powerups.shield) },
    events: {
      powerHour: off(rules.events.powerHour),
      finale: off(rules.events.finale),
      frenzy: off(rules.events.frenzy),
      landRush: off(rules.events.landRush),
      supplyDrop: off(rules.events.supplyDrop),
    },
    director: off(rules.director),
    rally: off(rules.rally),
  };
}

/** The plain cooldown, for a deployment or a test that wires no rules at all. */
export const PLAIN_RULES: Rules = rulesInForce({ ...DEFAULT_RULES, enabled: false });
