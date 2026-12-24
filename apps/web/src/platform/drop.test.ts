import { afterEach, describe, expect, it, vi } from 'vitest';
import { arrival, longestWord, claimStatus, claimedCount, claimedLine, rareLine, setHref, setLabel, stamp, tapSettled } from './drop';
import { PLATFORM_PATHS, routePage } from './routes';
import { roomOfPath } from './rooms';
import { secondsLeft, turnsAt } from './desk-drops';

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
    const mine = claimStatus({ ...base, state: 'ended', mine: { claimedAt: '2027-01-15T15:00:00.000Z', rare: false } });
    expect(mine.action).toBeNull();
    expect(mine.line).toMatch(/^It's yours\. Claimed Jan 15, 2027\.$/);
  });
});

describe('the drop page: a tag or a rotating code', () => {
  it('asks for the tap before anything else, and says when one ran out', () => {
    expect(claimStatus({ ...base, kind: 'tag', hold: null })).toEqual({ line: 'To claim it, tap the tag.', action: null });
    expect(claimStatus({ ...base, kind: 'tag', hold: 'gone' })).toEqual({ line: 'That ran out. Tap the tag again.', action: null });
    expect(claimStatus({ ...base, kind: 'rotating', hold: null })).toEqual({ line: 'To claim it, scan the code on the screen.', action: null });
    expect(claimStatus({ ...base, kind: 'rotating', hold: 'gone', blocked: 'signed_out' })).toEqual({ line: 'That ran out. Scan the code on the screen again.', action: null });
  });

  it('holds a tap for someone who has to sign in first, and claims with it once they have', () => {
    expect(claimStatus({ ...base, kind: 'tag', hold: 'ok', blocked: 'signed_out' })).toEqual({ line: 'Got it. Sign in with your Rutgers email in the next 15 minutes.', action: 'signin' });
    expect(claimStatus({ ...base, kind: 'tag', hold: 'ok' }).action).toBe('claim');
    // A claim, a closed window and another campus read the same with or without a tap.
    expect(claimStatus({ ...base, kind: 'tag', hold: null, mine: { claimedAt: '2027-01-15T15:00:00.000Z', rare: false } }).line).toMatch(/^It's yours/);
    expect(claimStatus({ ...base, kind: 'tag', hold: 'ok', state: 'ended' }).line).toBe('This drop has ended.');
    expect(claimStatus({ ...base, kind: 'tag', hold: 'ok', blocked: 'other_campus' }).action).toBeNull();
  });

  it('reads what a tap or scan put in the address', () => {
    expect(arrival('?e=AB&c=CD')).toEqual({ tap: { e: 'AB', c: 'CD' }, hold: null });
    expect(arrival('?r=abc123')).toEqual({ tap: { r: 'abc123' }, hold: null });
    expect(arrival('?h=token')).toEqual({ tap: null, hold: 'token' });
    expect(arrival('?e=AB')).toEqual({ tap: null, hold: null });
    expect(arrival('')).toEqual({ tap: null, hold: null });
  });
});

describe('the drop page: the rare colour and the set', () => {
  it('states the odds as the number it was given', () => {
    expect(rareLine(20)).toBe('1 in 20 claims gets this colour.');
    expect(rareLine(1000)).toBe('1 in 1,000 claims gets this colour.');
    expect(claimStatus({ ...base, mine: { claimedAt: '2027-01-15T15:00:00.000Z', rare: true } }).line).toMatch(/^You rolled the rare one\. Claimed Jan 15, 2027\.$/);
  });

  it('says the set in words for a reader who cannot see the row', () => {
    const spot = (found: boolean) => ({ found }) as never;
    const bonus = (earned: boolean) => ({ earned }) as never;
    expect(setLabel({ name: 'Spring set', spots: [spot(true), spot(false), spot(false)], bonus: bonus(false) })).toBe('Spring set: 1 of 3 found.');
    expect(setLabel({ name: 'Spring set', spots: [spot(true)], bonus: bonus(true) })).toBe('Spring set: 1 of 1 found. You have the set.');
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

describe('the rotating code on a staff phone', () => {
  it('turns by the time the server says is left, not by comparing two clocks', () => {
    // A phone two minutes behind the server still turns 12 seconds after the answer arrived.
    const arrived = Date.parse('2027-02-15T14:58:00.000Z');
    expect(turnsAt(12_000, arrived)).toBe(arrived + 12_000);
    expect(secondsLeft(turnsAt(12_000, arrived), arrived)).toBe(12);
    expect(secondsLeft(turnsAt(12_000, arrived), arrived + 11_100)).toBe(1);
    expect(secondsLeft(turnsAt(12_000, arrived), arrived + 60_000)).toBe(0);
  });

  it('asks again in a second, never at once, when the answer has no usable time', () => {
    for (const odd of [0, -5, Number.NaN, undefined, '12']) expect(turnsAt(odd, 1000)).toBe(2000);
    // And never waits longer than one turn.
    expect(turnsAt(600_000, 0)).toBe(30_000);
  });
});

describe('the set on a drop page', () => {
  it('links to its page with the campus named, so a visitor with no account sees the same set', () => {
    expect(setHref({ hunt: true, campus: 'rutgers' })).toBe('/hunt?campus=rutgers');
    expect(setHref({ hunt: false, campus: 'rutgers' })).toBe('/drops?campus=rutgers');
    expect(setHref({ hunt: true, campus: '' })).toBe('/hunt');
  });
});

describe('a tap handed in', () => {
  it('is spent once the server decides, and kept for another try when nothing was decided', () => {
    for (const status of [201, 403, 404, 409]) expect(tapSettled({ ok: status < 300, status }), String(status)).toBe(true);
    for (const status of [0, 408, 429, 500, 502, 503]) expect(tapSettled({ ok: false, status }), String(status)).toBe(false);
  });
});
