// Where shared rides go (docs/RIDES.md §2): real ids, a distance for the gas, and never a dorm.
import { describe, expect, it } from 'vitest';
import { listTenants } from './index.js';
import { hallsOf } from './halls/index.js';
import { placeOf, placesOf, spotOf, spotsOf } from './rides.js';

describe('places and meeting spots', () => {
  it('have ids of their own and a distance that is a trip', () => {
    for (const t of listTenants()) {
      for (const list of [placesOf(t.id), spotsOf(t.id)]) expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      for (const p of placesOf(t.id)) expect(p.miles).toBeGreaterThan(0);
      expect(placesOf(t.id).length > 0).toBe(spotsOf(t.id).length > 0);
    }
  });
  it('are never a hall somebody lives in', () => {
    for (const t of listTenants()) for (const s of spotsOf(t.id)) expect(hallsOf(t.id).map((h) => h.name)).not.toContain(s.name);
  });
  it('are found by id at their own campus only', () => {
    expect(placeOf('ten_rutgers', 'airport')?.miles).toBe(22);
    expect(spotOf('ten_rutgers', 'livingston')).not.toBeNull();
    expect(placeOf('ten_nowhere', 'airport')).toBeNull();
    expect(placeOf('ten_rutgers', '12 Easton Ave')).toBeNull();
  });
});
