import { afterEach, describe, expect, it, vi } from 'vitest';
import { longestWord, claimStatus, claimedCount, claimedLine, stamp } from './drop';
import { PLATFORM_PATHS, routePage } from './routes';
import { roomOfPath } from './rooms';

const base = { state: 'live', mine: null, startsAt: '2027-01-15T14:00:00.000Z', campus: 'Rutgers' } as const;

describe('the drop page: what it says', () => {
  it('writes the count as the server gave it', () => {
    expect(claimedLine(0)).toBe('Nobody has claimed this yet.');
    expect(claimedLine(1)).toBe('1 person has claimed this.');
    expect(claimedLine(1234)).toBe('1,234 people have claimed this.');
  });

  it('stamps the item with the day its drop opened, on the campus clock', () => {
    expect(stamp('2027-01-15T14:00:00.000Z')).toBe('JAN 15, 2027');
    expect(stamp('2027-01-16T03:30:00.000Z')).toBe('JAN 15, 2027');
    expect(claimedCount(1234)).toBe('1,234 claimed');
  });

  it('offers the claim only to someone who can make it', () => {
    expect(claimStatus(base).action).toBe('claim');
    expect(claimStatus({ ...base, blocked: 'signed_out' })).toEqual({ line: 'Sign in with your Rutgers email to claim it.', action: 'signin' });
    expect(claimStatus({ ...base, blocked: 'other_campus' }).action).toBeNull();
    expect(claimStatus({ ...base, state: 'upcoming' }).action).toBeNull();
    expect(claimStatus({ ...base, state: 'ended' })).toEqual({ line: 'This drop has ended.', action: null });
  });

  it('says a claim is yours even after the drop has ended', () => {
    const mine = claimStatus({ ...base, state: 'ended', mine: { claimedAt: '2027-01-15T15:00:00.000Z' } });
    expect(mine.action).toBeNull();
    expect(mine.line).toMatch(/^It's yours\. Claimed Jan 15, 2027\.$/);
  });
});

describe('the drop page: where it lives', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is a platform page that does not swallow the daily game', () => {
    expect(PLATFORM_PATHS).toContain('/d');
    expect(roomOfPath('/d/abcdefgh1234')).toBe('drop');
    expect(roomOfPath('/daily')).toBe('daily');
  });

  it('is sent to the platform root from a game host, so a scan signs in once', () => {
    const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(routePage('afterclass.lol', '/d/abcdefgh1234', '', 'https', env)).toEqual({ kind: 'next' });
    expect(routePage('quad.afterclass.lol', '/d/abcdefgh1234', '', 'https', env)).toEqual({ kind: 'redirect', to: 'https://afterclass.lol/d/abcdefgh1234' });
  });

  it('measures a name by its longest word, so a long word shrinks the name and never breaks', () => {
    expect(longestWord('Week One')).toBe(4);
    expect(longestWord('Winter Involvement  Fair')).toBe(11);
    expect(longestWord('')).toBe(1);
  });
});
