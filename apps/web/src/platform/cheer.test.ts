import { describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { isEarning } from './api';
import { CHEER_MS, newestUnlock, toCheer } from './cheer';

const NOW = Date.parse('2027-02-02T17:00:00Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const note = (id: string, at: string, over: Partial<platform.NotificationEntry> = {}): platform.NotificationEntry => ({ id, type: 'achievement', at, read: false, data: { name: `Medal ${id}`, tickets: 25 }, line: { room: 'achievements', text: '', href: '/achievements' }, ...over });

describe('when the account is asked again', () => {
  it('is after a write that can earn something, on the screen it was earned on', () => {
    for (const path of ['/api/v1/friends/requests', '/api/v1/daily/answer', '/api/v1/drops/abc/claim', '/api/v1/rps/matches/m/reveal', '/api/v1/quick', '/api/v1/a-game-not-made-yet']) expect(isEarning('POST', path), path).toBe(true);
  });

  it('is not after a read, a counter, a reading mark or the staff desk', () => {
    expect(isEarning('GET', '/api/v1/friends')).toBe(false);
    for (const path of ['/api/v1/views', '/api/v1/notifications/read', '/api/v1/feed/seen', '/api/v1/staff/drops', '/api/v1/account', '/api/v1/auth/signout']) expect(isEarning('POST', path), path).toBe(false);
  });
});

describe('which unlocks are cheered', () => {
  it('cheers an unread unlock newer than the last one cheered, with its name and what it paid', () => {
    expect(toCheer([note('a', ago(1000))], NOW - 5000, NOW)).toEqual([{ id: 'a', name: 'Medal a', tickets: 25 }]);
  });

  it('never cheers one twice, one already read, or anything that is not an unlock', () => {
    expect(toCheer([note('a', ago(9000))], NOW - 5000, NOW)).toEqual([]);
    expect(toCheer([note('a', ago(1000), { read: true })], NOW - 5000, NOW)).toEqual([]);
    expect(toCheer([note('a', ago(1000), { type: 'friend.request' })], NOW - 5000, NOW)).toEqual([]);
  });

  it('does not replay old news on a device that has cheered nothing yet', () => {
    expect(toCheer([note('old', ago(60 * 60 * 1000)), note('new', ago(30 * 1000))], null, NOW).map((c) => c.id)).toEqual(['new']);
  });

  it('shows them oldest first and three at most', () => {
    const many = ['e', 'd', 'c', 'b', 'a'].map((id, i) => note(id, ago((i + 1) * 1000)));
    expect(toCheer(many, NOW - 60000, NOW).map((c) => c.id)).toEqual(['c', 'd', 'e']);
  });

  it('stands without a name or a payout when the note carries none', () => {
    expect(toCheer([note('a', ago(1000), { data: {} })], NOW - 5000, NOW)).toEqual([{ id: 'a', name: '', tickets: 0 }]);
  });

  it('marks the newest unlock by the server\'s time, so a fast phone clock never hides the next one', () => {
    expect(newestUnlock([note('b', ago(2000)), note('a', ago(5000)), note('x', ago(0), { type: 'friend.request' })])).toBe(NOW - 2000);
    expect(newestUnlock([note('x', ago(0), { type: 'friend.request' })])).toBeNull();
  });

  it('is on screen long enough to read and under two seconds', () => {
    expect(CHEER_MS).toBeGreaterThanOrEqual(1200);
    expect(CHEER_MS).toBeLessThan(2000);
  });
});
