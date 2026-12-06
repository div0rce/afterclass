// apps/web — the Quad admin screen's pure half: how a rules object becomes form fields and how the
// fields an admin changed become the one patch `PUT /api/v1/admin/quad/rules` takes. The server holds
// the bounds and checks every number again (docs/GAMEPLAY.md); this only spares a round trip.
import type { gameplay } from '@quad/core';

export type Bounds = gameplay.AdminOverview['bounds'];

const GROUPS: Readonly<Record<string, string>> = {
  battery: 'Battery',
  powerups: 'Power-ups',
  'powerups.secondWind': 'Second Wind',
  'powerups.burst': 'Burst',
  'powerups.shield': 'Shield',
  'events.powerHour': 'Power Hour',
  'events.finale': 'Finale',
  'events.frenzy': 'Frenzy',
  'events.landRush': 'Land Rush',
  'events.supplyDrop': 'Supply Drop',
  director: 'Director (automatic events)',
  rally: 'Rally (three invited friends)',
};

const LABELS: Readonly<Record<string, string>> = {
  cap: 'Charges banked',
  minRefillSec: 'Shortest refill (s)',
  every: 'A power-up every N pixels',
  holdMax: 'Power-ups held at once',
  weight: 'Chance weight',
  size: 'Block size (cells)',
  durationSec: 'Lasts (s)',
  relockSec: 'Same spot again after (s)',
  maxAreaPct: 'Most of the canvas shielded (%)',
  startHour: 'Starts at hour (campus time)',
  durationMin: 'Lasts (min)',
  refillFactor: 'Refill time × (0.5 = twice as fast)',
  frenzyMin: 'Closing Frenzy (min)',
  announceSec: 'Announced ahead (s)',
  freeEverySec: 'A free pixel every (s)',
  zoneSize: 'Zone size (cells)',
  lowPct: 'Quiet: below average by (%)',
  highPct: 'Busy: above average by (%)',
  quietFromHour: 'No events from hour',
  quietUntilHour: 'No events until hour',
  minGapMin: 'Gap between events (min)',
  jitterMin: 'Extra random gap up to (min)',
  maxPerDay: 'Most per day',
  capBonus: 'Extra charges',
};

/** Every on/off switch in the rules, in the order the screen lists them. */
export const SWITCHES: ReadonlyArray<readonly [path: string, label: string]> = [
  ['powerups.secondWind.enabled', 'Second Wind'],
  ['powerups.burst.enabled', 'Burst'],
  ['powerups.shield.enabled', 'Shield'],
  ['events.powerHour.enabled', 'Power Hour'],
  ['events.finale.enabled', 'Finale'],
  ['events.frenzy.enabled', 'Frenzy'],
  ['events.landRush.enabled', 'Land Rush'],
  ['events.supplyDrop.enabled', 'Supply Drop'],
  ['director.enabled', 'Director (automatic events)'],
  ['rally.enabled', 'Rally'],
];

export function valueAt(rules: unknown, path: string): unknown {
  let at: unknown = rules;
  for (const key of path.split('.')) at = typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined;
  return at;
}

/** `{ a: { b: value } }` for `a.b`. */
export function patchAt(path: string, value: unknown): Record<string, unknown> {
  return path
    .split('.')
    .reverse()
    .reduce<unknown>((inner, key) => ({ [key]: inner }), value) as Record<string, unknown>;
}

function merge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) {
    const had = out[key];
    out[key] = typeof value === 'object' && value !== null && typeof had === 'object' && had !== null ? merge(had as Record<string, unknown>, value as Record<string, unknown>) : value;
  }
  return out;
}

export interface Field {
  readonly path: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number | 'any';
}

/** The numbers an admin may change, grouped the way the rules are. A fixed number (min = max) is not a field. */
export function fieldGroups(bounds: Bounds): ReadonlyArray<{ readonly title: string; readonly fields: readonly Field[] }> {
  const groups = new Map<string, Field[]>();
  for (const [path, [min, max, fractional]] of Object.entries(bounds)) {
    if (min === max) continue;
    const cut = path.lastIndexOf('.');
    const group = path.slice(0, cut);
    const leaf = path.slice(cut + 1);
    const list = groups.get(group) ?? [];
    list.push({ path, label: LABELS[leaf] ?? leaf, min, max, step: fractional ? 'any' : 1 });
    groups.set(group, list);
  }
  return [...groups].map(([group, fields]) => ({ title: GROUPS[group] ?? group, fields }));
}

/**
 * The patch for the fields that were edited and now differ from the stored rules, or the first reason
 * one of them cannot be sent. An untouched or unchanged field is left out, so two admins editing
 * different numbers do not overwrite each other.
 */
export function rulesPatch(rules: gameplay.Rules, bounds: Bounds, drafts: Readonly<Record<string, string>>): { readonly patch: Record<string, unknown> | null; readonly error: string } {
  let patch: Record<string, unknown> = {};
  for (const [path, text] of Object.entries(drafts)) {
    const bound = bounds[path];
    if (!bound) continue;
    const value = Number(text);
    if (text.trim() === '' || !Number.isFinite(value) || value < bound[0] || value > bound[1] || (!bound[2] && !Number.isInteger(value))) {
      return { patch: null, error: `${path} must be ${bound[2] ? 'a number' : 'a whole number'} from ${bound[0]} to ${bound[1]}.` };
    }
    if (value !== valueAt(rules, path)) patch = merge(patch, patchAt(path, value));
  }
  return { patch: Object.keys(patch).length > 0 ? patch : null, error: '' };
}

/** A `datetime-local` value (the admin's own clock and zone) as the ISO instant the API takes. */
export function localToIso(value: string): string | null {
  const at = new Date(value);
  return value && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
}
