import { afterEach, describe, it, expect, vi } from 'vitest';
import { ordinal, fetchLeaderboard } from './content-client';

afterEach(() => vi.unstubAllGlobals());

describe('ordinal', () => {
  it('formats 1st/2nd/3rd/4th', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(4)).toBe('4th');
  });

  it('handles the 11–13 teens and the 21/22/23 wrap', () => {
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(12)).toBe('12th');
    expect(ordinal(13)).toBe('13th');
    expect(ordinal(21)).toBe('21st');
    expect(ordinal(22)).toBe('22nd');
    expect(ordinal(113)).toBe('113th');
  });
});

describe('content response validation', () => {
  it('rejects malformed leaderboard entries instead of crashing renderers', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ category: 'placements', window: 'all', entries: [{}] }));
    await expect(fetchLeaderboard()).resolves.toBeNull();
  });

  it('passes leaderboard filters through as query params', async () => {
    let requested = '';
    vi.stubGlobal('fetch', async (url: string) => {
      requested = url;
      return Response.json({
        category: 'surviving',
        window: 'today',
        entries: [{ rank: 1, handle: 'alice', score: 3, pixelsPlaced: 4, survivingPixels: 3 }],
      });
    });

    await expect(fetchLeaderboard({ category: 'surviving', window: 'today', limit: 10 })).resolves.toMatchObject({
      category: 'surviving',
      window: 'today',
    });
    expect(requested).toContain('/api/v1/leaderboards?');
    expect(requested).toContain('category=surviving');
    expect(requested).toContain('window=today');
    expect(requested).toContain('limit=10');
  });
});
