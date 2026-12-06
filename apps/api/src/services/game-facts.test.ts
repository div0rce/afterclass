import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import type { GameplayRepository } from '@quad/db';
import { rulesLoader } from './game-facts.js';

const defaults = gameplay.DEFAULT_RULES;

function load(rules: () => Promise<{ overrides: unknown; updatedAt: Date } | null>) {
  const warnings: string[] = [];
  const repo = { rules } as unknown as GameplayRepository;
  return { warnings, loader: rulesLoader(repo, defaults, (m) => warnings.push(m)) };
}

const row = (overrides: unknown) => () => Promise.resolve({ overrides, updatedAt: new Date(0) });

describe('rulesLoader', () => {
  it('fails closed when the stored rules cannot be read', async () => {
    const { loader, warnings } = load(() => Promise.reject(new Error('db down')));
    const rules = await loader('ten');
    expect(rules.enabled).toBe(false);
    expect(gameplay.rulesInForce(rules).battery.cap).toBe(1);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('db down');
  });

  it('falls back to the defaults, with a warning, on an invalid row', async () => {
    const { loader, warnings } = load(row({ battery: { cap: 99 } }));
    expect(await loader('ten')).toEqual(defaults);
    expect(warnings).toHaveLength(1);
  });

  it('keeps a thrown emergency switch on an invalid row', async () => {
    const { loader, warnings } = load(row({ enabled: false, battery: { cap: 99 } }));
    expect(await loader('ten')).toEqual({ ...defaults, enabled: false });
    expect(warnings).toHaveLength(1);
  });

  it('lays a valid row over the defaults', async () => {
    const { loader, warnings } = load(row({ battery: { cap: 2 } }));
    const rules = await loader('ten');
    expect(rules.battery).toEqual({ ...defaults.battery, cap: 2 });
    expect(warnings).toHaveLength(0);
  });
});
