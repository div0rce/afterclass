import { describe, expect, it } from 'vitest';
import type { PlacementRepository } from '@quad/db';
import { InMemoryRealtimeBus } from '@quad/realtime';
import { dynamicCooldownMs } from './cooldown.js';
import { cooldownInForce, type PlacementDeps } from './placement.js';

const dynamicCooldown = { minMs: 0, maxMs: 1000, saturationRatePerMin: 4 };

describe('cooldownInForce', () => {
  it('falls back to the database count, with a warning, when the rate counter cannot be read', async () => {
    const warnings: string[] = [];
    const deps: PlacementDeps = {
      repo: { countRecentPlacements: () => Promise.resolve(3) } as unknown as PlacementRepository,
      cooldownMs: 0,
      now: () => new Date(0),
      bus: new InMemoryRealtimeBus(),
      dynamicCooldown,
      rateCounter: { recent: () => Promise.reject(new Error('redis down')), record: () => Promise.resolve() },
      warn: (m) => warnings.push(m),
    };
    expect(await cooldownInForce(deps, 'c1')).toBe(dynamicCooldownMs(3, dynamicCooldown));
    expect(warnings).toHaveLength(1);
  });
});
