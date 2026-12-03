import { afterEach, describe, it, expect, vi } from 'vitest';
import { heatLevel, fetchProfile } from './content-client';

afterEach(() => vi.unstubAllGlobals());

describe('heatLevel', () => {
  it('keeps single-placement days low and climbs toward the busiest day', () => {
    expect(heatLevel(0, 10)).toBe(0);
    expect(heatLevel(1, 10)).toBe(1);
    expect(heatLevel(3, 3)).toBe(2);
    expect(heatLevel(5, 10)).toBe(3);
    expect(heatLevel(10, 10)).toBe(4);
    expect(heatLevel(1, 1)).toBe(1);
  });

  it('guards empty input', () => {
    expect(heatLevel(3, 0)).toBe(0);
    expect(heatLevel(-1, 10)).toBe(0);
  });
});

describe('content response validation', () => {
  it('rejects a malformed profile instead of crashing renderers', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ handle: 'alice', contributions: [{}] }));
    await expect(fetchProfile('alice')).resolves.toBeNull();
  });
});
