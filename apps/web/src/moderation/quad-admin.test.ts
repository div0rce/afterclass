import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import { SWITCHES, fieldGroups, localToIso, patchAt, rulesPatch, valueAt } from './quad-admin';

const rules = gameplay.DEFAULT_RULES;
const bounds = gameplay.RULE_BOUNDS;

describe('the admin form mirrors the rules it edits', () => {
  it('reads and writes a rule by its path', () => {
    expect(valueAt(rules, 'events.frenzy.freeEverySec')).toBe(30);
    expect(valueAt(rules, 'events.meteor.size')).toBeUndefined();
    expect(patchAt('events.frenzy.enabled', false)).toEqual({ events: { frenzy: { enabled: false } } });
  });

  it('has a switch for every on/off rule, and each switch is a real rule', () => {
    for (const [path] of SWITCHES) expect(typeof valueAt(rules, path), path).toBe('boolean');
    const count = (value: unknown): number => (typeof value !== 'object' || value === null ? 0 : Object.entries(value).reduce((n, [key, v]) => n + (key === 'enabled' ? 1 : count(v)), 0));
    expect(SWITCHES).toHaveLength(count(rules) - 1); // the top-level `enabled` is the emergency switch
  });

  it('offers a field for every bounded number that can actually move', () => {
    const fields = fieldGroups(bounds).flatMap((g) => g.fields);
    expect(fields.map((f) => f.path)).not.toContain('powerups.burst.size'); // fixed at 3
    expect(fields).toHaveLength(Object.values(bounds).filter(([min, max]) => min !== max).length);
    for (const f of fields) expect(typeof valueAt(rules, f.path), f.path).toBe('number');
    expect(fields.find((f) => f.path === 'rally.refillFactor')?.step).toBe('any');
    expect(fieldGroups(bounds).map((g) => g.title)).toContain('Land Rush');
  });
});

describe('the patch an admin sends', () => {
  it('holds only what changed', () => {
    const { patch, error } = rulesPatch(rules, bounds, { 'battery.cap': '4', 'events.frenzy.freeEverySec': '30', 'events.frenzy.durationSec': '90' });
    expect(error).toBe('');
    expect(patch).toEqual({ battery: { cap: 4 }, events: { frenzy: { durationSec: 90 } } });
    expect(rulesPatch(rules, bounds, { 'battery.cap': '3' })).toEqual({ patch: null, error: '' });
  });

  it('is what the server accepts', () => {
    const { patch } = rulesPatch(rules, bounds, { 'battery.cap': '5', 'rally.refillFactor': '0.8' });
    const applied = gameplay.applyRulesPatch(rules, patch);
    expect(applied.ok && applied.rules.battery.cap).toBe(5);
    expect(applied.ok && applied.rules.rally.refillFactor).toBe(0.8);
  });

  it('names the first number out of bounds instead of sending it', () => {
    expect(rulesPatch(rules, bounds, { 'battery.cap': '9' }).error).toBe('battery.cap must be a whole number from 1 to 5.');
    expect(rulesPatch(rules, bounds, { 'battery.cap': '2.5' }).patch).toBeNull();
    expect(rulesPatch(rules, bounds, { 'rally.refillFactor': '' }).error).toContain('a number from 0.75 to 1');
  });
});

describe('times typed by an admin', () => {
  it('become ISO instants, or nothing', () => {
    expect(localToIso('')).toBeNull();
    expect(localToIso('not a time')).toBeNull();
    expect(localToIso('2026-12-04T21:00')).toBe(new Date('2026-12-04T21:00').toISOString());
  });
});
